// Clutch offline shell. Network-first for our own files (updates land right away),
// cache as the offline fallback. Google Fonts are cached on first use.
// Bump VERSION whenever the file list changes.
const VERSION = 'clutch-v1.0.1';
const FONT_CACHE = 'clutch-fonts-v1';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png',
  'data/cards.js', 'data/categories.js', 'data/merchants.js', 'data/programs.js', 'data/rotating.js',
  'engine/benefits.js', 'engine/catalog.js', 'engine/data.js', 'engine/dates.js', 'engine/format.js', 'engine/ics.js',
  'engine/importer.js', 'engine/nearby.js', 'engine/parse.js', 'engine/rank.js', 'engine/share.js', 'engine/store.js', 'engine/text.js',
  'ui/answer.js', 'ui/cardart.js', 'ui/cardsheet.js', 'ui/common.js', 'ui/demo.js', 'ui/dom.js', 'ui/hero3d.js', 'ui/icons.js',
  'ui/motion.js', 'ui/perksheet.js', 'ui/picker.js', 'ui/sharesheet.js', 'ui/sheet.js', 'ui/wallpaper.js',
  'ui/screens/insights.js', 'ui/screens/more.js', 'ui/screens/onboarding.js', 'ui/screens/pay.js', 'ui/screens/perks.js', 'ui/screens/wallet.js',
  'vendor/gsap.min.js', 'vendor/ScrollTrigger.min.js', 'vendor/Draggable.min.js', 'vendor/qrcode.js',
  'vendor/three/three.module.js', 'vendor/three/three.core.js',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION)
      // allSettled: one missing file must not block the whole install
      .then(c => Promise.allSettled(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== FONT_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: stylesheet + font files, cache-first with background refresh
  if (url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONT_CACHE).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== location.origin) return;   // Overpass etc. go straight to the network

  // Network first so updates land right away, but fall back to the cache after 3 s on a weak signal.
  e.respondWith((async () => {
    const fromCache = async () => {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('index.html');
      return null;
    };
    const net = fetch(req).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return r;
    });
    const timeout = new Promise(res => setTimeout(() => res('timeout'), 3000));
    try {
      const first = await Promise.race([net, timeout]);
      if (first !== 'timeout') return first;
      return (await fromCache()) || (await net);
    } catch {
      return (await fromCache()) || Response.error();
    }
  })());
});
