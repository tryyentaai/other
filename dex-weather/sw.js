// App shell offline cache. Weather data is never served stale from here; the app keeps its own 10-minute cache.
const V = 'dex-v2';
const CDN = ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'];
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'providers.js', 'map.js', 'fx.js', 'dex.js', 'script.js', 'fmt.js', 'conditions.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL).then(() => Promise.all(CDN.map(u => fetch(u, { mode: 'cors' }).then(r => r.ok && c.put(u, r)).catch(() => {}))))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.host === 'unpkg.com') { e.respondWith(caches.match(e.request.url).then(hit => hit || fetch(e.request))); return; }
  if (u.origin !== location.origin) return;
  // network first so updates land immediately; cache as the offline fallback
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
