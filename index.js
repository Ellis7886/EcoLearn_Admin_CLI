const readline = require("readline-sync");

const { lessonMenu } = require("./lessons_management");
const { chapterMenu } = require("./chapters_management");
const materialMenu = require("./materials_management");
const quizMenu = require("./quiz_management");

async function menu() {

    while (true) {

        console.clear();

        console.log("==========================");
        console.log(" EcoLearn Admin CLI");
        console.log("==========================");

        console.log("1. Lesson Management");
        console.log("2. Chapter Management");
        console.log("3. Material Management");
        console.log("4. Quiz Management");
        console.log("5. Exit");

        const choice = readline.question("\nSelect: ");

        try {
            switch (choice) {

                case "1":
                    await lessonMenu();
                    break;

                case "2":
                    await chapterMenu();
                    break;

                case "3":
                    await materialMenu();
                    break;

                case "4":
                    await quizMenu();
                    break;

                case "5":
                    console.log("\nGoodbye!");
                    process.exit(0);

                default:
                    console.log("\nInvalid choice!");
                    readline.question("\nPress Enter to continue...");
            }
        } catch (error) {
            // NEW: an error (e.g. no internet) no longer closes the CLI
            console.log(`\nError: ${error.message}`);
            readline.question("\nPress Enter to continue...");
        }
    }
}

menu().catch(console.error);