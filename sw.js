// Sparar appens egna filer så att den startar även utan nät.
// Ljud och sonogram för listor man sparat offline ligger i AUDIO och spelas därifrån.
// Övriga anrop till xeno-canto (sökningar och ljud) går direkt mot nätet.
const CACHE = 'fagellaten-v11';
const AUDIO = 'fagellaten-ljud';   // byts aldrig ut vid uppdateringar
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './arter.txt'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // Rensa bara egna gamla versioner. Andra appar på samma domän (t.ex. orskar/) har egna cachar.
    await Promise.all(keys.filter(k => k.startsWith('fagellaten-v') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    // Ladda om öppna fönster så att den nya versionen syns direkt
    const wins = await self.clients.matchAll({ type: 'window' });
    wins.forEach(w => w.navigate(w.url).catch(() => {}));
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Ljudfiler och sonogram från xeno-canto: använd den sparade kopian om den finns
  if (url.hostname === 'xeno-canto.org' && (/\/download$/.test(url.pathname) || url.pathname.startsWith('/sounds/'))) {
    e.respondWith(caches.open(AUDIO).then(c => c.match(url.href, { ignoreVary: true })).then(hit => hit || fetch(e.request)));
    return;
  }
  if (url.origin !== location.origin) return;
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
