const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const AppUpdater = require('../electron/updater');

const createMockUpdater = (tempRoot, extraOpts = {}) => {
    const events = [];
    const mockWindow = {
        isDestroyed: () => false,
        webContents: { send: (ch, payload) => events.push({ ch, payload }) }
    };
    const mockApp = {
        isPackaged: true,
        getVersion: () => '1.0.0',
        getPath: () => tempRoot,
        quit: () => {}
    };
    const updater = new AppUpdater(mockWindow, {
        appModule: mockApp,
        shellModule: { showItemInFolder: () => {} },
        spawnFn: () => ({ on() {}, unref() {} }),
        ...extraOpts
    });
    return { updater, events };
};

test('AppUpdater.startDownload 应拒绝路径穿越 version 与缺失/非法 SHA-256 哈希', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-notes-updater-sec-'));
    try {
        const { updater } = createMockUpdater(tempRoot);

        updater.updateInfo = {
            version: '../../../../evil',
            downloadUrl: 'http://127.0.0.1:9999/CloudNotes.exe',
            hash: 'a'.repeat(64),
            packageKind: 'nsis'
        };
        await assert.rejects(() => updater.startDownload(), /非法字符/);

        updater.updateInfo = {
            version: '1.2.3',
            downloadUrl: 'http://127.0.0.1:9999/CloudNotes.exe',
            hash: '',
            packageKind: 'nsis'
        };
        await assert.rejects(() => updater.startDownload(), /SHA-256/);

        updater.updateInfo = {
            version: '1.2.3',
            downloadUrl: 'http://127.0.0.1:9999/CloudNotes.exe',
            hash: 'not-a-valid-hex',
            packageKind: 'nsis'
        };
        await assert.rejects(() => updater.startDownload(), /SHA-256/);
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
});

test('AppUpdater 下载超时应清理残留临时文件且不永久锁死 isDownloading', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-notes-updater-timeout-'));
    const stalledSockets = [];
    const server = http.createServer((_req, res) => {
        stalledSockets.push(res.socket);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': '10240' });
        res.write(Buffer.from('partial-data'));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

    try {
        const { updater } = createMockUpdater(tempRoot, { downloadIdleTimeoutMs: 150 });
        updater.updateInfo = {
            version: '1.2.4',
            downloadUrl: `http://127.0.0.1:${server.address().port}/CloudNotes-Setup-1.2.4.exe`,
            hash: crypto.createHash('sha256').update('full-payload').digest('hex'),
            packageKind: 'nsis'
        };

        await assert.rejects(() => updater.startDownload(), /超时/);
        assert.equal(updater.isDownloading, false);
        const partialPath = path.join(tempRoot, 'cloud-notes-update', 'CloudNotes-v1.2.4.exe');
        assert.equal(fs.existsSync(partialPath), false);
    } finally {
        stalledSockets.forEach(s => s.destroy());
        server.close();
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
});

test('AppUpdater.httpGetJson 应拒绝非 2xx HTTP 响应', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-notes-updater-http-'));
    const server = http.createServer((_req, res) => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'bad gateway' }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

    try {
        const { updater } = createMockUpdater(tempRoot);
        await assert.rejects(
            () => updater.httpGetJson(`http://127.0.0.1:${server.address().port}/api/app/check-update`),
            /HTTP 502/
        );
    } finally {
        server.close();
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
});
