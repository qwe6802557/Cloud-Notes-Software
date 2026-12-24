import { isElectronApp, isFileProtocol } from './env';

/**
 * 仅在 Web 生产 HTTPS/HTTP 环境下注册轻量离线壳 Service Worker，不影响桌面端与开发热重载
 */
export function registerServiceWorker() {
    if (
        process.env.NODE_ENV !== 'production' ||
        typeof window === 'undefined' ||
        isElectronApp() ||
        isFileProtocol() ||
        !('serviceWorker' in navigator) ||
        !/^https?:$/.test(window.location.protocol)
    ) {
        return;
    }

    const basePrefix = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
    const swUrl = `${basePrefix}/sw.js`;

    window.addEventListener('load', () => {
        navigator.serviceWorker.register(swUrl).catch(err => {
            console.warn('[SW] 离线壳注册失败:', err.message);
        });
    });
}
