/* المستشار CRM — service worker (scope: /crm/) */
importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js');
const CACHE = 'crm-v1-28';

/* the shared calculation engine lives one level up, at the repo root,
   so the calculator and the CRM import the exact same file */
const ENGINE = new URL('../calc-engine.js', self.location.href).href;

const ASSETS = [
    './',
    './index.html',
    './app.js',
    './i18n.js',
    './config.js',
    './sync.js',
    './db.js',
    './logic.js',
    './crm.css',
    './manifest.webmanifest',
    './privacy.html',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/maskable-192.png',
    './icons/maskable-512.png',
    './icons/apple-touch-180.png',
    './icons/favicon-32.png',
    './icons/favicon.ico',
    './fonts/melange-grotesk-350.woff2',
    './fonts/melange-grotesk-400.woff2',
    './fonts/melange-grotesk-500.woff2',
    './fonts/melange-grotesk-600.woff2',
    './fonts/aime-300.woff2',
    './fonts/aime-400.woff2',
    './fonts/aime-700.woff2',
    './fonts/aime-800.woff2',
    './fonts/plex-ar-400-arabic.woff2',
    './fonts/plex-ar-400-latin.woff2',
    './fonts/plex-ar-600-arabic.woff2',
    './fonts/plex-ar-600-latin.woff2',
    './fonts/plex-ar-700-arabic.woff2',
    './fonts/plex-ar-700-latin.woff2'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        /* one file at a time: a single missing asset must never stop the app
           from installing, and Cache.addAll refuses a list with repeats */
        const list = [...new Set(ASSETS)];
        const missing = [];
        for (const asset of list) {
            try { await cache.add(new Request(asset, { cache: 'reload' })); }
            catch (e) { missing.push(asset); }
        }
        try { await cache.add(ENGINE); } catch (e) { /* engine also ships in the app bundle path */ }
        if (missing.length) console.warn('[crm sw] could not cache: ' + missing.join(', '));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('crm-')).map((k) => caches.delete(k)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    const scopePath = new URL(self.registration.scope).pathname;
    const inScope = url.pathname.startsWith(scopePath);
    const isEngine = url.href === ENGINE;

    // never touch the calculator (/), its lead page (/qest/) or anything outside this app
    if (!inScope && !isEngine) return;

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

    // code is fetched fresh when there is a connection, cached copy when there is not
    const isCode = /\.(js|css|html|webmanifest)$/.test(url.pathname);
    if (isCode || isEngine) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE);
            try {
                const response = await fetch(request, { cache: 'no-cache' });
                if (response && response.ok) await cache.put(request, response.clone());
                return response;
            } catch {
                return (await cache.match(request, { ignoreSearch: true })) || (await cache.match(url.href, { ignoreSearch: true })) || Response.error();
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

