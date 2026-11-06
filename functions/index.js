const {setGlobalOptions} = require("firebase-functions");
const {onObjectFinalized} = require("firebase-functions/storage");

const {initializeApp} = require("firebase-admin/app");
const {getStorage} = require("firebase-admin/storage");
const {getFirestore} = require("firebase-admin/firestore");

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
});

initializeApp();

const storage = getStorage();
const db = getFirestore();

// ========================================
// Main Storage Trigger
// ========================================

exports.optimizeMaterial = onObjectFinalized(
    {
      cpu: 2,
      memory: "2GiB",
      timeoutSeconds: 540,
    },

    async (event) => {
      const object = event.data;

      const filePath = object.name;
      const contentType = object.contentType;

      logger.info(
          `New file uploaded: ${filePath}`,
      );

      // ========================================
      // Only process materials/original/
      // ========================================

      if (
        !filePath ||
            !filePath.startsWith("materials/original/")
      ) {
        logger.info(
            "File is not an original material. Skipping.",
        );

        return;
      }

      // ========================================
      // Check file type
      // ========================================

      if (!contentType) {
        logger.info(
            "File has no content type. Skipping.",
        );

        return;
      }


      // ========================================
      // Extract Material ID
      // ========================================

      const parts = filePath.split("/");

      /*
        Expected:

        materials/original/MATERIAL_ID/file.jpg

        parts[0] = materials
        parts[1] = original
        parts[2] = MATERIAL_ID
        parts[3] = file.jpg
        */

      if (parts.length < 4) {
        logger.error(
            `Invalid material path: ${filePath}`,
        );

        return;
      }

      const materialId = parts[2];
      const fileName = parts[3];

      logger.info(
          `Material ID: ${materialId}`,
      );


      // ========================================
      // IMAGE
      // ========================================

      if (contentType.startsWith("image/")) {
        await processImage(
            storage.bucket(),
            db,
            filePath,
            materialId,
            fileName,
        );

        return;
      }

      // ========================================
      // VIDEO
      // ========================================

      if (contentType.startsWith("video/")) {
        await processVideo(
            storage.bucket(),
            db,
            filePath,
            materialId,
            fileName,
        );

        return;
      }

      // ========================================
      // Unsupported file
      // ========================================

      logger.info(
          `Unsupported file type: ${contentType}`,
      );
    },
);

// ========================================
// IMAGE PROCESSING
// ========================================

async function processImage(
    bucket,
    db,
    filePath,
    materialId,
    fileName,
) {
  logger.info(
      `Starting image optimization: ${fileName}`,
  );

  // ----------------------------------------
  // Temporary input file
  // ----------------------------------------

  const tempInputPath =
        path.join(
            os.tmpdir(),
            fileName,
        );

  // ----------------------------------------
  // Optimized filename
  // ----------------------------------------

  const optimizedFileName =
        path.parse(fileName).name +
        "_720p.jpg";


  const tempOutputPath =
        path.join(
            os.tmpdir(),
            optimizedFileName,
        );


  // ----------------------------------------
  // Download original image
  // ----------------------------------------

  await bucket
      .file(filePath)
      .download({
        destination: tempInputPath,
      });

  logger.info(
      "Original image downloaded.",
  );


  // ----------------------------------------
  // Resize image
  // ----------------------------------------

  await sharp(tempInputPath)
      .resize({
        width: 1280,
        height: 720,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({
        quality: 80,
      })
      .toFile(tempOutputPath);

  logger.info(
      "Image optimization completed.",
  );


  // ----------------------------------------
  // Upload optimized image
  // ----------------------------------------

  const optimizedPath =
        `materials/optimized/${materialId}/${optimizedFileName}`;


  await bucket.upload(
      tempOutputPath,
      {
        destination: optimizedPath,

        metadata: {
          contentType: "image/jpeg",
        },
      },
  );


  logger.info(
      `Optimized image uploaded: ${optimizedPath}`,
  );


  // ----------------------------------------
  // Update Firestore
  // ----------------------------------------

  await db
      .collection("materials")
      .doc(materialId)
      .update({

        eco_file_path: optimizedPath,

        optimization_status: "completed",

      });


  logger.info(
      "Firestore material updated.",
  );


  // ----------------------------------------
  // Delete temporary files
  // ----------------------------------------

  cleanupFile(tempInputPath);
  cleanupFile(tempOutputPath);


  logger.info(
      "Image processing completed.",
  );
}


// ========================================
// VIDEO PROCESSING
// ========================================

async function processVideo(
    bucket,
    db,
    filePath,
    materialId,
    fileName,
) {
  logger.info(
      `Starting video optimization: ${fileName}`,
  );

  // ========================================
  // Temporary input
  // ========================================

  const tempInputPath =
      path.join(
          os.tmpdir(),
          fileName,
      );

  // ========================================
  // Optimized filename
  // ========================================

  const optimizedFileName =
      path.parse(fileName).name +
      "_720p.mp4";

  const tempOutputPath =
      path.join(
          os.tmpdir(),
          optimizedFileName,
      );

  // ========================================
  // Download original video
  // ========================================

  logger.info(
      "Downloading original video...",
  );

  await bucket
      .file(filePath)
      .download({
        destination: tempInputPath,
      });

  logger.info(
      "Original video downloaded.",
  );

  // ========================================
  // FFmpeg processing
  // ========================================

  logger.info(
      "Starting FFmpeg video optimization...",
  );

  await runFFmpegWithProgress(
      tempInputPath,
      tempOutputPath,
  );

  logger.info(
      "Video optimization completed.",
  );

  // ========================================
  // Upload optimized video
  // ========================================

  const optimizedPath =
      `materials/optimized/${materialId}/` +
      `${optimizedFileName}`;

  await bucket.upload(
      tempOutputPath,
      {
        destination: optimizedPath,

        metadata: {
          contentType: "video/mp4",
        },
      },
  );

  logger.info(
      `Optimized video uploaded: ${optimizedPath}`,
  );

  // ========================================
  // Update Firestore
  // ========================================

  await db
      .collection("materials")
      .doc(materialId)
      .update({
        eco_file_path: optimizedPath,
        optimization_status: "completed",
      });

  logger.info(
      "Firestore material updated.",
  );

  // ========================================
  // Delete temporary files
  // ========================================

  cleanupFile(tempInputPath);
  cleanupFile(tempOutputPath);

  logger.info(
      "Video processing completed.",
  );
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
          "-i",
          inputPath,

          // Video codec
          "-c:v",
          "libx264",

          // Maximum 720p
          "-vf",
          "scale=w=1280:h=720:" +
          "force_original_aspect_ratio=decrease",

          // 30 FPS
          "-r",
          "30",

          // Compression quality
          "-crf",
          "28",

          // Audio codec
          "-c:a",
          "aac",

          // Audio bitrate
          "-b:a",
          "128k",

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
