// Persistence: preferences (localStorage), analysis results (IndexedDB), audio files (Cache Storage, LRU).
import { CONFIG } from './config.js';

// ---------- preferences ----------
const PREF_KEY = 'wavecloud.prefs.v1';
const defaults = {
  theme: 'red', themeV: 1, volume: 0.9, shuffle: false, repeat: 'off', bass: false,
  likes: [], recent: [], saveData: false, viz: 'art', stage: 'wave', last: null, sort: 'time', tag: '', playlists: [], wake: 'off', logo: 'cloud', eq: null, haptic: true, alerts: false, seenVersion: '', barExtras: 'on', barRing: 'on', tunnelRide: 'all', zoomKind: 'all', hideR: false, dancer: false, dancerLook: '', dancerStage: 'auto', barStyle: 'tubes', barPlace: 'mirror', barColor: 'synth', barsV: 1, idleFull: true, beatNudge: 0, dancerMove: 'auto', dancerSpeed: 1, dancerSize: 1, dancerReflect: true, dancerTint: true, dancerPos: null, gif: false, gifCur: '', gifSwitch: 16, gifFeel: 'even', gifShift: 0, gifSize: 1, gifBounce: true, gifLoops: {}, gifPos: null, djStyle: 'wave', djLength: 'normal', djEndless: true, taste: {}, saveV: 1,
};
let prefs = { ...defaults };
const dirty = new Set();          // what was changed in this tab: only that is written, so that two tabs (the player and the Mix lab) do not undo each other's changes
try {
  const had = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
  // red, black and white became the default look: settings saved before that carry the old default ("Match device") without anyone having picked it
  if (had.theme === 'auto' && !had.themeV) delete had.theme;
  // neon tubes in a ring became the standard bars: the first defaults were saved along with everything else, so they do not count as a choice
  if (!had.barsV && had.barStyle === 'led' && had.barPlace === 'middle' && had.barColor === 'mixed') { delete had.barStyle; delete had.barPlace; delete had.barColor; }
  // bars from the middle line replaced the ring as the standard look; and the clips you made (NSSFW) are what is shown: both were asked for, once
  if ((had.barsV || 0) < 2) { if (!had.barPlace || had.barPlace === 'ring') had.barPlace = 'mirror'; had.barsV = 2; }
  // the look asked for: no frequency bars, no hearts, no bouncing layers over the back, no black between cuts (set once; each can be turned on again)
  if ((had.presetV || 0) < 1) { had.barStyle = 'off'; had.gifBeat = 'off'; had.gifShape = 'none'; had.gifBars = false; had.gifBlack = 'off'; had.presetV = 1; }
  // the standard look (settings picked earlier are put back to it once): clips from the small pictures, cuts after up to 16 bars on the hits, rising dots, no bounce layers, no jumping bars, full power, one bar shortest, no glass, a very subtle neon glow, no black cuts, slow motion on all, any clip, NSSFW
  if ((had.presetV || 0) < 2) { Object.assign(had, { gifHq: false, gifContent: 'nssfw', gifSwitch: 16, gifFeel: 'smooth', gifBeat: 'off', gifShape: 'dot', gifBars: false, gifLight: 'off', gifShot: 'bar', gifGlass: false, gifGlow: true, gifBlack: 'off', gifSlow: 'all', gifMother: 'off', presetV: 2 }); }
  if (!had.gifContentV) { if (had.gifCur) had.gifContent = 'nssfw'; had.gifContentV = 2; }
  prefs = { ...defaults, ...had };
  const raw = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
  for (const k of new Set([...Object.keys(raw), ...Object.keys(had)])) if (JSON.stringify(raw[k]) !== JSON.stringify(had[k])) dirty.add(k);      // brought up to date above
} catch { /* ignore */ }
const readStored = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || 'null'); } catch { return null; } };
function writePrefs() {
  const now = readStored(), all = !now || now.saveV !== prefs.saveV;                                  // (settings from before this way of saving: everything once)
  try { localStorage.setItem(PREF_KEY, JSON.stringify(all ? prefs : { ...now, ...Object.fromEntries([...dirty].map((k) => [k, prefs[k]])) })); dirty.clear(); } catch { /* quota */ }
}
/** lists that grow, the same in every tab: a change in another tab is taken over at once (js/app.js listens to 'wc-shared') */
const SHARED = ['likes', 'playlists', 'recent', 'taste'];
addEventListener('storage', (e) => {
  if (e.key !== PREF_KEY || !e.newValue) return;
  const now = readStored(); if (!now) return;
  for (const k of SHARED) if (now[k] !== undefined && !dirty.has(k)) prefs[k] = now[k];
  dispatchEvent(new Event('wc-shared'));
});
let saveTimer;
export const Prefs = {
  get: (k) => prefs[k],
  set(k, v) {
    prefs[k] = v;
    dirty.add(k);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writePrefs, 150);
  },
  /** only for this page: not saved */
  use(k, v) { prefs[k] = v; },
  flush() { if (dirty.size) writePrefs(); },
};
addEventListener('pagehide', () => Prefs.flush());

// Durations learned at runtime (when the manifest has none)
const DUR_KEY = 'wavecloud.durations.v1';
let durations = {};
try { durations = JSON.parse(localStorage.getItem(DUR_KEY) || '{}'); } catch { /* ignore */ }
export const Durations = {
  get: (id) => durations[id] || 0,
  set(id, d) {
    if (!d || durations[id] === d) return;
    durations[id] = Math.round(d * 100) / 100;
    try { localStorage.setItem(DUR_KEY, JSON.stringify(durations)); } catch { /* ignore */ }
  },
};

