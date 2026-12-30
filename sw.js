// WaveCloud service worker
//  - app shell: stale-while-revalidate (instant load, updates in the background)
//  - songs/index.json: network-first (new songs appear), cached copy when offline
//  - covers, analysis files (.wcdata), the GIFs of the GIF dancer and its video clips (.mp4): cache-first in their own cache ("wavecloud-media-v1"), fetched once
//    and then never again
//  The audio and media caches are never touched by an app update: only the app shell ("wavecloud-shell-*") is replaced. They are
//  emptied only by Settings → Offline cache → Clear, or by the browser itself when the device is out of space.
//  - audio: tracks the page has stored in Cache Storage ("wavecloud-audio-v1") are served from there with proper
//    HTTP Range support (so the <audio> element can start and seek instantly, offline too, with no blob URLs);
//    everything else goes straight to the network.
//  - periodic background sync (installed Chrome on Android): looks for tracks you have not seen yet, puts a number on
//    the app icon and (if you allowed it) shows a notification. No push server involved.
const VERSION = 'wavecloud-shell-v128';
const AUDIO_CACHE = 'wavecloud-audio-v1';      // keep these two names: a new name would throw away everything that was downloaded
const MEDIA_CACHE = 'wavecloud-media-v1';
const MEDIA = /\/(?:songs|gifs)\/.*\.(?:wcdata|art|jpe?g|png|webp|gif|svg)$|\/fly\/notes-(?:big\d?|second\d?|judge\d?)\.(?:f16|json)$/i;      // (the big note fly, 1.5 MB as .f16 (6 MB as .json): fetched once, when Hero first listens to a song; a better one gets a new file name)
const VIDEO = /^(?!.*\/__clips\/).*\.(?:mp4|m4v)$/i;                 // the video clips that come with the site (CONFIG.clipsDir, any folder)
const META_CACHE = 'wavecloud-meta-v1';      // the page writes "__seen" (the tracks it has shown you), this worker writes "__notified"
const PERIODIC_TAG = 'wavecloud-new-tracks';
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm', webm: 'audio/webm' };
const SHELL = [
  './', 'index.html', 'embed.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/embed.js', 'js/config.js', 'js/util.js', 'js/art.js', 'js/store.js', 'js/library.js', 'js/loader.js',
  'js/player.js', 'js/viz.js', 'js/waveform.js', 'js/icons.js', 'js/peaks.js', 'js/spectro-worker.js',
  'js/stage.js', 'js/disco.js', 'js/bars.js', 'js/lightfall.js', 'js/nighttunnel.js', 'js/tunnelgl.js', 'js/fractal.js', 'js/fractalgl.js', 'js/drops.js', 'js/dancer.js', 'js/gifdancer.js', 'js/framedb.js', 'js/hero.js', 'js/herofly.js', 'fly/notes.worker.js', 'fly/notegpu.js', 'fly/notejudge.js', 'fly/notes.js', 'fly/notewide.js', 'fly/notefront.js', 'js/drive.js', 'js/driveworld.js', 'js/drivegl.js', 'js/drivepics.js', 'js/pace.js', 'js/worldpics.js', 'js/wonderpics.js', 'js/deeppics.js', 'js/citypics.js', 'js/sweetpics.js', 'js/planets.js', 'js/scenes.js', 'js/glow.js', 'js/driveflat.js', 'js/clock.js', 'js/gifdecode.js', 'js/giftime.js', 'js/clipgrid.js', 'js/clipwalk.js', 'js/clipid.js', 'js/clipcuts.js', 'js/clipfx.js', 'js/clipplay.js', 'js/clipbeat.js', 'js/clipmap.js', 'js/clipstyle.js', 'js/clipmix.js', 'js/clipvideo.js', 'js/clipscan.js', 'js/dancefig.js', 'js/dancechan.js', 'js/dancemoves.js', 'js/movefmt.js', 'js/movedata.js', 'js/dancecloth.js', 'js/dancerig.js', 'js/dancefx.js', 'js/dancestage.js', 'js/dancemood.js', 'js/immersive.js', 'js/dancesheet.js', 'js/dsp.js', 'js/wcdata.js', 'js/logos.js', 'js/pwa.js', 'js/eq.js', 'js/local.js', 'js/dj.js', 'js/keylock-worklet.js', 'js/djui.js', 'js/mixinfo.js', 'js/changelog.js', 'js/ctl-engine.js', 'js/ctl-ui.js', 'js/jerks.js', 'js/automix.js', 'js/mixcheck.js', 'js/mixsim.js', 'js/mixlearn.js', 'js/mixloop.js', 'js/gridmap.js',
  'js/flydj.js', 'js/flypage.js', 'js/flyart.js', 'js/flymind.js', 'css/fly.css', 'fly/features.js', 'fly/eye.js', 'fly/net.js', 'fly/beats.js', 'fly/grid.js', 'fly/djfeat.js', 'fly/djnet.js', 'fly/ear.worker.js', 'fly/kicks.js', 'fly/mel.json', 'fly/beat.json', 'fly/dj-practised.json', 'fly/dj-dropmix.json',
  'mixlab.html', 'js/mixlab.js', 'js/mixedit.js', 'js/mixview.js', 'js/mixstory.js', 'js/mixops.js', 'js/mixsay.js', 'js/mixcontrols.js', 'js/mixdraw.js', 'js/mixpractice.js', 'js/practice.js', 'js/recmix.js', 'js/recsend.js', 'css/mixlab.css',
  'assets/icon.svg', 'assets/icon-192.png', 'assets/icon-512.png',
  'js/dropbox.js', 'fly/netfile.js',
];
const LIST = /\/(?:index\.json|playlist\.m3u|clips\/clips\.json)$/;      // asked from the network every time, the stored one when there is none
const AUDIO = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|webm)$/i;

