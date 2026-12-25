const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isTrustedIpcSender } = require('../electron/ipcHandlers');
const { loadWindowState, createWindowStateManager } = require('../electron/windowState');

test('isTrustedIpcSender blocks unknown frames and allows trusted mainWindow frame', () => {
    const trustedContents = { getURL: () => 'file:///C:/app/build/index.html' };
    const mainWindow = {
        isDestroyed: () => false,
        webContents: trustedContents
    };
    const isAllowedNavigation = url => url.startsWith('file:///C:/app/build/');

    assert.equal(
        isTrustedIpcSender(
            { sender: trustedContents, senderFrame: { url: 'file:///C:/app/build/index.html#/home' } },
            { getMainWindow: () => mainWindow, isAllowedNavigation }
        ),
        true
    );

    assert.equal(
        isTrustedIpcSender(
            { sender: trustedContents, senderFrame: { url: 'https://evil.example/payload.html' } },
            { getMainWindow: () => mainWindow, isAllowedNavigation }
        ),
        false
    );

    assert.equal(
        isTrustedIpcSender(
            { sender: { getURL: () => 'file:///C:/app/build/index.html' }, senderFrame: { url: 'file:///C:/app/build/index.html' } },
            { getMainWindow: () => mainWindow, isAllowedNavigation }
        ),
        false
    );
});

test('windowState flushNow persists bounds synchronously and loadWindowState heals offscreen positions', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-notes-winstate-'));
    try {
        const fakeWin = {
            isDestroyed: () => false,
            isMaximized: () => false,
            getNormalBounds: () => ({ x: 9999, y: 9999, width: 1360, height: 860 })
        };
        const mgr = createWindowStateManager({
            getUserDataPath: () => tmpDir,
            getMainWindow: () => fakeWin
        });
        mgr.flushNow();

        const raw = JSON.parse(fs.readFileSync(path.join(tmpDir, 'window-state.json'), 'utf8'));
        assert.equal(raw.width, 1360);
        assert.equal(raw.height, 860);

        const healed = loadWindowState({
            userDataPath: tmpDir,
            screen: {
                getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]
            }
        });
        assert.equal(healed.width, 1360);
        assert.equal(healed.x, undefined);
        assert.equal(healed.y, undefined);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
