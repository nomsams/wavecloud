// Persistence: preferences (localStorage), analysis results (IndexedDB), audio files (Cache Storage, LRU).
import { CONFIG } from './config.js';

// ---------- preferences ----------
const PREF_KEY = 'wavecloud.prefs.v1';
const defaults = {
  theme: 'auto', volume: 0.9, shuffle: false, repeat: 'off', bass: false,
  likes: [], recent: [], saveData: false, viz: 'art', stage: 'wave', last: null, sort: 'time', tag: '', playlists: [], wake: 'off', logo: 'cloud', eq: null, haptic: true, alerts: false,
};
let prefs = { ...defaults };
try { prefs = { ...defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { /* ignore */ }
let saveTimer;
export const Prefs = {
  get: (k) => prefs[k],
  set(k, v) {
    prefs[k] = v;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* quota */ } }, 150);
  },
  flush() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } },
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
export async function idbDel(key) {
  const d = await db(); if (!d) return;
  return new Promise((res) => {
    const tx = d.transaction('analysis', 'readwrite');
    tx.objectStore('analysis').delete(key);
    tx.oncomplete = tx.onerror = tx.onabort = () => res();
  });
}
/** Forget all stored analyses (keeps "art:" entries: those are your unpublished artwork edits, not a cache). */
export async function idbClear() {
  const d = await db(); if (!d) return;
  return new Promise((res) => {
    const tx = d.transaction('analysis', 'readwrite');
    const st = tx.objectStore('analysis');
    st.openKeyCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      if (!String(c.key).startsWith('art:')) st.delete(c.key);
      c.continue();
    };
    tx.oncomplete = tx.onerror = tx.onabort = () => res();
  });
}

// ---------- audio cache (Cache Storage with LRU eviction) ----------
const AUDIO_CACHE = 'wavecloud-audio-v1';
const META_KEY = 'wavecloud.audiometa.v1';
let meta = {};
try { meta = JSON.parse(localStorage.getItem(META_KEY) || '{}'); } catch { /* ignore */ }
const saveMeta = () => { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch { /* ignore */ } };

export const AudioCache = {
  supported: 'caches' in self,
  has: (url) => !!meta[url],
  async get(url) {
    if (!this.supported || !meta[url]) return null;
    try {
      const c = await caches.open(AUDIO_CACHE);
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
      meta[url] = { size: buffer.byteLength, t: Date.now() };
      saveMeta();
      await this.evict(url);
    } catch { /* quota exceeded etc. */ }
  },
  async evict(keep) {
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
  async fetchInto(url) {
    if (!this.supported) return false;
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const size = Number(r.headers.get('content-length')) || 4 * 1048576;
    const c = await caches.open(AUDIO_CACHE);
    await c.put(url, r);
    meta[url] = { size, t: Date.now() };
    saveMeta();
    await this.evict(url);
    return true;
  },
  usage() { const v = Object.values(meta); return { count: v.length, bytes: v.reduce((a, m) => a + m.size, 0) }; },
  async clear() {
    if (this.supported) await caches.delete(AUDIO_CACHE);
    meta = {}; saveMeta();
  },
};
