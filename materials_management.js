const readline = require("readline-sync");
const path = require("path");
const fs = require("fs");
const mime = require("mime-types");

const { db, bucket } = require("./firebase");
const { getLessons } = require("./lessons_management");
const {
    askNumber,
    askYesNo,
    pause,
    formatBytes,
    deleteStorageFolder,
    deleteMaterialCompletely,
    getChaptersOfLesson
} = require("./helpers");

// Types the EcoLearn app can open.
// (Audio was removed: the app has no audio player.)
const MATERIAL_TYPES = [
    { label: "PDF", type: "pdf", mimePrefix: "application/pdf" },
    { label: "Video", type: "video", mimePrefix: "video/" },
    { label: "Image", type: "image", mimePrefix: "image/" }
];

// ======================================
// Helpers
// ======================================

async function getMaterialsOfChapter(chapterId) {
    const snapshot = await db.collection("materials")
        .where("chapter_id", "==", chapterId)
        .get();

    return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
    }));
}

function statusText(material) {
    const status = material.optimization_status || "unknown";

    if (status === "completed" && material.eco_size_bytes !== undefined) {
        return `completed, ${formatBytes(material.original_size_bytes)} -> ` +
            `${formatBytes(material.eco_size_bytes)} ` +
            `(-${material.size_reduction_percent}%)`;
    }

    if (status === "failed" && material.optimization_error) {
        return `failed: ${material.optimization_error}`;
    }

    return status;
}

// Lets the admin pick a lesson, then a chapter
async function selectChapter() {
    const lessons = await getLessons();

    if (lessons.length === 0) {
        console.log("\nNo lessons found. Add a lesson first.");
        pause();
        return null;
    }

    console.log("\n====== Lessons ======\n");
    lessons.forEach((lesson, i) => {
        console.log(`${i + 1}. ${lesson.title} (${lesson.course_code})`);
    });

    const lessonChoice = askNumber("\nSelect Lesson: ", lessons.length);
    if (lessonChoice === null) return null;

    const lesson = lessons[lessonChoice - 1];
    const chapters = await getChaptersOfLesson(lesson.id);

    if (chapters.length === 0) {
        console.log("\nNo chapters found for this lesson.");
        pause();
        return null;
    }

    console.log("\n====== Chapters ======\n");
    chapters.forEach((chapter, i) => {
        console.log(`${i + 1}. ${chapter.title}`);
    });

    const chapterChoice = askNumber("\nSelect Chapter: ", chapters.length);
    if (chapterChoice === null) return null;

    return { lesson, chapter: chapters[chapterChoice - 1] };
}

// Lets the admin pick lesson -> chapter -> material
async function selectMaterial() {
    const selection = await selectChapter();
    if (!selection) return null;

    const materials = await getMaterialsOfChapter(selection.chapter.id);

    if (materials.length === 0) {
        console.log("\nNo materials in this chapter.");
        pause();
        return null;
    }

    console.log("\n====== Materials ======\n");
    materials.forEach((material, i) => {
        console.log(`${i + 1}. ${material.title} (${material.type}) - ${statusText(material)}`);
    });

    const choice = askNumber("\nSelect Material: ", materials.length);
    if (choice === null) return null;

    return materials[choice - 1];
}

// Asks for a local file and checks it matches the material type
function askFile(materialType) {
    const filePath = readline.question("\nEnter file path: ").trim().replace(/^"|"$/g, "");

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        console.log("\nFile not found.");
        return null;
    }

    const contentType = mime.lookup(filePath) || "";

    if (!contentType.startsWith(materialType.mimePrefix)) {
        console.log(
            `\nThis file (${contentType || "unknown type"}) is not a ${materialType.label}.`
        );
        return null;
    }

    return { filePath, contentType };
}

// Uploads the original file. The Cloud Function then creates
// the optimised (Eco Mode) version automatically.
async function uploadOriginal(materialId, file, prefix = "") {
    const fileName = prefix + path.basename(file.filePath);
    const destination = `materials/original/${materialId}/${fileName}`;

    console.log("\nUploading original file...");

    await bucket.upload(file.filePath, {
        destination: destination,
        metadata: { contentType: file.contentType }
    });

    const [url] = await bucket.file(destination).getSignedUrl({
        action: "read",
        expires: "03-01-2500"
    });

    console.log("✓ Original file uploaded.");

    return { destination, fileName, url };
}

