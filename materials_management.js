const readline = require("readline-sync");
const { db, bucket } = require("./firebase");
const { listLessons } = require("./lessons_management");
const { getLessons } = require("./lessons_management");
const { listChapters } = require("./chapters_management");
const path = require("path");
const fs = require("fs");

async function listMaterials() {

    console.clear();

    console.log("====== Material List ======\n");

    const lessons = await getLessons();

    for (let i = 0; i < lessons.length; i++) {

        const lesson = lessons[i];

        const chapterSnapshot = await db.collection("chapters")
            .where("lesson_id", "==", lesson.id)
            .get();

        const chapters = [];

        let index = 1;

        chapterSnapshot.forEach(doc => {

            chapters.push({
                id: doc.id,
                ...doc.data()
            });

        });

        chapters.push(chapter);
        console.log(`${index}. ${chapter.title}`);
        index++;

        let totalMaterials = 0;

        console.log(`${i + 1}. ${lesson.title}`);

        for (const chapter of chapters) {

            const materialSnapshot = await db.collection("materials")
                .where("chapter_id", "==", chapter.id)
                .get();

            totalMaterials += materialSnapshot.size;
        }

        console.log(`   Chapters : ${chapters.length}`);
        console.log(`   Materials: ${totalMaterials}\n`);

        for (const chapter of chapters) {

            const materialSnapshot = await db.collection("materials")
                .where("chapter_id", "==", chapter.id)
                .get();

            console.log(`   ${chapter.title} (${materialSnapshot.size} Materials)`);

            let no = 1;

            materialSnapshot.forEach(doc => {

                const material = doc.data();

                console.log(`      ${no}. ${material.title} (${material.type})`);

                no++;

            });

            console.log("");

        }

        console.log("----------------------------------------\n");

    }

}

async function addMaterial() {

    console.clear();

    console.log("====== Add Material ======\n");

    const lessons = await listLessons();

    const lessonChoice = readline.questionInt("\nSelect Lesson: ");

    if (lessonChoice < 1 || lessonChoice > lessons.length) {

        console.log("\nInvalid lesson.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedLesson = lessons[lessonChoice - 1];

    // Get chapters for the selected lesson
    const snapshot = await db.collection("chapters")
        .where("lesson_id", "==", selectedLesson.id)
        .get();

    const chapters = [];

    console.log("\n====== Available Chapters ======\n");

    let index = 1;

    snapshot.forEach(doc => {

        const chapter = doc.data();

        chapters.push({
            id: doc.id,
            ...chapter
        });

        console.log(`${index}. ${chapter.title}`);

        index++;

    });

    if (chapters.length === 0) {

        console.log("\nNo chapters found for this lesson.");
        readline.question("\nPress Enter...");
        return;

    }

    const chapterChoice = readline.questionInt("\nSelect Chapter: ");

    if (chapterChoice < 1 || chapterChoice > chapters.length) {

        console.log("\nInvalid chapter.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedChapter = chapters[chapterChoice - 1];
    const title = readline.question("Material Title: ");

    const description = readline.question("Description: ");

    console.log("\nMaterial Type");

    console.log("1. PDF");
    console.log("2. Video");
    console.log("3. Image");
    console.log("4. Audio");

    const typeChoice = readline.questionInt("\nSelect: ");

    let type = "";

    switch (typeChoice) {

        case 1:
            type = "pdf";
            break;

        case 2:
            type = "video";
            break;

        case 3:
            type = "image";
            break;

        case 4:
            type = "audio";
            break;

        default:
            console.log("\nInvalid type.");
            readline.question("\nPress Enter...");
            return;
    }

    // Ask for file path
    const filePath = readline.question("\nEnter file path: ");

    // Check file exists
    if (!fs.existsSync(filePath)) {

        console.log("\nFile not found.");
        readline.question("\nPress Enter...");
        return;

    }

    // ===========================
    // File name
    // ===========================

    const fileName = path.basename(filePath);

    // ===========================
    // Create Firestore document ID
    // ===========================

    const materialRef =
        db.collection("materials").doc();

    const materialId = materialRef.id;

    // ===========================
    // Storage path
    // ===========================

    const destination =
        `materials/original/${materialId}/${fileName}`;

    // ===========================
    // Create Firestore document FIRST
    // ===========================

    await materialRef.set({

        title: title,
        description: description,
        chapter_id: selectedChapter.id,
        type: type,
        file_name: fileName,
        file_url: "",
        original_file_path: destination,
        eco_file_path: "",
        optimization_status: "processing",
        created_at: new Date()

    });

    console.log("\n✓ Material record created.");

    // ===========================
    // Upload original file
    // ===========================

    console.log("\nUploading original file...");

    await bucket.upload(filePath, {
        destination: destination
    });

    console.log("✓ Original file uploaded.");

    // ===========================
    // Generate original URL
    // ===========================

    const file = bucket.file(destination);

    const [url] = await file.getSignedUrl({
        action: "read",
        expires: "03-01-2500"
    });

    // ===========================
    // Update ONLY original URL
    // ===========================

    await materialRef.update({

        file_url: url

    });

    console.log("\n✓ Original file URL saved.");
    console.log(`Material ID: ${materialId}`);

    console.log(
        "\n✓ Material uploaded successfully."
    );

    console.log(
        "\nCloud Function will now generate the optimized version."
    );

    readline.question("\nPress Enter to continue...");
}

async function materialMenu() {

    while (true) {

        console.clear();

        console.log("====== Material Management ======");

        console.log("1. List Materials");
        console.log("2. Add Material");
        console.log("3. Edit Material");
        console.log("4. Delete Material");
        console.log("5. Back");

        const choice = readline.question("\nSelect: ");

        switch (choice) {

            case "1":
                await listMaterials();
                readline.question("\nPress Enter...");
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
                return;

            default:
                console.log("\nInvalid choice.");
                readline.question("\nPress Enter...");
        }
    }
}

module.exports = materialMenu;