self.addEventListener('install', (e) => {
  e.waitUntil(install().then(() => self.skipWaiting()));
});

/** All files of the new version, or none: when the network drops halfway the install fails, the version on the device goes on working (offline too) and the browser tries again later. */
async function install() {
  const had = (await caches.keys()).includes(VERSION), cache = await caches.open(VERSION);
  const one = async (u) => {
    const res = await fetch(new Request(u, { cache: 'reload' }));
    if (res.status >= 500) throw new Error('HTTP ' + res.status);
    if (res.ok) await cache.put(new Request(u), res);
  };
  try { await Promise.all(SHELL.map((u) => one(u).catch(() => one(u)))); }
  catch (e) { if (!had) await caches.delete(VERSION); throw e; }
}

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const olds = (await caches.keys()).filter((k) => k.startsWith('wavecloud-shell-') && k !== VERSION), now = await caches.open(VERSION);
    for (const k of olds.reverse()) {                              // the lists (songs, GIFs, clips) move over: without them the library would be empty when the next start is offline
      const old = await caches.open(k);
      for (const req of await old.keys()) if (LIST.test(new URL(req.url).pathname) && !(await now.match(req))) await now.put(req, await old.match(req));
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (AUDIO.test(url.pathname)) { e.respondWith(audio(req, url)); return; }
  if (req.headers.has('range')) return;

  if (LIST.test(url.pathname)) {
    e.respondWith(networkFirst(req));
  } else if (MEDIA.test(url.pathname) || VIDEO.test(url.pathname)) {
    e.respondWith(mediaFirst(req));
  } else {
    e.respondWith(staleWhileRevalidate(req, e));
  }
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }, () => null);
  const old = await cache.match(req);
  if (!old) return (await net) || new Response('', { status: 503 });              // (not an empty list: that would look as if there were no songs)
  const res = await Promise.race([net, new Promise((r) => setTimeout(r, 6000, null))]);      // a network that hangs must not keep the app waiting
  return res && (res.ok || (res.status < 500 && res.status !== 403 && res.status !== 429)) ? res : old;      // the site has a hiccup: the list we have
}

/** Covers, analysis files and GIFs: the copy on the device is the answer; the network is only asked once (a changed file gets a new
 *  address: the page adds ?v=<size>). No revalidation, so a 15 MB GIF is never fetched twice. */
async function mediaFirst(req) {
  const cache = await caches.open(MEDIA_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) cache.put(req, res.clone()).catch(() => { /* out of space: it still plays */ });
  return res;
}

async function staleWhileRevalidate(req, e) {
  const cache = await caches.open(VERSION), page = req.mode === 'navigate';
  const hit = await cache.match(req, { ignoreSearch: page });
  const load = () => fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  if (hit) { e.waitUntil(siteIsNewer().then((newer) => (newer ? null : load()))); return hit; }
  return (await load()) || (page && (await cache.match('index.html'))) || Response.error();      // (the start page only stands in for a page: as a script it would stop the whole app)
}

/** Is there a newer version on the site? Then the files here are left alone, or the old version would be mixed with files of the new one; the new service worker brings them all at once. */
let site = null;
function siteIsNewer() {
  if (!site || Date.now() - site.at > 60000) {
    site = { at: Date.now(), newer: fetch(new URL('sw.js', self.registration.scope).href, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : '')).then((t) => { const m = /const VERSION = '([^']+)'/.exec(t); return !!m && m[1] !== VERSION; }).catch(() => false) };
  }
  return site.newer;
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

// ---------------------------------------------------------------- new tracks: app badge + notification
self.addEventListener('periodicsync', (e) => { if (e.tag === PERIODIC_TAG) e.waitUntil(checkForNewTracks()); });

const metaUrl = (name) => new URL(name, self.registration.scope).href;
async function readMeta(name) {
  try { const r = await (await caches.open(META_CACHE)).match(metaUrl(name)); return r ? await r.json() : null; } catch { return null; }
}
async function writeMeta(name, data) {
  try { await (await caches.open(META_CACHE)).put(metaUrl(name), new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })); } catch { /* ignore */ }
}

async function checkForNewTracks() {
  const seen = await readMeta('__seen');
  if (!seen || !Array.isArray(seen.ids)) return;                     // the app has not recorded a visit yet
  let tracks;
  try {
    const r = await fetch(new URL('songs/index.json', self.registration.scope), { cache: 'no-cache' });
    if (!r.ok) return;
    tracks = (await r.json()).tracks || [];
  } catch { return; }                                                // offline: try again next time
  const seenIds = new Set(seen.ids), told = new Set((await readMeta('__notified'))?.ids || []);
  const unseen = tracks.filter((t) => !seenIds.has(t.id));
  if (!unseen.length) return;
  try { await self.navigator.setAppBadge?.(unseen.length); } catch { /* badges unsupported */ }
  const fresh = unseen.filter((t) => !told.has(t.id));
  if (!fresh.length) return;                                         // already told you about all of these
  await writeMeta('__notified', { ids: [...new Set([...told, ...fresh.map((t) => t.id)])] });
  if (self.Notification && Notification.permission === 'granted') {
    const names = fresh.slice(0, 3).map((t) => t.title).join(', ') + (fresh.length > 3 ? ` and ${fresh.length - 3} more` : '');
    await self.registration.showNotification(fresh.length === 1 ? 'New track on WaveCloud' : `${fresh.length} new tracks on WaveCloud`, {
      body: names, tag: 'new-tracks', icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', data: { url: './' },
    });
  }
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) { try { await wins[0].focus(); return; } catch { /* fall through */ } }
    await self.clients.openWindow(self.registration.scope);
  })());
});
