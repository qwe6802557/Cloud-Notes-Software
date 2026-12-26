const { app, BrowserWindow, shell, ipcMain, dialog, screen, Tray, Menu, globalShortcut, nativeImage, nativeTheme, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const AppUpdater = require('./updater');
const MirrorService = require('./mirrorService');
const { rewriteApiCorsRequestHeaders, rewriteApiCorsResponseHeaders } = require('./corsHelpers');
const { readPackageMeta, getApiBaseUrl: resolveApiBaseUrl, getApiOrigin: resolveApiOrigin } = require('./appMeta');
const { loadWindowState, createWindowStateManager } = require('./windowState');
const { registerIpcHandlers } = require('./ipcHandlers');

const pkgMeta = readPackageMeta();
const isDev = !app.isPackaged;
let distributionMode = 'nsis';

// 便携版数据隔离（必须在 app.whenReady 与单实例锁之前执行）
if (!isDev) {
    const exeDir = path.dirname(process.execPath);
    const portableMarker = path.join(exeDir, '.portable');
    if (fs.existsSync(portableMarker)) {
        try {
            const portableDataDir = path.join(exeDir, 'data');
            fs.mkdirSync(portableDataDir, { recursive: true });
            fs.accessSync(portableDataDir, fs.constants.W_OK);
            app.setPath('userData', portableDataDir);
            distributionMode = 'portable';
        } catch (err) {
            console.warn('[Portable] portable data dir unavailable, fallback to default userData:', err.message);
        }
    }
}

const getApiBaseUrl = () => resolveApiBaseUrl(isDev);
const getApiOrigin = () => resolveApiOrigin(isDev);

const setupApiCorsOriginRewrite = () => {
    if (!app.isPackaged || !session?.defaultSession?.webRequest) {
        return;
    }
    const apiOrigin = getApiOrigin();
    const filter = { urls: [`${apiOrigin}/*`] };

    session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
        callback({
            requestHeaders: rewriteApiCorsRequestHeaders(details.requestHeaders, apiOrigin)
        });
    });

    session.defaultSession.webRequest.onHeadersReceived(filter, (details, callback) => {
        callback({
            responseHeaders: rewriteApiCorsResponseHeaders(details.responseHeaders, details.initiator)
        });
    });
};

const mirrorService = new MirrorService({
    getUserDataPath: () => app.getPath('userData'),
    dialog,
    shell
});

// 默认启用硬件加速保障知识图谱 60fps 渲染；仅在崩溃自愈标记或显式环境变量存在时降级软渲染
const gpuFallbackFlagPath = path.join(app.getPath('userData'), 'gpu-fallback.flag');
const shouldDisableGpu =
    process.env.CLOUD_NOTES_DISABLE_GPU === '1' || fs.existsSync(gpuFallbackFlagPath);
if (shouldDisableGpu) {
    app.disableHardwareAcceleration();
}

app.on('child-process-gone', (_event, details) => {
    if (details?.type === 'GPU' && details?.reason !== 'clean-exit') {
        try {
            fs.writeFileSync(gpuFallbackFlagPath, new Date().toISOString(), 'utf8');
        } catch {}
    }
});

const devServerUrl = 'http://localhost:3000';
const appBuildPath = path.join(__dirname, '../build');
const appEntryUrl = isDev
    ? devServerUrl
    : pathToFileURL(path.join(appBuildPath, 'index.html')).toString();

let mainWindow = null;
let tray = null;
let appUpdater = null;
let startupUpdateTimer = null;
let isQuitting = false;
let currentSyncStatus = { status: 'synced', queuedCount: 0 };

const windowStateManager = createWindowStateManager({
    getUserDataPath: () => app.getPath('userData'),
    getMainWindow: () => mainWindow
});

const isInsideAppBuildPath = targetPath => {
    const relativePath = path.relative(appBuildPath, targetPath);
    return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
};

const isAllowedNavigation = targetUrl => {
    try {
        const parsedUrl = new URL(targetUrl);
        if (isDev) {
            return parsedUrl.origin === new URL(devServerUrl).origin;
        }
        return parsedUrl.protocol === 'file:' && isInsideAppBuildPath(fileURLToPath(parsedUrl));
    } catch {
        return false;
    }
};

