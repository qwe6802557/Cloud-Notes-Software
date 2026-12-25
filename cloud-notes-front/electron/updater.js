const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');

const MAX_REDIRECTS = 5;
const SAFE_VERSION_RE = /^[0-9A-Za-z._-]{1,48}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const DOWNLOAD_IDLE_TIMEOUT_MS = 60000;
const MAX_JSON_RESPONSE_BYTES = 2 * 1024 * 1024;

function readPackageFallback() {
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
        return {
            version: pkg.version || '1.0.0',
            buildNumber: Number(pkg.buildNumber) || 1
        };
    } catch {
        return { version: '1.0.0', buildNumber: 1 };
    }
}

function resolveExtensionFromUrl(rawUrl, fallbackKind = 'nsis') {
    const fallbackExt = fallbackKind === 'portable' ? '.zip' : '.exe';
    try {
        const pathname = new URL(rawUrl, 'https://localhost').pathname.toLowerCase();
        if (pathname.endsWith('.zip')) return '.zip';
        if (pathname.endsWith('.exe')) return '.exe';
        return fallbackExt;
    } catch {
        const cleanUrl = String(rawUrl || '').split('?')[0].split('#')[0].toLowerCase();
        if (cleanUrl.endsWith('.zip')) return '.zip';
        if (cleanUrl.endsWith('.exe')) return '.exe';
        return fallbackExt;
    }
}

/**
 * 桌面端轻量自动更新调度器 (AppUpdater)
 * 遵循 Karpathy 原则：基于原生 Node.js 流式管道、校验和与非阻塞广播，零外部依赖。
 */
class AppUpdater {
    constructor(mainWindow = null, options = {}) {
        const electron = options.appModule && options.shellModule
            ? { app: options.appModule, shell: options.shellModule }
            : require('electron');

        this.app = options.appModule || electron.app;
        this.shell = options.shellModule || electron.shell;
        this.spawnFn = options.spawnFn || spawn;
        this.mainWindow = mainWindow;

        const pkgMeta = readPackageFallback();
        this.distribution = options.distribution === 'portable' ? 'portable' : 'nsis';
        this.buildNumber = Number(options.buildNumber) || pkgMeta.buildNumber;
        this.fallbackVersion = pkgMeta.version;

        this.updateInfo = null;
        this.downloadedFilePath = null;
        this.isDownloading = false;
        this.downloadIdleTimeoutMs = Number(options.downloadIdleTimeoutMs) || DOWNLOAD_IDLE_TIMEOUT_MS;
    }

    setMainWindow(win) {
        this.mainWindow = win;
    }

    getApiBaseUrl() {
        const envUrl = (process.env.CLOUD_NOTES_API_URL || '').trim();
        if (envUrl) return envUrl.replace(/\/+$/, '');
        if (!this.app.isPackaged) {
            return 'http://localhost:3001/api';
        }
        return 'https://notes.yanggenbwebsite.site/api';
    }

    getPlatformKey() {
        if (process.platform === 'win32') return 'windows';
        if (process.platform === 'darwin') return 'mac';
        return 'linux';
    }

    selectPackageFields(rawData = {}) {
        const usePortable = this.distribution === 'portable' && Boolean(rawData.portableUrl);
        const downloadUrl = usePortable
            ? rawData.portableUrl
            : (rawData.downloadUrl || rawData.apkUrl || '');
        const hash = usePortable ? (rawData.portableHash || '') : (rawData.hash || '');
        const size = usePortable ? (rawData.portableSize || 0) : (rawData.size || 0);
        const fallbackKind = usePortable ? 'portable' : 'nsis';
        const ext = resolveExtensionFromUrl(downloadUrl, fallbackKind);

        return {
            downloadUrl,
            hash,
            size,
            packageKind: ext === '.zip' ? 'portable' : 'nsis'
        };
    }

