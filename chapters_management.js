const readline = require("readline-sync");
const { db } = require("./firebase");
const { listLessons } = require("./lessons_management");

// ======================================
// List Chapters
// ======================================

async function listChapters() {

    console.clear();

    const snapshot = await db.collection("chapters").orderBy("order").get();

    const chapters = [];

    console.log("====== Chapter List ======\n");

    let index = 1;

    snapshot.forEach(doc => {

        const chapter = doc.data();

        chapters.push({

            id: doc.id,
            ...chapter

        });

        console.log(`${index}. ${chapter.title}`);
        console.log(`   ${chapter.description}`);
        console.log(`   Order : ${chapter.order}`);
        console.log("");

        index++;

    });

    return chapters;

}

// ======================================
// Add Chapter
// ======================================

async function addChapter() {

    console.clear();

    console.log("====== Add Chapter ======\n");

    const lessons = await listLessons();

    const lessonChoice = readline.questionInt("\nSelect Lesson: ");

    if (lessonChoice < 1 || lessonChoice > lessons.length) {

        console.log("\nInvalid lesson.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedLesson = lessons[lessonChoice - 1];

    const title = readline.question("Chapter Title: ");

    const description = readline.question("Description: ");

    const order = readline.questionInt("Display Order: ");

    await db.collection("chapters").add({

        lesson_id: selectedLesson.id,
        title: title,
        description: description,
        order: order,
        created_at: new Date()

    });

    console.log("\n✓ Chapter added successfully.");

    readline.question("\nPress Enter to continue...");

}

// ======================================
// Edit Chapter
// ======================================

async function editChapter() {

    console.clear();

    const chapters = await listChapters();

    if (chapters.length === 0) {

        console.log("\nNo chapters found.");
        readline.question("\nPress Enter...");
        return;

    }

    const choice = readline.questionInt("\nSelect chapter number to edit: ");

    if (choice < 1 || choice > chapters.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedChapter = chapters[choice - 1];

    console.clear();

    console.log("====== Edit Chapter ======\n");

    console.log(`Current Title : ${selectedChapter.title}`);
    const newTitle = readline.question("New Title (Leave blank to keep): ");

    console.log(`\nCurrent Description : ${selectedChapter.description}`);
    const newDescription = readline.question("New Description (Leave blank to keep): ");

    console.log(`\nCurrent Order : ${selectedChapter.order}`);
    const newOrder = readline.question("New Order (Leave blank to keep): ");

    console.log("\nCurrent Lesson ID :", selectedChapter.lesson_id);

    const lessons = await listLessons();

    console.log("0. Keep Current Lesson");

    const lessonChoice = readline.questionInt("\nSelect New Lesson: ");

    let lessonId = selectedChapter.lesson_id;

    if (lessonChoice !== 0) {

        if (lessonChoice >= 1 && lessonChoice <= lessons.length) {

            lessonId = lessons[lessonChoice - 1].id;

        } else {

            console.log("\nInvalid lesson.");
            readline.question("\nPress Enter...");
            return;

        }

    }

    await db.collection("chapters")
        .doc(selectedChapter.id)
        .update({

            title: newTitle.trim() === "" ? selectedChapter.title : newTitle,

            description: newDescription.trim() === "" ? selectedChapter.description : newDescription,

            order: newOrder.trim() === "" ? selectedChapter.order : parseInt(newOrder),

            lesson_id: lessonId

        });

    console.log("\n✓ Chapter updated successfully.");

    readline.question("\nPress Enter to continue...");

}

// ======================================
// Delete Chapter
// ======================================

async function deleteChapter() {

    console.clear();

    const chapters = await listChapters();

    if (chapters.length === 0) {

        console.log("\nNo chapters found.");
        readline.question("\nPress Enter...");
        return;

    }

    const choice = readline.questionInt("\nSelect chapter number to delete: ");

    if (choice < 1 || choice > chapters.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedChapter = chapters[choice - 1];

    console.clear();

    console.log("====== Delete Chapter ======\n");

    console.log(`Title : ${selectedChapter.title}`);
    console.log(`Description : ${selectedChapter.description}`);

    const confirm = readline.question("\nAre you sure? (Y/N): ");

    if (confirm.toUpperCase() !== "Y") {

        console.log("\nDeletion cancelled.");
        readline.question("\nPress Enter...");
        return;

    }

    await db.collection("chapters")
        .doc(selectedChapter.id)
        .delete();

    console.log("\n✓ Chapter deleted successfully.");

    readline.question("\nPress Enter to continue...");

}

// ======================================
// Menu
// ======================================

async function chapterMenu() {

    while (true) {

        console.clear();

        console.log("====== Chapter Management ======");

        console.log("1. List Chapters");
        console.log("2. Add Chapter");
        console.log("3. Edit Chapter");
        console.log("4. Delete Chapter");
        console.log("5. Back");

        const choice = readline.question("\nSelect: ");

        switch (choice) {

            case "1":
                await listChapters();
                readline.question("\nPress Enter...");
                break;

            case "2":
                await addChapter();
                break;

            case "3":
                await editChapter();
                break;

            case "4":
                await deleteChapter();
                break;

            case "5":
                return;

            default:
                console.log("\nInvalid choice.");
                readline.question("\nPress Enter...");

        }

    }

}

module.exports = {
    chapterMenu,
    listChapters
};