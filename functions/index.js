const {setGlobalOptions} = require("firebase-functions");
const {onObjectFinalized} = require("firebase-functions/storage");
const {initializeApp} = require("firebase-admin/app");
const {getStorage} = require("firebase-admin/storage");
const {getFirestore, FieldValue} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const sharp = require("sharp");
const ffmpegPath = require("ffmpeg-static");
const {spawn} = require("child_process");
const path = require("path");
const os = require("os");
const fs = require("fs");

// ========================================
// Firebase Setup
// ========================================

setGlobalOptions({
  maxInstances: 10,
  // Same region as the Storage bucket: files no longer travel
  // between Asia and the USA during processing.
  region: "asia-southeast1",
});

initializeApp();

const storage = getStorage();
const db = getFirestore();

// ========================================
// Optimisation settings
// (written to Firestore with every material so the thesis
// can report exactly how each Eco file was produced)
// ========================================

const IMAGE_SETTINGS = {
  maxWidth: 1280,
  maxHeight: 720,
  jpegQuality: 80,
};

const VIDEO_SETTINGS = {
  maxWidth: 1280,
  maxHeight: 720,
  // Maximum frame rate. Videos below it keep their own rate
  // (a 24 fps video is NOT raised to 30 fps any more).
  maxFps: 30,
  crf: 28,
  // x264 speed preset. "veryfast" encodes about 2-3x faster than
  // the default "medium"; files are ~10-20 % larger at the same
  // CRF. Use "faster" for smaller files, "medium" for the smallest.
  preset: "veryfast",
  audioBitrate: "128k",
};

// ========================================
// Main Storage Trigger
// ========================================

exports.optimizeMaterial = onObjectFinalized(
    {
      // More CPU = faster FFmpeg (it uses all cores).
      cpu: 4,
      memory: "4GiB",
      timeoutSeconds: 540,
    },
    async (event) => {
      const object = event.data;
      const filePath = object.name;
      const contentType = object.contentType || "";

      logger.info(`New file uploaded: ${filePath}`);

      // Only process materials/original/MATERIAL_ID/file
      if (!filePath || !filePath.startsWith("materials/original/")) {
        logger.info("File is not an original material. Skipping.");
        return;
      }

      const parts = filePath.split("/");

      if (parts.length < 4) {
        logger.error(`Invalid material path: ${filePath}`);
        return;
      }

      const materialId = parts[2];
      const fileName = parts.slice(3).join("/");
      const originalSize = Number(object.size) || 0;
      const bucket = storage.bucket(object.bucket);

      logger.info(`Material ID: ${materialId} (${contentType})`);

      const job = {
        bucket,
        filePath,
        materialId,
        fileName,
        originalSize,
      };

      try {
        if (contentType.startsWith("image/")) {
          await processImage(job);
        } else if (contentType.startsWith("video/")) {
          await processVideo(job);
        } else if (contentType === "application/pdf") {
          await processPdf(job);
        } else {
          logger.info(`Unsupported file type: ${contentType}`);

          await updateMaterial(materialId, {
            optimization_status: "unsupported",
            optimization_error: `Unsupported file type: ${contentType}`,
          });
        }
      } catch (error) {
        logger.error(`Optimisation failed for ${filePath}`, error);

        // NEW: the CLI and the thesis can see which files failed
        await updateMaterial(materialId, {
          optimization_status: "failed",
          optimization_error: String(error && error.message ?
            error.message : error),
        });
      }
    },
);

// ========================================
// IMAGE PROCESSING
// ========================================

async function processImage(job) {
  logger.info(`Starting image optimisation: ${job.fileName}`);

  const baseName = path.parse(job.fileName).name;
  const optimizedFileName = `${baseName}_720p.jpg`;

  // Temporary files are prefixed with the material ID so two
  // uploads with the same file name never overwrite each other.
  const tempInputPath = tempPath(job, path.basename(job.fileName));
  const tempOutputPath = tempPath(job, optimizedFileName);

  try {
    await job.bucket.file(job.filePath).download({
      destination: tempInputPath,
    });

    await sharp(tempInputPath)
        .rotate() // keep the photo the right way up (EXIF)
        .resize({
          width: IMAGE_SETTINGS.maxWidth,
          height: IMAGE_SETTINGS.maxHeight,
          fit: "inside",
          withoutEnlargement: true,
        })
        // Transparent PNGs get a white (not black) background
        .flatten({background: "#ffffff"})
        .jpeg({
          quality: IMAGE_SETTINGS.jpegQuality,
          mozjpeg: true,
        })
        .toFile(tempOutputPath);

    await saveOptimizedFile(job, {
      tempOutputPath,
      optimizedFileName,
      contentType: "image/jpeg",
      method:
        `sharp: fit inside ${IMAGE_SETTINGS.maxWidth}x` +
        `${IMAGE_SETTINGS.maxHeight}, JPEG quality ` +
        `${IMAGE_SETTINGS.jpegQuality} (mozjpeg)`,
    });
  } finally {
    cleanupFile(tempInputPath);
    cleanupFile(tempOutputPath);
  }

  logger.info("Image processing completed.");
}