    async checkForUpdates(isManual = false) {
        try {
            const version = this.app.isPackaged
                ? (this.app.getVersion() || this.fallbackVersion)
                : this.fallbackVersion;
            const platform = this.getPlatformKey();
            const query = new URLSearchParams({
                platform,
                currentVersion: version,
                buildNumber: String(this.buildNumber),
                distribution: this.distribution
            }).toString();
            const url = `${this.getApiBaseUrl()}/app/check-update?${query}`;

            const res = await this.httpGetJson(url);
            if (res?.code === 200 && res.data?.hasUpdate) {
                const pkgFields = this.selectPackageFields(res.data);
                this.updateInfo = {
                    ...res.data,
                    ...pkgFields,
                    currentVersion: version,
                    currentBuildNumber: this.buildNumber,
                    distribution: this.distribution
                };
                this.notifyRenderer('update:available', {
                    ...this.updateInfo,
                    isManual
                });
                return { hasUpdate: true, updateInfo: this.updateInfo };
            }

            this.updateInfo = null;
            this.notifyRenderer('update:not-available', {
                currentVersion: version,
                buildNumber: this.buildNumber,
                distribution: this.distribution,
                isManual
            });
            return {
                hasUpdate: false,
                currentVersion: version,
                buildNumber: this.buildNumber,
                distribution: this.distribution
            };
        } catch (err) {
            console.error('[AppUpdater] check update error:', err.message);
            this.notifyRenderer('update:error', {
                message: err.message || '检查更新失败',
                isManual
            });
            return { hasUpdate: false, error: err.message };
        }
    }

    async startDownload() {
        const targetUrl = this.updateInfo?.downloadUrl || this.updateInfo?.apkUrl;
        if (!targetUrl) {
            throw new Error('未发现可用的新版本下载地址');
        }
        const safeVersion = String(this.updateInfo?.version || '').trim();
        if (!SAFE_VERSION_RE.test(safeVersion) || safeVersion.includes('..')) {
            const err = new Error('更新版本号包含非法字符，已拒绝下载');
            this.notifyRenderer('update:error', { message: err.message });
            throw err;
        }
        const expectedHash = String(this.updateInfo?.hash || '').trim();
        if (!SHA256_HEX_RE.test(expectedHash)) {
            const err = new Error('更新元数据缺少合法 SHA-256 校验和，已拒绝下载');
            this.notifyRenderer('update:error', { message: err.message });
            throw err;
        }
        if (this.isDownloading) return undefined;

        this.isDownloading = true;
        try {
            return await this.downloadToTemp(targetUrl, 0, safeVersion, expectedHash.toLowerCase());
        } finally {
            this.isDownloading = false;
        }
    }

    downloadToTemp(targetUrl, redirectDepth = 0, safeVersion = '', expectedHash = '') {
        if (redirectDepth > MAX_REDIRECTS) {
            const err = new Error('更新包下载重定向次数过多');
            this.notifyRenderer('update:error', { message: err.message });
            return Promise.reject(err);
        }

        const versionStr = safeVersion || String(this.updateInfo?.version || '').trim();
        if (!SAFE_VERSION_RE.test(versionStr) || versionStr.includes('..')) {
            const err = new Error('更新版本号包含非法字符，已拒绝下载');
            this.notifyRenderer('update:error', { message: err.message });
            return Promise.reject(err);
        }

        const ext = resolveExtensionFromUrl(targetUrl, this.updateInfo?.packageKind);
        const tempDir = path.resolve(this.app.getPath('temp'), 'cloud-notes-update');
        fs.mkdirSync(tempDir, { recursive: true });
        const targetPath = path.resolve(tempDir, `CloudNotes-v${versionStr}${ext}`);
        const relCheck = path.relative(tempDir, targetPath);
        if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
            const err = new Error('更新包目标路径越界，已拒绝落盘');
            this.notifyRenderer('update:error', { message: err.message });
            return Promise.reject(err);
        }
        this.downloadedFilePath = targetPath;

