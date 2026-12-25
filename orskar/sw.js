// Fågelväder Örskär: sparar appens egna filer så att den startar även utan nät.
// Väderprognosen sparas av appen själv (senast hämtade visas om nätet saknas).
const CACHE = 'orskar-v1';
const SHELL = ['./', './index.html', './strack.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // Rensa bara egna gamla versioner, inte Fågelläten som ligger på samma domän
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('orskar-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    const wins = await self.clients.matchAll({ type: 'window' });
    wins.forEach(w => w.navigate(w.url).catch(() => {}));
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Nätet först, cachen bara när telefonen saknar nät
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      const copy = res.clone();
      if (res.ok) caches.open(CACHE).then(c => c.put(url.href, copy));
      return res;
    }).catch(() => caches.match(url.href, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
