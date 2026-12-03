// ============================================================
// EcoLearn - media size report
//
// Lists every learning material with the size of its ORIGINAL
// file and of its OPTIMISED file (made by the Cloud Function
// optimizeMaterial), so the thesis can report exactly how much
// smaller the Eco Mode files are.
//
// Run from this folder (needs serviceAccountKey.json, like the CLI):
//   node media_report.js
//
// Output (in this folder):
//   media_report.csv  - one row per material, for Excel / analysis
//   media_report.md   - the same table, ready to paste into
//                       EcoLearn's MEDIA.md or the thesis appendix
// ============================================================

const fs = require("fs");
const path = require("path");
const { db, bucket } = require("./firebase");

// Size in bytes of a file in Firebase Storage, or null if missing
async function fileSize(storagePath) {
    if (!storagePath) return null;
    try {
        const [meta] = await bucket.file(storagePath).getMetadata();
        return Number(meta.size);
    } catch (error) {
        return null;
    }
}

// Original path: the stored field, or the first file under
// materials/original/<id>/ (older materials may lack the field)
async function originalPath(id, data) {
    if (data.original_file_path) return data.original_file_path;
    const [files] = await bucket.getFiles({
        prefix: `materials/original/${id}/`,
        maxResults: 1,
    });
    return files.length > 0 ? files[0].name : "";
}

function mb(bytes) {
    return bytes == null ? "" : (bytes / (1024 * 1024)).toFixed(2);
}

function csvCell(value) {
    const s = value == null ? "" : String(value);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
    const snapshot = await db.collection("materials").get();
    const rows = [];

    for (const doc of snapshot.docs) {
        const data = doc.data();
        const origPath = await originalPath(doc.id, data);
        const ecoPath = data.eco_file_path || "";

        const origBytes = await fileSize(origPath);
        const ecoBytes = await fileSize(ecoPath);

        let reduction = "";
        if (origBytes && ecoBytes != null) {
            reduction = (100 * (1 - ecoBytes / origBytes)).toFixed(1);
        }

        rows.push({
            id: doc.id,
            title: data.title || "",
            type: data.type || "",
            original_file: path.basename(origPath),
            original_bytes: origBytes,
            optimised_file: path.basename(ecoPath),
            optimised_bytes: ecoBytes,
            reduction_percent: reduction,
            status: data.optimization_status ||
                (ecoPath ? "" : "not optimised"),
            // Empty for materials made by the older function
            method: data.optimization_method || "",
        });
    }

    rows.sort((a, b) =>
        (a.type + a.title).localeCompare(b.type + b.title));

    // ---------- CSV ----------
    const headers = Object.keys(rows[0] || { id: "" });
    const csv = [headers.join(",")]
        .concat(rows.map((r) => headers.map((h) => csvCell(r[h])).join(",")))
        .join("\n");
    fs.writeFileSync("media_report.csv", csv + "\n");

    // ---------- Markdown ----------
    const md = [
        "| Material | Type | Original (MB) | Optimised (MB) | Reduction | Method |",
        "|---|---|---|---|---|---|",
    ];
    for (const r of rows) {
        md.push(
            `| ${r.title} | ${r.type} | ${mb(r.original_bytes)} | ` +
            `${r.optimised_bytes == null ? "n/a (not optimised)" : mb(r.optimised_bytes)} | ` +
            `${r.reduction_percent === "" ? "n/a" : r.reduction_percent + " %"} | ` +
            `${(r.method || (r.optimised_bytes == null ? "" : "older function")).replace(/\|/g, "/")} |`,
        );
    }
    md.push("", `Generated ${new Date().toISOString()} from ${rows.length} materials.`);
    fs.writeFileSync("media_report.md", md.join("\n") + "\n");

    console.log(`Done: ${rows.length} materials.`);
    console.log("Wrote media_report.csv and media_report.md");
    const missing = rows.filter((r) =>
        (r.type === "image" || r.type === "video") && r.optimised_bytes == null);
    if (missing.length > 0) {
        console.log(`WARNING: ${missing.length} image/video material(s) have no optimised file:`);
        for (const r of missing) console.log(`  - ${r.title} (${r.id})`);
    }
    const older = rows.filter((r) => r.optimised_bytes != null && !r.method);
    if (older.length > 0) {
        console.log(`WARNING: ${older.length} material(s) were optimised by the OLDER function ` +
            "(different settings). Re-upload them before the experiment:");
        for (const r of older) console.log(`  - ${r.title} (${r.id})`);
    }
    process.exit(0);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