        return new Promise((resolve, reject) => {
            const currentParsed = new URL(targetUrl);
            const client = currentParsed.protocol === 'https:' ? https : http;
            let activeFailHandler = null;
            const request = client.get(targetUrl, response => {
                if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                    response.resume();
                    const nextParsed = new URL(response.headers.location, targetUrl);
                    if (currentParsed.protocol === 'https:' && nextParsed.protocol !== 'https:') {
                        const err = new Error('安全策略禁止更新包从 HTTPS 降级重定向至 HTTP');
                        this.notifyRenderer('update:error', { message: err.message });
                        return reject(err);
                    }
                    return this.downloadToTemp(nextParsed.toString(), redirectDepth + 1, versionStr, expectedHash)
                        .then(resolve)
                        .catch(reject);
                }

                if (response.statusCode !== 200) {
                    response.resume();
                    const err = new Error(`下载失败 HTTP ${response.statusCode}`);
                    this.notifyRenderer('update:error', { message: err.message });
                    return reject(err);
                }

                const totalBytes = parseInt(response.headers['content-length'] || '0', 10) || this.updateInfo.size || 0;
                const fileStream = fs.createWriteStream(targetPath);
                const hashStream = crypto.createHash('sha256');
                let settled = false;
                let downloadedBytes = 0;
                let lastTime = Date.now();
                let lastBytes = 0;
                let lastEmitTime = 0;
                let idleTimer = null;

                const clearIdleTimer = () => {
                    if (idleTimer) {
                        clearTimeout(idleTimer);
                        idleTimer = null;
                    }
                };

                const failDownload = err => {
                    if (settled) return;
                    settled = true;
                    clearIdleTimer();
                    request.destroy();
                    const finalizeFailure = () => {
                        try { fs.unlinkSync(targetPath); } catch {}
                        this.notifyRenderer('update:error', { message: err.message });
                        reject(err);
                    };
                    if (fileStream.closed) {
                        finalizeFailure();
                    } else {
                        fileStream.once('close', finalizeFailure);
                        fileStream.destroy();
                    }
                };
                activeFailHandler = failDownload;

                const resetIdleTimer = () => {
                    clearIdleTimer();
                    idleTimer = setTimeout(() => {
                        failDownload(new Error('更新包下载超时'));
                    }, this.downloadIdleTimeoutMs);
                };
                resetIdleTimer();

                fileStream.on('error', failDownload);
                response.on('error', failDownload);

                response.on('data', chunk => {
                    resetIdleTimer();
                    downloadedBytes += chunk.length;
                    hashStream.update(chunk);
                    if (!fileStream.write(chunk)) {
                        response.pause();
                        fileStream.once('drain', () => response.resume());
                    }

                    const now = Date.now();
                    if (now - lastEmitTime > 160 || (totalBytes > 0 && downloadedBytes === totalBytes)) {
                        const timeDiff = (now - lastTime) / 1000;
                        const bytesDiff = downloadedBytes - lastBytes;
                        const speed = timeDiff > 0 ? bytesDiff / timeDiff : 0;
                        const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;

                        lastTime = now;
                        lastBytes = downloadedBytes;
                        lastEmitTime = now;

                        this.notifyRenderer('update:download-progress', {
                            percent,
                            speed,
                            transferred: downloadedBytes,
                            total: totalBytes
                        });
                    }
                });

                response.on('end', () => {
                    clearIdleTimer();
                    if (response.complete === false) {
                        return failDownload(new Error('下载连接意外中断'));
                    }

                    // 等待 WriteStream 刷盘释放文件锁后再校验哈希与通知安装，杜绝 Windows EBUSY
                    fileStream.once('close', () => {
                        if (settled) return;
                        settled = true;
                        const calculatedHash = hashStream.digest('hex');
                        const requiredHash = expectedHash || String(this.updateInfo?.hash || '').trim().toLowerCase();

                        if (!SHA256_HEX_RE.test(requiredHash) || calculatedHash !== requiredHash) {
                            try { fs.unlinkSync(targetPath); } catch {}
                            const err = new Error('安装包校验和不匹配，可能存在损坏');
                            this.notifyRenderer('update:error', { message: err.message });
                            return reject(err);
                        }

                        this.notifyRenderer('update:downloaded', {
                            filePath: targetPath,
                            version: versionStr,
                            packageKind: ext === '.zip' ? 'portable' : 'nsis',
                            distribution: this.distribution,
                            hash: calculatedHash
                        });
                        resolve(targetPath);
                    });

                    fileStream.end();
                });
            });

            request.setTimeout(this.downloadIdleTimeoutMs, () => {
                const err = new Error('更新包下载连接超时');
                if (activeFailHandler) {
                    activeFailHandler(err);
                } else {
                    request.destroy(err);
                }
            });
            request.on('error', err => {
                if (activeFailHandler) {
                    activeFailHandler(err);
                    return;
                }
                this.notifyRenderer('update:error', { message: err.message });
                reject(err);
            });
        });
    }

    quitAndInstall() {
        if (!this.downloadedFilePath || !fs.existsSync(this.downloadedFilePath)) {
            throw new Error('未找到已就绪的安装文件');
        }

        if (path.extname(this.downloadedFilePath).toLowerCase() === '.zip') {
            this.shell.showItemInFolder(this.downloadedFilePath);
            return {
                action: 'revealed',
                filePath: this.downloadedFilePath
            };
        }

        const child = this.spawnFn(this.downloadedFilePath, [], {
            detached: true,
            stdio: 'ignore'
        });
        if (child && typeof child.on === 'function') {
            child.on('error', err => {
                console.error('[AppUpdater] launch installer error:', err.message);
                this.notifyRenderer('update:error', { message: `启动安装程序失败: ${err.message}` });
            });
        }
        if (child && typeof child.unref === 'function') {
            child.unref();
        }

        this.app.quit();
        return {
            action: 'installing',
            filePath: this.downloadedFilePath
        };
    }

    openDownloadDir() {
        if (this.downloadedFilePath && fs.existsSync(this.downloadedFilePath)) {
            this.shell.showItemInFolder(this.downloadedFilePath);
            return { ok: true, filePath: this.downloadedFilePath };
        }
        const tempDir = path.join(this.app.getPath('temp'), 'cloud-notes-update');
        if (fs.existsSync(tempDir)) {
            this.shell.openPath(tempDir);
            return { ok: true, dir: tempDir };
        }
        return { ok: false };
    }

    notifyRenderer(channel, payload) {
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
            this.mainWindow.webContents.send(channel, payload);
        }
    }

    httpGetJson(url, redirectDepth = 0) {
        if (redirectDepth > MAX_REDIRECTS) {
            return Promise.reject(new Error('检查更新重定向次数过多'));
        }
        return new Promise((resolve, reject) => {
            const currentParsed = new URL(url);
            const client = currentParsed.protocol === 'https:' ? https : http;
            const req = client.get(url, { timeout: 8000 }, res => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    res.resume();
                    const nextParsed = new URL(res.headers.location, url);
                    if (currentParsed.protocol === 'https:' && nextParsed.protocol !== 'https:') {
                        return reject(new Error('安全策略禁止检查更新从 HTTPS 降级重定向至 HTTP'));
                    }
                    return this.httpGetJson(nextParsed.toString(), redirectDepth + 1).then(resolve).catch(reject);
                }
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    return reject(new Error(`检查更新接口异常 HTTP ${res.statusCode}`));
                }
                res.setEncoding('utf8');
                let data = '';
                let bytes = 0;
                res.on('data', chunk => {
                    bytes += Buffer.byteLength(chunk, 'utf8');
                    if (bytes > MAX_JSON_RESPONSE_BYTES) {
                        req.destroy(new Error('检查更新响应体积超出限制'));
                        return;
                    }
                    data += chunk;
                });
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(data));
                    } catch {
                        reject(new Error('Invalid JSON response'));
                    }
                });
            });
            req.on('error', reject);
            req.on('timeout', () => {
                req.destroy();
                reject(new Error('请求超时'));
            });
        });
    }
}

module.exports = AppUpdater;
