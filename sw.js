const CACHE = 'calc-v14-0';
const ASSETS = [
    "./index.html",
    "./calc-engine.js",
    "./app-v12.js",
    "./app-v12.css",
    "./manifest.webmanifest",
    "./icons/icon-192.png",
    "./icons/icon-512.png",
    "./icons/maskable-192.png",
    "./icons/maskable-512.png",
    "./icons/apple-touch-180.png",
    "./icons/favicon-32.png",
    "./GT-America-Standard-Bold.woff2",
    "./GT-America-Standard-Medium.woff2",
    "./GT-America-Standard-Regular.woff2",
    "./SeasonMix-Medium.woff2",
    "./SeasonMix-Regular.woff2",
    "./aime-300.woff2",
    "./aime-400.woff2",
    "./aime-700.woff2",
    "./aime-800.woff2",
    "./melange-grotesk-350.woff2",
    "./melange-grotesk-400.woff2",
    "./melange-grotesk-500.woff2",
    "./melange-grotesk-600.woff2",
    "./plex-ar-400-arabic.woff2",
    "./plex-ar-400-latin.woff2",
    "./plex-ar-600-arabic.woff2",
    "./plex-ar-600-latin.woff2",
    "./plex-ar-700-arabic.woff2",
    "./plex-ar-700-latin.woff2",
    "./links/logo-mark.png",
    "./links/qr-links.png"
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
        await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // The public lead calculator at /qest/ runs its own service worker and cache.
    // Leave those requests alone so a visit there never overwrites this app's offline copy.
    const scopePath = new URL(self.registration.scope).pathname;
    // /qest/ (the public lead calculator) and /crm/ (the CRM) run their own service workers and caches.
    // Leave their requests alone so a visit there never overwrites this app's offline copy, and vice versa.
    if (url.pathname.startsWith(scopePath + 'qest/')) return;
    if (url.pathname.startsWith(scopePath + 'crm/')) return;
    // /go/ (the click gateway) also runs on its own: a click there must never overwrite this app's
    // cached index.html with the redirect page, and it must still work when the app is offline.
    if (url.pathname.startsWith(scopePath + 'go/')) return;

    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const response = await fetch(request);
                if (response && response.ok) {
                    const cache = await caches.open(CACHE);
                    await cache.put('index.html', response.clone());
                }
                return response;
            } catch {
                const cache = await caches.open(CACHE);
                return (await cache.match('index.html')) || (await cache.match('./index.html')) || Response.error();
            }
        })());
        return;
    }

    // code is always fetched fresh when there is a connection; media falls back to the cache
    const isCode = /\.(js|css|html|webmanifest)$/.test(url.pathname);
    if (isCode) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE);
            try {
                const response = await fetch(request, { cache: 'no-cache' });
                if (response && response.ok) await cache.put(request, response.clone());
                return response;
            } catch {
                return (await cache.match(request, { ignoreSearch: true })) || Response.error();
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
