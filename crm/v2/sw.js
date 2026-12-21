/* المستشار CRM v2 — service worker للإشعارات */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type !== 'notify' || !d.payload) return;
  var p = d.payload;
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
  var url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.registration.scope) === 0) {
        c.focus();
        c.postMessage({ type: 'open', url: url });
        return;
      }
    }
    return self.clients.openWindow(url);
  }));
});
