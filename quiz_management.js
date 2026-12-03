const readline = require("readline-sync");
const { db } = require("./firebase");
const { listLessons } = require("./lessons_management");

async function listQuizzes() {

    const snapshot = await db.collection("quizzes").get();

    const quizzes = [];

    console.log("\n====== Quiz List ======\n");

    let index = 1;

    snapshot.forEach(doc => {

        const quiz = doc.data();

        quizzes.push({
            id: doc.id,
            ...quiz
        });

        console.log(`${index}. ${quiz.title}`);
        console.log(`   ${quiz.description}`);
        console.log("");

        index++;
    });

    return quizzes;
}

async function addQuiz() {

    console.clear();

    console.log("====== Add Quiz ======\n");
    const lessons = await listLessons();
    if (lessons.length === 0) {
        console.log("\nNo lessons found. Add a lesson first.");
        readline.question("\nPress Enter...");
        return;
    }

    const choice = readline.questionInt("\nSelect Lesson: ");

    // FIXED: an invalid number used to crash the CLI
    if (choice < 1 || choice > lessons.length) {
        console.log("\nInvalid lesson.");
        readline.question("\nPress Enter...");
        return;
    }

    const selectedLesson = lessons[choice - 1];
    const title = readline.question("Quiz Title: ");
    const description = readline.question("Description: ");
    

    await db.collection("quizzes").add({

        title: title,
        description: description,
        lesson_id: selectedLesson.id,
        questions: [],
        created_at: new Date()

    });

    console.log("\n✓ Quiz added successfully.");

    readline.question("\nPress Enter to continue...");
}

