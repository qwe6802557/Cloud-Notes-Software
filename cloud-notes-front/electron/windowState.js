const fs = require('fs');
const path = require('path');

const DEFAULT_WINDOW_STATE = {
    width: 1200,
    height: 800,
    isMaximized: false
};

/**
 * 加载持久化窗口尺寸与位置，并在外接显示器断开后自愈至可见区域
 */
function loadWindowState({ userDataPath, screen }) {
    const statePath = path.join(userDataPath, 'window-state.json');
    try {
        if (!fs.existsSync(statePath)) return { ...DEFAULT_WINDOW_STATE };

        const raw = fs.readFileSync(statePath, 'utf-8');
        const state = JSON.parse(raw);

        if (typeof state.x === 'number' && typeof state.y === 'number') {
            const displays = screen.getAllDisplays();
            const isVisible = displays.some(display => {
                const { x, y, width, height } = display.bounds;
                return (
                    state.x >= x - 20 &&
                    state.x <= x + width - 100 &&
                    state.y >= y - 20 &&
                    state.y <= y + height - 100
                );
            });
            if (!isVisible) {
                delete state.x;
                delete state.y;
            }
        }

        return { ...DEFAULT_WINDOW_STATE, ...state };
    } catch {
        return { ...DEFAULT_WINDOW_STATE };
    }
}

/**
 * 创建带防抖与退出同步落盘能力的窗口状态管理器，防止应用退出时丢失最后窗口尺寸
 */
function createWindowStateManager({ getUserDataPath, getMainWindow }) {
    let saveTimer = null;

    const persistNow = () => {
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
        }
        try {
            const win = getMainWindow();
            if (!win || win.isDestroyed()) return;
            const isMaximized = win.isMaximized();
            const bounds = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
            const statePath = path.join(getUserDataPath(), 'window-state.json');
            fs.writeFileSync(statePath, JSON.stringify({ ...bounds, isMaximized }), 'utf-8');
        } catch {}
    };

    const scheduleSave = () => {
        const win = getMainWindow();
        if (!win || win.isDestroyed()) return;
        if (saveTimer) {
            clearTimeout(saveTimer);
        }
        saveTimer = setTimeout(() => {
            saveTimer = null;
            persistNow();
        }, 300);
    };

    return {
        scheduleSave,
        flushNow: persistNow
    };
}

module.exports = {
    DEFAULT_WINDOW_STATE,
    loadWindowState,
    createWindowStateManager
};
