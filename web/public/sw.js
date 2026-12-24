// Nexora service worker: yalnızca uygulama kabuğunu (HTML/JS/CSS/ikon) önbelleğe alır.
// API yanıtları, medya ve mesajlar ASLA önbelleğe alınmaz.
const CACHE = 'nexora-shell-v4';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/v1/') || url.pathname === '/version.json') return;
  // Yasal sayfalar kabuk değildir: olduğu gibi ağdan gelir
  if (/^\/(gizlilik|kosullar|cocuk-guvenligi|hesap-silme|yasal\/)/.test(url.pathname)) return;
  if (e.request.mode === 'navigate') {
    // Ağ öncelikli: güncel sürüm; çevrimdışıysa önbellekteki kabuk
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return r; }).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    // Sürüm adlı (hash'li) dosyalar: önbellek öncelikli
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })));
  }
});

// ---- Uygulama kapalıyken bildirim ----
// Push yükü yalnızca {t:'msg'|'call'} taşır; gönderen ve içerik push servisine hiç verilmez.
self.addEventListener('push', (e) => {
  let t = 'msg'; try { t = e.data.json().t; } catch { /* varsayılan */ }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window' });
    if (wins.some((c) => c.visibilityState === 'visible' && c.focused)) return; // uygulama ekranda: zaten gösteriyor
    const call = t === 'call';
    await self.registration.showNotification('Nexora', {
      body: call ? 'Gelen arama · Yanıtlamak için dokunun' : 'Yeni mesaj',
      tag: call ? 'nx-call' : 'nx-msg', renotify: true, requireInteraction: call,
      vibrate: call ? [400, 200, 400, 200, 400, 200, 400] : [120, 60, 120],
      icon: '/icon-192.png', badge: '/badge-96.png', lang: 'tr', timestamp: Date.now(),
    });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const convId = e.notification.data && e.notification.data.convId;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((c) => new URL(c.url).origin === location.origin);
    if (!w) { await self.clients.openWindow('/'); return; }
    if (convId) w.postMessage({ t: 'open', convId });
    await w.focus().catch(() => {});
  })());
});
