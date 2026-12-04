// WaveCloud service worker
//  - app shell: stale-while-revalidate (instant load, updates in the background)
//  - songs/index.json: network-first (new songs appear), cached copy when offline
//  - cover images: cache-first
//  - audio is NOT handled here: HTTP Range requests go straight to the network and the page itself
//    stores full tracks in Cache Storage ("wavecloud-audio-v1") for offline playback.
const VERSION = 'wavecloud-shell-v5';
const SHELL = [
  './', 'index.html', 'embed.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/embed.js', 'js/config.js', 'js/util.js', 'js/art.js', 'js/store.js', 'js/library.js', 'js/loader.js',
  'js/player.js', 'js/viz.js', 'js/waveform.js', 'js/icons.js', 'js/peaks.js', 'js/spectro-worker.js',
  'js/stage.js', 'js/disco.js', 'js/dsp.js', 'js/wcdata.js',
  'assets/icon.svg', 'assets/icon-192.png', 'assets/icon-512.png',
];
const AUDIO = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|webm)$/i;
const IMAGE = /\.(jpe?g|png|webp|gif|svg)$/i;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('wavecloud-shell-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || AUDIO.test(url.pathname)) return;

  if (url.pathname.endsWith('/index.json') || url.pathname.endsWith('/playlist.m3u')) {
    e.respondWith(networkFirst(req));
  } else if (IMAGE.test(url.pathname) && url.pathname.includes('/songs/')) {
    e.respondWith(cacheFirst(req));
  } else {
    e.respondWith(staleWhileRevalidate(req, e));
  }
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) || new Response('{"tracks":[]}', { headers: { 'Content-Type': 'application/json' } });
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, e) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  return (await net) || (await cache.match('index.html')) || Response.error();
}
