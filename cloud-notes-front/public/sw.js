const CACHE_PREFIX = 'cloud-notes-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;

const resolveScopePrefix = () => {
    try {
        const scopePath = new URL(self.registration.scope).pathname;
        return scopePath.replace(/\/+$/, '');
    } catch {
        return '';
    }
};

const SCOPE_PREFIX = resolveScopePrefix();
const withScope = relPath => `${SCOPE_PREFIX}${relPath}`;

const INDEX_SHELL_PATH = withScope('/index.html');
const STATIC_PREFIX = withScope('/static/');
const SHELL_ASSETS = [
    INDEX_SHELL_PATH,
    withScope('/manifest.json'),
    withScope('/favicon-32x32.png'),
    withScope('/logo192.png')
];

const BYPASS_PREFIXES = [
    '/api/',
    '/auth/',
    '/vault/',
    '/rag/',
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

const stripScopePrefix = pathname => {
    if (SCOPE_PREFIX && pathname.startsWith(SCOPE_PREFIX)) {
        const stripped = pathname.slice(SCOPE_PREFIX.length);
        return stripped.startsWith('/') ? stripped : `/${stripped}`;
    }
    return pathname;
};

const isBypassPath = pathname => {
    const normalized = stripScopePrefix(pathname);
    return (
        normalized === '/sw.js' ||
        pathname === withScope('/sw.js') ||
        BYPASS_PREFIXES.some(prefix => pathname.startsWith(prefix) || normalized.startsWith(prefix))
    );
};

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
                        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
                        .map(key => caches.delete(key))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener('message', event => {
    if (event?.data?.type !== 'CLEAR_CACHE') {
        return;
    }
    event.waitUntil(
        caches
            .keys()
            .then(keys =>
                Promise.all(
                    keys
                        .filter(key => key.startsWith(CACHE_PREFIX))
                        .map(key => caches.delete(key))
                )
            )
    );
});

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
    if (url.pathname.startsWith(STATIC_PREFIX) || url.pathname.startsWith('/static/')) {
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
                        const cacheKey = request.mode === 'navigate' ? INDEX_SHELL_PATH : request;
                        cache.put(cacheKey, response.clone());
                    }
                    return response;
                } catch {
                    const cached = await cache.match(request.mode === 'navigate' ? INDEX_SHELL_PATH : request);
                    if (cached) {
                        return cached;
                    }
                    throw new Error('offline-cache-miss');
                }
            })
        );
    }
});