// NEW: waits until the Cloud Function has finished
async function waitForOptimisation(materialId, timeoutMinutes = 10) {
    const ref = db.collection("materials").doc(materialId);
    const end = Date.now() + timeoutMinutes * 60 * 1000;
    let lastStatus = "";

    console.log("\nWaiting for the Cloud Function (videos can take a few minutes)...");

    while (Date.now() < end) {
        const doc = await ref.get();

        if (!doc.exists) {
            console.log("Material no longer exists.");
            return;
        }

        const material = doc.data();
        const status = material.optimization_status || "processing";

        if (status !== lastStatus) {
            console.log(`  status: ${status}`);
            lastStatus = status;
        }

        if (status !== "processing") {
            console.log(`\nResult: ${statusText(material)}`);
            if (material.optimization_method) {
                console.log(`Method: ${material.optimization_method}`);
            }
            return;
        }

        await new Promise(resolve => setTimeout(resolve, 5000));
    }

    console.log(
        "\nStill processing. Check later with 'Optimisation Report'."
    );
}

// ======================================
// List Materials (FIXED: used to crash)
// ======================================

async function listMaterials() {
    console.clear();
    console.log("====== Material List ======\n");

    const lessons = await getLessons();

    if (lessons.length === 0) {
        console.log("No lessons found.");
        return;
    }

    for (let i = 0; i < lessons.length; i++) {
        const lesson = lessons[i];
        const chapters = await getChaptersOfLesson(lesson.id);

        console.log(`${i + 1}. ${lesson.title} (${lesson.course_code})`);
        console.log(`   Chapters : ${chapters.length}\n`);

        for (const chapter of chapters) {
            const materials = await getMaterialsOfChapter(chapter.id);

            console.log(`   ${chapter.title} (${materials.length} Materials)`);

            materials.forEach((material, no) => {
                console.log(`      ${no + 1}. ${material.title} (${material.type})`);
                console.log(`         Eco: ${statusText(material)}`);
            });

            console.log("");
        }

        console.log("----------------------------------------\n");
    }
}

// ======================================
// Add Material
// ======================================

async function addMaterial() {
    console.clear();
    console.log("====== Add Material ======");

    const selection = await selectChapter();
    if (!selection) return;

    const title = readline.question("\nMaterial Title: ").trim();

    if (title === "") {
        console.log("\nTitle cannot be empty.");
        pause();
        return;
    }

    const description = readline.question("Description: ");

    console.log("\nMaterial Type");
    MATERIAL_TYPES.forEach((t, i) => console.log(`${i + 1}. ${t.label}`));

    const typeChoice = askNumber("\nSelect: ", MATERIAL_TYPES.length);
    if (typeChoice === null) return;

    const materialType = MATERIAL_TYPES[typeChoice - 1];

    const file = askFile(materialType);
    if (!file) {
        pause();
        return;
    }

    const materialRef = db.collection("materials").doc();
    const materialId = materialRef.id;
    const fileName = path.basename(file.filePath);

    // Create the Firestore document FIRST, so the Cloud Function
    // can update it when the upload finishes.
    await materialRef.set({
        title: title,
        description: description,
        chapter_id: selection.chapter.id,
        type: materialType.type,
        file_name: fileName,
        file_url: "",
        original_file_path: `materials/original/${materialId}/${fileName}`,
        eco_file_path: "",
        optimization_status: "processing",
        created_at: new Date()
    });

    console.log("\n✓ Material record created.");

    try {
        const upload = await uploadOriginal(materialId, file);

        await materialRef.update({
            file_url: upload.url,
            original_file_path: upload.destination
        });
    } catch (error) {
        console.log(`\nUpload failed: ${error.message}`);
        console.log("Removing the incomplete material...");
        await deleteMaterialCompletely(materialId);
        pause();
        return;
    }

    console.log(`\n✓ Material uploaded. ID: ${materialId}`);

    if (askYesNo("\nWait for the Eco version to be created?")) {
        await waitForOptimisation(materialId);
    } else {
        console.log("\nThe Cloud Function will create the Eco version in the background.");
    }

    pause();
}

// ======================================
// Edit Material (NEW)
// ======================================

