// Service worker: מקבל התראות Push ומציג אותן גם כשהאפליקציה סגורה.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = { title: 'בואו לאכול! 🍽️', body: 'האוכל מוכן' };
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'dinner', renotify: true,
    vibrate: [300, 150, 300, 150, 600], requireInteraction: true, dir: 'rtl', lang: 'he',
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l.length ? l[0].focus() : self.clients.openWindow('/')));
});
