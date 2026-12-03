const readline = require("readline-sync");
const { db, bucket } = require("./firebase");

// ======================================
// Small input helpers
// ======================================

// Asks for a number between min and max.
// Returns null when the input is out of range.
function askNumber(prompt, max, min = 1) {
    const value = readline.questionInt(prompt);

    if (value < min || value > max) {
        console.log("\nInvalid selection.");
        readline.question("\nPress Enter...");
        return null;
    }

    return value;
}

function askYesNo(prompt) {
    const answer = readline.question(`${prompt} (Y/N): `);
    return answer.trim().toUpperCase() === "Y";
}

function pause() {
    readline.question("\nPress Enter to continue...");
}

function formatBytes(bytes) {
    if (bytes === undefined || bytes === null || isNaN(bytes)) return "-";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ======================================
// Cascade deletes (NEW)
// Deleting a lesson or chapter used to leave its chapters,
// materials, quizzes and Storage files behind.
// ======================================

async function deleteStorageFolder(prefix) {
    try {
        await bucket.deleteFiles({ prefix: prefix, force: true });
    } catch (error) {
        console.log(`  ! Could not delete files in ${prefix}: ${error.message}`);
    }
}

async function deleteMaterialCompletely(materialId) {
    await deleteStorageFolder(`materials/original/${materialId}/`);
    await deleteStorageFolder(`materials/optimized/${materialId}/`);
    await db.collection("materials").doc(materialId).delete();
}

async function deleteChapterCompletely(chapterId) {
    const materials = await db.collection("materials")
        .where("chapter_id", "==", chapterId)
        .get();

    for (const doc of materials.docs) {
        await deleteMaterialCompletely(doc.id);
    }

    await db.collection("chapters").doc(chapterId).delete();

    return materials.size;
}

async function deleteLessonCompletely(lessonId) {
    const chapters = await db.collection("chapters")
        .where("lesson_id", "==", lessonId)
        .get();

    let materialCount = 0;

    for (const doc of chapters.docs) {
        materialCount += await deleteChapterCompletely(doc.id);
    }

    const quizzes = await db.collection("quizzes")
        .where("lesson_id", "==", lessonId)
        .get();

    for (const doc of quizzes.docs) {
        await doc.ref.delete();
    }

    await db.collection("lessons").doc(lessonId).delete();

    return {
        chapters: chapters.size,
        materials: materialCount,
        quizzes: quizzes.size
    };
}

// Counts what a lesson contains (shown before deleting it)
async function countLessonContent(lessonId) {
    const chapters = await db.collection("chapters")
        .where("lesson_id", "==", lessonId)
        .get();

    let materials = 0;

    for (const doc of chapters.docs) {
        const snapshot = await db.collection("materials")
            .where("chapter_id", "==", doc.id)
            .count()
            .get();
        materials += snapshot.data().count;
    }

    const quizzes = await db.collection("quizzes")
        .where("lesson_id", "==", lessonId)
        .count()
        .get();

    return {
        chapters: chapters.size,
        materials: materials,
        quizzes: quizzes.data().count
    };
}

// Chapters of one lesson, sorted by their display order
async function getChaptersOfLesson(lessonId) {
    const snapshot = await db.collection("chapters")
        .where("lesson_id", "==", lessonId)
        .get();

    const chapters = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
    }));

    chapters.sort((a, b) => (a.order || 0) - (b.order || 0));

    return chapters;
}

module.exports = {
    askNumber,
    askYesNo,
    pause,
    formatBytes,
    deleteStorageFolder,
    deleteMaterialCompletely,
    deleteChapterCompletely,
    deleteLessonCompletely,
    countLessonContent,
    getChaptersOfLesson
};