async function editMaterial() {
    console.clear();
    console.log("====== Edit Material ======");

    const material = await selectMaterial();
    if (!material) return;

    console.log(`\nCurrent Title       : ${material.title}`);
    const newTitle = readline.question("New Title (Leave blank to keep): ");

    console.log(`\nCurrent Description : ${material.description}`);
    const newDescription = readline.question("New Description (Leave blank to keep): ");

    const update = {
        title: newTitle.trim() === "" ? material.title : newTitle,
        description: newDescription.trim() === "" ? material.description : newDescription
    };

    let replaced = false;

    if (askYesNo("\nReplace the file?")) {
        const materialType =
            MATERIAL_TYPES.find(t => t.type === material.type) || MATERIAL_TYPES[0];

        const file = askFile(materialType);

        if (!file) {
            pause();
            return;
        }

        // Remove old original + Eco files
        await deleteStorageFolder(`materials/original/${material.id}/`);
        await deleteStorageFolder(`materials/optimized/${material.id}/`);

        // Reset Eco fields BEFORE the upload (the Cloud Function
        // fills them again when it finishes)
        await db.collection("materials").doc(material.id).update({
            eco_file_path: "",
            optimization_status: "processing",
            optimization_error: "",
            original_size_bytes: null,
            eco_size_bytes: null,
            size_reduction_percent: null
        });

        // A time prefix gives the new Eco file a NEW path, so the
        // app knows its offline copy is out of date and downloads
        // the new one.
        const upload = await uploadOriginal(material.id, file, `${Date.now()}_`);

        update.file_name = path.basename(file.filePath);
        update.file_url = upload.url;
        update.original_file_path = upload.destination;
        replaced = true;
    }

    await db.collection("materials").doc(material.id).update(update);

    console.log("\n✓ Material updated.");

    if (replaced && askYesNo("\nWait for the new Eco version?")) {
        await waitForOptimisation(material.id);
    }

    pause();
}

// ======================================
// Delete Material (NEW)
// ======================================

async function deleteMaterial() {
    console.clear();
    console.log("====== Delete Material ======");

    const material = await selectMaterial();
    if (!material) return;

    console.log(`\nYou are about to delete: ${material.title} (${material.type})`);
    console.log("Its original and Eco files in Storage are deleted too.");

    if (!askYesNo("Are you sure?")) {
        console.log("\nDeletion cancelled.");
        pause();
        return;
    }

    await deleteMaterialCompletely(material.id);

    console.log("\n✓ Material deleted.");
    pause();
}

// ======================================
// Optimisation Report (NEW, for the thesis)
// Sizes are read from Storage, so it also works for materials
// uploaded before the Cloud Function stored sizes.
// ======================================

async function fileSize(filePath) {
    if (!filePath) return null;

    try {
        const [metadata] = await bucket.file(filePath).getMetadata();
        return Number(metadata.size);
    } catch (error) {
        return null;
    }
}

async function optimisationReport() {
    console.clear();
    console.log("====== Optimisation Report ======\n");

    const snapshot = await db.collection("materials").get();

    if (snapshot.empty) {
        console.log("No materials found.");
        pause();
        return;
    }

    const rows = [];

    for (const doc of snapshot.docs) {
        const m = doc.data();
        const originalSize = await fileSize(m.original_file_path);
        const ecoSize = await fileSize(m.eco_file_path);

        const reduction = originalSize && ecoSize !== null
            ? Math.round((1 - ecoSize / originalSize) * 1000) / 10
            : null;

        rows.push({
            id: doc.id,
            title: m.title || "",
            type: m.type || "",
            status: m.optimization_status || "unknown",
            originalSize,
            ecoSize,
            reduction,
            method: m.optimization_method || ""
        });
    }

    rows.sort((a, b) => a.type.localeCompare(b.type) || a.title.localeCompare(b.title));

    for (const r of rows) {
        console.log(`${r.title} (${r.type})`);
        console.log(
            `   ${r.status} | original ${formatBytes(r.originalSize)} | ` +
            `eco ${formatBytes(r.ecoSize)} | ` +
            `${r.reduction === null ? "-" : `-${r.reduction}%`}`
        );
    }

    const pending = rows.filter(r => r.status !== "completed").length;
    if (pending > 0) {
        console.log(`\n${pending} material(s) are not optimised. Use 'Re-run Optimisation'.`);
    }

    if (askYesNo("\nSave this report as CSV?")) {
        const dir = path.join(__dirname, "reports");
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);

        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
        const csvPath = path.join(dir, `material_sizes_${stamp}.csv`);

        const quote = value => `"${String(value === null ? "" : value).replace(/"/g, "\"\"")}"`;

        const lines = [
            "material_id,title,type,status,original_bytes,eco_bytes,reduction_percent,method",
            ...rows.map(r => [
                r.id, r.title, r.type, r.status,
                r.originalSize, r.ecoSize, r.reduction, r.method
            ].map(quote).join(","))
        ];

        fs.writeFileSync(csvPath, lines.join("\n") + "\n");
        console.log(`\n✓ Saved: ${csvPath}`);
    }

    pause();
}