const isSafeExternalUrl = targetUrl => {
    try {
        const parsedUrl = new URL(targetUrl);
        return ['http:', 'https:', 'mailto:'].includes(parsedUrl.protocol);
    } catch {
        return false;
    }
};

const clearStartupUpdateTimer = () => {
    if (startupUpdateTimer) {
        clearTimeout(startupUpdateTimer);
        startupUpdateTimer = null;
    }
};

const showMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    updateTrayMenu();
};

const toggleMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
        mainWindow.hide();
    } else {
        showMainWindow();
    }
    updateTrayMenu();
};

const getAppIcon = () => {
    const candidates = [
        path.join(__dirname, '../build/favicon.ico'),
        path.join(__dirname, '../build/favicon-32x32.png'),
        path.join(__dirname, '../assets/icon.ico'),
        path.join(__dirname, '../public/favicon.ico'),
        path.join(__dirname, '../public/favicon-32x32.png')
    ];

    for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
            const img = nativeImage.createFromPath(filePath);
            if (!img.isEmpty()) {
                return img;
            }
        }
    }
    return null;
};

const getTrayIcon = () => getAppIcon() || nativeImage.createEmpty();

const getSyncStatusText = () => {
    const count = currentSyncStatus.queuedCount || 0;
    switch (currentSyncStatus.status) {
        case 'syncing':
            return `同步中: 剩余 ${count || 1} 篇...`;
        case 'pending':
            return `本地已存: ${count} 篇待同步`;
        case 'offline':
            return `离线保护中 (待同步: ${count})`;
        case 'conflict':
            return '检测到待裁决内容冲突';
        case 'synced':
        default:
            return '状态: 全部已同步';
    }
};

const updateTrayMenu = () => {
    if (!tray) return;

    const isVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized();
    const statusText = getSyncStatusText();

    const contextMenu = Menu.buildFromTemplate([
        {
            label: isVisible ? '隐藏窗口' : '显示云笔记',
            click: toggleMainWindow
        },
        {
            label: '新建笔记 (Ctrl+Alt+N)',
            click: () => {
                showMainWindow();
                mainWindow?.webContents.send('shortcut:quick-new-note');
            }
        },
        {
            label: '全局搜索 (Ctrl+Alt+F)',
            click: () => {
                showMainWindow();
                mainWindow?.webContents.send('shortcut:open-command-palette');
            }
        },
        {
            label: '打开随心记 (Ctrl+Alt+M)',
            click: () => {
                showMainWindow();
                mainWindow?.webContents.send('shortcut:open-memo');
            }
        },
        { type: 'separator' },
        {
            label: statusText,
            enabled: false
        },
        { type: 'separator' },
        {
            label: '检查新版本...',
            click: () => {
                showMainWindow();
                appUpdater?.checkForUpdates(true);
            }
        },
        { type: 'separator' },
        {
            label: '退出云笔记',
            click: () => {
                isQuitting = true;
                app.quit();
            }
        }
    ]);

    tray.setContextMenu(contextMenu);
    tray.setToolTip(`云笔记 - ${statusText}`);
};

const createTray = () => {
    if (tray) return;

    tray = new Tray(getTrayIcon());
    // Windows 双击会连续派发 click，统一在单击切显隐避免重复触发闪烁
    tray.on('click', toggleMainWindow);
    updateTrayMenu();
};

const registerShortcutSafely = (accelerator, handler) => {
    try {
        const registered = globalShortcut.register(accelerator, handler);
        if (!registered) {
            console.warn(`[Shortcut] Global shortcut occupied or rejected: ${accelerator}`);
        }
    } catch (err) {
        console.error(`Failed to register global shortcut ${accelerator}:`, err);
    }
};