async function editQuiz() {

    console.clear();

    const quizzes = await listQuizzes();

    if (quizzes.length === 0) {

        console.log("\nNo quizzes found.");
        readline.question("\nPress Enter...");
        return;

    }

    const quizChoice = readline.questionInt("\nSelect quiz number to edit: ");

    if (quizChoice < 1 || quizChoice > quizzes.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedQuiz = quizzes[quizChoice - 1];

    console.log("\n====== Edit Quiz ======\n");

    console.log(`Current Title       : ${selectedQuiz.title}`);
    const newTitle = readline.question("New Title (Leave blank to keep): ");

    console.log(`\nCurrent Description : ${selectedQuiz.description}`);
    const newDescription = readline.question("New Description (Leave blank to keep): ");

    // -------------------------------
    // Select Lesson
    // -------------------------------

    console.log("\nCurrent Lesson ID :", selectedQuiz.lesson_id);

    const lessons = await listLessons();

    console.log("0. Keep Current Lesson");

    const lessonChoice = readline.questionInt("\nSelect New Lesson: ");

    let lessonId = selectedQuiz.lesson_id;

    if (lessonChoice !== 0) {

        if (lessonChoice >= 1 && lessonChoice <= lessons.length) {

            lessonId = lessons[lessonChoice - 1].id;

        } else {

            console.log("\nInvalid lesson selection.");
            readline.question("\nPress Enter...");
            return;

        }
    }

    await db.collection("quizzes")
        .doc(selectedQuiz.id)
        .update({

            title: newTitle.trim() === "" ? selectedQuiz.title : newTitle,

            description: newDescription.trim() === "" ? selectedQuiz.description : newDescription,

            lesson_id: lessonId

        });

    console.log("\n✓ Quiz updated successfully.");

    readline.question("\nPress Enter to continue...");
}

async function deleteQuiz() {

    console.clear();

    const quizzes = await listQuizzes();

    if (quizzes.length === 0) {
        console.log("\nNo quizzes found.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    const choice = readline.questionInt("\nSelect quiz number to delete: ");

    if (choice < 1 || choice > quizzes.length) {
        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    const selectedQuiz = quizzes[choice - 1];

    console.log(`\nDelete Quiz: ${selectedQuiz.title}`);

    const confirm = readline.question("Are you sure? (Y/N): ");

    if (confirm.toUpperCase() !== "Y") {

        console.log("\nDeletion cancelled.");
        readline.question("\nPress Enter...");
        return;

    }

    await db.collection("quizzes")
        .doc(selectedQuiz.id)
        .delete();

    console.log("\n✓ Quiz deleted successfully.");

    readline.question("\nPress Enter to continue...");
}

async function listQuestions() {

    console.clear();

    const quizzes = await listQuizzes();

    if (quizzes.length === 0) {

        console.log("\nNo quizzes found.");
        readline.question("\nPress Enter...");
        return;

    }

    const choice = readline.questionInt("\nSelect Quiz: ");

    if (choice < 1 || choice > quizzes.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedQuiz = quizzes[choice - 1];

    console.clear();

    console.log(`====== Questions for "${selectedQuiz.title}" ======\n`);

    if (!selectedQuiz.questions || selectedQuiz.questions.length === 0) {

        console.log("No questions found.");
        return;

    }

    selectedQuiz.questions.forEach((question, index) => {

        console.log(`${index + 1}. ${question.question}`);
        console.log(`   A. ${question.option_a}`);
        console.log(`   B. ${question.option_b}`);
        console.log(`   C. ${question.option_c}`);
        console.log(`   D. ${question.option_d}`);
        console.log(`   Correct Answer: ${question.correct_answer}`);
        console.log("");

    });

}

async function addQuestion() {

    console.clear();

    const quizzes = await listQuizzes();

    if (quizzes.length === 0) {

        console.log("\nNo quizzes found.");
        readline.question("\nPress Enter...");
        return;

    }

    const quizChoice = readline.questionInt("\nSelect Quiz: ");

    if (quizChoice < 1 || quizChoice > quizzes.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter...");
        return;

    }

    const selectedQuiz = quizzes[quizChoice - 1];

    console.log("\n====== Add Question ======\n");

    const question = readline.question("Question: ");

    const optionA = readline.question("Option A: ");
    const optionB = readline.question("Option B: ");
    const optionC = readline.question("Option C: ");
    const optionD = readline.question("Option D: ");

    // FIXED: only A, B, C or D is accepted (a wrong value made
    // the question impossible to answer in the app)
    let correctAnswer = "";

    while (!["A", "B", "C", "D"].includes(correctAnswer)) {
        correctAnswer = readline
            .question("Correct Answer (A/B/C/D): ")
            .trim()
            .toUpperCase();
    }

    const newQuestion = {

        question: question,
        option_a: optionA,
        option_b: optionB,
        option_c: optionC,
        option_d: optionD,
        correct_answer: correctAnswer

    };

    if (!selectedQuiz.questions) {

        selectedQuiz.questions = [];

    }

    selectedQuiz.questions.push(newQuestion);

    await db.collection("quizzes")
        .doc(selectedQuiz.id)
        .update({

            questions: selectedQuiz.questions

        });

    console.log("\n✓ Question added successfully.");

    readline.question("\nPress Enter to continue...");
}

async function editQuestion() {

    console.clear();

    const quizzes = await listQuizzes();

    if (quizzes.length === 0) {
        console.log("\nNo quizzes found.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const quizChoice = readline.questionInt("\nSelect Quiz: ");

    if (quizChoice < 1 || quizChoice > quizzes.length) {
        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const selectedQuiz = quizzes[quizChoice - 1];

    if (!selectedQuiz.questions || selectedQuiz.questions.length === 0) {
        console.log("\nThis quiz has no questions.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    console.clear();

    console.log("====== Question List ======\n");

    selectedQuiz.questions.forEach((question, index) => {

        console.log(`${index + 1}. ${question.question}`);

    });

    const questionChoice = readline.questionInt("\nSelect Question to Edit: ");

    if (questionChoice < 1 || questionChoice > selectedQuiz.questions.length) {
        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    const question = selectedQuiz.questions[questionChoice - 1];

    console.clear();

    console.log("====== Edit Question ======\n");

    console.log("Current Question:");
    console.log(question.question);

    const newQuestion = readline.question("\nNew Question (Leave blank to keep): ");

    console.log("\n----------------------------------------");

    console.log(`Current Option A : ${question.option_a}`);
    const newOptionA = readline.question("New Option A (Leave blank to keep): ");

    console.log(`\nCurrent Option B : ${question.option_b}`);
    const newOptionB = readline.question("New Option B (Leave blank to keep): ");

    console.log(`\nCurrent Option C : ${question.option_c}`);
    const newOptionC = readline.question("New Option C (Leave blank to keep): ");

    console.log(`\nCurrent Option D : ${question.option_d}`);
    const newOptionD = readline.question("New Option D (Leave blank to keep): ");

    console.log("\n----------------------------------------");

    console.log("Current Correct Answer:");

    switch (question.correct_answer) {

        case "A":
            console.log(`A - ${question.option_a}`);
            break;

        case "B":
            console.log(`B - ${question.option_b}`);
            break;

        case "C":
            console.log(`C - ${question.option_c}`);
            break;

        case "D":
            console.log(`D - ${question.option_d}`);
            break;
    }

    let newCorrectAnswer = readline
        .question("\nNew Correct Answer (A/B/C/D, Leave blank to keep): ")
        .trim()
        .toUpperCase();

    if (
        newCorrectAnswer !== "" &&
        !["A", "B", "C", "D"].includes(newCorrectAnswer)
    ) {
        console.log("\nInvalid Correct Answer.");
        readline.question("\nPress Enter to continue...");
        return;
    }

    selectedQuiz.questions[questionChoice - 1] = {

        question: newQuestion.trim() === "" ? question.question : newQuestion,

        option_a: newOptionA.trim() === "" ? question.option_a : newOptionA,

        option_b: newOptionB.trim() === "" ? question.option_b : newOptionB,

        option_c: newOptionC.trim() === "" ? question.option_c : newOptionC,

        option_d: newOptionD.trim() === "" ? question.option_d : newOptionD,

        correct_answer:
            newCorrectAnswer === ""
                ? question.correct_answer
                : newCorrectAnswer

    };

    await db.collection("quizzes")
        .doc(selectedQuiz.id)
        .update({
            questions: selectedQuiz.questions
        });

    console.log("\n✓ Question updated successfully.");
    readline.question("\nPress Enter to continue...");

}

async function deleteQuestion() {

    console.clear();

    const quizzes = await listQuizzes();

    if (quizzes.length === 0) {

        console.log("\nNo quizzes found.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    const quizChoice = readline.questionInt("\nSelect Quiz: ");

    if (quizChoice < 1 || quizChoice > quizzes.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    const selectedQuiz = quizzes[quizChoice - 1];

    if (!selectedQuiz.questions || selectedQuiz.questions.length === 0) {

        console.log("\nThis quiz has no questions.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    console.clear();

    console.log("====== Question List ======\n");

    selectedQuiz.questions.forEach((question, index) => {

        console.log(`${index + 1}. ${question.question}`);
        console.log(`   A. ${question.option_a}`);
        console.log(`   B. ${question.option_b}`);
        console.log(`   C. ${question.option_c}`);
        console.log(`   D. ${question.option_d}`);
        console.log(`   Correct Answer: ${question.correct_answer}`);
        console.log("");

    });

    const questionChoice = readline.questionInt("\nSelect Question to Delete: ");

    if (questionChoice < 1 || questionChoice > selectedQuiz.questions.length) {

        console.log("\nInvalid selection.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    const question = selectedQuiz.questions[questionChoice - 1];

    console.log("\n====== Delete Question ======\n");

    console.log(question.question);

    const confirm = readline.question("\nAre you sure? (Y/N): ");

    if (confirm.toUpperCase() !== "Y") {

        console.log("\nDeletion cancelled.");
        readline.question("\nPress Enter to continue...");
        return;

    }

    // Remove the selected question from the array
    selectedQuiz.questions.splice(questionChoice - 1, 1);

    // Update Firestore
    await db.collection("quizzes")
        .doc(selectedQuiz.id)
        .update({

            questions: selectedQuiz.questions

        });

    console.log("\n✓ Question deleted successfully.");

    readline.question("\nPress Enter to continue...");
}

async function questionMenu() {

    while (true) {

        console.clear();

        console.log("====== Question Management ======");

        console.log("1. List Questions");
        console.log("2. Add Question");
        console.log("3. Edit Question");
        console.log("4. Delete Question");
        console.log("5. Back");

        const choice = readline.question("\nSelect: ");

        switch (choice) {

            case "1":
                await listQuestions();
                readline.question("\nPress Enter to continue...");
                break;

            case "2":
                await addQuestion();
                break;

            case "3":
                await editQuestion();
                break;

            case "4":
                await deleteQuestion();
                break;

            case "5":
                return;

            default:
                console.log("\nInvalid choice.");
                readline.question("\nPress Enter...");
        }
    }
}

async function quizMenu() {

    while (true) {

        console.clear();

        console.log("====== Quiz Management ======");

        console.log("1. List Quizzes");
        console.log("2. Add Quiz");
        console.log("3. Edit Quiz");
        console.log("4. Delete Quiz");
        console.log("5. Manage Questions");
        console.log("6. Back");

        const choice = readline.question("\nSelect: ");

        switch (choice) {

            case "1":
                await listQuizzes();
                readline.question("\nPress Enter to continue...");
                break;

            case "2":
                await addQuiz();
                break;

            case "3":
                await editQuiz();
                break;

            case "4":
                await deleteQuiz();
                break;

            case "5":
                await questionMenu();
                break;

            case "6":
                return;

            default:
                console.log("\nInvalid choice.");
                readline.question("\nPress Enter...");
        }
    }
}

module.exports = quizMenu;