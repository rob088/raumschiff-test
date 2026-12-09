// Service Worker Raumschiff-Prototyp: nur lokale Dateien, relative Pfade (läuft auch unter /<repo>/).
// Bei jeder Änderung an den Dateien die Versionsnummer erhöhen.
const CACHE = 'raumschiff-v2';
const FILES = ['./', './index.html', './main.js', './ages.json', './feedback.html', './manifest.webmanifest', './vendor/three.module.js',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map((f) => c.add(f).catch(() => { /* einzelne Datei fehlt: ignorieren */ })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const heavy = /\/(vendor|icons)\//.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (heavy && hit) return hit;                       // Three.js und Icons: Cache zuerst
    try {                                               // sonst: Netz zuerst, Cache als Offline-Reserve
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      if (hit) return hit;
      if (req.mode === 'navigate') { const idx = await cache.match('./index.html'); if (idx) return idx; }
      throw err;
    }
  })());
});
