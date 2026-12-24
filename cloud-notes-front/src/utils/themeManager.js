import { getEditorPreferences, setEditorPreferences } from './preferences';

/**
 * 统一应用主题管理器 (ThemeManager)
 * 遵循 Karpathy 原则：极简实效单例，统一调度 OS/Electron 与浏览器外观模式。
 */
class ThemeManager {
    constructor() {
        this.listeners = new Set();
        this.themeMode = 'system'; // 'system' | 'light' | 'dark'
        this.resolvedTheme = 'light'; // 'light' | 'dark'
        this.mediaQuery = null;
        this.domObserver = null;
        this._updatingDom = false;
        this.isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
        this.initialized = false;
    }

    init() {
        if (typeof window === 'undefined') return 'light';
        if (this.initialized) return this.resolvedTheme;

        const prefs = getEditorPreferences();
        this.themeMode = prefs.themeMode || 'system';

        // 监听 Web 端系统外观变更
        if (window.matchMedia) {
            this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
            const handleMediaChange = () => {
                if (this.themeMode === 'system') {
                    this.applyTheme();
                }
            };
            if (this.mediaQuery.addEventListener) {
                this.mediaQuery.addEventListener('change', handleMediaChange);
            } else if (this.mediaQuery.addListener) {
                this.mediaQuery.addListener(handleMediaChange);
            }
        }

        // 监听 Electron 桌面端 nativeTheme 广播
        if (this.isElectron && window.electronAPI?.theme?.onThemeChange) {
            window.electronAPI.theme.onThemeChange(data => {
                if (this.themeMode === 'system') {
                    this.applyTheme(data?.shouldUseDarkColors ? 'dark' : 'light');
                }
            });
            // 启动时同步至 Electron nativeTheme
            window.electronAPI.theme.set(this.themeMode).catch(() => {});
        }

        // 同步跨标签页偏好存储变更，防止 CSS 主题与 AntD 算法失步
        window.addEventListener('storage', e => {
            if (!e.key || e.key === 'cloud_notes_user_preferences') {
                const latestPrefs = getEditorPreferences();
                this.themeMode = latestPrefs.themeMode || 'system';
                this.applyTheme();
            }
        });

        // 监听外部脚本直接修改 html[data-theme]，保持 React 订阅态一致
        if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
            this.domObserver = new MutationObserver(() => {
                if (this._updatingDom) return;
                const domTheme = document.documentElement.getAttribute('data-theme');
                if ((domTheme === 'light' || domTheme === 'dark') && domTheme !== this.resolvedTheme) {
                    this.resolvedTheme = domTheme;
                    document.documentElement.style.colorScheme = domTheme;
                    this.notify();
                }
            });
            this.domObserver.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-theme']
            });
        }

        this.initialized = true;
        this.applyTheme();
        return this.resolvedTheme;
    }

    getThemeMode() {
        return this.themeMode;
    }

    getResolvedTheme() {
        return this.resolvedTheme;
    }

    resolveSystemTheme() {
        if (typeof window === 'undefined') return 'light';
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
    }

    applyTheme(forcedResolved = null) {
        if (forcedResolved) {
            this.resolvedTheme = forcedResolved;
        } else if (this.themeMode === 'dark') {
            this.resolvedTheme = 'dark';
        } else if (this.themeMode === 'light') {
            this.resolvedTheme = 'light';
        } else {
            this.resolvedTheme = this.resolveSystemTheme();
        }

        if (typeof document !== 'undefined') {
            const root = document.documentElement;
            this._updatingDom = true;
            try {
                root.setAttribute('data-theme', this.resolvedTheme);
                root.style.colorScheme = this.resolvedTheme;
            } finally {
                this._updatingDom = false;
            }
        }

        this.notify();
    }

    setThemeMode(mode, persist = true) {
        if (!['system', 'light', 'dark'].includes(mode)) return;
        this.themeMode = mode;
        if (persist) {
            setEditorPreferences({ themeMode: mode });
        }

        if (this.isElectron && window.electronAPI?.theme?.set) {
            window.electronAPI.theme.set(mode).catch(() => {});
        }

        this.applyTheme();
    }

    subscribe(callback) {
        this.listeners.add(callback);
        // 初始立即分发一次当前主题状态
        callback({ themeMode: this.themeMode, resolvedTheme: this.resolvedTheme });
        return () => {
            this.listeners.delete(callback);
        };
    }

    notify() {
        const payload = {
            themeMode: this.themeMode,
            resolvedTheme: this.resolvedTheme
        };
        this.listeners.forEach(cb => {
            try { cb(payload); } catch {}
        });
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('app-theme-changed', { detail: payload }));
        }
    }
}

export const themeManager = new ThemeManager();
export default themeManager;
