const { initializeApp, cert } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");

const serviceAccount = require("./serviceAccountKey.json");

const app = initializeApp({
    credential: cert(serviceAccount),
    storageBucket: "ecolearn-2bb64.firebasestorage.app"
});

const db = getFirestore(app);
const bucket = getStorage(app).bucket();

module.exports = {
    db,
    bucket
};