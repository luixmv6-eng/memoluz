/* =========================
   SERVICE WORKER (PWA)
   - Cache estático para offline
   - Notificaciones (click)
   ========================= */

const CACHE_NAME = 'reminders-cache-v1';
const ASSETS = [
  '/',             // útil si sirves desde raíz
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event)=>{
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event)=>{
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k!==CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event)=>{
  const req = event.request;
  // Estrategia: cache-first con fallback a red
  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res=>{
      // Actualiza cache en segundo plano
      const copy = res.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
      return res;
    }).catch(()=> cached)) // si no hay red, sirve cache si existe
  );
});

self.addEventListener('notificationclick', function(event){
  event.notification.close();
  const url = '/';
  event.waitUntil(
    clients.matchAll({ type:'window', includeUncontrolled:true }).then(windowClients=>{
      for (const client of windowClients){
        if (client.url.includes(url) && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
