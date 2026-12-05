// WaveCloud service worker
//  - app shell: stale-while-revalidate (instant load, updates in the background)
//  - songs/index.json: network-first (new songs appear), cached copy when offline
//  - cover images: cache-first
//  - audio: tracks the page has stored in Cache Storage ("wavecloud-audio-v1") are served from there with proper
//    HTTP Range support (so the <audio> element can start and seek instantly, offline too, with no blob URLs);
//    everything else goes straight to the network.
const VERSION = 'wavecloud-shell-v7';
const AUDIO_CACHE = 'wavecloud-audio-v1';
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm', webm: 'audio/webm' };
const SHELL = [
  './', 'index.html', 'embed.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/embed.js', 'js/config.js', 'js/util.js', 'js/art.js', 'js/store.js', 'js/library.js', 'js/loader.js',
  'js/player.js', 'js/viz.js', 'js/waveform.js', 'js/icons.js', 'js/peaks.js', 'js/spectro-worker.js',
  'js/stage.js', 'js/disco.js', 'js/dsp.js', 'js/wcdata.js', 'js/logos.js', 'js/pwa.js',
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
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (AUDIO.test(url.pathname)) { e.respondWith(audio(req, url)); return; }
  if (req.headers.has('range')) return;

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

/** Cached track -> a correct 200/206 response (Range-aware); not cached -> plain network request (Range passes through). */
async function audio(req, url) {
  let hit = null;
  try { hit = await (await caches.open(AUDIO_CACHE)).match(url.href); } catch { /* ignore */ }
  if (!hit) return fetch(req);
  const type = hit.headers.get('Content-Type') || TYPES[url.pathname.split('.').pop().toLowerCase()] || 'audio/mpeg';
  const range = req.headers.get('range');
  if (!range) return hit;
  const blob = await hit.blob(), size = blob.size;
  const m = /^bytes=(\d*)-(\d*)/.exec(range);
  if (!m || (m[1] === '' && m[2] === '')) return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  let start, end;
  if (m[1] === '') { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }          // "last N bytes"
  else { start = parseInt(m[1], 10); end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1); }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(blob.slice(start, end + 1, type), {
    status: 206,
    headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' },
  });
}
