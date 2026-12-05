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
    const todo = tracks.filter((t) => !AudioCache.has(t.url));
    if (!todo.length) { toast('Everything here is already saved offline'); return { saved: 0, failed: 0 }; }
    const cap = CONFIG.audioCacheMaxMB * 1048576;
    let room = cap - AudioCache.usage().bytes, saved = 0, failed = 0, skipped = 0;
    for (let i = 0; i < todo.length; i++) {
      const t = todo[i];
      if ((t.size || 0) > room) { skipped++; continue; }              // would push older songs out of the cache
      onProgress?.(i + 1, todo.length, t);
      try { await AudioCache.fetchInto(t.url); saved++; room -= t.size || 0; } catch { failed++; }
    }
    const bits = [`Saved ${saved} track${saved === 1 ? '' : 's'} for offline`];
    if (skipped) bits.push(`${skipped} did not fit in the ${fmtBytes(cap)} cache`);
    if (failed) bits.push(`${failed} failed`);
    toast(bits.join(' · '), 4200);
    return { saved, failed, skipped };
  } finally { saving = false; }
}
