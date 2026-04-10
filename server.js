const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');
const { finished } = require('stream');

const PORT = 8080;
const BASE_DIR = __dirname;
const HISTORY_DIR = path.join(BASE_DIR, 'videos', 'history');

const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    
    // API: Download ZIP
    if (url.pathname === '/api/download/zip') {
        const files = url.searchParams.get('files')?.split(',') || [];
        if (files.length === 0) {
            res.statusCode = 400;
            return res.end('No files specified');
        }

        const zipFilename = `Backup_${new Date().getTime()}.zip`;
        const zipPath = path.join(BASE_DIR, zipFilename);

        console.log(`Creating ZIP: ${zipFilename} for ${files.length} files`);

        try {
            const filePaths = files.map(f => path.join('videos', 'history', f));
            const zipCmd = `zip -j "${zipPath}" ${filePaths.map(f => `"${f}"`).join(' ')}`;
            
            execSync(zipCmd, { cwd: BASE_DIR });

            if (fs.existsSync(zipPath)) {
                res.setHeader('Content-Type', 'application/zip');
                res.setHeader('Content-Disposition', `attachment; filename=${zipFilename}`);
                const stream = fs.createReadStream(zipPath);
                stream.pipe(res);
                finished(res, () => {
                    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
                    console.log(`Cleanup temporary ZIP: ${zipPath}`);
                });
            } else {
                res.statusCode = 500;
                res.end('Failed to create ZIP');
            }
        } catch (err) {
            console.error('ZIP Error:', err);
            res.statusCode = 500;
            res.end('Internal Server Error');
        }
        return;
    }

    // API: Download Merged Day (FFmpeg)
    if (url.pathname === '/api/download/merge') {
        const files = url.searchParams.get('files')?.split(',') || [];
        const outName = url.searchParams.get('output') || `Merged_${new Date().getTime()}.mp4`;
        
        if (files.length === 0) {
            res.statusCode = 400;
            return res.end('No files specified');
        }

        const outPath = path.join(BASE_DIR, outName);
        console.log(`Merging ${files.length} files into ${outName}`);

        const listPath = path.join(BASE_DIR, `list_${new Date().getTime()}.txt`);
        const listContent = files.map(f => `file '${path.join('videos', 'history', f)}'`).join('\n');
        fs.writeFileSync(listPath, listContent);

        const ffmpeg = spawn('ffmpeg', [
            '-f', 'concat',
            '-safe', '0',
            '-i', listPath,
            '-c', 'copy',
            '-y',
            outPath
        ]);

        ffmpeg.stderr.on('data', (data) => {
            console.log(`FFmpeg Status: ${data.toString().split('\n')[0]}`);
        });

        ffmpeg.on('close', (code) => {
            if (fs.existsSync(listPath)) fs.unlinkSync(listPath); 
            if (code === 0 && fs.existsSync(outPath)) {
                res.setHeader('Content-Type', 'video/mp4');
                res.setHeader('Content-Disposition', `attachment; filename=${outName}`);
                const stream = fs.createReadStream(outPath);
                stream.pipe(res);
                finished(res, () => {
                    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
                    console.log(`Cleanup merged file: ${outPath}`);
                });
            } else {
                console.error(`FFmpeg failed with code ${code}`);
                if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
                res.statusCode = 500;
                res.end('FFmpeg Merge Failed');
            }
        });
        return;
    }

    // API: Download Bulk Merged (FFmpeg + ZIP)
    if (url.pathname === '/api/download/bulk-merge') {
        const groupsJson = url.searchParams.get('groups') || '[]';
        let groups = [];
        try { groups = JSON.parse(groupsJson); } catch(e) { groups = []; }

        if (groups.length === 0) {
            res.statusCode = 400;
            return res.end('No groups specified');
        }

        const bulkDir = path.join(BASE_DIR, `bulk_${new Date().getTime()}`);
        fs.mkdirSync(bulkDir);
        const zipPath = path.join(BASE_DIR, `Bulk_Backup_${new Date().getTime()}.zip`);
        
        console.log(`Processing bulk merge for ${groups.length} days`);

        let processed = 0;
        groups.forEach((group, idx) => {
            const dayName = group.name || `Day_${idx + 1}`;
            const files = group.files || [];
            const outPath = path.join(bulkDir, `${dayName}.mp4`);

            const listPath = path.join(bulkDir, `list_${idx}.txt`);
            const listContent = files.map(f => `file '${path.join('videos', 'history', f)}'`).join('\n');
            fs.writeFileSync(listPath, listContent);

            const ffmpeg = spawn('ffmpeg', ['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-y', outPath]);
            
            ffmpeg.on('close', (code) => {
                if (fs.existsSync(listPath)) fs.unlinkSync(listPath);
                processed++;
                if (processed === groups.length) {
                    try {
                        execSync(`zip -j "${zipPath}" "${bulkDir}"/*.mp4`, { cwd: BASE_DIR });
                        if (fs.existsSync(zipPath)) {
                            res.setHeader('Content-Type', 'application/zip');
                            res.setHeader('Content-Disposition', `attachment; filename=Bulk_Backup.zip`);
                            const stream = fs.createReadStream(zipPath);
                            stream.pipe(res);
                            finished(res, () => {
                                if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
                                if (fs.existsSync(bulkDir)) {
                                    fs.readdirSync(bulkDir).forEach(f => fs.unlinkSync(path.join(bulkDir, f)));
                                    fs.rmdirSync(bulkDir);
                                }
                                console.log('Bulk backup cleanup complete');
                            });
                        }
                    } catch (err) {
                        res.statusCode = 500;
                        res.end('ZIP Error');
                    }
                }
            });
        });
        return;
    }

    // Serve static files with Range support for videos
    let pathname = decodeURIComponent(url.pathname);
    let filePath = path.join(BASE_DIR, pathname === '/' ? 'index.html' : pathname);
    
    // Security: Prevent directory traversal
    if (!filePath.startsWith(BASE_DIR)) {
        res.statusCode = 403;
        return res.end('Forbidden');
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        console.warn(`[404] File not found: ${filePath} (Original: ${url.pathname})`);
        res.statusCode = 404;
        return res.end('File Not Found');
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    const extname = path.extname(filePath).toLowerCase();
    let contentType = 'application/octet-stream';
    const mimeTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.mp4': 'video/mp4'
    };
    if (mimeTypes[extname]) contentType = mimeTypes[extname];

    if (range && extname === '.mp4') {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunksize = (end - start) + 1;
        const file = fs.createReadStream(filePath, { start, end });
        const head = {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunksize,
            'Content-Type': contentType,
        };
        res.writeHead(206, head);
        file.pipe(res);
    } else {
        const head = {
            'Content-Length': fileSize,
            'Content-Type': contentType,
        };
        res.writeHead(200, head);
        fs.createReadStream(filePath).pipe(res);
    }
});

server.listen(PORT, () => {
    console.log(`NVR Server running at http://localhost:${PORT}/`);
    console.log(`Serving history from: ${HISTORY_DIR}`);
});