// ---------- IndexedDB (analysis results) ----------
let dbPromise;
function db() {
  if (!dbPromise) dbPromise = new Promise((resolve) => {
    if (!('indexedDB' in self)) return resolve(null);
    const req = indexedDB.open('wavecloud', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('analysis');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return dbPromise;
}
export async function idbGet(key) {
  const d = await db(); if (!d) return null;
  return new Promise((res) => {
    const r = d.transaction('analysis').objectStore('analysis').get(key);
    r.onsuccess = () => res(r.result ?? null); r.onerror = () => res(null);
  });
}
export async function idbSet(key, val) {
  const d = await db(); if (!d) return;
  return new Promise((res) => {
    const tx = d.transaction('analysis', 'readwrite');
    tx.objectStore('analysis').put(val, key);
    tx.oncomplete = tx.onerror = tx.onabort = () => res();
  });
}
export async function idbClear() {
  const d = await db(); if (!d) return;
  return new Promise((res) => {
    const tx = d.transaction('analysis', 'readwrite');
    tx.objectStore('analysis').clear();
    tx.oncomplete = tx.onerror = tx.onabort = () => res();
  });
}

// ---------- audio cache (Cache Storage; kept until cleared, or with LRU eviction when CONFIG.audioCacheMaxMB is set) ----------
const AUDIO_CACHE = 'wavecloud-audio-v1';
const META_KEY = 'wavecloud.audiometa.v1';
let meta = {};
try { meta = JSON.parse(localStorage.getItem(META_KEY) || '{}'); } catch { /* ignore */ }
const saveMeta = () => { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch { /* ignore */ } };

const MEDIA_CACHE = 'wavecloud-media-v1';        // covers, analysis files and GIFs (js service worker: sw.js)
let askedPersist = false;
/** Ask the browser once not to delete what was downloaded when the device runs low on space. */
function keepSafe() {
  if (askedPersist) return;
  askedPersist = true;
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
}
/** the stored copy is the one the site lists now (the size in the list is the file's size; a copy without a known size is trusted) */
const sameSize = (m, size) => !size || !m.exact || Math.abs(m.size - size) <= Math.max(2048, size * 0.01);

/** an address the service worker does not have in its store: the network answers */
export const freshUrl = (url, size) => url + (url.includes('?') ? '&' : '?') + 'v=' + size;

export const AudioCache = {
  supported: 'caches' in self,
  has: (url, size) => !!meta[url] && sameSize(meta[url], size),
  /** there is a stored copy, but the site has another version of the song by now */
  stale: (url, size) => !!meta[url] && !sameSize(meta[url], size),
  async get(url, size) {
    if (!this.supported || !meta[url]) return null;
    try {
      const c = await caches.open(AUDIO_CACHE);
      if (!sameSize(meta[url], size)) { await c.delete(url); delete meta[url]; saveMeta(); return null; }   // the song was replaced on the site: fetch it again
      const r = await c.match(url);
      if (!r) { delete meta[url]; saveMeta(); return null; }
      meta[url].t = Date.now(); saveMeta();
      return r;
    } catch { return null; }
  },
  async put(url, buffer, type) {
    if (!this.supported) return;
    try {
      const c = await caches.open(AUDIO_CACHE);
      await c.put(url, new Response(buffer, { headers: { 'Content-Type': type, 'Content-Length': String(buffer.byteLength) } }));
      meta[url] = { size: buffer.byteLength, t: Date.now(), exact: true };
      saveMeta();
      keepSafe();
      await this.evict(url);
    } catch { /* quota exceeded etc. */ }
  },
  async evict(keep) {
    if (!(CONFIG.audioCacheMaxMB > 0)) return;                            // 0: nothing is ever pushed out
    const max = CONFIG.audioCacheMaxMB * 1048576;
    let total = Object.values(meta).reduce((a, m) => a + m.size, 0);
    if (total <= max) return;
    const c = await caches.open(AUDIO_CACHE);
    for (const [url, m] of Object.entries(meta).sort((a, b) => a[1].t - b[1].t)) {
      if (total <= max) break;
      if (url === keep) continue;
      await c.delete(url); total -= m.size; delete meta[url];
    }
    saveMeta();
  },
  /** Download straight into Cache Storage: the bytes never sit in JS memory. */
  async fetchInto(url, size = 0) {
    if (!this.supported) return false;
    const r = await fetch(this.stale(url, size) ? freshUrl(url, size) : url);      // (the plain address would be answered with the old copy by the service worker)
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const known = Number(r.headers.get('content-length'));
    const c = await caches.open(AUDIO_CACHE);
    await c.put(url, r);
    meta[url] = { size: known || 4 * 1048576, t: Date.now(), exact: !!known };
    saveMeta();
    keepSafe();
    await this.evict(url);
    return true;
  },
  /** The list of saved songs lives in localStorage; if that was lost but the songs are still in Cache Storage, list them again
   *  (so nothing is downloaded twice). */
  async reconcile() {
    if (!this.supported) return;
    try {
      const c = await caches.open(AUDIO_CACHE);
      let changed = false;
      for (const req of await c.keys()) {
        if (meta[req.url]) continue;
        const r = await c.match(req), len = Number(r?.headers.get('content-length')) || 0;
        meta[req.url] = { size: len, t: 0, exact: len > 0 };
        changed = true;
      }
      if (changed) saveMeta();
    } catch { /* ignore */ }
  },
  usage() { const v = Object.values(meta); return { count: v.length, bytes: v.reduce((a, m) => a + m.size, 0) }; },
  async clear() {
    if (this.supported) { await caches.delete(AUDIO_CACHE); await caches.delete(MEDIA_CACHE); }
    meta = {}; saveMeta();
  },
};
