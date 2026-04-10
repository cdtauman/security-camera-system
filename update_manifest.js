const fs = require('fs');
const path = require('path');

const HISTORY_DIR = path.join(__dirname, 'videos', 'history');
const MANIFEST_PATH = path.join(HISTORY_DIR, 'manifest.json');

// Assume each file is 10 minutes long (in milliseconds)
const FILE_DURATION_MS = 10 * 60 * 1000;

function parseFilename(filename) {
    // Expected format: [CameraName]_[YYYYMMDDHHMMSS].mp4
    // Example: כניסה_20260104141323.mp4
    const ext = path.extname(filename);
    const basename = path.basename(filename, ext);
    
    // Split by the last underscore to separate camera name and timestamp
    const lastUnderscoreIndex = basename.lastIndexOf('_');
    if (lastUnderscoreIndex === -1) {
        console.warn(`Skipping invalid file format (no underscore): ${filename}`);
        return null;
    }

    const cameraName = basename.substring(0, lastUnderscoreIndex);
    const timestampStr = basename.substring(lastUnderscoreIndex + 1);

    // Validate timestamp format (14 digits)
    if (!/^\d{14}$/.test(timestampStr)) {
        console.warn(`Skipping invalid file format (invalid timestamp): ${filename}`);
        return null;
    }

    const year = parseInt(timestampStr.substring(0, 4), 10);
    const month = parseInt(timestampStr.substring(4, 6), 10) - 1; // Months are 0-indexed in JS Date
    const day = parseInt(timestampStr.substring(6, 8), 10);
    const hour = parseInt(timestampStr.substring(8, 10), 10);
    const minute = parseInt(timestampStr.substring(10, 12), 10);
    const second = parseInt(timestampStr.substring(12, 14), 10);

    const startTime = new Date(Date.UTC(year, month, day, hour, minute, second));
    const endTime = new Date(startTime.getTime() + FILE_DURATION_MS);

    let fileSize = 0;
    try {
        fileSize = fs.statSync(path.join(HISTORY_DIR, filename)).size;
    } catch (e) {}

    return {
        filename: filename,
        cameraName: cameraName,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        durationMs: FILE_DURATION_MS,
        sizeBytes: fileSize
    };
}

function updateManifest() {
    console.log(`Scanning directory: ${HISTORY_DIR}`);

    if (!fs.existsSync(HISTORY_DIR)) {
        console.error(`Directory not found: ${HISTORY_DIR}`);
        return;
    }

    const files = fs.readdirSync(HISTORY_DIR);
    const manifest = [];

    files.forEach(file => {
        // Skip the manifest file itself and any non-video files
        if (file === 'manifest.json' || !file.endsWith('.mp4')) {
            return;
        }

        const fileData = parseFilename(file);
        if (fileData) {
            manifest.push(fileData);
        }
    });

    // Sort the manifest by start time
    manifest.sort((a, b) => new Date(a.startTime) - new Date(b.startTime));

    // Write the manifest.json file
    const manifestContent = JSON.stringify(manifest, null, 2);
    fs.writeFileSync(MANIFEST_PATH, manifestContent, 'utf-8');

    console.log(`Manifest updated successfully! Found ${manifest.length} valid video files.`);
    console.log(`Saved to: ${MANIFEST_PATH}`);
}

updateManifest();
