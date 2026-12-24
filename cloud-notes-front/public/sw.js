const CACHE_NAME = 'cloud-notes-shell-v1';
const SHELL_ASSETS = [
    '/index.html',
    '/manifest.json',
    '/favicon-32x32.png',
    '/logo192.png'
];
const BYPASS_PREFIXES = [
    '/api/',
    '/auth/',
    '/notes/',
    '/notebooks/',
    '/ai/',
    '/stash/',
    '/quick-notes/',
    '/uploads/',
    '/updates/',
    '/app/',
    '/health'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then(cache => cache.addAll(SHELL_ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches
            .keys()
            .then(keys =>
                Promise.all(
                    keys
                        .filter(key => key.startsWith('cloud-notes-shell-') && key !== CACHE_NAME)
                        .map(key => caches.delete(key))
                )
            )
            .then(() => self.clients.claim())
    );
});

const isBypassPath = pathname => {
    return pathname === '/sw.js' || BYPASS_PREFIXES.some(prefix => pathname.startsWith(prefix));
};

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') {
        return;
    }

    const url = new URL(request.url);
    if (url.origin !== self.location.origin || isBypassPath(url.pathname)) {
        return;
    }

    // 带哈希静态产物采用 Cache-First，确保离线秒开
    if (url.pathname.startsWith('/static/')) {
        event.respondWith(
            caches.open(CACHE_NAME).then(async cache => {
                const cached = await cache.match(request);
                if (cached) {
                    return cached;
                }
                const response = await fetch(request);
                if (response && response.ok) {
                    cache.put(request, response.clone());
                }
                return response;
            })
        );
        return;
    }

    // 页面导航与壳资源采用 Network-First，断网刷新回退缓存 index.html
    if (request.mode === 'navigate' || SHELL_ASSETS.includes(url.pathname)) {
        event.respondWith(
            caches.open(CACHE_NAME).then(async cache => {
                try {
                    const response = await fetch(request);
                    if (response && response.ok) {
                        const cacheKey = request.mode === 'navigate' ? '/index.html' : request;
                        cache.put(cacheKey, response.clone());
                    }
                    return response;
                } catch {
                    const cached = await cache.match(request.mode === 'navigate' ? '/index.html' : request);
                    if (cached) {
                        return cached;
                    }
                    throw new Error('offline-cache-miss');
                }
            })
        );
    }
});
