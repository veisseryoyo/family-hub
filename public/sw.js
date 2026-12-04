// Service worker: receives Web Push and shows the notification even when the app is closed.
// The server sends the title/body already translated to the device's language.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = { title: 'Family Hub', body: '', lang: 'en', dir: 'ltr' };
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: d.test ? 'test' : 'dinner', renotify: true,
    vibrate: [300, 150, 300, 150, 600], requireInteraction: true, dir: d.dir || 'ltr', lang: d.lang || 'en',
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l.length ? l[0].focus() : self.clients.openWindow('/')));
});