// ========================================
// VIDEO PROCESSING
// ========================================

async function processVideo(job) {
  logger.info(`Starting video optimisation: ${job.fileName}`);

  const baseName = path.parse(job.fileName).name;
  const optimizedFileName = `${baseName}_720p.mp4`;

  const tempInputPath = tempPath(job, path.basename(job.fileName));
  const tempOutputPath = tempPath(job, optimizedFileName);

  try {
    logger.info("Downloading original video...");

    await job.bucket.file(job.filePath).download({
      destination: tempInputPath,
    });

    logger.info("Starting FFmpeg video optimisation...");

    await runFFmpegWithProgress(tempInputPath, tempOutputPath);

    await saveOptimizedFile(job, {
      tempOutputPath,
      optimizedFileName,
      contentType: "video/mp4",
      method:
        `ffmpeg: H.264 max ${VIDEO_SETTINGS.maxWidth}x` +
        `${VIDEO_SETTINGS.maxHeight}, max ${VIDEO_SETTINGS.maxFps} fps, ` +
        `CRF ${VIDEO_SETTINGS.crf}, preset ${VIDEO_SETTINGS.preset}, ` +
        `AAC ${VIDEO_SETTINGS.audioBitrate}, faststart`,
    });
  } finally {
    cleanupFile(tempInputPath);
    cleanupFile(tempOutputPath);
  }

  logger.info("Video processing completed.");
}

// ========================================
// PDF PROCESSING (NEW)
// ========================================

// PDFs are not compressed (that would need Ghostscript, which is
// not available in Cloud Functions). The original is copied to
// the optimized folder so the app's Eco Mode can still download
// it ONCE and open it offline afterwards.
async function processPdf(job) {
  logger.info(`Preparing PDF for Eco Mode: ${job.fileName}`);

  const optimizedPath =
    `materials/optimized/${job.materialId}/` +
    `${path.basename(job.fileName)}`;

  await job.bucket.file(job.filePath).copy(job.bucket.file(optimizedPath));

  await updateMaterial(job.materialId, {
    eco_file_path: optimizedPath,
    optimization_status: "completed",
    optimization_method: "copied unchanged (PDF not compressed)",
    original_size_bytes: job.originalSize,
    eco_size_bytes: job.originalSize,
    size_reduction_percent: 0,
    optimized_at: FieldValue.serverTimestamp(),
  });

  logger.info(`PDF copied for Eco Mode: ${optimizedPath}`);
}

// ========================================
// Save optimised file (shared by image + video)
// ========================================

// Uploads the optimised file and records the sizes. If the
// "optimised" file is NOT smaller than the original, the original
// is used instead, so Eco Mode never downloads more data.
async function saveOptimizedFile(job, options) {
  const optimizedSize = fs.statSync(options.tempOutputPath).size;
  const originalSize = job.originalSize;

  let optimizedPath;
  let ecoSize;
  let method = options.method;

  if (originalSize > 0 && optimizedSize >= originalSize) {
    logger.info(
        `Optimised file (${optimizedSize} B) is not smaller than ` +
        `the original (${originalSize} B). Using the original.`,
    );

    optimizedPath =
      `materials/optimized/${job.materialId}/` +
      `${path.basename(job.fileName)}`;

    await job.bucket.file(job.filePath).copy(
        job.bucket.file(optimizedPath),
    );

    ecoSize = originalSize;
    method = `original kept (optimised was not smaller): ${method}`;
  } else {
    optimizedPath =
      `materials/optimized/${job.materialId}/` +
      `${options.optimizedFileName}`;

    await job.bucket.upload(options.tempOutputPath, {
      destination: optimizedPath,
      metadata: {
        contentType: options.contentType,
      },
    });

    ecoSize = optimizedSize;
  }

  const reduction = originalSize > 0 ?
    Math.round((1 - ecoSize / originalSize) * 1000) / 10 :
    0;

  // NEW: sizes are stored for the thesis (Objective 1 and 2)
  await updateMaterial(job.materialId, {
    eco_file_path: optimizedPath,
    optimization_status: "completed",
    optimization_method: method,
    original_size_bytes: originalSize,
    eco_size_bytes: ecoSize,
    size_reduction_percent: reduction,
    optimized_at: FieldValue.serverTimestamp(),
  });

  logger.info(
      `Optimised file saved: ${optimizedPath} ` +
      `(${originalSize} B -> ${ecoSize} B, -${reduction}%)`,
  );
}

