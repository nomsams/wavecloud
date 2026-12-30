// How fine the big moving pictures (Drive, the Night tunnel) are drawn: a phone starts at a middle level, and a device that cannot keep up goes down quickly, several steps at once
// when it is far behind. When there is plenty of time left it tries one step up, and goes back if that was too much. The level a device ended at is remembered for the next visit.
// Pace is plain numbers (tools/test-pace.mjs).

/** the levels: most = dots in a picture, smooth = smooth edges (four samples a dot), mirror = the world upside down in the wet road */
export const LEVELS = [
  { most: 1.05e6, smooth: true, mirror: true }, { most: 0.78e6, smooth: true, mirror: true }, { most: 0.56e6, smooth: false, mirror: true },
  { most: 0.40e6, smooth: false, mirror: true }, { most: 0.28e6, smooth: false, mirror: false }, { most: 0.17e6, smooth: false, mirror: false },
];
/** a phone: a finger and a small screen */
export const phone = typeof matchMedia === 'function' && typeof screen !== 'undefined' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;

const LATE = 27, FINE = 18.5, WINDOW = 500, LAST = LEVELS.length - 1;       // ms a picture: too slow, and on time at 60 a second; judged every half second
export class Pace {
  /** @param level where to start  @param best the finest level it may try  @param save called with the level when it changes */
  constructor({ level = 0, best = 0, save = null } = {}) { Object.assign(this, { level: Math.max(best, Math.min(LAST, level)), best, save, last: null, long: false, sum: 0, n: 0, wait: 3, good: 0, tried: null, bad: new Set(), was: 0, vain: 0, hold: 0, first: 0, probe: 0, dear: -1 }); }
  get now() { return LEVELS[this.level]; }
  go(level) { this.level = Math.max(this.best, Math.min(LAST, level)); this.sum = this.n = this.good = 0; this.wait = 3; this.save?.(this.level); }
  /** the music stands still, and pictures come only now and then: not a sign of slowness */
  rest() { this.last = null; this.long = false; this.sum = this.n = 0; }
  /** call once for every picture, with the time in ms; answers whether the level changed */
  frame(t) {
    const gap = this.last == null ? 0 : t - this.last, before = this.long, from = this.level; this.last = t; if (!(gap > 0)) return false;
    this.long = gap > 250; if (gap > 2500 || (this.long && !before)) { this.sum = this.n = 0; return false; }      // ONE long gap is a page that was in the background, or a jump; two in a row are a device that is far behind
    if (this.wait > 0) { this.wait--; return false; }                                                              // the first pictures at a level: things are being made
    this.hold -= gap; this.sum += gap; this.n++; if (this.sum < WINDOW || this.n < 2) return false;
    const ms = this.sum / this.n; this.sum = this.n = 0;
    if (this.tried != null && ms > FINE + 4) { this.bad.add(this.tried); this.tried = null; this.go(this.level + 1); return true; }      // one step up was too much
    if (this.probe === 1 && ms > FINE) { const dear = ms > 42; this.was = this.vain = 0; if (dear || this.level <= this.first) { this.probe = 2; this.hold = 20000; } if (dear) { this.dear = this.level; this.go(this.level + 1); } else if (this.probe === 1) this.go(this.level - 1); return this.level !== from; }
    if (ms > LATE) {
      this.good = 0; if (this.hold > 0) return false;
      if (this.was && ms < 42 && ms > this.was * 0.9) { if (++this.vain >= 2) { this.go(Math.max(this.level - 2, this.dear + 1)); this.hold = 20000; this.was = this.vain = 0; return this.level !== from; } } else this.vain = 0;      // coarser did not help, twice: the device shows only 30 a second (saving its battery), so give the finer picture back
      if (this.level === LAST) { if (this.probe || ms > 42 || this.first === LAST) return false; this.probe = 1; this.go(this.level - 1); return true; }      // at the coarsest and still 30 a second: perhaps it is the screen. Go up again step by step, as long as it stays at 30, at most to the level it began at
      if (!this.was) this.first = this.level; this.was = ms; this.go(this.level + (ms > 90 ? 3 : ms > 50 ? 2 : 1)); return true;
    }
    this.was = this.vain = this.probe = 0; if (ms > FINE) { this.good = 0; return false; }
    this.good += ms * Math.round(WINDOW / ms); if (this.good > 3000) this.tried = null;
    if (this.good > 8000 && this.level > this.best && !this.bad.has(this.level - 1)) { this.tried = this.level - 1; this.go(this.tried); return true; }
    return false;
  }
}

const KEY = 'wavecloud.pace.v1', paces = {};
/** the pace of one of the modes ('drive', 'tunnel') on this device, kept from visit to visit; on a new day it may start one step finer than it ended */
export function paceOf(name) {
  if (paces[name]) return paces[name];
  const day = Math.floor(Date.now() / 864e5), best = phone ? 1 : 0; let kept = {}; try { kept = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* none */ }
  const had = kept[name], level = Number.isInteger(had?.level) ? had.level - (had.day === day ? 0 : 1) : phone ? 2 : 0;
  return (paces[name] = new Pace({ level, best, save: (l) => { try { const all = JSON.parse(localStorage.getItem(KEY) || '{}'); all[name] = { level: l, day }; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ } } }));
}
export const restPaces = () => { for (const k in paces) paces[k].rest(); };
