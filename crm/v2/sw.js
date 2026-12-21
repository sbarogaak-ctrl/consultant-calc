/* المستشار CRM v2 — service worker
   - بيخزّن هيكل التطبيق عشان يفتح ويشتغل من غير نت.
   - الإشعارات زي ما هي.
   - البوابة (Apps Script) والشبكة الخارجية: نت بس — مفيش تخزين لبيانات العملاء هنا.
   مهم: لو غيّرت أي ملف من ملفات التطبيق، غيّر رقم CACHE_VERSION عشان الموبايل ياخد النسخة الجديدة. */
const CACHE_VERSION = 'crm-v2-shell-7';
const SHELL = [
  './',
  './index.html',
  './db2.js',
  './core.js',
  './engine.js',
  './ui.js',
  './notify.js',
  './pdf.js',
  './manifest.webmanifest',
  './assets/logo-160.png',
  './assets/logo-192.png',
  './assets/logo-320.png',
  './assets/logo-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then(function (c) { return c.addAll(SHELL); })
      .catch(function () {})
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE_VERSION && k.indexOf('crm-v2-') === 0) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

const OFFLINE_HTML = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1"><title>المستشار CRM</title>' +
  '<body style="margin:0;background:#07101A;color:#FBF6EC;font-family:Tahoma,sans-serif;display:grid;place-items:center;height:100vh;text-align:center">' +
  '<div><div style="font-size:18px;font-weight:700;margin-bottom:8px">مفيش نت ومفيش نسخة محفوظة</div>' +
  '<div style="font-size:13px;color:rgba(251,246,236,.6)">افتح التطبيق مرة واحدة والنت شغال، وبعدها هيشتغل أوفلاين.</div></div></body></html>';

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;   // البوابة والشبكة الخارجية: نت بس

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (r) {
        const copy = r.clone();
        caches.open(CACHE_VERSION).then(function (c) { c.put('./index.html', copy); }).catch(function () {});
        return r;
      }).catch(function () {
        return caches.match('./index.html', { ignoreSearch: true })
          .then(function (hit) { return hit || caches.match('./'); })
          .then(function (hit) {
            return hit || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
          });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      const net = fetch(req).then(function (r) {
        if (r && r.ok) {
          const copy = r.clone();
          caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return r;
      }).catch(function () { return null; });
      return hit || net.then(function (r) { return r || new Response('', { status: 504 }); });
    })
  );
});

/* ---------- الإشعارات ---------- */
self.addEventListener('message', function (e) {
  const d = e.data || {};
  if (d.type !== 'notify' || !d.payload) return;
  const p = d.payload;
  e.waitUntil(self.registration.showNotification(p.title, {
    body: p.body,
    icon: './assets/logo-192.png',
    badge: './assets/logo-192.png',
    tag: p.tag || 'crm',
    renotify: false,
    dir: 'rtl',
    lang: 'ar',
    data: { url: p.url || './' }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.url.indexOf(self.registration.scope) === 0) {
        c.focus();
        c.postMessage({ type: 'open', url: url });
        return;
      }
    }
    return self.clients.openWindow(url);
  }));
});
