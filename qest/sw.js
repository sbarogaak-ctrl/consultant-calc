const CACHE = 'qest-privacy-3';
const ASSETS = [
    './',
    './index.html',
    './manifest.webmanifest',
    './icon-192.png',
    './icon-512.png',
    './maskable-192.png',
    './maskable-512.png',
    './apple-touch-icon.png',
    './logo-mark.png',
    '../links/qr-links.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        await cache.addAll(ASSETS);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter((key) => key !== CACHE && key.startsWith('qest-')).map((key) => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;

    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const response = await fetch(request);
                if (response && response.ok) {
                    const cache = await caches.open(CACHE);
                    await cache.put('./index.html', response.clone());
                }
                return response;
            } catch {
                const cache = await caches.open(CACHE);
                return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
            }
        })());
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request, { ignoreSearch: true });
        if (hit) return hit;
        try {
            const response = await fetch(request);
            if (response && response.ok) await cache.put(request, response.clone());
            return response;
        } catch {
            return (await cache.match(request, { ignoreSearch: true })) || Response.error();
        }
    })());
});