// ========================================
// Helpers
// ========================================

function tempPath(job, fileName) {
  return path.join(os.tmpdir(), `${job.materialId}_${fileName}`);
}

// Updates the material document. Does nothing (only logs) if the
// material was deleted while its file was being processed.
async function updateMaterial(materialId, data) {
  try {
    await db.collection("materials").doc(materialId).update(data);
  } catch (error) {
    logger.warn(
        `Could not update material ${materialId}: ${error.message}`,
    );
  }
}

// ========================================
// FFmpeg with progress logging
// ========================================

function runFFmpegWithProgress(
    inputPath,
    outputPath,
) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(
        ffmpegPath,
        [
          "-y",
          "-i",
          inputPath,

          // Video codec
          "-c:v",
          "libx264",

          // Maximum 720p
          "-vf",
          `scale=w=${VIDEO_SETTINGS.maxWidth}:` +
          `h=${VIDEO_SETTINGS.maxHeight}:` +
          "force_original_aspect_ratio=decrease," +
          // H.264 needs even width and height
          "scale=trunc(iw/2)*2:trunc(ih/2)*2",

          // Only lowers the frame rate if it is above the maximum
          "-fpsmax",
          String(VIDEO_SETTINGS.maxFps),

          // Compression quality
          "-crf",
          String(VIDEO_SETTINGS.crf),
          // Encoding speed
          "-preset",
          VIDEO_SETTINGS.preset,

          // Audio codec
          "-c:a",
          "aac",

          // Audio bitrate
          "-b:a",
          VIDEO_SETTINGS.audioBitrate,

          // Better streaming
          "-movflags",
          "+faststart",

          // FFmpeg progress output
          "-progress",
          "pipe:1",

          // Disable normal statistics
          "-nostats",

          // Output
          outputPath,
        ],
    );

    let durationSeconds = null;
    let lastLoggedPercent = 0;

    // ========================================
    // Read video duration
    // ========================================

    ffmpeg.stderr.on(
        "data",
        (data) => {
          const output =
              data.toString();

          const match =
              output.match(
                  /Duration:\s*(\d+):(\d+):([\d.]+)/,
              );

          if (match) {
            const hours =
                parseInt(
                    match[1],
                    10,
                );

            const minutes =
                parseInt(
                    match[2],
                    10,
                );

            const seconds =
                parseFloat(
                    match[3],
                );

            durationSeconds =
                hours * 3600 +
                minutes * 60 +
                seconds;

            logger.info(
                `Video duration: ` +
                `${durationSeconds.toFixed(2)} seconds`,
            );
          }
        },
    );

    // ========================================
    // Read FFmpeg progress
    // ========================================

    let progressBuffer = "";

    ffmpeg.stdout.on(
        "data",
        (data) => {
          progressBuffer +=
              data.toString();

          const lines =
              progressBuffer.split("\n");

          progressBuffer =
              lines.pop() || "";

          for (const line of lines) {
            const trimmed =
                line.trim();

            if (
              trimmed.startsWith(
                  "out_time_ms=",
              )
            ) {
              const value =
                  trimmed.split("=")[1];

              const timeMicroseconds =
                  parseInt(
                      value,
                      10,
                  );

              if (
                !durationSeconds ||
                isNaN(timeMicroseconds)
              ) {
                continue;
              }

              const currentSeconds =
                  timeMicroseconds /
                  1000000;

              let percent =
                  (
                    currentSeconds /
                    durationSeconds
                  ) * 100;

              percent =
                  Math.max(
                      0,
                      Math.min(
                          100,
                          percent,
                      ),
                  );

              const roundedPercent =
                  Math.floor(percent);

              // Log every 5%
              if (
                roundedPercent >=
                    lastLoggedPercent + 5
              ) {
                lastLoggedPercent =
                    roundedPercent -
                    (
                      roundedPercent % 5
                    );

                logger.info(
                    `FFmpeg progress: ` +
                    `${lastLoggedPercent}%`,
                );
              }
            }
          }
        },
    );

    // ========================================
    // FFmpeg finished
    // ========================================

    ffmpeg.on(
        "close",
        (code) => {
          if (code === 0) {
            logger.info(
                "FFmpeg progress: 100%",
            );

            resolve();
          } else {
            reject(
                new Error(
                    `FFmpeg exited with code ${code}`,
                ),
            );
          }
        },
    );

    // ========================================
    // FFmpeg error
    // ========================================

    ffmpeg.on(
        "error",
        (error) => {
          reject(error);
        },
    );
  });
}

// ========================================
// Cleanup temporary file
// ========================================

function cleanupFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (error) {
    logger.warn(
        `Unable to delete temporary file: ${filePath}`,
    );
  }
}
