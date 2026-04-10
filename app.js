/**
 * ============================================================
 *  NVR System — app.js (Full Logic Engine)
 *  Complete Implementation with Full Functionality
 * ============================================================
 *  GOLDEN RULE: NO CSS/HTML CHANGES - LOGIC INJECTION ONLY
 * ============================================================
 */

(function () {
    'use strict';

    // ============================================================
    // CONFIGURATION
    // ============================================================
    const CONFIG = {
        USERS: {
            'admin': {
                password: 'cdt cdt',
                role: 'admin',
                name: 'מנהל מערכת',
                permissions: ['live', 'record', 'backup', 'config', 'password']
            },
            'Temporary_user': {
                password: '4625@4625@4625',
                role: 'user',
                name: 'משתמש זמני',
                permissions: ['live', 'record', 'backup']
            }
        },
        PAGES: {
            login: '/pages/login.html',
            live: '/pages/live.html',
            record: '/pages/record.html',
            backup: '/pages/backup.html',
            config: '/pages/config.html'
        },
        VIDEOS: {
            live: '/videos/live/',
            history: '/videos/history/'
        },
        CAMERAS: [
            { id: 1, name: 'כניסה', ip: '10.0.0.101' },
            { id: 2, name: 'חניון', ip: '10.0.0.102' },
            { id: 3, name: 'פרוזדור', ip: '10.0.0.103' },
            { id: 4, name: 'שרתים', ip: '10.0.0.104' }
        ]
    };

    // ============================================================
    // STATE MANAGEMENT
    // ============================================================
    let currentUser = null;
    let isAuthenticated = false;
    let currentRoute = null;
    let activeCanvases = [];
    let selectedCamIndex = 0;
    let selectedCameras = [0, 1, 2, 3];
    let playbackSpeed = 1;
    let isPlaying = false;
    let playbackTime = new Date();
    let recordedSegments = [];
    let historyFiles = [];
    let historyManifest = [];
    let currentGridLayout = 4;
    let isFullscreen = false;
    let osdEnabled = true;
    let audioMuted = true;
    let manualRecording = {};
    let playbackInterval = null;
    let currentLanguage = 'he'; // 'he' = Hebrew, 'en' = English
    let cameraViewMode = 'list'; // 'list' or 'tree'
    let cameraStatus = { online: 4, offline: 0, total: 4 }; // Camera status tracking
    let docCameraNames = []; // Camera names read from the HTML DOM (match the manifest)
    let searchInProgress = false;
    let timelineZoom = 1; // 1 = 24h, higher = zoomed in
    let timelineOffset = 0; // horizontal scroll offset in pixels
    let isPanning = false;
    let startPanX = 0;
    let startOffset = 0;
    let lastTickTime = 0;

    // REAL DATA LOADING
    async function loadManifest() {
        try {
            const response = await fetch('/videos/history/manifest.json');
            if (!response.ok) throw new Error('Manifest not found');
            const data = await response.json();
            
            // Map manifest to historyManifest
            historyManifest = data.map(m => ({
                filename: m.filename,
                cameraName: m.cameraName,
                start: new Date(m.startTime),
                end: new Date(m.endTime),
                url: '/videos/history/' + m.filename
            }));

            // Build recordedSegments for Record page timeline
            const cams = CONFIG.CAMERAS.map(c => c.name); 
            recordedSegments = data.map(m => ({
                camera: cams.indexOf(m.cameraName) !== -1 ? cams.indexOf(m.cameraName) : 0,
                start: new Date(m.startTime),
                end: new Date(m.endTime),
                type: 'continuous'
            }));

            historyFiles = data.map(m => ({
                filename: m.filename,
                camera: cams.indexOf(m.cameraName) !== -1 ? cams.indexOf(m.cameraName) : 0,
                start: new Date(m.startTime),
                end: new Date(m.endTime),
                type: 'continuous',
                size: m.sizeBytes ? (m.sizeBytes / (1024 * 1024)) : Math.floor((m.durationMs || 600000) / 1000 * 0.1)
            }));

            console.log('✅ Manifest loaded:', historyManifest.length, 'files');
            
            // Refresh current view if needed
            if (currentRoute === 'record' || currentRoute === 'backup') {
                loadPage(currentRoute); 
            }
        } catch (e) {
            console.error('❌ Error loading manifest:', e);
        }
    }
    loadManifest();

    function findRecordingForTime(camera, datetime) {
        return historyFiles.find(file => file.camera === camera && datetime >= file.start && datetime <= file.end);
    }

    // DOM References
    const iframe = document.getElementById('page-frame');
    const loader = document.getElementById('loader');
    const accessDeniedModal = document.getElementById('access-denied-modal');
    const modalCloseBtn = document.getElementById('modal-close-btn');

    if (modalCloseBtn) {
        modalCloseBtn.addEventListener('click', () => accessDeniedModal.classList.remove('visible'));
    }

    // Utility Functions
    function showLoader() { loader.classList.add('visible'); }
    function hideLoader() { loader.classList.remove('visible'); }
    function hasPermission(permission) { return currentUser && currentUser.permissions.includes(permission); }
    function showAccessDenied() { accessDeniedModal.classList.add('visible'); }

    function showToast(doc, message, type) {
        type = type || 'info';
        if (!doc || !doc.body) return;
        var toast = doc.getElementById('sim-toast');
        if (!toast) {
            toast = doc.createElement('div');
            toast.id = 'sim-toast';
            toast.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.9);color:#fff;padding:12px 24px;border-radius:6px;font-size:15px;z-index:9999;transition:all 0.3s;border:1px solid #d90000;font-family:"Microsoft YaHei",Arial;direction:rtl;white-space:nowrap;box-shadow:0 4px 20px rgba(0,0,0,0.5);';
            doc.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.style.borderColor = type === 'error' ? '#e74c3c' : type === 'success' ? '#27ae60' : '#d90000';
        toast.style.opacity = '1';
        if (toast.hideTimeout) clearTimeout(toast.hideTimeout);
        toast.hideTimeout = setTimeout(function () { toast.style.opacity = '0'; }, 2500);
    }

    function formatTime(date) { 
        var h = date.getUTCHours();
        var m = date.getUTCMinutes();
        var s = date.getUTCSeconds();
        return (h < 10 ? '0' + h : h) + ':' + (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s);
    }
    function formatDate(date) { 
        return date.getUTCDate() + '/' + (date.getUTCMonth() + 1) + '/' + date.getUTCFullYear(); 
    }
    function formatDateTime(date) { return formatDate(date) + ' ' + formatTime(date); }

    // Page Loading
    function loadPage(route, onReady) {
        var url = CONFIG.PAGES[route];
        if (!url) return;
        currentRoute = route;
        showLoader();
        activeCanvases.forEach(function (c) { c.active = false; });
        activeCanvases = [];
        if (playbackInterval && route !== 'record') {
            clearInterval(playbackInterval);
            playbackInterval = null;
        }
        iframe.onload = function () {
            hideLoader();
            if (typeof onReady === 'function') {
                setTimeout(function () { onReady(iframe.contentDocument, iframe.contentWindow); }, 100);
            }
        };
        iframe.src = url;
    }

    // ============================================================
    // VIDEO SIMULATION ENGINE
    // ============================================================
    function createSimulatedCamera(doc, camName, isPlayback, camIndex) {
        isPlayback = isPlayback || false;
        camIndex = camIndex || 0;
        var camera = CONFIG.CAMERAS[camIndex] || CONFIG.CAMERAS[0];

        var container = doc.createElement('div');
        container.style.cssText = 'width:100%;height:100%;background:#000;position:relative;overflow:hidden;';

        var video = doc.createElement('video');
        video.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;display:block;transition: transform 0.2s, opacity 0.2s;';
        video.controls = false;
        video.loop = true;
        video.autoplay = true;
        video.muted = true;

        var osdContainer = doc.createElement('div');
        // OSD is always hidden in playback mode, and follows osdEnabled in live view
        osdContainer.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:10;display:' + ((osdEnabled && !isPlayback) ? 'block' : 'none');
        osdContainer.className = 'video-osd';
        
        var osdName = doc.createElement('div');
        osdName.style.cssText = 'position:absolute;top:10px;left:10px;color:#fff;font-family:Arial;font-size:16px;text-shadow:1px 1px 2px #000;font-weight:bold;';
        osdName.textContent = camName;
        
        var osdTime = doc.createElement('div');
        osdTime.style.cssText = 'position:absolute;bottom:10px;right:10px;color:#fff;font-family:Arial;font-size:16px;text-shadow:1px 1px 2px #000;font-weight:bold;';
        
        var osdRec = doc.createElement('div');
        osdRec.className = 'osd-rec';
        osdRec.style.cssText = 'position:absolute;top:10px;right:10px;color:#e74c3c;font-family:Arial;font-size:16px;text-shadow:1px 1px 2px #000;font-weight:bold;display:none;';
        osdRec.innerHTML = '● REC';

        osdContainer.appendChild(osdName);
        osdContainer.appendChild(osdTime);
        osdContainer.appendChild(osdRec);
        
        setInterval(function() {
            if(osdTime && doc.body.contains(osdTime)) {
                if (isPlayback) {
                    // In playback, we hide the OSD anyway, but just in case:
                    osdTime.textContent = formatDateTime(playbackTime);
                } else {
                    // Live View: Always show current Israel Time
                    var israelTime = new Intl.DateTimeFormat('he-IL', {
                        timeZone: 'Asia/Jerusalem',
                        year: 'numeric', month: '2-digit', day: '2-digit',
                        hour: '2-digit', minute: '2-digit', second: '2-digit',
                        hour12: false
                    }).format(new Date());
                    
                    // Format cleanup to match site style
                    osdTime.textContent = israelTime.replace(/\./g, '/').replace(',', '');
                }
            }
            if(!isPlayback && doc.body.contains(osdRec) && manualRecording[camIndex]) {
                osdRec.style.display = Math.floor(Date.now() / 500) % 2 === 0 ? 'block' : 'none';
            } else if (doc.body.contains(osdRec)) {
                osdRec.style.display = manualRecording[camIndex] ? 'block' : 'none';
            }
        }, 500);

        var videoFormats = [
            CONFIG.VIDEOS.live + camera.id + '.mp4',
            CONFIG.VIDEOS.live + camera.id + '.webm'
        ];

        function attemptLoadVideo(index) {
            if (index >= videoFormats.length) {
                // Instead of jumping straight to simulation, show a "No Signal" or "Offline" state
                // or just stay as a black screen with the camera name.
                createOfflineOverlay();
                return;
            }
            video.src = videoFormats[index];
            // Live Feed Implementation:
            // - [x] Update `app.js` to support looping video from `videos/live/` (mapping `1.mp4`, `2.mp4` etc.)
            // - [x] Audit buttons in `live.html` and ensure they are functional
            video.onerror = function () { attemptLoadVideo(index + 1); };
            video.onloadeddata = function () {
                video.play().catch(function () { });
            };
        }

        attemptLoadVideo(0);
        container.appendChild(video);
        container.appendChild(osdContainer);
        container.videoElement = video;

        function createOfflineOverlay() {
            video.style.display = 'none';
            var overlay = doc.createElement('div');
            overlay.style.cssText = 'width:100%;height:100%;background:#111;display:flex;flex-direction:column;justify-content:center;align-items:center;color:#555;font-family:Arial;';
            overlay.innerHTML = '<div style="font-size:48px;margin-bottom:10px;">🚫</div><div style="font-size:14px;">CAM OFFLINE: ' + camName + '</div><div style="font-size:11px;margin-top:5px;opacity:0.7;">' + camera.ip + '</div>';
            container.appendChild(overlay);
        }

        function createCanvasSimulation() {
            video.style.display = 'none';
            var canvas = doc.createElement('canvas');
            canvas.width = 640;
            canvas.height = 360;
            canvas.style.cssText = 'width:100%;height:100%;object-fit:fill;background:#111;display:block;';
            var ctx = canvas.getContext('2d');

            var state = {
                x: 50 + Math.random() * 500,
                y: 50 + Math.random() * 200,
                dx: (Math.random() - 0.5) * 4,
                dy: (Math.random() - 0.5) * 4,
                color: isPlayback ? '#3498db' : '#27ae60',
                active: true,
                name: camName,
                camIndex: camIndex
            };
            canvas.active = true;
            activeCanvases.push(state);

            function draw() {
                if (!canvas.isConnected || !state.active) return;
                var w = canvas.width, h = canvas.height;

                var gradient = ctx.createLinearGradient(0, 0, 0, h);
                gradient.addColorStop(0, '#1a1a2e');
                gradient.addColorStop(1, '#16213e');
                ctx.fillStyle = gradient;
                ctx.fillRect(0, 0, w, h);

                drawCameraScene(ctx, w, h, state.camIndex);

                if (isPlaying || !isPlayback) {
                    state.x += state.dx;
                    state.y += state.dy;
                }
                if (state.x < 20 || state.x > w - 20) state.dx *= -1;
                if (state.y < 60 || state.y > h - 40) state.dy *= -1;

                ctx.fillStyle = state.color;
                ctx.beginPath();
                ctx.ellipse(state.x, state.y - 15, 8, 10, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillRect(state.x - 6, state.y - 5, 12, 25);

                ctx.fillStyle = 'rgba(0,0,0,0.3)';
                ctx.beginPath();
                ctx.ellipse(state.x, h - 30, 15, 5, 0, 0, Math.PI * 2);
                ctx.fill();

                if (osdEnabled) {
                    ctx.fillStyle = 'rgba(0,0,0,0.6)';
                    ctx.fillRect(0, 0, w, 35);
                    ctx.fillRect(0, h - 30, w, 30);

                    ctx.fillStyle = '#fff';
                    ctx.font = 'bold 14px Arial';
                    ctx.textAlign = 'right';
                    ctx.fillText(state.name, w - 10, 22);

                    var displayTime = isPlayback ? playbackTime : new Date();
                    ctx.textAlign = 'left';
                    ctx.fillText(formatDateTime(displayTime), 10, 22);

                    ctx.textAlign = 'right';
                    if (isPlayback) {
                        ctx.fillStyle = '#3498db';
                        ctx.fillText(isPlaying ? '▶ x' + playbackSpeed : '⏸ PAUSE', w - 10, h - 10);
                    } else {
                        if (Math.floor(Date.now() / 500) % 2 === 0) {
                            ctx.fillStyle = '#e74c3c';
                            ctx.beginPath();
                            ctx.arc(w - 60, h - 15, 6, 0, Math.PI * 2);
                            ctx.fill();
                        }
                        ctx.fillStyle = '#fff';
                        ctx.fillText('REC', w - 10, h - 10);
                    }

                    ctx.textAlign = 'left';
                    ctx.fillStyle = '#888';
                    ctx.font = '11px Arial';
                    ctx.fillText(camera.ip, 10, h - 10);
                }

                requestAnimationFrame(draw);
            }
            requestAnimationFrame(draw);
            container.appendChild(canvas);
        }

        return container;
    }

    function drawCameraScene(ctx, w, h, camIndex) {
        ctx.strokeStyle = '#333';
        switch (camIndex % 4) {
            case 0:
                ctx.strokeStyle = '#444';
                ctx.strokeRect(w / 2 - 60, 50, 120, h - 80);
                ctx.fillStyle = '#2a2a2a';
                ctx.fillRect(w / 2 - 55, 55, 110, h - 90);
                ctx.fillStyle = '#666';
                ctx.beginPath();
                ctx.arc(w / 2 + 40, h / 2, 5, 0, Math.PI * 2);
                ctx.fill();
                break;
            case 1:
                ctx.strokeStyle = '#555';
                for (var i = 0; i < 5; i++) {
                    ctx.beginPath();
                    ctx.moveTo(50 + i * 140, h - 20);
                    ctx.lineTo(100 + i * 140, 60);
                    ctx.stroke();
                }
                ctx.fillStyle = '#333';
                ctx.fillRect(80, h - 80, 60, 30);
                ctx.fillRect(280, h - 80, 60, 30);
                break;
            case 2:
                ctx.strokeStyle = '#3a3a3a';
                ctx.beginPath();
                ctx.moveTo(0, h); ctx.lineTo(w / 2, h / 3);
                ctx.moveTo(w, h); ctx.lineTo(w / 2, h / 3);
                ctx.stroke();
                ctx.fillStyle = '#252525';
                ctx.fillRect(0, 40, 50, h - 60);
                ctx.fillRect(w - 50, 40, 50, h - 60);
                break;
            case 3:
                ctx.fillStyle = '#1a1a1a';
                for (var j = 0; j < 4; j++) {
                    ctx.fillRect(50 + j * 150, 50, 80, h - 80);
                    for (var k = 0; k < 8; k++) {
                        if (Math.random() > 0.3) {
                            ctx.fillStyle = Math.random() > 0.5 ? '#0f0' : '#ff0';
                            ctx.beginPath();
                            ctx.arc(90 + j * 150, 70 + k * 35, 3, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                    ctx.fillStyle = '#1a1a1a';
                }
                break;
        }
    }

    // ============================================================
    // LOGIN FUNCTIONALITY
    // ============================================================
    function initLogin(doc) {
        var userInput = doc.getElementById('txtUserName');
        var passInput = doc.getElementById('txtPassword');
        var loginBtn = doc.getElementById('btnLogin');
        var errorMsg = doc.getElementById('ErrorMsg');

        if (!loginBtn) { createLoginForm(doc); return; }
        if (userInput) { userInput.value = ''; userInput.focus(); }
        if (passInput) { passInput.value = ''; }

        function attemptLogin(e) {
            if (e) e.preventDefault();
            var user = userInput ? userInput.value.trim() : '';
            var pass = passInput ? passInput.value.trim() : '';
            var userData = CONFIG.USERS[user];

            if (userData && userData.password === pass) {
                currentUser = Object.assign({}, userData, { username: user });
                isAuthenticated = true;
                showToast(doc, 'ברוך הבא, ' + userData.name + '!', 'success');
                setTimeout(function () { navigateTo('live'); }, 500);
            } else {
                if (errorMsg) {
                    errorMsg.textContent = 'שם משתמש או סיסמה שגויים';
                    errorMsg.style.display = 'block';
                    errorMsg.style.color = '#e74c3c';
                }
                showToast(doc, 'פרטי התחברות שגויים', 'error');
            }
        }

        loginBtn.addEventListener('click', attemptLogin);
        doc.addEventListener('keydown', function (e) { if (e.key === 'Enter') attemptLogin(e); });
    }

    function createLoginForm(doc) {
        doc.body.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;min-height:100vh;background:linear-gradient(135deg,#1a1a2e,#16213e);font-family:\'Microsoft YaHei\',Arial;direction:rtl;"><div style="background:rgba(30,30,50,0.95);padding:40px 50px;border-radius:12px;border:2px solid #d90000;box-shadow:0 0 50px rgba(217,0,0,0.3);width:400px;"><div style="text-align:center;margin-bottom:30px;"><div style="font-size:48px;margin-bottom:10px;">📹</div><h1 style="color:#fff;font-size:24px;margin:0;">NVR System</h1><p style="color:#888;font-size:13px;">מערכת ניהול מצלמות אבטחה</p></div><div style="margin-bottom:20px;"><label style="color:#aaa;font-size:13px;display:block;margin-bottom:5px;">שם משתמש</label><input type="text" id="txtUserName" style="width:100%;padding:12px;background:#2a2a3e;border:1px solid #444;border-radius:6px;color:#fff;font-size:14px;box-sizing:border-box;" placeholder="הזן שם משתמש"></div><div style="margin-bottom:25px;"><label style="color:#aaa;font-size:13px;display:block;margin-bottom:5px;">סיסמה</label><input type="password" id="txtPassword" style="width:100%;padding:12px;background:#2a2a3e;border:1px solid #444;border-radius:6px;color:#fff;font-size:14px;box-sizing:border-box;" placeholder="הזן סיסמה"></div><button id="btnLogin" style="width:100%;padding:14px;background:linear-gradient(145deg,#d90000,#b00000);border:none;border-radius:6px;color:#fff;font-size:16px;cursor:pointer;font-weight:bold;">התחבר</button><div id="ErrorMsg" style="margin-top:15px;text-align:center;color:#e74c3c;font-size:13px;display:none;"></div></div></div>';
        initLogin(doc);
    }

    // ============================================================
    // NAVIGATION WIRING
    // ============================================================
    function wireNavigation(doc) {
        var navMap = { 'mu_live': 'live', 'mu_rec': 'record', 'mu_recBackUp': 'backup', 'mu_cfg': 'config', 'mu_cfgHome': 'config' };

        Object.keys(navMap).forEach(function (id) {
            var el = doc.getElementById(id);
            if (el) {
                el.style.cursor = 'pointer';
                el.addEventListener('click', function (e) {
                    e.preventDefault();
                    var route = navMap[id];
                    if (route === 'config' && !hasPermission('config')) { showAccessDenied(); return; }
                    navigateTo(route);
                });
            }
        });

        var logoutBtn = doc.getElementById('topLogOut');
        if (logoutBtn) {
            logoutBtn.style.cursor = 'pointer';
            logoutBtn.addEventListener('click', function () {
                currentUser = null;
                isAuthenticated = false;
                showToast(doc, 'התנתקת בהצלחה');
                setTimeout(function () { navigateTo('login'); }, 500);
            });
        }

        var pwdBtn = doc.getElementById('topChangePwd');
        if (pwdBtn) {
            pwdBtn.style.cursor = 'pointer';
            pwdBtn.addEventListener('click', function (e) {
                e.preventDefault();
                if (!hasPermission('password')) { showToast(doc, 'אין לך הרשאה לשנות סיסמה', 'error'); return; }
                showPasswordChangeDialog(doc);
            });
        }

        var userDisplay = doc.getElementById('topUserName');
        if (userDisplay && currentUser) userDisplay.textContent = currentUser.name;

        var localCfgBtn = doc.getElementById('divLocalCfg');
        if (localCfgBtn) {
            localCfgBtn.style.cursor = 'pointer';
            localCfgBtn.addEventListener('click', function () { showToast(doc, '⚙️ הגדרות מקומיות'); });
        }

        var logo = doc.getElementById('webNameImg');
        if (logo) {
            logo.style.cursor = 'pointer';
            logo.addEventListener('click', function () { navigateTo('live'); });
        }
    }

    function showPasswordChangeDialog(doc) {
        var dialog = doc.getElementById('pwd-dialog');
        if (dialog) dialog.remove();

        dialog = doc.createElement('div');
        dialog.id = 'pwd-dialog';
        dialog.innerHTML = '<div style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);z-index:10000;display:flex;justify-content:center;align-items:center;"><div style="background:#2a2a2a;border:2px solid #d90000;border-radius:10px;padding:30px;width:380px;direction:rtl;font-family:\'Microsoft YaHei\',Arial;"><h3 style="color:#fff;margin:0 0 20px 0;text-align:center;">שינוי סיסמה</h3><div style="margin-bottom:15px;"><label style="color:#aaa;font-size:13px;">סיסמה נוכחית</label><input type="password" id="oldPwd" style="width:100%;padding:10px;background:#333;border:1px solid #555;border-radius:4px;color:#fff;margin-top:5px;box-sizing:border-box;"></div><div style="margin-bottom:15px;"><label style="color:#aaa;font-size:13px;">סיסמה חדשה</label><input type="password" id="newPwd" style="width:100%;padding:10px;background:#333;border:1px solid #555;border-radius:4px;color:#fff;margin-top:5px;box-sizing:border-box;"></div><div style="margin-bottom:20px;"><label style="color:#aaa;font-size:13px;">אימות סיסמה</label><input type="password" id="confirmPwd" style="width:100%;padding:10px;background:#333;border:1px solid #555;border-radius:4px;color:#fff;margin-top:5px;box-sizing:border-box;"></div><div style="display:flex;gap:10px;"><button id="savePwdBtn" style="flex:1;padding:12px;background:#d90000;border:none;border-radius:4px;color:#fff;cursor:pointer;">שמור</button><button id="cancelPwdBtn" style="flex:1;padding:12px;background:#444;border:none;border-radius:4px;color:#fff;cursor:pointer;">ביטול</button></div></div></div>';
        doc.body.appendChild(dialog);

        doc.getElementById('cancelPwdBtn').addEventListener('click', function () { dialog.remove(); });
        doc.getElementById('savePwdBtn').addEventListener('click', function () {
            var oldPwd = doc.getElementById('oldPwd').value;
            var newPwd = doc.getElementById('newPwd').value;
            var confirmPwd = doc.getElementById('confirmPwd').value;

            if (oldPwd !== currentUser.password) { showToast(doc, 'סיסמה נוכחית שגויה', 'error'); return; }
            if (newPwd !== confirmPwd) { showToast(doc, 'הסיסמאות אינן תואמות', 'error'); return; }
            if (newPwd.length < 4) { showToast(doc, 'סיסמה קצרה מדי', 'error'); return; }

            CONFIG.USERS[currentUser.username].password = newPwd;
            currentUser.password = newPwd;
            showToast(doc, 'הסיסמה שונתה בהצלחה!', 'success');
            dialog.remove();
        });
    }

    // ============================================================
    // LIVE VIEW INITIALIZATION
    // ============================================================
    function initLiveView(doc) {
        wireNavigation(doc);
        var camNames = CONFIG.CAMERAS.map(function (c) { return c.name; });
        setupCameraList(doc, camNames);
        setupVideoGrid(doc, camNames);
        setupGridButtons(doc);
        setupStreamSettings(doc);
        setupPTZControls(doc);
        setupRightPanelTabs(doc);
        setupQuickActions(doc);
        setupScreenControls(doc);
        setupCameraSearch(doc);
        setupLanguageToggle(doc);
        setupCameraStatus(doc);
        setupCameraViewToggle(doc);
        setupEventLegend(doc);
        setupPanelToggles(doc);
    }

    // Panel Toggles (Left/Right Sidebars)
    function handleSidebarToggle(doc) {
        if (doc.getElementById('liveView')) {
            setGridLayout(doc, currentGridLayout);
        } else if (doc.getElementById('divRecOCX')) {
            // In record view, we might need to trigger timeline or video area resize
            const timeline = doc.getElementById('divTimeline');
            if (timeline && typeof timeline.onresize === 'function') timeline.onresize();
        }
    }

    function setupPanelToggles(doc) {
        var leftPanel = doc.getElementById('divLeft');
        var rightPanel = doc.getElementById('divRight');
        var centerPanel = doc.getElementById('divCenter');

        // Clean up any existing toggle buttons to avoid duplicates
        var oldBtns = doc.querySelectorAll('.panel-toggle-btn');
        oldBtns.forEach(b => b.remove());

        // Hide legacy toggle elements
        var legacyBtns = doc.querySelectorAll('#leftTop_close, #rightTop_close');
        legacyBtns.forEach(b => { b.style.setProperty('display', 'none', 'important'); });

        function createToggleButton(id, side, isVisible) {
            var btn = doc.createElement('div');
            btn.id = id;
            btn.className = 'panel-toggle-btn';
            btn.style.cssText = `
                position: fixed;
                top: 50%;
                ${side}: 0;
                transform: translateY(-50%);
                width: 25px;
                height: 80px;
                background: rgba(51, 51, 51, 0.9);
                color: #fff;
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 10000;
                border: 1px solid #555;
                border-radius: ${side === 'left' ? '0 8px 8px 0' : '8px 0 0 8px'};
                opacity: 0.8;
                transition: opacity 0.3s, background 0.3s;
                font-size: 18px;
            `;
            btn.innerHTML = side === 'left' ? (isVisible ? '◀' : '▶') : (isVisible ? '▶' : '◀');
            btn.onmouseover = () => { btn.style.opacity = '1'; btn.style.background = '#d90000'; };
            btn.onmouseout = () => { btn.style.opacity = '0.8'; btn.style.background = 'rgba(51, 51, 51, 0.9)'; };
            return btn;
        }

        if (leftPanel && centerPanel) {
            var leftToggle = createToggleButton('leftToggleBtn', 'left', true);
            leftPanel.appendChild(leftToggle);

            leftToggle.addEventListener('click', function (e) {
                e.stopPropagation();
                var isHidden = leftPanel.style.display === 'none';
                if (!isHidden) {
                    leftPanel.style.display = 'none';
                    centerPanel.style.left = '0';
                    var openBtn = createToggleButton('leftOpenBtn', 'left', false);
                    doc.body.appendChild(openBtn);
                    openBtn.onclick = () => {
                        leftPanel.style.display = 'block';
                        centerPanel.style.left = '261px';
                        openBtn.remove();
                        handleSidebarToggle(doc);
                    };
                }
                handleSidebarToggle(doc);
            });
        }

        if (rightPanel && centerPanel) {
            var rightToggle = createToggleButton('rightToggleBtn', 'right', true);
            rightPanel.appendChild(rightToggle);

            rightToggle.addEventListener('click', function (e) {
                e.stopPropagation();
                var isHidden = rightPanel.style.display === 'none';
                if (!isHidden) {
                    rightPanel.style.display = 'none';
                    centerPanel.style.right = '0';
                    var openBtn = createToggleButton('rightOpenBtn', 'right', false);
                    doc.body.appendChild(openBtn);
                    openBtn.onclick = () => {
                        rightPanel.style.display = 'block';
                        centerPanel.style.right = '260px';
                        openBtn.remove();
                        handleSidebarToggle(doc);
                    };
                }
                handleSidebarToggle(doc);
            });
        }
    }

    // Language Toggle (Hebrew/English)
    function setupLanguageToggle(doc) {
        var langType = doc.getElementById('langType');
        if (langType) {
            langType.style.cursor = 'pointer';
            langType.addEventListener('click', function () {
                currentLanguage = currentLanguage === 'he' ? 'en' : 'he';
                var langName = currentLanguage === 'he' ? 'עברית' : 'English';
                showToast(doc, '🌐 ' + (currentLanguage === 'he' ? 'שפה: ' : 'Language: ') + langName);
                // Update direction for RTL/LTR
                doc.body.style.direction = currentLanguage === 'he' ? 'rtl' : 'ltr';
            });
        }
    }

    // Camera Status Display (Online/Offline/Total)
    function setupCameraStatus(doc) {
        var chlStat = doc.getElementById('chlStat');
        var chlOnlineStat = doc.getElementById('chlOnlineStat');
        var chlTotalStat = doc.getElementById('chlTotalStat');

        // Simulate random camera status
        cameraStatus.online = 3 + Math.floor(Math.random() * 2); // 3-4 online
        cameraStatus.offline = 4 - cameraStatus.online;
        cameraStatus.total = 4;

        if (chlOnlineStat) {
            chlOnlineStat.textContent = cameraStatus.online;
            chlOnlineStat.title = 'מצלמות מחוברות';
        }
        if (chlTotalStat) {
            chlTotalStat.textContent = cameraStatus.total;
            chlTotalStat.title = 'סה"כ מצלמות';
        }
        if (chlStat) {
            chlStat.style.cursor = 'pointer';
            chlStat.addEventListener('click', function () {
                showToast(doc, '📊 מצלמות: ' + cameraStatus.online + '/' + cameraStatus.total + ' מחוברות');
            });
        }
    }

    // Camera View Mode Toggle (Tree/List)
    function setupCameraViewToggle(doc) {
        var muChlTree = doc.getElementById('muChlTree');
        var muChlView = doc.getElementById('muChlView');
        var chlList = doc.getElementById('chlList');
        var chlListPL = doc.getElementById('chlListPL');

        if (muChlTree) {
            muChlTree.style.cursor = 'pointer';
            muChlTree.addEventListener('click', function () {
                cameraViewMode = 'tree';
                muChlTree.classList.add('selected');
                if (muChlView) muChlView.classList.remove('selected');
                showToast(doc, '🌳 תצוגת עץ');
                // In tree mode, show hierarchical structure
                if (chlListPL) chlListPL.classList.add('tree-view');
            });
        }

        if (muChlView) {
            muChlView.style.cursor = 'pointer';
            muChlView.addEventListener('click', function () {
                cameraViewMode = 'list';
                muChlView.classList.add('selected');
                if (muChlTree) muChlTree.classList.remove('selected');
                showToast(doc, '📋 תצוגת רשימה');
                if (chlListPL) chlListPL.classList.remove('tree-view');
            });
        }
    }

    // Event Legend Display
    function setupEventLegend(doc) {
        var divRecEventLegend = doc.getElementById('divRecEventLegend');
        if (divRecEventLegend) {
            divRecEventLegend.innerHTML = '<div style="display:flex;gap:15px;padding:5px;font-size:11px;color:#aaa;direction:rtl;"><span><span style="display:inline-block;width:12px;height:12px;background:#27ae60;border-radius:2px;margin-left:5px;vertical-align:middle;"></span>הקלטה רציפה</span><span><span style="display:inline-block;width:12px;height:12px;background:#e74c3c;border-radius:2px;margin-left:5px;vertical-align:middle;"></span>אירוע</span><span><span style="display:inline-block;width:12px;height:12px;background:#3498db;border-radius:2px;margin-left:5px;vertical-align:middle;"></span>תנועה</span></div>';
        }
    }

    function setupCameraList(doc, camNames) {
        var chlList = doc.getElementById('objChlList');
        if (!chlList) return;

        var rows = chlList.querySelectorAll('.listbox_row');
        rows.forEach(function (row, idx) {
            var span = row.querySelector('.valueTd');
            if (span && span.textContent.trim()) camNames[idx] = span.textContent.trim();
            row.style.cursor = 'pointer';
            row.addEventListener('click', function () {
                selectedCamIndex = idx;
                showToast(doc, 'נבחרה: ' + camNames[idx]);
                highlightTreeRow(doc, idx);
                highlightScreenSlot(doc, idx);
            });
            row.addEventListener('dblclick', function () { selectedCamIndex = idx; setGridLayout(doc, 1); });
        });
    }

    function setupVideoGrid(doc, camNames) {
        var container = doc.getElementById('liveWasmContainer');
        if (!container) return;

        var screenItems = container.querySelectorAll('.screen-item__wrap');
        screenItems.forEach(function (slot, index) {
            slot.innerHTML = '';
            slot.style.cssText += 'background:#000;border:2px solid #333;box-sizing:border-box;position:relative;overflow:hidden;';
            var canvas = createSimulatedCamera(doc, camNames[index] || 'CAM ' + (index + 1), false, index);
            slot.appendChild(canvas);
            slot.addEventListener('click', function () { selectedCamIndex = index; highlightTreeRow(doc, index); highlightScreenSlot(doc, index); });
            slot.addEventListener('dblclick', function () { selectedCamIndex = index; setGridLayout(doc, 1); });
        });
    }

    function setupGridButtons(doc) {
        ['seg_1', 'seg_4', 'seg_9', 'seg_16'].forEach(function (id) {
            var btn = doc.getElementById(id);
            if (btn) {
                btn.style.cursor = 'pointer';
                btn.classList.remove('disabled');
                btn.addEventListener('click', function () {
                    var count = parseInt(id.split('_')[1]) || 4;
                    setGridLayout(doc, count);
                });
            }
        });
    }

    function setupScreenControls(doc) {
        // OSD switch removed per user request

        var fullscreenBtn = doc.getElementById('full_screen');
        if (fullscreenBtn) {
            fullscreenBtn.style.cursor = 'pointer';
            fullscreenBtn.addEventListener('click', function () {
                var container = doc.getElementById('liveWasmContainer') || doc.getElementById('divRecOCX');
                if (container) {
                    if (!isFullscreen) {
                        if (container.requestFullscreen) container.requestFullscreen();
                        else if (container.webkitRequestFullscreen) container.webkitRequestFullscreen();
                    } else {
                        if (doc.exitFullscreen) doc.exitFullscreen();
                        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
                    }
                    isFullscreen = !isFullscreen;
                    showToast(doc, isFullscreen ? '🖥️ מסך מלא' : '🖥️ יציאה ממסך מלא');
                }
            });
        }

        var recAllBtn = doc.getElementById('remote_rec_all_chl');
        if (recAllBtn) {
            recAllBtn.style.cursor = 'pointer';
            var allRecording = false;
            recAllBtn.addEventListener('click', function () {
                allRecording = !allRecording;
                recAllBtn.classList.toggle('on', allRecording);
                CONFIG.CAMERAS.forEach(function (_, idx) { manualRecording[idx] = allRecording; });
                showToast(doc, allRecording ? '🔴 הקלטה ידנית פעילה בכל הערוצים' : '⏹️ הקלטה ידנית הופסקה', 'success');
            });
        }

        var viewAllBtn = doc.getElementById('view_all_chl');
        if (viewAllBtn) {
            viewAllBtn.style.cursor = 'pointer';
            viewAllBtn.addEventListener('click', function () { setGridLayout(doc, 4); showToast(doc, '📺 תצוגת כל המצלמות'); });
        }

        var alarmBtn = doc.getElementById('manual_trigger_alarm');
        if (alarmBtn) {
            alarmBtn.style.cursor = 'pointer';
            alarmBtn.addEventListener('click', function () { showToast(doc, '🚨 התראה ידנית הופעלה!', 'error'); });
        }
    }

    function setupCameraSearch(doc) {
        var searchInput = doc.getElementById('txtSearchChl');
        var searchBtn = doc.getElementById('btnSearchChl');
        var refreshBtn = doc.getElementById('btnRefreshChl');
        var chlList = doc.getElementById('objChlList');

        if (searchBtn && searchInput) {
            searchBtn.style.cursor = 'pointer';
            searchBtn.addEventListener('click', function () {
                var query = searchInput.value.toLowerCase().trim();
                if (!query) { showToast(doc, 'הזן טקסט לחיפוש'); return; }
                var rows = chlList ? chlList.querySelectorAll('.listbox_row') : [];
                var found = false;
                rows.forEach(function (row, idx) {
                    var name = CONFIG.CAMERAS[idx] ? CONFIG.CAMERAS[idx].name.toLowerCase() : '';
                    if (name.includes(query)) { row.style.display = ''; found = true; }
                    else { row.style.display = 'none'; }
                });
                showToast(doc, found ? '🔍 נמצאו תוצאות' : '🔍 לא נמצאו תוצאות', found ? 'success' : 'error');
            });
        }

        if (refreshBtn) {
            refreshBtn.style.cursor = 'pointer';
            refreshBtn.addEventListener('click', function () {
                if (searchInput) searchInput.value = '';
                var rows = chlList ? chlList.querySelectorAll('.listbox_row') : [];
                rows.forEach(function (row) { row.style.display = ''; });
                showToast(doc, '🔄 הרשימה רועננה', 'success');
            });
        }
    }

    function setupStreamSettings(doc) {
        var btnApply = doc.getElementById('btnApply');
        if (btnApply) {
            btnApply.classList.remove('disabled');
            btnApply.style.cursor = 'pointer';
            btnApply.addEventListener('click', function () {
                var res = doc.getElementById('cboResolution');
                var fps = doc.getElementById('cboFrameRate');
                var bitrate = doc.getElementById('cboVideoQuality');
                showToast(doc, 'הגדרות עודכנו: ' + (res ? res.value : '1920x1080') + ' @ ' + (fps ? fps.value : '12') + 'FPS', 'success');
            });
        }

        var mainStream = doc.getElementById('mainStream');
        var subStream = doc.getElementById('subStream');
        if (mainStream && subStream) {
            [mainStream, subStream].forEach(function (btn) {
                btn.style.cursor = 'pointer';
                btn.addEventListener('click', function () {
                    mainStream.classList.remove('selected');
                    subStream.classList.remove('selected');
                    btn.classList.add('selected');
                    showToast(doc, 'זרם: ' + (btn.textContent || btn.id));
                });
            });
        }
    }

    function setupPTZControls(doc) {
        var ptzMap = { 'Ptz_U': '⬆️ למעלה', 'Ptz_D': '⬇️ למטה', 'Ptz_L': '⬅️ שמאלה', 'Ptz_R': '➡️ ימינה', 'zoomIn': '🔍+ זום', 'zoomOut': '🔍- זום', 'focusIn': '📷+ פוקוס', 'focusOut': '📷- פוקוס' };
        Object.keys(ptzMap).forEach(function (id) {
            var btn = doc.getElementById(id);
            if (btn) {
                btn.style.cursor = 'pointer';
                btn.classList.remove('disabled');
                btn.addEventListener('mousedown', function () { showToast(doc, 'PTZ: ' + ptzMap[id]); });
            }
        });
    }

    function setupRightPanelTabs(doc) {
        var tabs = [{ btn: 'muCmd', panel: 'chlCmd', name: 'פעולה' }, { btn: 'muLens', panel: 'lensCtrl', name: 'עדשה' }, { btn: 'muPtz', panel: 'ptz', name: 'PTZ' }];

        tabs.forEach(function (tab) {
            var btnEl = doc.getElementById(tab.btn);
            var panelEl = doc.getElementById(tab.panel);
            if (btnEl) {
                btnEl.classList.remove('disabled');
                btnEl.style.cursor = 'pointer';
                btnEl.addEventListener('click', function () {
                    tabs.forEach(function (t) {
                        var b = doc.getElementById(t.btn);
                        var p = doc.getElementById(t.panel);
                        if (b) b.classList.remove('selected');
                        if (p) { p.style.display = 'none'; p.classList.add('sf-hidden'); }
                    });
                    btnEl.classList.add('selected');
                    if (panelEl) { panelEl.style.display = 'block'; panelEl.classList.remove('sf-hidden'); populatePanelContent(doc, tab.btn, panelEl); }
                    showToast(doc, '📋 ' + tab.name);
                });
            }
        });
    }

    function populatePanelContent(doc, tabId, panel) {
        if (tabId === 'muLens' && !panel.querySelector('.lens-ctrl-init')) {
            panel.innerHTML = '<div class="lens-ctrl-init" style="padding:20px;color:#ccc;text-align:center;direction:rtl;"><h4 style="color:#fff;margin-bottom:15px;">בקרת עדשה</h4><div style="margin-bottom:20px;"><label style="display:block;margin-bottom:10px;">פוקוס</label><button class="lens-btn" style="margin:5px;background:#333;color:#fff;border:1px solid #555;padding:8px 15px;cursor:pointer;border-radius:4px;">קרוב</button><button class="lens-btn" style="margin:5px;background:#333;color:#fff;border:1px solid #555;padding:8px 15px;cursor:pointer;border-radius:4px;">אוטו</button><button class="lens-btn" style="margin:5px;background:#333;color:#fff;border:1px solid #555;padding:8px 15px;cursor:pointer;border-radius:4px;">רחוק</button></div><div><label style="display:block;margin-bottom:10px;">זום</label><input type="range" min="1" max="20" value="1" style="width:80%;"></div></div>';
            panel.querySelectorAll('.lens-btn').forEach(function (btn) { btn.addEventListener('click', function () { showToast(doc, 'עדשה: ' + btn.textContent); }); });
        }

        if (tabId === 'muPtz' && !panel.querySelector('.ptz-ctrl-init')) {
            var directions = ['↖', '↑', '↗', '←', '●', '→', '↙', '↓', '↘'];
            panel.innerHTML = '<div class="ptz-ctrl-init" style="padding:20px;text-align:center;"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;max-width:150px;margin:0 auto;">' + directions.map(function (d) { return '<button class="ptz-d" style="background:#333;color:#fff;border:1px solid #555;width:45px;height:45px;cursor:pointer;border-radius:4px;font-size:18px;">' + d + '</button>'; }).join('') + '</div><div style="margin-top:20px;"><button class="ptz-z" style="background:#444;color:#fff;border:1px solid #666;padding:8px 15px;margin:0 5px;cursor:pointer;border-radius:4px;">🔍+ Zoom</button><button class="ptz-z" style="background:#444;color:#fff;border:1px solid #666;padding:8px 15px;margin:0 5px;cursor:pointer;border-radius:4px;">🔍- Zoom</button></div></div>';
            panel.querySelectorAll('.ptz-d, .ptz-z').forEach(function (btn) {
                btn.addEventListener('mouseenter', function () { btn.style.background = '#d90000'; });
                btn.addEventListener('mouseleave', function () { btn.style.background = btn.classList.contains('ptz-z') ? '#444' : '#333'; });
                btn.addEventListener('click', function () { showToast(doc, 'PTZ: ' + btn.textContent); });
            });
        }
    }

    function setupQuickActions(doc) {
        function getActiveContainer() {
            var items = doc.querySelectorAll('.screen-item__wrap');
            if (items.length === 0) return doc.getElementById('divRecOCX');
            return items.length === 1 ? items[0] : (items[selectedCamIndex] || items[0]);
        }

        var snapBtn = doc.getElementById('Snap');
        if (snapBtn) {
            snapBtn.style.cursor = 'pointer';
            snapBtn.addEventListener('click', function () {
                var camName = CONFIG.CAMERAS[selectedCamIndex] ? CONFIG.CAMERAS[selectedCamIndex].name : 'CAM' + (selectedCamIndex + 1);
                var container = getActiveContainer();
                if (container) {
                    var video = container.querySelector('video');
                    if (video && video.readyState >= 2) {
                        var canvas = doc.createElement('canvas');
                        canvas.width = video.videoWidth || 1920;
                        canvas.height = video.videoHeight || 1080;
                        var ctx = canvas.getContext('2d');
                        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                        var dataUrl = canvas.toDataURL('image/jpeg');
                        var a = doc.createElement('a');
                        a.href = dataUrl;
                        a.download = 'snapshot_' + camName + '_' + new Date().getTime() + '.jpg';
                        a.click();
                        showToast(doc, '📸 צילום נשמר - ' + camName, 'success');
                        return;
                    }
                }
                showToast(doc, '📸 לא ניתן לצלם וידאו כרגע', 'error');
            });
        }

        var closeImgBtn = doc.getElementById('CloseImg');
        if (closeImgBtn) { closeImgBtn.style.cursor = 'pointer'; closeImgBtn.addEventListener('click', function () { 
            var container = getActiveContainer();
            if (container) {
                var video = container.querySelector('video');
                if (video) {
                    video.style.opacity = video.style.opacity === '0' ? '1' : '0';
                    showToast(doc, video.style.opacity === '0' ? '🖼️ תמונה הוסתרה' : '🖼️ תמונה מוצגת');
                    return;
                }
            }
            showToast(doc, '🖼️ תמונה נסגרה'); 
        }); }

        var recBtn = doc.getElementById('StartRemoteRec');
        if (recBtn) {
            recBtn.style.cursor = 'pointer';
            recBtn.addEventListener('click', function () {
                var isRec = manualRecording[selectedCamIndex] || false;
                manualRecording[selectedCamIndex] = !isRec;
                recBtn.classList.toggle('on', !isRec);
                showToast(doc, !isRec ? '🔴 הקלטה ידנית החלה' : '⏹️ הקלטה ידנית הופסקה', 'success');
            });
        }

        var magnifyBtn = doc.getElementById('Magnify');
        if (magnifyBtn) { magnifyBtn.style.cursor = 'pointer'; magnifyBtn.addEventListener('click', function () { 
            var container = getActiveContainer();
            if (container) {
                var video = container.querySelector('video');
                if (video) {
                    var currentScale = parseFloat(video.getAttribute('data-scale') || '1');
                    currentScale = Math.min(currentScale + 0.5, 5);
                    video.setAttribute('data-scale', currentScale.toString());
                    video.style.transform = 'scale(' + currentScale + ')';
                }
            }
            showToast(doc, '🔍+ זום דיגיטלי'); 
        }); }

        var minifyBtn = doc.getElementById('Minify');
        if (minifyBtn) { minifyBtn.style.cursor = 'pointer'; minifyBtn.addEventListener('click', function () { 
            var container = getActiveContainer();
            if (container) {
                var video = container.querySelector('video');
                if (video) {
                    var currentScale = parseFloat(video.getAttribute('data-scale') || '1');
                    currentScale = Math.max(currentScale - 0.5, 1);
                    video.setAttribute('data-scale', currentScale.toString());
                    video.style.transform = 'scale(' + currentScale + ')';
                }
            }
            showToast(doc, '🔍- זום דיגיטלי'); 
        }); }

        var origBtn = doc.getElementById('OriginalDisplay');
        if (origBtn) {
            origBtn.style.cursor = 'pointer';
            origBtn.addEventListener('click', function () {
                var isFill = origBtn.classList.contains('fill-mode');
                origBtn.classList.toggle('fill-mode');
                var currentContainer = getActiveContainer();
                if(currentContainer) {
                    var video = currentContainer.querySelector('video');
                    if(video) {
                        video.style.objectFit = isFill ? 'contain' : 'fill';
                        video.setAttribute('data-scale', '1');
                        video.style.transform = 'scale(1)';
                    }
                }
                showToast(doc, isFill ? '📐 פרופורציה מקורית' : '📐 מתיחה למסך מלא');
            });
        }

        var osdBtn = doc.getElementById('osd_switch');
        if (osdBtn) {
            osdBtn.style.cursor = 'pointer';
            osdBtn.addEventListener('click', function () {
                var isOn = osdBtn.classList.contains('on');
                osdBtn.classList.toggle('on');
                
                var containers = doc.querySelectorAll('.screen-item__wrap');
                containers.forEach(function(container, index) {
                    var osdWrap = container.querySelector('.overlay-osd-wrap');
                    if (!osdWrap) {
                        osdWrap = doc.createElement('div');
                        osdWrap.className = 'overlay-osd-wrap';
                        osdWrap.style.position = 'absolute';
                        osdWrap.style.top = '0';
                        osdWrap.style.left = '0';
                        osdWrap.style.width = '100%';
                        osdWrap.style.height = '100%';
                        osdWrap.style.pointerEvents = 'none';
                        osdWrap.style.zIndex = '10';
                        
                        var camNameEl = doc.createElement('div');
                        camNameEl.className = 'osd-cam-name';
                        camNameEl.style.position = 'absolute';
                        camNameEl.style.top = '10px';
                        camNameEl.style.left = '10px';
                        camNameEl.style.color = '#fff';
                        camNameEl.style.textShadow = '1px 1px 2px #000';
                        camNameEl.style.fontSize = '18px';
                        camNameEl.style.fontWeight = 'bold';
                        camNameEl.innerText = CONFIG.CAMERAS[index] ? CONFIG.CAMERAS[index].name : 'CAM' + (index + 1);
                        osdWrap.appendChild(camNameEl);
                        
                        var timeEl = doc.createElement('div');
                        timeEl.className = 'osd-time';
                        timeEl.style.position = 'absolute';
                        timeEl.style.bottom = '10px';
                        timeEl.style.right = '10px';
                        timeEl.style.color = '#fff';
                        timeEl.style.textShadow = '1px 1px 2px #000';
                        timeEl.style.fontSize = '18px';
                        timeEl.style.fontWeight = 'bold';
                        osdWrap.appendChild(timeEl);
                        
                        container.appendChild(osdWrap);
                        
                        // Update time every second
                        setInterval(function() {
                            var now = new Date();
                            var yyyy = now.getFullYear();
                            var padding = function(n) { return n < 10 ? '0' + n : n; };
                            var mm = padding(now.getMonth() + 1);
                            var dd = padding(now.getDate());
                            var hh = padding(now.getHours());
                            var min = padding(now.getMinutes());
                            var ss = padding(now.getSeconds());
                            timeEl.innerText = yyyy + '-' + mm + '-' + dd + ' ' + hh + ':' + min + ':' + ss;
                        }, 1000);
                    }
                    osdWrap.style.display = isOn ? 'none' : 'block';
                });
                
                showToast(doc, isOn ? 'הסתרת OSD' : 'הצגת OSD');
            });
        }

        var audioContainer = doc.getElementById('audioCtrlContainer');
        if (audioContainer) {
            audioContainer.classList.remove('disabled');
            audioContainer.style.cursor = 'pointer';
            var voiceIcon = audioContainer.querySelector('.voice-icon');
            if (voiceIcon) {
                voiceIcon.addEventListener('click', function () {
                    audioMuted = !audioMuted;
                    voiceIcon.classList.toggle('off', audioMuted);
                    var currentContainer = doc.querySelectorAll('.screen-item__wrap')[selectedCamIndex];
                    if(currentContainer) {
                        var video = currentContainer.querySelector('video');
                        if(video) video.muted = audioMuted;
                    }
                    showToast(doc, audioMuted ? '🔇 שמע מושתק' : '🔊 שמע פעיל');
                });
            }
        }
    }

    function setGridLayout(doc, count) {
        var container = doc.getElementById('liveWasmContainer') || doc.getElementById('divRecOCX');
        if (!container) return;

        var parentWrap = container.querySelector('.screen-parent__wrap') || container;
        currentGridLayout = count;
        var items = container.querySelectorAll('.screen-item__wrap');
        doc.querySelectorAll('[id^="seg_"]').forEach(function (btn) { btn.classList.remove('selected'); });
        var activeBtn = doc.getElementById('seg_' + count);
        if (activeBtn) activeBtn.classList.add('selected');

        var containerWidth = container.clientWidth;
        var containerHeight = container.clientHeight;

        if (count === 1) {
            var itemWidth = containerWidth;
            var itemHeight = itemWidth * (9 / 16);
            if (itemHeight > containerHeight) {
                itemHeight = containerHeight;
                itemWidth = itemHeight * (16 / 9);
            }

            items.forEach(function (item, idx) {
                if (idx === selectedCamIndex) {
                    item.style.display = 'block';
                    item.style.width = itemWidth + 'px';
                    item.style.height = itemHeight + 'px';
                    item.style.position = 'absolute';
                    item.style.left = '50%';
                    item.style.top = '50%';
                    item.style.transform = 'translate(-50%, -50%)';
                    item.style.float = 'none';
                } else {
                    item.style.display = 'none';
                }
            });
        } else {
            var cols = Math.ceil(Math.sqrt(count));
            var rows = Math.ceil(count / cols);

            var itemWidth = containerWidth / cols;
            var itemHeight = itemWidth * (9 / 16);

            if (itemHeight * rows > containerHeight) {
                itemHeight = containerHeight / rows;
                itemWidth = itemHeight * (16 / 9);
            }

            var gridWidth = itemWidth * cols;
            var gridHeight = itemHeight * rows;

            if (parentWrap !== container) {
                parentWrap.style.width = gridWidth + 'px';
                parentWrap.style.height = gridHeight + 'px';
                parentWrap.style.position = 'absolute';
                parentWrap.style.left = '50%';
                parentWrap.style.top = '50%';
                parentWrap.style.transform = 'translate(-50%, -50%)';
            }

            items.forEach(function (item, idx) {
                if (idx < count) {
                    item.style.display = 'block';
                    item.style.width = itemWidth + 'px';
                    item.style.height = itemHeight + 'px';
                    item.style.float = 'left';
                    item.style.position = 'relative';
                    item.style.left = '0';
                    item.style.top = '0';
                    item.style.transform = 'none';
                } else {
                    item.style.display = 'none';
                }
            });
        }
    }

    function highlightTreeRow(doc, index) {
        var rows = doc.querySelectorAll('.listbox_row');
        rows.forEach(function (r) { r.style.backgroundColor = ''; });
        if (rows[index]) rows[index].style.backgroundColor = 'rgba(217,0,0,0.3)';
    }

    function highlightScreenSlot(doc, index) {
        var items = doc.querySelectorAll('.screen-item__wrap');
        items.forEach(function (i) { i.style.borderColor = '#333'; });
        if (items[index]) items[index].style.borderColor = '#d90000';
        if (currentGridLayout === 1) setGridLayout(doc, 1);
    }

    // ============================================================
    // RECORD/PLAYBACK VIEW
    // ============================================================
    function initRecordView(doc) {
        wireNavigation(doc);
        
        // Inject UI fixes specific to the Record page
        var style = doc.createElement('style');
        style.innerHTML = `
            /* Center and symmetrical playback controls */
            #divRecCtrl_Center {
                left: 50% !important;
                transform: translateX(-50%) !important;
                width: auto !important;
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
            }
            #divRecCtrl_Center > div, #divRecCtrl_Center > .ctrl_2, #divRecCtrl_Center > .ctrl_3 {
                float: none !important;
                margin-top: 0 !important;
                margin-left: 10px !important;
                margin-right: 10px !important;
            }
            /* Move OSD button down on Record page */
            #osd_switch {
                position: absolute !important;
                bottom: 80px !important;
                right: 20px !important;
                z-index: 100 !important;
            }
        `;
        doc.head.appendChild(style);

        var playbackArea = doc.getElementById('divRecOCX');
        if (playbackArea) {
            playbackArea.innerHTML = '';
            playbackArea.style.background = '#000';
            var placeholder = doc.createElement('div');
            placeholder.style.cssText = 'color:#666;text-align:center;padding-top:25%;font-size:18px;font-family:"Microsoft YaHei",Arial;direction:rtl;';
            placeholder.innerHTML = '<div style="font-size:48px;margin-bottom:20px;">📹</div><div>נטעין נתונים...</div>';
            playbackArea.appendChild(placeholder);
        }

        loadHistoryManifest().then(function () {
            if (playbackArea) {
                playbackArea.innerHTML = '';
                var readyPlaceholder = doc.createElement('div');
                readyPlaceholder.style.cssText = 'color:#666;text-align:center;padding-top:25%;font-size:18px;font-family:"Microsoft YaHei",Arial;direction:rtl;';
                readyPlaceholder.innerHTML = '<div style="font-size:48px;margin-bottom:20px;">📹</div><div>בחר תאריך ומצלמה, ולחץ על "חיפוש"</div>';
                playbackArea.appendChild(readyPlaceholder);
            }
            setupRecordCameraList(doc);
            setupSearchButton(doc);
            setupPlaybackControls(doc);
            setupCalendar(doc);
            setupEventFilters(doc);
            setupTimeline(doc);
            setupExportButtons(doc);
            setupRecordGridButtons(doc);
            setupScreenControls(doc);
            setupEventLegend(doc);
            setupLeftBottomMenu(doc);
            setupRightPanelTabs(doc);
            setupQuickActions(doc);
            setupPanelToggles(doc);
        });
    }

    function loadHistoryManifest() {
        return fetch(CONFIG.VIDEOS.history + 'manifest.json')
            .then(res => res.json())
            .then(data => {
                historyManifest = data.map(item => ({
                    filename: item.filename,
                    cameraName: item.cameraName,
                    start: new Date(item.startTime),
                    end: new Date(item.endTime),
                    url: '/videos/history/' + item.filename
                }));

                const cams = CONFIG.CAMERAS.map(c => c.name); 
                recordedSegments = data.map(m => ({
                    camera: cams.indexOf(m.cameraName) !== -1 ? cams.indexOf(m.cameraName) : 0,
                    start: new Date(m.startTime),
                    end: new Date(m.endTime),
                    type: 'continuous'
                }));

                historyFiles = data.map(m => ({
                    filename: m.filename,
                    camera: cams.indexOf(m.cameraName) !== -1 ? cams.indexOf(m.cameraName) : 0,
                    start: new Date(m.startTime),
                    end: new Date(m.endTime),
                    type: 'continuous',
                    size: m.sizeBytes ? (m.sizeBytes / (1024 * 1024)) : Math.floor((m.durationMs || 600000) / 1000 * 0.1)
                }));
                
                console.log('Loaded ' + historyManifest.length + ' history records.');
                
                if (historyManifest.length > 0) {
                    var latestRec = historyManifest.reduce((latest, current) => {
                        return current.start > latest.start ? current : latest;
                    });
                    
                    var today = new Date();
                    var hasRecToday = historyManifest.some(rec => 
                        rec.start.getDate() === today.getDate() && 
                        rec.start.getMonth() === today.getMonth() && 
                        rec.start.getFullYear() === today.getFullYear()
                    );
                    
                    if (!hasRecToday) {
                        currentCalDate = new Date(latestRec.start);
                        playbackTime = new Date(latestRec.start);
                        playbackTime.setHours(0, 0, 0, 0);
                    }
                }
            })
            .catch(err => {
                console.error('Failed to load history manifest:', err);
                historyManifest = [];
            });
    }

    // Left Bottom Menu (Record View)
    function setupLeftBottomMenu(doc) {
        var leftBottomMenu = doc.getElementById('leftBottomMenu');
        if (leftBottomMenu) {
            // Add quick action buttons for record view
            var buttons = leftBottomMenu.querySelectorAll('button, .btn, [class*="btn"]');
            buttons.forEach(function (btn) {
                btn.style.cursor = 'pointer';
                btn.addEventListener('click', function () {
                    showToast(doc, '📋 ' + (btn.textContent || btn.title || 'פעולה'));
                });
            });
        }
    }

    function setupRecordCameraList(doc) {
        var chlList = doc.getElementById('objChlList');
        if (!chlList) return;
        var rows = chlList.querySelectorAll('.listbox_row');

        // Read actual camera names from the HTML DOM (these match the manifest)
        docCameraNames = [];
        rows.forEach(function (row) {
            var span = row.querySelector('.valueTd');
            docCameraNames.push(span ? span.textContent.trim() : '');
        });
        
        // Initialize selectedCameras to only allowed cameras ("כניסה")
        selectedCameras = [];
        docCameraNames.forEach(function (name, i) {
            if (name === 'כניסה') selectedCameras.push(i);
        });

        rows.forEach(function (row, idx) {
            row.style.cursor = 'pointer';
            var camName = docCameraNames[idx];
            var isAllowed = camName === 'כניסה';
            
            var checkbox = row.querySelector('input[type="checkbox"]');
            if (checkbox) {
                checkbox.checked = isAllowed;
                checkbox.addEventListener('change', function (e) {
                    if (!isAllowed) {
                        checkbox.checked = false;
                        showToast(doc, '❌ אין הרשאה', 'error');
                        return;
                    }
                    if (checkbox.checked) { if (selectedCameras.indexOf(idx) === -1) selectedCameras.push(idx); }
                    else { selectedCameras = selectedCameras.filter(function (c) { return c !== idx; }); }
                });
            }
            
            row.addEventListener('click', function (e) {
                if (e.target.type !== 'checkbox') {
                    if (!isAllowed) {
                        showToast(doc, '❌ אין הרשאה', 'error');
                        return;
                    }
                    selectedCamIndex = idx;
                    highlightTreeRow(doc, idx);
                    showToast(doc, 'נבחרה מצלמה: ' + (docCameraNames[idx] || 'CAM ' + (idx + 1)));
                }
            });
        });

        var chooseAllInput = doc.getElementById('chooseAllInput');
        if (chooseAllInput) {
            // Only check if all allowed cameras are selected
            var allAllowedSelected = docCameraNames.every(function(name, i) {
                return name !== 'כניסה' || selectedCameras.indexOf(i) !== -1;
            });
            chooseAllInput.checked = allAllowedSelected;
            
            chooseAllInput.addEventListener('change', function () {
                if (chooseAllInput.checked) {
                    // Only select allowed cameras
                    selectedCameras = [];
                    docCameraNames.forEach(function(name, i) {
                        if (name === 'כניסה') selectedCameras.push(i);
                    });
                } else {
                    selectedCameras = [];
                }
                
                rows.forEach(function (row, i) {
                    var cb = row.querySelector('input[type="checkbox"]');
                    if (cb) {
                        var isEntrance = docCameraNames[i] === 'כניסה';
                        cb.checked = isEntrance && chooseAllInput.checked;
                    }
                });
            });
        }
    }

    function setupSearchButton(doc) {
        var btnSearch = doc.getElementById('btnSearch');
        var btnPlay = doc.getElementById('btnPlay');

        if (btnSearch) {
            btnSearch.classList.remove('disabled');
            btnSearch.style.cursor = 'pointer';
            btnSearch.addEventListener('click', function () {
                if (selectedCameras.length === 0) {
                    showToast(doc, '❌ לא נבחרו מצלמות לחיפוש', 'error');
                    return;
                }

                showToast(doc, '🔍 טוען קבצים...');
                btnSearch.classList.add('loading');
                var loadingEl = doc.getElementById('recSearchLoading');
                if (loadingEl) loadingEl.style.display = 'block';
                
                setTimeout(function () {
                    var hasRecording = checkForRecording();
                    btnSearch.classList.remove('loading');
                    if (loadingEl) loadingEl.style.display = 'none';
                    
                    if (hasRecording) {
                        showToast(doc, '✅ נמצאו הקלטות!', 'success');
                        var timeline = doc.getElementById('divRecTimeLine');
                        if (timeline) createVisualTimeline(doc, timeline);
                        createCalendarWidget(doc);
                    } else {
                        showNoRecordingMessage(doc);
                    }
                }, 1200); // Slightly longer for "wow" factor or realism
            });
        }

        if (btnPlay) {
            btnPlay.classList.remove('disabled');
            btnPlay.style.cursor = 'pointer';
            btnPlay.addEventListener('click', function () {
                if (isPlaying) { isPlaying = false; showToast(doc, '⏸ השהייה'); }
                else { isPlaying = true; showToast(doc, '▶️ ניגון'); }
            });
        }
    }

    function checkForRecording() {
        if (selectedCameras.length === 0) return false;
        
        // Check all selected cameras
        for (var i = 0; i < selectedCameras.length; i++) {
            var camIdx = selectedCameras[i];
            if (findRecordingForTime(camIdx, playbackTime)) return true;
        }
        return false;
    }

    function findRecordingForTime(camIndex, time) {
        // Use DOM-read camera names (which match the manifest) instead of CONFIG.CAMERAS
        var camName = docCameraNames[camIndex] || null;
        if (!camName) return null;

        var targetTime = time.getTime();
        // ONLY look for the recording that contains this exact time
        return historyManifest.find(function (rec) {
            return rec.cameraName === camName && rec.start.getTime() <= targetTime && rec.end.getTime() > targetTime;
        });
    }

    function showNoRecordingMessage(doc) {
        var playbackArea = doc.getElementById('divRecOCX');
        if (!playbackArea) return;
        playbackArea.innerHTML = '';
        var noRecMsg = doc.createElement('div');
        noRecMsg.style.cssText = 'color:#e74c3c;text-align:center;padding-top:25%;font-size:18px;font-family:"Microsoft YaHei",Arial;direction:rtl;';
        noRecMsg.innerHTML = '<div style="font-size:48px;margin-bottom:20px;">❌</div><div style="font-weight:bold;">לא נמצאה הקלטה</div><div style="color:#888;margin-top:10px;">אין הקלטה זמינה עבור התאריך והשעה שנבחרו</div>';
        playbackArea.appendChild(noRecMsg);
        showToast(doc, 'לא נמצאה הקלטה', 'error');
    }

    function setupPlaybackControls(doc) {
        var controls = {
            'btnPlay': { icon: '▶', label: 'ניגון', action: 'play' },
            'fwPlay': { icon: '▶/⏸', label: 'ניגון/השהייה', action: 'toggle_play' },
            'stop': { icon: '⏹', label: 'עצירה', action: 'stop' },
            'bkSpeed': { icon: '🐢', label: 'האטה', action: 'slowdown' },
            'fwSpeed': { icon: '🐇', label: 'האצה', action: 'speedup' },
            'nextFrame': { icon: '⏭', label: 'פריים הבא', action: 'nextframe' },
            'bk30s': { icon: '-30s', label: '30 שניות אחורה', action: 'back30' },
            'fw30s': { icon: '+30s', label: '30 שניות קדימה', action: 'forward30' }
        };

        Object.keys(controls).forEach(function (id) {
            var btn = doc.getElementById(id);
            if (btn) {
                btn.classList.remove('disabled');
                btn.style.cursor = 'pointer';
                btn.addEventListener('click', function () {
                    handlePlaybackControl(controls[id].action, doc);
                    showToast(doc, controls[id].icon + ' ' + controls[id].label);
                    updatePlaybackStatusDisplay(doc);
                });
            }
        });
    }

    function findNextRecording(currentTimeMs) {
        return historyManifest.filter(function (rec) {
            return rec.start.getTime() > currentTimeMs;
        }).sort(function (a, b) {
            return a.start.getTime() - b.start.getTime();
        })[0] || null;
    }

    function handlePlaybackControl(action, doc) {
        var videos = doc.querySelectorAll('#divRecOCX video');
        var needsFullReload = videos.length === 0;
        
        var oldTime = new Date(playbackTime);
        switch (action) {
            case 'play':
                isPlaying = true;
                if (needsFullReload) startPlayback(doc, false);
                break;
            case 'toggle_play':
                isPlaying = !isPlaying;
                if (isPlaying && needsFullReload) startPlayback(doc, false);
                break;
            case 'stop':
                isPlaying = false;
                playbackSpeed = 1;
                videos.forEach(function(v) {
                    v.pause();
                    v.currentTime = 0;
                });
                playbackTime.setHours(0, 0, 0, 0);
                var timeline = doc.getElementById('divRecTimeLine');
                if (timeline) createVisualTimeline(doc, timeline);
                break;
            case 'speedup':
                playbackSpeed = Math.min(playbackSpeed * 2, 8);
                isPlaying = true;
                break;
            case 'slowdown':
                playbackSpeed = Math.max(playbackSpeed / 2, 0.125);
                isPlaying = true;
                break;
            case 'back30':
                playbackTime = new Date(playbackTime.getTime() - 30000);
                break;
            case 'forward30':
                playbackTime = new Date(playbackTime.getTime() + 30000);
                break;
            case 'nextframe':
                isPlaying = false;
                playbackTime = new Date(playbackTime.getTime() + 100);
                break;
        }

        // Seek optimization: if we have videos, check if we can just seek instead of startPlayback
        if (['back30', 'forward30', 'nextframe'].indexOf(action) !== -1) {
            var canSeek = videos.length > 0;
            if (canSeek) {
                // Check if all cameras still have recordings at new time
                var camsToShow = selectedCameras.length > 0 ? selectedCameras : [selectedCamIndex];
                for (var i = 0; i < camsToShow.length; i++) {
                    var rec = findRecordingForTime(camsToShow[i], playbackTime);
                    if (!rec) { canSeek = false; break; }
                }
            }
            
            if (canSeek) {
                videos.forEach(function(v) {
                    var camIndex = parseInt(v.parentNode.getAttribute('data-cam-index'));
                    var recording = findRecordingForTime(camIndex, playbackTime);
                    if (recording) {
                        v.currentTime = (playbackTime.getTime() - recording.start.getTime()) / 1000;
                    }
                });
            } else {
                startPlayback(doc, true);
            }
        }
        
        // Immediate feedback for play/pause/speed
        videos.forEach(function(v) {
            if (isPlaying && v.paused) v.play().catch(function() {});
            else if (!isPlaying && !v.paused) v.pause();
            v.playbackRate = playbackSpeed;
        });
    }

    function updatePlaybackStatusDisplay(doc) {
        var playStatusTip = doc.getElementById('playStatusTip');
        if (playStatusTip) {
            var status = isPlaying ? '▶' : '⏸';
            if (playbackSpeed !== 1) status += ' x' + playbackSpeed;
            playStatusTip.textContent = status;
        }
        var fwPlay = doc.getElementById('fwPlay');
        if (fwPlay) {
            if (isPlaying) {
                fwPlay.classList.add('playing');
                fwPlay.style.background = 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'%23d90000\'%3E%3Cpath d=\'M6 19h4V5H6v14zm8-14v14h4V5h-4z\'/%3E%3C/svg%3E") no-repeat center center';
                fwPlay.style.backgroundSize = '20px';
            } else {
                fwPlay.classList.remove('playing');
                fwPlay.style.background = ''; // back to default play icon
            }
        }
    }

    var currentCalDate = new Date();

    function setupCalendar(doc) {
        var calendarDiv = doc.getElementById('divRecCalendar');
        if (!calendarDiv) return;

        createCalendarWidget(doc, calendarDiv);
    }

    function createCalendarWidget(doc, container) {
        var year = currentCalDate.getUTCFullYear();
        var month = currentCalDate.getUTCMonth();
        var firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay();
        var daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        var prevMonthDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
        var today = new Date();

        var html = '<div class="yt_calendar_header">';
        html += '<span class="yt_calendar_arrow-left" id="cal-prev-month" style="cursor:pointer">&lt;</span>';
        var mStr = (month + 1 < 10 ? '0' : '') + (month + 1);
        html += '<span class="yt_calendar_current-date">' + year + '-' + mStr + '</span>';
        html += '<span class="yt_calendar_arrow-right" id="cal-next-month" style="cursor:pointer">&gt;</span>';
        html += '</div>';

        html += '<div class="yt_calendar_week">';
        var weekdays = ["'א", "'ב", "'ג", "'ד", "'ה", "'ו", "'ש"];
        weekdays.forEach(function (d) {
            html += '<div class="yt_calendar_week_item" title="' + d + '">' + d + '</div>';
        });
        html += '</div>';

        // Add red class for days without recordings
        html += '<div class="yt_calendar_day_container">';

        // Show dots for ANY selected camera that has recordings (use DOM names matching manifest)
        var camsToShow = selectedCameras.length > 0 ? selectedCameras : [selectedCamIndex];
        var recordingDays = new Set();
        historyManifest.forEach(function (rec) {
            for (var ci = 0; ci < camsToShow.length; ci++) {
                var cn = docCameraNames[camsToShow[ci]] || '';
                if (rec.cameraName === cn && rec.start.getUTCMonth() === month && rec.start.getUTCFullYear() === year) {
                    recordingDays.add(rec.start.getUTCDate());
                    break;
                }
            }
        });

        var dayIdx = 0;
        var r = 0;
        html += '<div class="yt_calendar_day" data-rowindex="' + r + '">';

        for (var i = 0; i < firstDay; i++) {
            var pd = prevMonthDays - firstDay + 1 + i;
            html += '<div class="yt_calendar_day_item" iscurrmon="false"><span class="__yt_day">' + pd + '</span></div>';
            dayIdx++;
        }

        for (var day = 1; day <= daysInMonth; day++) {
            if (dayIdx % 7 === 0 && dayIdx > 0) {
                r++;
                html += '</div><div class="yt_calendar_day" data-rowindex="' + r + '">';
            }

            var isToday = (day === today.getDate() && month === today.getMonth() && year === today.getFullYear());
            var hasRec = recordingDays.has(day);

            var extraClass = '';
            if (isToday) extraClass += ' today';

            var markStyle = hasRec ? 'display:block;background-color:#d90000;width:4px;height:4px;border-radius:50%;margin:2px auto 0;' : 'display:none;';

            html += '<div class="yt_calendar_day_item' + extraClass + '" iscurrmon="true" style="cursor:pointer" data-day="' + day + '">';
            html += '<span class="__yt_day">' + day + '</span>';
            html += '<span class="__yt_mark" style="' + markStyle + '"></span>';
            html += '</div>';
            dayIdx++;
        }

        var nDay = 1;
        while (dayIdx % 7 !== 0) {
            html += '<div class="yt_calendar_day_item" iscurrmon="false"><span class="__yt_day">' + nDay + '</span></div>';
            nDay++;
            dayIdx++;
        }
        html += '</div></div>';

        container.innerHTML = html;

        var prevBtn = container.querySelector('#cal-prev-month');
        var nextBtn = container.querySelector('#cal-next-month');
        if (prevBtn) {
            prevBtn.addEventListener('click', function () {
                currentCalDate.setMonth(currentCalDate.getMonth() - 1);
                createCalendarWidget(doc, container);
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', function () {
                currentCalDate.setMonth(currentCalDate.getMonth() + 1);
                createCalendarWidget(doc, container);
            });
        }

        var days = container.querySelectorAll('.yt_calendar_day_item[iscurrmon="true"]');
        days.forEach(function (dayEl) {
            dayEl.addEventListener('click', function () {
                days.forEach(function (d) { d.classList.remove('selected'); });
                dayEl.classList.add('selected');
                var dayNum = parseInt(dayEl.getAttribute('data-day')) || today.getUTCDate();
                var selectedDate = new Date(Date.UTC(year, month, dayNum, 0, 0, 0));
                
                // Find first recording for this day across selected cameras
                var camsToCheck = selectedCameras.length > 0 ? selectedCameras : [selectedCamIndex];
                var firstRec = null;
                var earliestTime = Infinity;
                
                historyManifest.forEach(function(rec) {
                    var isSameDay = rec.start.getUTCDate() === selectedDate.getUTCDate() && 
                                   rec.start.getUTCMonth() === selectedDate.getUTCMonth() && 
                                   rec.start.getUTCFullYear() === selectedDate.getUTCFullYear();
                    
                    if (isSameDay) {
                        for (var ci = 0; ci < camsToCheck.length; ci++) {
                            if (rec.cameraName === (docCameraNames[camsToCheck[ci]] || '')) {
                                if (rec.start.getTime() < earliestTime) {
                                    earliestTime = rec.start.getTime();
                                    firstRec = rec;
                                }
                                break;
                            }
                        }
                    }
                });

                if (firstRec) {
                    playbackTime = new Date(firstRec.start);
                    showToast(doc, '📅 תאריך נבחר: ' + dayNum + '/' + (month + 1) + '/' + year + ' (קופץ להקלטה ראשונה)');
                } else {
                    playbackTime = new Date(Date.UTC(year, month, dayNum, 0, 0, 0));
                    showToast(doc, '📅 תאריך נבחר: ' + dayNum + '/' + (month + 1) + '/' + year);
                }

                var hasRecording = checkForRecording();
                if (hasRecording) {
                    startPlayback(doc);
                }

                var timeline = doc.getElementById('divRecTimeLine');
                if (timeline) createVisualTimeline(doc, timeline);
            });
        });
    }

    // Legacy function removed as logic is merged above

    function setupEventFilters(doc) {
        var eventFilters = ['manual', 'sensor', 'motion', 'schedule', 'Intelligence', 'pos'];
        eventFilters.forEach(function (id) {
            var filter = doc.getElementById(id);
            if (filter) {
                filter.style.cursor = 'pointer';
                filter.addEventListener('click', function () {
                    var checkbox = filter.querySelector('input[type="checkbox"]');
                    if (checkbox) checkbox.checked = !checkbox.checked;
                    filter.classList.toggle('selected');
                    showToast(doc, 'סינון: ' + (filter.textContent ? filter.textContent.trim() : id) + ' ' + (filter.classList.contains('selected') ? '✓' : '✗'));
                });
            }
        });

        var chkAllEvent = doc.getElementById('chkAllEvent');
        if (chkAllEvent) {
            chkAllEvent.style.cursor = 'pointer';
            chkAllEvent.addEventListener('change', function () {
                eventFilters.forEach(function (id) {
                    var filter = doc.getElementById(id);
                    var checkbox = filter ? filter.querySelector('input[type="checkbox"]') : null;
                    if (checkbox) checkbox.checked = chkAllEvent.checked;
                    if (filter) filter.classList.toggle('selected', chkAllEvent.checked);
                });
            });
        }
    }

    function setupTimeline(doc) {
        var timeline = doc.getElementById('divRecTimeLine');
        if (!timeline) return;

        timeline.style.cursor = 'crosshair';
        createVisualTimeline(doc, timeline);

        // Zoom with mouse wheel
        timeline.addEventListener('wheel', function (e) {
            e.preventDefault();
            var rect = timeline.getBoundingClientRect();
            var mouseX = e.clientX - rect.left;
            
            // Calculate time at mouse position BEFORE zoom
            var timeAtMouse = (mouseX + timelineOffset) / (rect.width * timelineZoom);

            var zoomFactor = e.deltaY < 0 ? 1.2 : 0.8;
            var newZoom = Math.max(1, Math.min(timelineZoom * zoomFactor, 100));
            
            if (newZoom !== timelineZoom) {
                timelineZoom = newZoom;
                // Adjust offset to keep timeAtMouse under the cursor
                timelineOffset = timeAtMouse * (rect.width * timelineZoom) - mouseX;
                
                // Constraints
                var maxOffset = rect.width * (timelineZoom - 1);
                timelineOffset = Math.max(0, Math.min(timelineOffset, maxOffset));
                
                createVisualTimeline(doc, timeline);
            }
        }, { passive: false });

        // Pan with pointer (mouse/touch)
        timeline.addEventListener('pointerdown', function (e) {
            isPanning = true;
            startPanX = e.clientX;
            startOffset = timelineOffset;
            timeline.setPointerCapture(e.pointerId);
            timeline.style.cursor = 'grabbing';
        });

        timeline.addEventListener('pointermove', function (e) {
            if (!isPanning) return;
            var dx = e.clientX - startPanX;
            var rect = timeline.getBoundingClientRect();
            var maxOffset = rect.width * (timelineZoom - 1);
            timelineOffset = Math.max(0, Math.min(startOffset - dx, maxOffset));
            createVisualTimeline(doc, timeline);
        });

        timeline.addEventListener('pointerup', function (e) {
            if (isPanning) {
                isPanning = false;
                timeline.releasePointerCapture(e.pointerId);
                timeline.style.cursor = 'crosshair';
                
                // If it was a tiny movement, treat as a click/jump
                if (Math.abs(e.clientX - startPanX) < 5) {
                    executeTimeJump(doc, timeline, e.clientX);
                }
            }
        });

        timeline.addEventListener('dblclick', function(e) {
            executeTimeJump(doc, timeline, e.clientX);
        });

        function executeTimeJump(doc, timeline, clientX) {
            var rect = timeline.getBoundingClientRect();
            var x = clientX - rect.left;
            var percent = (x + timelineOffset) / (rect.width * timelineZoom);
            var seconds = percent * 86400;
            var h = Math.floor(seconds / 3600);
            var m = Math.floor((seconds % 3600) / 60);
            var s = Math.floor(seconds % 60);
            
            var jumpTime = new Date(playbackTime);
            jumpTime.setUTCHours(h, m, s, 0);

            // Check if there's a recording at this time
            var hasRec = false;
            var cams = selectedCameras.length > 0 ? selectedCameras : [selectedCamIndex];
            for(var i=0; i<cams.length; i++) {
                if(findRecordingForTime(cams[i], jumpTime)) {
                    hasRec = true;
                    break;
                }
            }

            if (hasRec) {
                playbackTime = jumpTime;
                showToast(doc, '⏱️ קפיצה ל: ' + formatTime(playbackTime));
                startPlayback(doc, true);
            } else {
                // Find next available
                var next = findNextRecording(jumpTime.getTime());
                if (next) {
                    playbackTime = new Date(next.start);
                    showToast(doc, '⏩ הקלטה הבאה ב-' + formatTime(playbackTime));
                    startPlayback(doc, false);
                } else {
                    showToast(doc, '❌ אין הקלטות בהמשך היום', 'info');
                }
            }
        }
    }

    function createVisualTimeline(doc, timeline) {
        if (!timeline) return;
        timeline.innerHTML = '';
        
        // Ensure the timeline container stays within the viewport on the right
        var rect = timeline.getBoundingClientRect();
        var maxWidth = window.innerWidth - rect.left - 20; 
        if (rect.width > maxWidth && maxWidth > 300) {
            timeline.style.width = maxWidth + 'px';
            rect = timeline.getBoundingClientRect(); // Re-measure
        } else {
            timeline.style.width = 'auto'; // Let it follow parent
        }

        var totalWidth = rect.width * timelineZoom;
        
        timeline.style.cssText = 'height:60px;background:#1a1a1a;border:1px solid #333;overflow:hidden;position:relative;user-select:none;box-shadow:inset 0 0 10px #000;width:' + (timeline.style.width || '100%') + ';';

        var inner = doc.createElement('div');
        inner.id = 'timeline-inner';
        inner.style.cssText = 'position:absolute;top:0;left:' + (-timelineOffset) + 'px;width:' + totalWidth + 'px;height:100%;transition: left 0.05s ease-out;';
        timeline.appendChild(inner);

        // Background grid
        var hoursToShow = 24;
        var step = timelineZoom > 10 ? 0.25 : (timelineZoom > 3 ? 0.5 : 1); // Grid granularity

        for (var i = 0; i <= hoursToShow; i += step) {
            var leftPct = (i / 24) * 100;
            var isHour = i % 1 === 0;
            
            var line = doc.createElement('div');
            line.style.position = 'absolute';
            line.style.left = leftPct + '%';
            line.style.top = isHour ? '0' : '20%';
            line.style.height = isHour ? '100%' : '60%';
            line.style.width = '1px';
            line.style.background = isHour ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.1)';
            line.style.pointerEvents = 'none';
            inner.appendChild(line);

            if (isHour && i < 24) {
                var label = doc.createElement('div');
                label.style.position = 'absolute';
                label.style.left = leftPct + '%';
                label.style.top = '2px';
                label.style.fontSize = '10px';
                label.style.color = '#888';
                label.style.paddingLeft = '3px';
                label.style.pointerEvents = 'none';
                label.textContent = (i < 10 ? '0' + Math.floor(i) : Math.floor(i)) + ':00';
                inner.appendChild(label);
            }
        }

        // Recording bars
        var selectedDate = new Date(playbackTime);
        selectedDate.setUTCHours(0, 0, 0, 0);
        var camsToShow = (selectedCameras.length > 0 ? selectedCameras : [selectedCamIndex]);
        var camNamesToShow = camsToShow.map(function(ci) { return docCameraNames[ci] || ''; });

        historyManifest.forEach(function (rec) {
            if (camNamesToShow.indexOf(rec.cameraName) !== -1) {
                var recDate = new Date(rec.start);
                recDate.setUTCHours(0, 0, 0, 0);
                if (recDate.getTime() === selectedDate.getTime()) {
                    var startSec = rec.start.getUTCHours() * 3600 + rec.start.getUTCMinutes() * 60 + rec.start.getUTCSeconds();
                    var endSec = rec.end.getUTCHours() * 3600 + rec.end.getUTCMinutes() * 60 + rec.end.getUTCSeconds();
                    if (rec.end.getUTCDate() !== rec.start.getUTCDate()) endSec = 86400;

                    var startPct = (startSec / 86400) * 100;
                    var widthPct = ((endSec - startSec) / 86400) * 100;

                    var bar = doc.createElement('div');
                    bar.style.cssText = 'position:absolute;left:' + startPct + '%;width:' + Math.max(widthPct, 0.1) + '%;top:25px;height:20px;background:#d90000;opacity:0.6;border-radius:1px;z-index:5;';
                    bar.title = rec.cameraName + ' | ' + formatDateTime(rec.start);
                    inner.appendChild(bar);
                }
            }
        });

        // Current time indicator
        var indicator = doc.createElement('div');
        indicator.id = 'timeline-indicator';
        var currentSec = playbackTime.getUTCHours() * 3600 + playbackTime.getUTCMinutes() * 60 + playbackTime.getUTCSeconds();
        var currentPct = (currentSec / 86400) * 100;
        indicator.style.cssText = 'position:absolute;left:' + currentPct + '%;top:0;height:100%;width:2px;background:#00bbdb;z-index:10;box-shadow:0 0 5px #00bbdb;';
        inner.appendChild(indicator);
    }

    function setupExportButtons(doc) {
        var downloadBtn = doc.getElementById('btnDownload');
        if (downloadBtn) {
            downloadBtn.classList.remove('disabled');
            downloadBtn.style.cursor = 'pointer';
            downloadBtn.addEventListener('click', function () {
                showToast(doc, '⬇️ מכין קובץ להורדה...');
                setTimeout(function () { showToast(doc, '✅ הקובץ מוכן להורדה!', 'success'); }, 2000);
            });
        }

        var clipBtn = doc.getElementById('btnClip');
        if (clipBtn) {
            clipBtn.classList.remove('disabled');
            clipBtn.style.cursor = 'pointer';
            clipBtn.addEventListener('click', function () { showToast(doc, '✂️ בחר טווח לחיתוך'); });
        }

        var backupTaskToggle = doc.getElementById('backupTaskToggle');
        if (backupTaskToggle) {
            backupTaskToggle.style.cursor = 'pointer';
            backupTaskToggle.addEventListener('click', function () {
                var list = doc.getElementById('backupTaskList');
                if (list) list.style.display = list.style.display === 'none' ? 'block' : 'none';
            });
        }

        var recListToggle = doc.getElementById('recListToggle');
        if (recListToggle) {
            recListToggle.style.cursor = 'pointer';
            recListToggle.addEventListener('click', function () {
                var list = doc.getElementById('recList');
                if (list) list.style.display = list.style.display === 'none' ? 'block' : 'none';
            });
        }
    }

    function setupRecordGridButtons(doc) {
        ['seg_1', 'seg_4'].forEach(function (id) {
            var btn = doc.getElementById(id);
            if (btn) {
                btn.style.cursor = 'pointer';
                btn.classList.remove('disabled');
                btn.addEventListener('click', function () {
                    var count = parseInt(id.split('_')[1]) || 4;
                    setGridLayout(doc, count);
                });
            }
        });
    }

    function startPlayback(doc, skipToOffset = false) {
        var camsToShow = selectedCameras.length > 0 ? selectedCameras : [selectedCamIndex];
        var playbackArea = doc.getElementById('divRecOCX');
        if (!playbackArea) return;

        playbackArea.innerHTML = '';
        var gridCount = camsToShow.length <= 1 ? 1 : (camsToShow.length <= 4 ? 4 : 9);
        var cols = Math.ceil(Math.sqrt(gridCount));

        var grid = doc.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(' + cols + ', 1fr);gap:2px;width:100%;height:100%;background:#111;';
        playbackArea.appendChild(grid);

        camsToShow.forEach(function (camIdx) {
            var recording = findRecordingForTime(camIdx, playbackTime);
            var container = doc.createElement('div');
            container.style.cssText = 'position:relative;background:#000;border:1px solid #333;overflow:hidden;';
            container.setAttribute('data-cam-index', camIdx);
            grid.appendChild(container);

            if (!recording) {
                container.innerHTML = '<div style="color:#555;text-align:center;padding-top:20%;font-size:12px;">אין הקלטה (' + (docCameraNames[camIdx] || 'CAM ' + (camIdx + 1)) + ')</div>';
                return;
            }

            var offsetSeconds = skipToOffset ? (playbackTime.getTime() - recording.start.getTime()) / 1000 : 0;
            offsetSeconds = Math.max(0, offsetSeconds);

            var video = doc.createElement('video');
            video.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;';
            video.src = CONFIG.VIDEOS.history + recording.filename;
            video.controls = false;
            video.autoplay = true;
            video.muted = true; // Auto-play support

            video.addEventListener('loadedmetadata', function () {
                video.currentTime = offsetSeconds;
                video.play().catch(function (e) { console.error('Play prevented', e); });
            });

            container.appendChild(video);
        });

        isPlaying = true;
        // playbackSpeed = 1; // Removed: should persist across segments
        var timeline = doc.getElementById('divRecTimeLine');
        if (timeline) createVisualTimeline(doc, timeline);
        showToast(doc, '▶️ מנגן הקלטות נבחרות...', 'success');

        if (playbackInterval) clearInterval(playbackInterval);
        lastTickTime = performance.now();
        playbackInterval = setInterval(function () {
            if (isPlaying) {
                var now = performance.now();
                var deltaMs = now - lastTickTime;
                lastTickTime = now;

                // Progress by speed and delta
                playbackTime = new Date(playbackTime.getTime() + (deltaMs * playbackSpeed));

                if (timeline) {
                    var indicator = timeline.querySelector('#timeline-indicator');
                    if (indicator) {
                        var currentSec = playbackTime.getUTCHours() * 3600 + playbackTime.getUTCMinutes() * 60 + playbackTime.getUTCSeconds();
                        var pct = (currentSec / 86400) * 100;
                        indicator.style.left = pct + '%';

                        // Ensure indicator is visible in scroll container
                        var timelineRect = timeline.getBoundingClientRect();
                        var inner = timeline.querySelector('#timeline-inner');
                        if (inner) {
                            var totalW = timelineRect.width * timelineZoom;
                            var indicatorX = (currentSec / 86400) * totalW;
                            
                            // If indicator goes off screen, auto-pan
                            var relativeX = indicatorX - timelineOffset;
                            if (relativeX < 0 || relativeX > timelineRect.width - 10) {
                                timelineOffset = indicatorX - (timelineRect.width / 2);
                                var maxOff = totalW - timelineRect.width;
                                timelineOffset = Math.max(0, Math.min(timelineOffset, maxOff));
                                inner.style.left = (-timelineOffset) + 'px';
                            }
                        }
                    }
                }

                // Sync all videos
                var activeVideos = doc.querySelectorAll('#divRecOCX video');
                var anyVideoStillPlaying = false;
                var primaryVideo = activeVideos[0]; // Use the first video as the time source

                if (isPlaying && primaryVideo && !primaryVideo.paused && primaryVideo.readyState >= 2) {
                    // Update global playbackTime based on the actual video progress
                    var camIndex = parseInt(primaryVideo.parentNode.getAttribute('data-cam-index'));
                    var recording = findRecordingForTime(camIndex, playbackTime);
                    if (recording) {
                        var newTimeMs = recording.start.getTime() + (primaryVideo.currentTime * 1000);
                        playbackTime = new Date(newTimeMs);
                    }
                }

                activeVideos.forEach(function (v) {
                    if (isPlaying && v.paused) v.play().catch(function () { });
                    else if (!isPlaying && !v.paused) v.pause();
                    v.playbackRate = playbackSpeed;
                    
                    // Cross-video sync: if a video drifts more than 500ms from playbackTime, fix it
                    if (isPlaying && v.readyState >= 2) {
                        var vCamIdx = parseInt(v.parentNode.getAttribute('data-cam-index'));
                        var vRec = findRecordingForTime(vCamIdx, playbackTime);
                        if (vRec) {
                            var targetVTime = (playbackTime.getTime() - vRec.start.getTime()) / 1000;
                            if (Math.abs(v.currentTime - targetVTime) > 0.5) {
                                v.currentTime = targetVTime;
                            }
                        }
                    }

                    // Check if finished
                    if (isNaN(v.duration) || v.readyState < 2) {
                        anyVideoStillPlaying = true;
                    } else if (v.currentTime < v.duration - 0.2) {
                        anyVideoStillPlaying = true;
                    }
                });

                if (activeVideos.length > 0 && !anyVideoStillPlaying) {
                    var nextRec = findNextRecording(playbackTime.getTime());
                    if (nextRec) {
                        playbackTime = new Date(nextRec.start);
                        startPlayback(doc, false);
                        showToast(doc, '⏩ עובר אוטומטית לקטע הבא', 'info');
                    } else {
                        isPlaying = false;
                        showToast(doc, '⏹ סוף ההקלטות ליום זה');
                    }
                }
            } else {
                lastTickTime = performance.now();
            }
        }, 100);
    }

    // ============================================================
    // BACKUP VIEW
    // ============================================================
    function initBackupView(doc) {
        // Ensure entrance is selected
        selectedCameras = [2];

        // Inject JSZip
        if (!doc.getElementById('jszip-script')) {
            var script = doc.createElement('script');
            script.id = 'jszip-script';
            script.src = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
            doc.head.appendChild(script);
        }

        wireNavigation(doc);
        setupBackupTabs(doc);
        setupBackupSearch(doc);
        setupBackupCameraList(doc);
        setupBackupWatermark(doc);
    }

    // Backup Watermark Setting
    function setupBackupWatermark(doc) {
        var backupWaterMark = doc.getElementById('backupWaterMark');
        if (backupWaterMark) {
            backupWaterMark.style.cursor = 'pointer';
            var watermarkEnabled = false;
            backupWaterMark.addEventListener('click', function () {
                watermarkEnabled = !watermarkEnabled;
                backupWaterMark.classList.toggle('on', watermarkEnabled);
                showToast(doc, watermarkEnabled ? '💧 סימן מים מופעל בגיבויים' : '💧 סימן מים כבוי', watermarkEnabled ? 'success' : 'info');
            });
            backupWaterMark.title = 'הפעל/כבה סימן מים בגיבויים';
        }
    }

    function setupBackupTabs(doc) {
        var tabs = [
            { id: 'liByTime', div: 'divByTime', name: 'ע"פ זמן' },
            { id: 'liIMGMgr', div: 'divIMGMgr', name: 'קבצים' }
        ];

        // Hide unwanted tabs in the DOM
        ['liByEvent', 'liRecTask'].forEach(function(id) {
            var el = doc.getElementById(id);
            if (el) el.style.display = 'none';
        });

        tabs.forEach(function (tab) {
            var li = doc.getElementById(tab.id);
            if (li) {
                var link = li.querySelector('a') || li;
                link.innerHTML = tab.name; // FORCE NAME UPDATE
                link.classList.remove('active');
                if (tab.id === 'liByTime') link.classList.add('active'); // Default active
                
                link.style.cursor = 'pointer';
                link.addEventListener('click', function (e) {
                    e.preventDefault();
                    tabs.forEach(function (t) {
                        var l = doc.getElementById(t.id);
                        if (l) {
                            var a = l.querySelector('a') || l;
                            a.classList.remove('active');
                            var d = doc.getElementById(t.div);
                            if (d) d.style.display = 'none';
                        }
                    });
                    var byEvent = doc.getElementById('divByEvent');
                    if (byEvent) byEvent.style.display = 'none';
                    
                    link.classList.add('active');
                    var targetDiv = doc.getElementById(tab.div);
                    if (targetDiv) {
                        targetDiv.style.display = 'block';
                        populateBackupTab(doc, tab.id, targetDiv);
                    }
                    showToast(doc, '📁 ' + tab.name);
                });
            }
        });
    }

    function setupBackupCameraList(doc) {
        var chlList = doc.getElementById('chlList');
        if (!chlList) return;
        var rows = chlList.querySelectorAll('li, .listbox_row');

        rows.forEach(function (row, idx) {
            row.style.cursor = 'pointer';
            var camName = row.querySelector('.valueTd') ? row.querySelector('.valueTd').textContent.trim() : (CONFIG.CAMERAS[idx] ? CONFIG.CAMERAS[idx].name : '');
            var isAllowed = camName === 'כניסה';
            
            var checkbox = row.querySelector('input[type="checkbox"]');
            if (checkbox) {
                checkbox.checked = isAllowed && selectedCameras.indexOf(idx) !== -1;
                
                // Block unauthorized selection manually
                checkbox.addEventListener('click', function(e) {
                    if (!isAllowed) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.stopImmediatePropagation();
                        showToast(doc, '❌ אין הרשאה למצלמה זו', 'error');
                        return false;
                    }
                }, true);

                checkbox.addEventListener('change', function (e) {
                    if (!isAllowed) {
                        checkbox.checked = false;
                        return;
                    }
                    if (checkbox.checked) { if (selectedCameras.indexOf(idx) === -1) selectedCameras.push(idx); }
                    else { selectedCameras = selectedCameras.filter(function (c) { return c !== idx; }); }

                    // Refresh explorer if active
                    var activeTab = doc.querySelector('.tab > ul > li > a.active');
                    if (activeTab && (activeTab.id === 'liIMGMgr' || activeTab.parentElement.id === 'liIMGMgr')) {
                        var div = doc.getElementById('divIMGMgr');
                        if (div) createFileExplorerView(doc, div);
                    }
                });
            }

            row.addEventListener('click', function (e) {
                var camName = row.querySelector('.valueTd') ? row.querySelector('.valueTd').textContent.trim() : '';
                var isEntrance = camName === 'כניסה';
                
                if (!isEntrance) {
                    showToast(doc, '⚠️ ניתן לבצע גיבוי רק למצלמת "כניסה"', 'warning');
                    if (checkbox) checkbox.checked = false;
                    return;
                }

                if (e.target.type !== 'checkbox') {
                    if (checkbox) {
                        checkbox.checked = !checkbox.checked;
                        checkbox.dispatchEvent(new Event('change'));
                    }
                }
            }, true);
            
            // Force disable non-entrance cameras
            var rowCamName = row.querySelector('.valueTd') ? row.querySelector('.valueTd').textContent.trim() : '';
            if (rowCamName !== 'כניסה') {
                row.style.opacity = '0.3';
                row.style.filter = 'grayscale(1)';
                row.style.pointerEvents = 'none';
                if (checkbox) {
                    checkbox.disabled = true;
                    checkbox.checked = false;
                }
            } else {
                row.style.opacity = '1';
                row.style.filter = 'none';
                row.style.pointerEvents = 'auto';
            }
        });

        var chkAllList = doc.getElementById('chkAllList');
        if (chkAllList) {
            chkAllList.addEventListener('change', function () {
                rows.forEach(function (row, i) {
                    var cb = row.querySelector('input[type="checkbox"]');
                    var camName = row.querySelector('.valueTd') ? row.querySelector('.valueTd').textContent.trim() : '';
                    if (cb) {
                        var isEntrance = camName === 'כניסה';
                        if (!isEntrance) {
                            cb.checked = false;
                            cb.disabled = true;
                        } else {
                            cb.checked = chkAllList.checked;
                            if (cb.checked) { if (selectedCameras.indexOf(i) === -1) selectedCameras.push(i); }
                            else { selectedCameras = selectedCameras.filter(function (c) { return c !== i; }); }
                        }
                    }
                });
            });
        }
    }

    function populateBackupTab(doc, tabId, targetDiv) {
        if (tabId === 'liByTime') {
            targetDiv.innerHTML = `
                <div style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#888; font-family:'Microsoft YaHei',Arial;">
                    <div style="font-size:120px; margin-bottom:30px; opacity:0.1;">📽️</div>
                    <div style="font-size:20px; color:#aaa; font-weight:bold;">בחר תאריכים ומצלמה משמאל</div>
                    <div style="font-size:16px; color:#666; margin-top:10px;">ולחץ על "אישור" לחיפוש הקלטות</div>
                </div>`;
            
            // Robust sidebar injection
            var attempts = 0;
            var forceSetup = function() {
                if (setupBackupSearch(doc)) return;
                if (attempts++ < 30) setTimeout(forceSetup, 100);
            };
            forceSetup();
        }

        if (tabId === 'liIMGMgr') {
            createFileExplorerView(doc, targetDiv, null, true);
        }
    }

    function setupBackupSearch(doc) {
        var sidebar = doc.querySelector('.divLeft');
        if (!sidebar) return false;

        // Hide original search button IF it exists
        var bigSearch = doc.getElementById('btnSearch');
        if (bigSearch) bigSearch.style.display = 'none';

        // 1. Fix Date Inputs (Fallback to simple prompt or HTML5)
        var inputs = ['dpSearchStartTime', 'dpSearchEndTime'];
        inputs.forEach(id => {
            var el = doc.getElementById(id);
            if (el) {
                el.removeAttribute('readonly');
                el.style.backgroundColor = '#333';
                el.style.color = '#fff';
                el.style.border = '1px solid #555';
                el.style.padding = '4px';
                el.style.cursor = 'text';

                // Add a simple click listener to simulate a picker if manual entry is too hard
                el.onclick = function() {
                    if (el.value === "10/03/2026 00:00:00" || el.value === "11/03/2026 00:00:00") {
                       // Do nothing, let them edit
                    }
                };
            }
        });

        // 2. Clear previous sidebar buttons
        var existing = doc.getElementById('sidebar-confirm-btn');
        if (existing) existing.remove();

        // 3. Inject Confirm Button directly to sidebar
        var confirmBtn = doc.createElement('div');
        confirmBtn.id = 'sidebar-confirm-btn';
        confirmBtn.innerHTML = 'אישור';
        confirmBtn.style.cssText = `
            position: absolute;
            bottom: 20px;
            left: 20px;
            right: 20px;
            background: #d90000;
            color: #fff;
            padding: 12px;
            text-align: center;
            border-radius: 4px;
            cursor: pointer;
            font-weight: bold;
            font-size: 18px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.5);
            z-index: 10000;
        `;
        
        // Push cameras up to make room for button
        var chlDiv = doc.querySelector('.divChl');
        if (chlDiv) {
            chlDiv.style.bottom = '80px';
        }
        
        sidebar.appendChild(confirmBtn);

        confirmBtn.addEventListener('click', function() {
            var startVal = doc.getElementById('dpSearchStartTime').value;
            var endVal = doc.getElementById('dpSearchEndTime').value;
            
            function parseD(s) {
                try {
                    var pts = s.split(' ');
                    var dpts = pts[0].split('/');
                    var tpts = (pts[1] || '00:00:00').split(':');
                    return new Date(dpts[2], dpts[1]-1, dpts[0], tpts[0], tpts[1], tpts[2] || 0);
                } catch(e) { return new Date(s); }
            }

            var start = parseD(startVal);
            var end = parseD(endVal);

            if (isNaN(start.getTime()) || isNaN(end.getTime())) {
                showToast(doc, '❌ תאריך לא תקין', 'error');
                return;
            }

            // Get checked cameras from the sidebar
            var checkedCams = [];
            var rows = doc.querySelectorAll('#chlList li, #chlList .listbox_row');
            rows.forEach(function(row) {
                var cb = row.querySelector('input[type="checkbox"]');
                var name = row.querySelector('.valueTd') ? row.querySelector('.valueTd').textContent.trim() : '';
                if (cb && cb.checked && name) checkedCams.push(name);
            });

            var results = historyManifest.filter(m => {
                return (checkedCams.indexOf(m.cameraName) !== -1) && (m.start >= start && m.start <= end);
            });

            showToast(doc, '🔍 נמצאו ' + results.length + ' קבצים');
            var div = doc.getElementById('divByTime');
            if (div) buildByTimeResultsView(doc, div, results);
        });
        return true;
    }

    function buildByTimeResultsView(doc, container, files) {
        container.innerHTML = '';
        container.style.cssText = 'padding:10px; height:calc(100% - 20px); display:flex; flex-direction:column; background:#222; overflow:hidden; position:relative; z-index:100; pointer-events:auto;';
        
        // Group files by date
        var grouped = {};
        files.forEach(f => {
            var dateStr = f.start.toISOString().split('T')[0];
            if (!grouped[dateStr]) grouped[dateStr] = [];
            grouped[dateStr].push(f);
        });
        var dates = Object.keys(grouped).sort();

        var header = doc.createElement('div');
        header.style.cssText = 'flex-shrink:0; display:flex; justify-content:space-between; align-items:center; margin-bottom:15px; border-bottom:1px solid #444; padding-bottom:10px;';
        header.innerHTML = `
            <div style="color:#fff; font-size:16px;">נמצאו הקלטות ב-${dates.length} ימים</div>
            <div style="display:flex; gap:10px;">
                <button id="download-selected-merge" style="background:#27ae60; color:white; border:none; padding:8px 15px; border-radius:4px; cursor:pointer; font-weight:bold; display:none;">📥 הורד נבחרים כמפוצלים (ZIP)</button>
                <button id="download-all-zip" style="background:#d90000; color:white; border:none; padding:8px 15px; border-radius:4px; cursor:pointer; font-weight:bold;">📥 הורד הכל כקטעים (ZIP)</button>
            </div>
        `;
        container.appendChild(header);

        var listDiv = doc.createElement('div');
        listDiv.style.cssText = 'flex:1; overflow-y:auto; padding:10px;';
        
        dates.forEach((date, idx) => {
            var dayFiles = grouped[date];
            var dayCard = doc.createElement('div');
            dayCard.className = 'day-card';
            dayCard.dataset.date = date;
            dayCard.style.cssText = 'background:#333; margin-bottom:10px; padding:15px; border-radius:8px; display:flex; justify-content:space-between; align-items:center; border:1px solid #444; transition: background 0.2s;';
            
            var left = doc.createElement('div');
            left.style.cssText = 'display:flex; align-items:center; gap:15px;';
            
            var cb = doc.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'day-checkbox';
            cb.style.transform = 'scale(1.5)';
            cb.onclick = (e) => { e.stopPropagation(); updateBulkMergeButton(); };

            var info = doc.createElement('div');
            info.innerHTML = `<div style="font-size:18px; color:#fff; font-weight:bold;">📅 ${date.split('-').reverse().join('/')}</div>
                              <div style="color:#aaa; font-size:13px;">${dayFiles.length} קטעי וידאו</div>`;
            
            left.appendChild(cb);
            left.appendChild(info);

            var actions = doc.createElement('div');
            actions.style.cssText = 'display:flex; gap:10px;';
            
            var btnMerge = doc.createElement('button');
            btnMerge.textContent = '🎬 חבר והורד (MP4)';
            btnMerge.style.cssText = 'background:#27ae60; color:white; border:none; padding:8px 12px; border-radius:4px; cursor:pointer;';
            btnMerge.onclick = function(e) {
                e.stopPropagation();
                var fileList = dayFiles.map(f => f.fileName).join(',');
                var outputName = `Backup_${date.replace(/-/g,'')}.mp4`;
                window.location.href = `/api/download/merge?files=${fileList}&output=${outputName}`;
                showToast(doc, '🤖 השרת מחבר את הקבצים... ההורדה תתחיל בקרוב');
            };

            var btnView = doc.createElement('button');
            btnView.textContent = '📂 קבצים';
            btnView.style.cssText = 'background:#444; color:white; border:none; padding:8px 12px; border-radius:4px; cursor:pointer;';
            btnView.onclick = function(e) {
                e.stopPropagation();
                createFileExplorerView(doc, container, dayFiles);
            };

            actions.appendChild(btnView);
            actions.appendChild(btnMerge);
            dayCard.appendChild(left);
            dayCard.appendChild(actions);
            
            dayCard.onclick = () => { cb.checked = !cb.checked; updateBulkMergeButton(); };
            listDiv.appendChild(dayCard);
        });

        container.appendChild(listDiv);

        function updateBulkMergeButton() {
            var checked = listDiv.querySelectorAll('.day-checkbox:checked').length;
            doc.getElementById('download-selected-merge').style.display = checked > 1 ? 'block' : 'none';
        }

        doc.getElementById('download-selected-merge').onclick = function() {
            var selectedGroups = [];
            listDiv.querySelectorAll('.day-card').forEach(card => {
                var cb = card.querySelector('.day-checkbox');
                if (cb.checked) {
                    var date = card.dataset.date;
                    selectedGroups.push({
                        name: `Backup_${date.replace(/-/g,'')}`,
                        files: grouped[date].map(f => f.filename)
                    });
                }
            });
            
            var groupsJson = JSON.stringify(selectedGroups);
            window.location.href = `/api/download/bulk-merge?groups=${encodeURIComponent(groupsJson)}`;
            showToast(doc, '📦 השרת מחבר ומכווץ... ההורדה תתחיל בקרוב');
        };

        doc.getElementById('download-all-zip').onclick = function() {
            var allFiles = files.map(f => f.filename).join(',');
            window.location.href = `/api/download/zip?files=${allFiles}`;
            showToast(doc, '📦 השרת מייצר ZIP... ההורדה תתחיל בקרוב');
        };
    }

    function createFileExplorerView(doc, container, externalFiles, showAll) {
        var files = externalFiles || (showAll ? historyManifest : historyManifest.filter(function(rec) {
            // Check if this recording's camera is in the selected set
            var checkedCams = [];
            var rows = doc.querySelectorAll('#chlList li, #chlList .listbox_row');
            rows.forEach(function(row) {
                var cb = row.querySelector('input[type="checkbox"]');
                var name = row.querySelector('.valueTd') ? row.querySelector('.valueTd').textContent.trim() : '';
                if (cb && cb.checked && name) checkedCams.push(name);
            });
            return checkedCams.indexOf(rec.cameraName) !== -1;
        }));

        container.innerHTML = `
            <div class="file-explorer" style="padding:15px;direction:rtl;display:flex;flex-direction:column;height:100%;color:#ddd;font-family:'Microsoft YaHei',Arial;">
                <div style="display:flex;justify-content:flex-start;align-items:center;margin-bottom:15px;gap:15px;">
                    <div style="display:flex;align-items:center;gap:10px;flex:1;">
                        <input type="text" id="file-search" placeholder="🔍 חפש קבצים..." style="padding:6px 12px;background:#333;border:1px solid #555;color:#fff;border-radius:4px;width:250px;">
                    </div>
                    <div style="display:flex;gap:10px;">
                        <button id="bulk-download" style="background:#d90000;color:#fff;border:none;padding:6px 15px;cursor:pointer;border-radius:4px;display:none;font-weight:bold;">📥 הורד נבחרים (ZIP)</button>
                        <button id="bulk-delete" style="background:#444;color:#fff;border:none;padding:6px 15px;cursor:pointer;border-radius:4px;display:none;">🗑️ מחק נבחרים</button>
                    </div>
                </div>
                <div id="file-list-container" style="flex:1;overflow:auto;background:#2a2a2a;border:1px solid #444;border-radius:6px;max-height:500px;">
                    <table style="width:100%;border-collapse:collapse;text-align:right;">
                        <thead style="background:#333;position:sticky;top:0;z-index:5;">
                            <tr>
                                <th style="padding:10px;width:30px;"><input type="checkbox" id="select-all-files"></th>
                                <th style="padding:10px;">שם קובץ</th>
                                <th style="padding:10px;">מצלמה</th>
                                <th style="padding:10px;">תאריך שעה</th>
                                <th style="padding:10px;">גודל</th>
                            </tr>
                        </thead>
                        <tbody id="file-list-body"></tbody>
                    </table>
                </div>
            </div>`;

        var searchInput = doc.getElementById('file-search');
        var selectAll = doc.getElementById('select-all-files');
        var bulkDownload = doc.getElementById('bulk-download');
        var bulkDelete = doc.getElementById('bulk-delete');

        function renderRows(filteredFiles) {
            var tbody = doc.getElementById('file-list-body');
            tbody.innerHTML = filteredFiles.map(function(file, i) {
                return `
                    <tr class="file-row" data-index="${i}" style="border-bottom:1px solid #333;cursor:pointer;">
                        <td style="padding:10px;"><input type="checkbox" class="file-checkbox" data-filename="${file.filename}"></td>
                        <td style="padding:10px;display:flex;align-items:center;gap:8px;">
                            <span class="play-icon" style="font-size:18px;cursor:pointer;" title="נגן">🎬</span> ${file.filename}
                        </td>
                        <td style="padding:10px;">${file.cameraName}</td>
                        <td style="padding:10px;">${formatDateTime(file.start)}</td>
                        <td style="padding:10px;">${(function(){
                            var hf = historyFiles.find(f => f.filename === file.filename);
                            return hf ? (hf.size || 0).toFixed(1) : '0.0';
                        })()} MB</td>
                    </tr>`;
            }).join('');

            tbody.querySelectorAll('.file-row').forEach(function(row) {
                row.addEventListener('contextmenu', function(e) {
                    e.preventDefault();
                    var file = filteredFiles[row.dataset.index];
                    showFileContextMenu(doc, e.pageX, e.pageY, file);
                });
                row.querySelector('.play-icon').addEventListener('click', function(e) {
                    e.stopPropagation();
                    var file = filteredFiles[row.dataset.index];
                    playVideoModal(doc, file);
                });

                row.addEventListener('click', function(e) {
                    if (e.target.type !== 'checkbox') {
                        var cb = row.querySelector('.file-checkbox');
                        cb.checked = !cb.checked;
                        updateBulkButtons();
                    }
                });
            });

            tbody.querySelectorAll('.file-checkbox').forEach(function(cb) {
                cb.addEventListener('change', updateBulkButtons);
            });
        }

        function updateBulkButtons() {
            var checked = container.querySelectorAll('.file-checkbox:checked').length;
            bulkDownload.style.display = checked > 0 ? 'block' : 'none';
            bulkDelete.style.display = checked > 0 ? 'block' : 'none';
        }

        renderRows(files);

        searchInput.addEventListener('input', function() {
            var term = searchInput.value.toLowerCase();
            var filtered = files.filter(function(f) { return f.filename.toLowerCase().includes(term); });
            renderRows(filtered);
        });

        selectAll.addEventListener('change', function() {
            container.querySelectorAll('.file-checkbox').forEach(function(cb) {
                cb.checked = selectAll.checked;
            });
            updateBulkButtons();
        });

        bulkDownload.addEventListener('click', function() {
            var checkedNames = Array.from(container.querySelectorAll('.file-checkbox:checked')).map(function(cb) { return cb.dataset.filename; });
            if (checkedNames.length > 0) {
                window.location.href = `/api/download/zip?files=${checkedNames.join(',')}`;
                showToast(doc, '📦 השרת מייצר ZIP... ההורדה תתחיל בקרוב');
            }
        });

        bulkDelete.addEventListener('click', function() {
            var checkedNames = Array.from(container.querySelectorAll('.file-checkbox:checked')).map(function(cb) { return cb.dataset.filename; });
            if (confirm('מחק ' + checkedNames.length + ' קבצים?')) {
                historyManifest = historyManifest.filter(function(f) { return checkedNames.indexOf(f.fileName) === -1; });
                showToast(doc, '🗑️ נמחקו ' + checkedNames.length + ' קבצים', 'success');
                createFileExplorerView(doc, container);
            }
        });
    }

    function showFileContextMenu(doc, x, y, file) {
        var existing = doc.getElementById('file-context-menu');
        if (existing) existing.remove();

        var menu = doc.createElement('div');
        menu.id = 'file-context-menu';
        menu.style.cssText = `position:fixed;top:${y}px;left:${x}px;background:#333;border:1px solid #555;border-radius:4px;z-index:10000;box-shadow:0 2px 10px rgba(0,0,0,0.5);width:150px;direction:rtl;padding:5px 0;`;
        
        var options = [
            { text: '▶️ נגן', action: function() { playVideoModal(doc, file); } },
            { text: '📥 הורד', action: function() { downloadFile(encodeURI(file.url), file.fileName); } },
            { text: '🗑️ מחק', action: function() { 
                if (confirm('למחוק את ' + file.fileName + '?')) {
                    historyManifest = historyManifest.filter(function(f) { return f !== file; });
                    showToast(doc, '🗑️ הקובץ נמחק', 'success');
                    doc.querySelector('.tabContent.active').innerHTML = '';
                    createFileExplorerView(doc, doc.querySelector('.tabContent.active'));
                }
            } }
        ];

        options.forEach(function(opt) {
            var item = doc.createElement('div');
            item.textContent = opt.text;
            item.style.cssText = 'padding:8px 15px;cursor:pointer;color:#ddd;font-size:13px;';
            item.addEventListener('mouseover', function() { item.style.background = '#d90000'; });
            item.addEventListener('mouseout', function() { item.style.background = 'transparent'; });
            item.addEventListener('click', function() {
                opt.action();
                menu.remove();
            });
            menu.appendChild(item);
        });

        doc.body.appendChild(menu);
        doc.addEventListener('click', function() { menu.remove(); }, { once: true });
    }

    function playVideoModal(doc, file) {
        if (!file || !file.url) {
            console.error('Invalid file for playback:', file);
            showToast(doc, '❌ לא ניתן לנגן קובץ זה', 'error');
            return;
        }

        // Remove existing modal if any
        var existing = doc.getElementById('playback-modal');
        if (existing) {
            var v = existing.querySelector('video');
            if (v) {
                v.pause();
                v.src = '';
                v.load();
            }
            existing.remove();
        }

        var modal = doc.createElement('div');
        modal.id = 'playback-modal';
        modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.85);z-index:20000;display:flex;align-items:center;justify-content:center;';
        
        var videoUrl = file.url;
        // Ensure leading slash for absolute path if missing
        if (!videoUrl.startsWith('/')) videoUrl = '/' + videoUrl;

        modal.innerHTML = `
            <div style="background:#222;padding:20px;border-radius:10px;position:relative;width:90%;max-width:900px;box-shadow:0 10px 30px rgba(0,0,0,0.5);">
                <button id="close-playback" style="position:absolute;top:-15px;right:-15px;background:#d90000;color:white;border:none;border-radius:50%;width:35px;height:35px;cursor:pointer;font-weight:bold;font-size:18px;box-shadow:0 2px 5px rgba(0,0,0,0.3);z-index:20001;">X</button>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px;border-bottom:1px solid #444;padding-bottom:10px;">
                    <div style="color:#aaa;font-size:14px;">${formatDateTime(file.start)}</div>
                    <h3 style="color:white;margin:0;text-align:right;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70%;">${file.filename}</h3>
                </div>
                <video id="playback-video" controls autoplay style="width:100%;border-radius:5px;background:#000;"></video>
            </div>`;
        
        doc.body.appendChild(modal);

        var video = modal.querySelector('#playback-video');
        var closeBtn = modal.querySelector('#close-playback');

        // Close logic
        var cleanup = function() {
            if (video) {
                video.pause();
                video.src = '';
                video.load();
            }
            modal.remove();
        };

        closeBtn.onclick = cleanup;
        modal.onclick = function(e) { if (e.target === modal) cleanup(); };

        // Set source and start playback
        video.src = videoUrl;
        video.load();
        
        video.onloadedmetadata = function() {
            video.play().catch(function(err) {
                console.warn('Auto-play blocked or failed:', err);
            });
        };
        
        video.onerror = function() {
            // Ignore error if we intentionally cleared the src during cleanup
            if (!video.src || video.src === window.location.href || video.src.endsWith('/')) return;
            showToast(doc, '❌ שגיאה בטעינת הוידאו. בדוק חיבור לשרת.', 'error');
            console.error('Video error:', video.error);
        };
    }

    function downloadFile(url, filename) {
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    function createZipAndDownload(doc, files) {
        if (typeof JSZip === 'undefined') {
            showToast(doc, '⌛ טוען ספריית ZIP... נסה שוב בעוד רגע', 'error');
            return;
        }

        var zip = new JSZip();
        var folder = zip.folder("NVR-Backup");
        var promises = [];

        files.forEach(function(f) {
            promises.push(
                fetch(encodeURI(f.url), { mode: 'cors' })
                .then(function(res) { 
                    if (!res.ok) throw new Error('Fetch failed: ' + res.status);
                    return res.blob(); 
                })
                .then(function(blob) { folder.file(f.fileName, blob); })
                .catch(function(e) { console.error('Error fetching ' + f.fileName, e); })
            );
        });

        showToast(doc, '📦 מייצר קובץ ZIP... אנא המתן');

        Promise.all(promises).then(function() {
            zip.generateAsync({type:"blob"}).then(function(content) {
                var url = window.URL.createObjectURL(content);
                var filename = "Backup_" + new Date().toISOString().slice(0,10) + ".zip";
                downloadFile(url, filename);
                showToast(doc, '✅ הגיבוי הושלם בהצלחה!', 'success');
            });
        }).catch(function(err) {
            console.error(err);
            showToast(doc, '❌ שגיאה ביצירת הגיבוי', 'error');
        });
    }



    // ============================================================
    // CONFIG VIEW
    // ============================================================
    function initConfigView(doc) {
        wireNavigation(doc);
        setupConfigMenu(doc);
    }

    function setupConfigMenu(doc) {
        var mainMenu = doc.getElementById('mainMenu');
        if (!mainMenu) return;

        var menuItems = mainMenu.querySelectorAll('li');
        menuItems.forEach(function (item) {
            item.classList.remove('disabled');
            item.style.cursor = 'pointer';
            item.addEventListener('click', function () {
                menuItems.forEach(function (i) { i.classList.remove('selected'); });
                item.classList.add('selected');
                var link = item.querySelector('a');
                var title = link ? link.textContent : item.id;
                showToast(doc, 'תפריט: ' + title);
                updateSubMenu(doc, item.id);
            });
        });
        updateSubMenu(doc, 'remoteChlMgr');
    }

    function updateSubMenu(doc, sectionId) {
        var subMenu = doc.getElementById('subMenu');
        if (!subMenu) return;

        var itemsMap = {
            'remoteChlMgr': ['הוספת מצלמה', 'עריכת מצלמה', 'הגדרות תמונה', 'זיהוי תנועה', 'הגדרות OSD'],
            'rec': ['לוח זמנים', 'ניהול כוננים', 'S.M.A.R.T', 'הגדרות הקלטה'],
            'net': ['TCP/IP', 'פורטים', 'DDNS', 'אימייל', 'FTP'],
            'alarmMgr': ['כניסת אזעקה', 'יציאת אזעקה', 'חריגות', 'התראות'],
            'securityMgr': ['משתמשים', 'קבוצות', 'מחוברים', 'יומן פעולות'],
            'diskMgr': ['מצב כוננים', 'פעולות כונן', 'RAID'],
            'remoteSysCfgAndMaintain': ['מידע מערכת', 'גרסה', 'איפוס', 'גיבוי הגדרות']
        };

        var items = itemsMap[sectionId] || ['הגדרות כלליות', 'תחזוקה', 'מידע'];

        subMenu.innerHTML = items.map(function (txt) {
            return '<li style="width:100%;height:30px;margin:0 0 10px 0;"><a class="submenu-link" style="color:#ddd;font-size:14px;cursor:pointer;padding-left:20px;display:block;">' + txt + '</a></li>';
        }).join('');

        subMenu.querySelectorAll('.submenu-link').forEach(function (a) {
            a.addEventListener('click', function () {
                subMenu.querySelectorAll('.submenu-link').forEach(function (l) { l.style.color = '#ddd'; });
                a.style.color = '#d90000';
                showToast(doc, 'נפתח: ' + a.textContent);
                renderConfigForm(doc, a.textContent);
            });
        });
    }

    function renderConfigForm(doc, title) {
        var area = doc.getElementById('config-content-area');
        if (!area) {
            area = doc.createElement('div');
            area.id = 'config-content-area';
            area.style.cssText = 'position:absolute;top:80px;left:250px;right:0;bottom:0;background:#222;padding:20px;border-left:4px solid #333;color:#ddd;font-family:"Microsoft YaHei",Arial;direction:rtl;z-index:5;overflow-y:auto;';
            doc.body.appendChild(area);
        }

        area.innerHTML = '<h2 style="border-bottom:1px solid #555;padding-bottom:10px;margin-bottom:20px;">' + title + '</h2><div style="max-width:600px;"><div style="margin-bottom:20px;"><label style="display:block;margin-bottom:8px;color:#aaa;">אפשרות:</label><label style="color:#fff;"><input type="checkbox" checked style="margin-left:8px;"> פעיל</label></div><div style="margin-bottom:20px;"><label style="display:block;margin-bottom:8px;color:#aaa;">שם:</label><input type="text" value="ברירת מחדל" style="width:100%;background:#333;border:1px solid #555;color:#fff;padding:10px;border-radius:4px;box-sizing:border-box;"></div><div style="margin-bottom:20px;"><label style="display:block;margin-bottom:8px;color:#aaa;">רגישות:</label><input type="range" min="1" max="100" value="50" style="width:100%;"></div><div style="margin-top:30px;display:flex;gap:10px;"><button id="btnSave" style="background:#d90000;color:white;border:none;padding:12px 30px;cursor:pointer;border-radius:4px;">שמור</button><button id="btnReset" style="background:#444;color:white;border:none;padding:12px 30px;cursor:pointer;border-radius:4px;">איפוס</button></div></div>';

        doc.getElementById('btnSave').addEventListener('click', function () { showToast(doc, '✅ נשמר!', 'success'); });
        doc.getElementById('btnReset').addEventListener('click', function () { showToast(doc, '🔄 אופס'); });
    }

    // ============================================================
    // NAVIGATION CONTROLLER
    // ============================================================
    function navigateTo(route) {
        if (route !== 'login' && !isAuthenticated) {
            navigateTo('login');
            return;
        }

        var initMap = {
            login: initLogin,
            live: initLiveView,
            record: initRecordView,
            backup: initBackupView,
            config: initConfigView
        };

        loadPage(route, function (doc) {
            var fn = initMap[route];
            if (fn) fn(doc);
        });
    }

    window.addEventListener('resize', function () {
        if ((currentRoute === 'live' || currentRoute === 'record') && iframe && iframe.contentDocument) {
            setGridLayout(iframe.contentDocument, currentGridLayout);
        }
    });

    // STARTUP
    navigateTo('login');
})();
