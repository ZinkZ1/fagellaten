// Sparar appens egna filer så att den startar även utan nät.
// Anrop till xeno-canto (sökningar och ljud) går alltid direkt mot nätet.
const CACHE = 'fagellaten-v8';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './arter.txt'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    // Ladda om öppna fönster så att den nya versionen syns direkt
    const wins = await self.clients.matchAll({ type: 'window' });
    wins.forEach(w => w.navigate(w.url).catch(() => {}));
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Alltid nätet först och förbi webbläsarens minne, så att nya versioner syns direkt.
  // Cachen används bara när telefonen saknar nät.
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      const copy = res.clone();
      if (res.ok) caches.open(CACHE).then(c => c.put(url.href, copy));
      return res;
    }).catch(() => caches.match(url.href, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
