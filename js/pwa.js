// "Install as an app": install prompt state, iPhone instructions, saving music for offline use, persistent storage.
import { Prefs, AudioCache } from './store.js';
import { CONFIG } from './config.js';
import { toast, fmtBytes } from './util.js';

let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

export const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; notify(); });
addEventListener('appinstalled', () => { deferred = null; Prefs.set('installed', true); toast('WaveCloud installed'); requestPersist(); notify(); });
export const onInstallChange = (fn) => listeners.add(fn);

/** 'installed' | 'prompt' (one tap install) | 'ios' (Share -> Add to Home Screen) | 'manual' (browser menu) */
export function installState() {
  if (standalone()) return 'installed';
  if (deferred) return 'prompt';
  return IOS ? 'ios' : 'manual';
}

export async function install() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null; notify();
  return outcome === 'accepted';
}

/** Ask the browser not to evict our saved songs when the device runs low on space. */
export async function requestPersist() {
  try { return (await navigator.storage?.persist?.()) || false; } catch { return false; }
}
export async function storageInfo() {
  try {
    const [est, persisted] = await Promise.all([navigator.storage?.estimate?.(), navigator.storage?.persisted?.()]);
    return { usage: est?.usage || 0, quota: est?.quota || 0, persisted: !!persisted };
  } catch { return { usage: 0, quota: 0, persisted: false }; }
}

let saving = false;
/** Download tracks into the offline cache (the service worker then plays them straight from the device). */
export async function saveOffline(tracks, onProgress) {
  if (saving) { toast('Already saving…'); return null; }
  saving = true;
  try {
    await requestPersist();
    const todo = tracks.filter((t) => !AudioCache.has(t.url, t.size));
    if (!todo.length) { toast('Everything here is already saved offline'); return { saved: 0, failed: 0 }; }
    const cap = CONFIG.audioCacheMaxMB > 0 ? CONFIG.audioCacheMaxMB * 1048576 : Infinity;      // 0: no limit
    let room = cap - AudioCache.usage().bytes, saved = 0, failed = 0, skipped = 0;
    for (let i = 0; i < todo.length; i++) {
      const t = todo[i];
      if ((t.size || 0) > room) { skipped++; continue; }              // would push older songs out of the cache
      onProgress?.(i + 1, todo.length, t);
      try { await AudioCache.fetchInto(t.url, t.size); saved++; room -= t.size || 0; } catch { failed++; }
    }
    const bits = [`Saved ${saved} track${saved === 1 ? '' : 's'} for offline`];
    if (skipped) bits.push(`${skipped} did not fit in the ${fmtBytes(cap)} cache`);
    if (failed) bits.push(`${failed} failed`);
    toast(bits.join(' · '), 4200);
    return { saved, failed, skipped };
  } finally { saving = false; }
}

// ---------------------------------------------------------------- new-track tracking, app badge, background alerts
const SEEN_KEY = 'wavecloud.seen.v1';
const META_CACHE = 'wavecloud-meta-v1';          // the service worker reads "__seen" from here to know what you already have
const PERIODIC_TAG = 'wavecloud-new-tracks';
const scopeUrl = (p) => new URL(p, new URL('./', document.baseURI)).href;

/** Remembers which tracks exist now and returns the ids that were added since the last visit (empty on the very first visit). */
export function trackNewOnes(ids) {
  let prev = null;
  try { prev = JSON.parse(localStorage.getItem(SEEN_KEY)); } catch { /* ignore */ }
  const known = new Set(Array.isArray(prev) ? prev : ids);
  const fresh = ids.filter((id) => !known.has(id));
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  mirrorSeen(ids);
  return new Set(fresh);
}
async function mirrorSeen(ids) {
  try { await (await caches.open(META_CACHE)).put(scopeUrl('__seen'), new Response(JSON.stringify({ ids, at: Date.now() }), { headers: { 'Content-Type': 'application/json' } })); } catch { /* ignore */ }
}
export const clearBadge = () => { try { navigator.clearAppBadge?.(); } catch { /* unsupported */ } };

/** The service worker registration, or null when there is none (it never becomes ready on plain http or after a failed registration). */
const swReady = (ms = 1500) => ('serviceWorker' in navigator ? Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), ms))]) : Promise.resolve(null));

/** Ask the browser to look for a new version of the app now (it normally does that on its own when the app is opened). */
export async function checkForUpdate() {
  const reg = await swReady(2500);
  if (!reg) return 'unsupported';
  try {
    await reg.update();
    if (reg.installing || reg.waiting) return 'found';
    return 'current';
  } catch { return 'offline'; }
}

export const periodicSupported = () => 'serviceWorker' in navigator && 'PeriodicSyncManager' in self;
export const notifySupported = () => 'Notification' in self;
export const alertsAvailable = () => periodicSupported() || notifySupported() || 'setAppBadge' in navigator;

/** Turn background checks (and the notification permission, when asked) on. Must be called from a tap. */
export async function enableAlerts() {
  const out = { notify: false, periodic: false };
  try { if (notifySupported() && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* ignore */ }
  out.notify = notifySupported() && Notification.permission === 'granted';
  try {
    if (periodicSupported()) {
      const reg = await swReady(2500);
      await reg.periodicSync.register(PERIODIC_TAG, { minInterval: 12 * 3600 * 1000 });
      out.periodic = true;
    }
  } catch { /* not installed / not allowed yet */ }
  return out;
}
export async function disableAlerts() {
  try { const reg = await swReady(); await reg?.periodicSync?.unregister(PERIODIC_TAG); } catch { /* ignore */ }
}
export async function alertsState() {
  let periodic = false;
  const reg = await swReady();
  try { if (reg && periodicSupported()) periodic = ((await reg.periodicSync.getTags()) || []).includes(PERIODIC_TAG); } catch { /* ignore */ }
  return { periodic, sw: !!reg, perm: notifySupported() ? Notification.permission : 'unsupported' };
}