const registerGlobalShortcuts = () => {
    registerShortcutSafely('CommandOrControl+Alt+N', () => {
        showMainWindow();
        mainWindow?.webContents.send('shortcut:quick-new-note');
    });

    registerShortcutSafely('CommandOrControl+Alt+F', () => {
        showMainWindow();
        mainWindow?.webContents.send('shortcut:open-command-palette');
    });

    registerShortcutSafely('CommandOrControl+Alt+M', () => {
        showMainWindow();
        mainWindow?.webContents.send('shortcut:open-memo');
    });

    registerShortcutSafely('CommandOrControl+Alt+C', () => {
        toggleMainWindow();
    });
};

function createWindow() {
    const windowState = loadWindowState({
        userDataPath: app.getPath('userData'),
        screen
    });
    const windowIcon = getAppIcon();

    mainWindow = new BrowserWindow({
        width: windowState.width,
        height: windowState.height,
        x: windowState.x,
        y: windowState.y,
        minWidth: 900,
        minHeight: 600,
        frame: false,
        ...(windowIcon ? { icon: windowIcon } : {}),
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#0B1120' : '#f8fafc',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
        }
    });

    if (windowState.isMaximized) {
        mainWindow.maximize();
    }

    mainWindow.loadURL(appEntryUrl);

    appUpdater = new AppUpdater(mainWindow, {
        distribution: distributionMode,
        buildNumber: pkgMeta.buildNumber
    });

    clearStartupUpdateTimer();
    startupUpdateTimer = setTimeout(() => {
        startupUpdateTimer = null;
        if (mainWindow && !mainWindow.isDestroyed()) {
            appUpdater?.checkForUpdates(false);
        }
    }, 5000);

    mainWindow.on('resize', windowStateManager.scheduleSave);
    mainWindow.on('move', windowStateManager.scheduleSave);

    // 默认拦截关闭并隐藏到托盘，仅显式退出时同步落盘后销毁窗口
    mainWindow.on('close', event => {
        if (!isQuitting) {
            event.preventDefault();
            windowStateManager.flushNow();
            mainWindow.hide();
            updateTrayMenu();
            return false;
        }
        windowStateManager.flushNow();
    });

    mainWindow.on('closed', () => {
        clearStartupUpdateTimer();
        mainWindow = null;
    });

    mainWindow.on('maximize', () => {
        windowStateManager.scheduleSave();
        mainWindow?.webContents.send('window:maximized-change', true);
    });

    mainWindow.on('unmaximize', () => {
        windowStateManager.scheduleSave();
        mainWindow?.webContents.send('window:maximized-change', false);
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (isSafeExternalUrl(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
        if (isAllowedNavigation(navigationUrl)) {
            return;
        }

        event.preventDefault();
        if (isSafeExternalUrl(navigationUrl)) {
            shell.openExternal(navigationUrl);
        }
    });

    mainWindow.webContents.on('context-menu', event => {
        if (!isDev) {
            event.preventDefault();
        }
    });

    if (isDev) {
        mainWindow.webContents.openDevTools();
    }
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        showMainWindow();
    });

    app.whenReady().then(() => {
        setupApiCorsOriginRewrite();
        createWindow();
        createTray();
        registerGlobalShortcuts();
    });

    app.on('before-quit', () => {
        isQuitting = true;
        clearStartupUpdateTimer();
        windowStateManager.flushNow();
        globalShortcut.unregisterAll();
    });

    app.on('will-quit', () => {
        clearStartupUpdateTimer();
        globalShortcut.unregisterAll();
    });

    app.on('window-all-closed', () => {
        if (process.platform === 'darwin') {
            updateTrayMenu();
        }
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        } else {
            showMainWindow();
        }
    });
}

nativeTheme.on('updated', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('theme:changed', {
            themeSource: nativeTheme.themeSource,
            shouldUseDarkColors: nativeTheme.shouldUseDarkColors
        });
    }
});

registerIpcHandlers({
    ipcMain,
    app,
    dialog,
    shell,
    nativeTheme,
    mirrorService,
    pkgMeta,
    distributionMode,
    getApiBaseUrl,
    getMainWindow: () => mainWindow,
    getAppUpdater: () => appUpdater,
    isAllowedNavigation,
    onSyncStatusUpdate: nextStatus => {
        currentSyncStatus = nextStatus;
        updateTrayMenu();
    }
});