// ======================================
// Re-run Optimisation (NEW)
// For materials that failed, are stuck in "processing", or
// were uploaded before PDF support was added.
// ======================================

async function findOriginalPath(material) {
    if (material.original_file_path) {
        const [exists] = await bucket.file(material.original_file_path).exists();
        if (exists) return material.original_file_path;
    }

    const [files] = await bucket.getFiles({
        prefix: `materials/original/${material.id}/`
    });

    return files.length > 0 ? files[0].name : null;
}

async function rerunOptimisation(material) {
    const originalPath = await findOriginalPath(material);

    if (!originalPath) {
        console.log(`  ! ${material.title}: original file not found. Skipped.`);
        return false;
    }

    // Copying the original to a new name triggers the Cloud
    // Function again. The new name also gives a new Eco path.
    const baseName = path.basename(originalPath).replace(/^\d{13}_/, "");
    let newPath = `materials/original/${material.id}/${Date.now()}_${baseName}`;

    // Never copy a file onto itself (it would be deleted below)
    if (newPath === originalPath) {
        newPath = `materials/original/${material.id}/${Date.now() + 1}_${baseName}`;
    }

    await deleteStorageFolder(`materials/optimized/${material.id}/`);

    await db.collection("materials").doc(material.id).update({
        eco_file_path: "",
        optimization_status: "processing",
        optimization_error: ""
    });

    await bucket.file(originalPath).copy(bucket.file(newPath));
    await bucket.file(originalPath).delete();

    const [url] = await bucket.file(newPath).getSignedUrl({
        action: "read",
        expires: "03-01-2500"
    });

    await db.collection("materials").doc(material.id).update({
        original_file_path: newPath,
        file_url: url
    });

    console.log(`  ✓ ${material.title}: optimisation started.`);
    return true;
}

async function rerunOptimisationMenu() {
    console.clear();
    console.log("====== Re-run Optimisation ======\n");
    console.log("1. All materials that are NOT completed");
    console.log("2. One material");
    console.log("3. Back");

    const choice = readline.question("\nSelect: ");

    if (choice === "1") {
        const snapshot = await db.collection("materials").get();
        const pending = snapshot.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .filter(m => m.optimization_status !== "completed" || !m.eco_file_path);

        if (pending.length === 0) {
            console.log("\nAll materials are already optimised.");
            pause();
            return;
        }

        console.log(`\n${pending.length} material(s) will be processed again:`);
        pending.forEach(m => console.log(`  - ${m.title} (${m.type}): ${m.optimization_status}`));

        if (!askYesNo("\nContinue?")) return;

        for (const material of pending) {
            await rerunOptimisation(material);
        }

        console.log("\nCheck the results later with 'Optimisation Report'.");
        pause();
    } else if (choice === "2") {
        const material = await selectMaterial();
        if (!material) return;

        if (await rerunOptimisation(material) && askYesNo("\nWait for the result?")) {
            await waitForOptimisation(material.id);
        }

        pause();
    }
}

// ======================================
// Menu
// ======================================

async function materialMenu() {
    while (true) {
        console.clear();

        console.log("====== Material Management ======");
        console.log("1. List Materials");
        console.log("2. Add Material");
        console.log("3. Edit Material");
        console.log("4. Delete Material");
        console.log("5. Optimisation Report (sizes, CSV)");
        console.log("6. Re-run Optimisation");
        console.log("7. Back");

        const choice = readline.question("\nSelect: ");

        try {
            switch (choice) {
                case "1":
                    await listMaterials();
                    pause();
                    break;

                case "2":
                    await addMaterial();
                    break;

                case "3":
                    await editMaterial();
                    break;

                case "4":
                    await deleteMaterial();
                    break;

                case "5":
                    await optimisationReport();
                    break;

                case "6":
                    await rerunOptimisationMenu();
                    break;

                case "7":
                    return;

                default:
                    console.log("\nInvalid choice.");
                    pause();
            }
        } catch (error) {
            // An error no longer closes the whole CLI
            console.log(`\nError: ${error.message}`);
            pause();
        }
    }
}

module.exports = materialMenu;
