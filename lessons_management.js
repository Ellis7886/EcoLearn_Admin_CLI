const readline = require("readline-sync");
const { db } = require("./firebase");
const {
    deleteLessonCompletely,
    countLessonContent
} = require("./helpers");

async function listLessons() {

    const snapshot = await db.collection("lessons").get();

    const lessons = [];

    console.log("\n====== Lessons ======\n");

    let index = 1;

    snapshot.forEach(doc => {

        const lesson = doc.data();

        lessons.push({
            id: doc.id,
            ...lesson
        });

        console.log(`${index}. ${lesson.title}`);
        console.log(`   ${lesson.course_code}\n`);

        index++;
    });

    return lessons;
}

async function getLessons() {

    const snapshot = await db.collection("lessons").get();

    const lessons = [];

    snapshot.forEach(doc => {

        lessons.push({
            id: doc.id,
            ...doc.data()
        });

    });

    return lessons;

}

async function addLesson() {

    console.clear();

    console.log("====== Add Lesson ======\n");

    const title = readline.question("Lesson Title: ").trim();

    if (title === "") {
        console.log("\nTitle cannot be empty.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const description = readline.question("Description: ");

    const courseCode = readline.question("Course Code: ");

    await db.collection("lessons").add({

        title: title,
        description: description,
        course_code: courseCode,
        progress: 0,
        created_at: new Date()

    });

    console.log("\n✓ Lesson added successfully.");

    readline.question("\nPress Enter to continue...");
}

async function editLesson() {

    console.clear();

    const lessons = await listLessons();

    if (lessons.length === 0) {
        console.log("\nNo lessons found.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const choice = readline.questionInt("\nSelect lesson number to edit: ");

    if (choice < 1 || choice > lessons.length) {
        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const selectedLesson = lessons[choice - 1];

    console.log("\n====== Edit Lesson ======\n");

    console.log(`Current Title       : ${selectedLesson.title}`);
    const newTitle = readline.question("New Title (Leave blank to keep): ");

    console.log(`\nCurrent Description : ${selectedLesson.description}`);
    const newDescription = readline.question("New Description (Leave blank to keep): ");

    console.log(`\nCurrent Course Code : ${selectedLesson.course_code}`);
    const newCourseCode = readline.question("New Course Code (Leave blank to keep): ");

    await db.collection("lessons")
        .doc(selectedLesson.id)
        .update({
            title: newTitle.trim() === "" ? selectedLesson.title : newTitle,
            description: newDescription.trim() === "" ? selectedLesson.description : newDescription,
            course_code: newCourseCode.trim() === "" ? selectedLesson.course_code : newCourseCode
        });

    console.log("\n✓ Lesson updated successfully.");

    readline.question("\nPress Enter to continue...");
}

async function deleteLesson() {

    console.clear();

    const lessons = await listLessons();

    if (lessons.length === 0) {
        console.log("\nNo lessons found.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const choice = readline.questionInt("\nSelect lesson number to delete: ");

    if (choice < 1 || choice > lessons.length) {
        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const selectedLesson = lessons[choice - 1];

    const content = await countLessonContent(selectedLesson.id);

    console.log(`\nYou are about to delete: ${selectedLesson.title}`);
    console.log(
        `This also deletes ${content.chapters} chapter(s), ` +
        `${content.materials} material(s) with their files, ` +
        `and ${content.quizzes} quiz(zes).`
    );

    const confirm = readline.question("Are you sure? (Y/N): ");

    if (confirm.toUpperCase() !== "Y") {
        console.log("\nDeletion cancelled.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    // NEW: deletes everything that belongs to the lesson
    const result = await deleteLessonCompletely(selectedLesson.id);

    console.log(
        `\n✓ Lesson deleted with ${result.chapters} chapter(s), ` +
        `${result.materials} material(s) and ${result.quizzes} quiz(zes).`
    );

    readline.question("\nPress Enter to continue...");
}

async function lessonMenu() {

    while (true) {

        console.clear();

        console.log("====== Lesson Management ======");

        console.log("1. List Lessons");
        console.log("2. Add Lesson");
        console.log("3. Edit Lesson");
        console.log("4. Delete Lesson");
        console.log("5. Back");

        const choice = readline.question("\nSelect: ");

        switch (choice) {

            case "1":
                await listLessons();
                readline.question("\nPress Enter to continue...");
                break;

            case "2":
                await addLesson();
                break;

            case "3":
                await editLesson();
                break;

            case "4":
                await deleteLesson();
                break;

            case "5":
                return;

            default:
                console.log("\nInvalid choice!");
                readline.question("\nPress Enter to continue...");
        }
    }
}

module.exports = {
    lessonMenu,
    listLessons,
    getLessons
};