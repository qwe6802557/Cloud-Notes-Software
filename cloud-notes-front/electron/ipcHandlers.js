const fs = require('fs');
const { sanitizeFileName } = require('./appMeta');

/**
 * 校验 IPC 调用方必须为主窗口受信任渲染帧，阻断未知页面或非受控帧越权调用桌面能力
 */
function isTrustedIpcSender(event, { getMainWindow, isAllowedNavigation }) {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return false;
    if (!event?.sender || event.sender !== win.webContents) return false;
    const frameUrl = event.senderFrame?.url || event.sender.getURL?.() || '';
    return isAllowedNavigation(frameUrl);
}

const ALLOWED_DEEP_LINK_PATTERNS = [
    /^erjcode:\/\/(task\?|open$)/i,
    /^https:\/\/(notes|aichat|blog)\.yanggenbwebsite\.site(\/|$)/i
];

function isAllowedExternalDeepLink(rawUrl) {
    const clean = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!clean || clean.length > 2048) return false;
    return ALLOWED_DEEP_LINK_PATTERNS.some(re => re.test(clean));
}

/**
 * 注册桌面端全部受保护的 IPC 通道（窗口控制、主题、更新器、导出对话框、本地镜像、生态深链与托盘同步状态）
 */
function registerIpcHandlers({
    ipcMain,
    app,
    dialog,
    shell,
    nativeTheme,
    mirrorService,
    pkgMeta,
    distributionMode,
    getApiBaseUrl,
    getMainWindow,
    getAppUpdater,
    isAllowedNavigation,
    onSyncStatusUpdate
}) {
    const verifySender = event => {
        if (!isTrustedIpcSender(event, { getMainWindow, isAllowedNavigation })) {
            throw new Error('Blocked untrusted IPC sender');
        }
    };

    const handleTrusted = (channel, handler) => {
        ipcMain.handle(channel, (event, ...args) => {
            verifySender(event);
            return handler(event, ...args);
        });
    };

    handleTrusted('window:minimize', () => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
            win.minimize();
        }
    });

    handleTrusted('window:maximize', () => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
            if (win.isMaximized()) {
                win.unmaximize();
            } else {
                win.maximize();
            }
        }
    });

    handleTrusted('window:close', () => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
            win.close();
        }
    });

    handleTrusted('window:isMaximized', () => {
        const win = getMainWindow();
        return Boolean(win && !win.isDestroyed() && win.isMaximized());
    });

    ipcMain.on('tray:sync-status', (event, payload = {}) => {
        if (!isTrustedIpcSender(event, { getMainWindow, isAllowedNavigation })) {
            return;
        }
        onSyncStatusUpdate({
            status: payload.status || 'synced',
            queuedCount: typeof payload.queuedCount === 'number' ? payload.queuedCount : 0
        });
    });

    handleTrusted('theme:get', () => ({
        themeSource: nativeTheme.themeSource,
        shouldUseDarkColors: nativeTheme.shouldUseDarkColors
    }));

    handleTrusted('theme:set', (_event, mode = 'system') => {
        if (['system', 'light', 'dark'].includes(mode)) {
            nativeTheme.themeSource = mode;
        }
        return {
            themeSource: nativeTheme.themeSource,
            shouldUseDarkColors: nativeTheme.shouldUseDarkColors
        };
    });

    handleTrusted('app:getInfo', () => ({
        version: app.getVersion() || pkgMeta.version,
        buildNumber: pkgMeta.buildNumber,
        distribution: distributionMode,
        apiBaseUrl: getApiBaseUrl(),
        isPackaged: app.isPackaged
    }));

    handleTrusted('updater:check', (_event, isManual = false) => {
        const updater = getAppUpdater();
        return updater ? updater.checkForUpdates(isManual) : { hasUpdate: false };
    });

    handleTrusted('updater:download', () => {
        const updater = getAppUpdater();
        if (!updater) return Promise.reject(new Error('更新调度器未就绪'));
        return updater.startDownload();
    });

    handleTrusted('updater:install', () => {
        const updater = getAppUpdater();
        if (!updater) {
            throw new Error('更新调度器未就绪');
        }
        return updater.quitAndInstall();
    });

    handleTrusted('updater:openDownloadDir', () => {
        const updater = getAppUpdater();
        return updater ? updater.openDownloadDir() : { ok: false };
    });

    handleTrusted('dialog:saveMarkdownFile', async (_event, payload = {}) => {
        const { content = '', suggestedName = 'note.md' } = payload;
        const cleanName = sanitizeFileName(suggestedName);
        const defaultFileName = cleanName.endsWith('.md') ? cleanName : `${cleanName}.md`;

        const result = await dialog.showSaveDialog(getMainWindow(), {
            title: '导出 Markdown',
            defaultPath: defaultFileName,
            filters: [{ name: 'Markdown', extensions: ['md'] }]
        });

        if (result.canceled || !result.filePath) {
            return { canceled: true };
        }

        await fs.promises.writeFile(result.filePath, content, 'utf-8');
        return { canceled: false, filePath: result.filePath };
    });

    handleTrusted('dialog:saveHtmlFile', async (_event, payload = {}) => {
        const { content = '', suggestedName = 'note.html' } = payload;
        const cleanName = sanitizeFileName(suggestedName);
        const defaultFileName = cleanName.endsWith('.html') ? cleanName : `${cleanName}.html`;

        const result = await dialog.showSaveDialog(getMainWindow(), {
            title: '导出 HTML',
            defaultPath: defaultFileName,
            filters: [{ name: 'HTML', extensions: ['html'] }]
        });

        if (result.canceled || !result.filePath) {
            return { canceled: true };
        }

        await fs.promises.writeFile(result.filePath, content, 'utf-8');
        return { canceled: false, filePath: result.filePath };
    });

    handleTrusted('mirror:setActiveUser', (_event, userId = '') => {
        return mirrorService.setActiveUser(userId);
    });

    handleTrusted('mirror:selectDir', () => {
        return mirrorService.selectDir(getMainWindow());
    });

    handleTrusted('mirror:getConfig', () => {
        return mirrorService.getConfig();
    });

    handleTrusted('mirror:setConfig', (_event, patch = {}) => {
        return mirrorService.setConfig(patch);
    });

    handleTrusted('mirror:runSync', (_event, payload = {}) => {
        return mirrorService.runSync(payload);
    });

    handleTrusted('mirror:openDir', () => {
        return mirrorService.openDir();
    });

    handleTrusted('shell:openDeepLink', async (_event, targetUrl = '') => {
        if (!isAllowedExternalDeepLink(targetUrl)) {
            throw new Error('已拦截非法的外部协议地址');
        }
        if (!shell || typeof shell.openExternal !== 'function') {
            throw new Error('桌面端外部协议启动器不可用');
        }
        await shell.openExternal(String(targetUrl).trim());
        return { ok: true };
    });
}

module.exports = {
    isTrustedIpcSender,
    isAllowedExternalDeepLink,
    registerIpcHandlers
};
