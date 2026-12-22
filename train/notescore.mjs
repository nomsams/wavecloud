// How well a note list matches the right one (the way music-transcription is usually scored): a note is found when the pitch is the same and its start is
// within 50 ms; with its end too (within the larger of 50 ms and a fifth of its length) it is found "with end". Counts, so they can be added up over clips.
import { NOTE_LO, NOTE_HI } from '../fly/notefront.js';
const inRange = (lo, hi) => (n) => n.midi >= lo && n.midi <= hi;

/** @returns { ref, est, hit (start right), hitEnd (start and end right), octave (wrong notes an octave from a missed one), semi (a semitone) } */
export function matchNotes(ref, est, tol = 0.05, lo = NOTE_LO, hi = NOTE_HI) {
  const inside = inRange(lo, hi); ref = ref.filter(inside); est = est.filter(inside);
  const usedE = new Set(), res = { ref: ref.length, est: est.length, hit: 0, hitEnd: 0, octave: 0, semi: 0 };
  const pairs = [];
  ref.forEach((r, i) => est.forEach((e, j) => { if (r.midi === e.midi && Math.abs(r.on - e.on) <= tol) pairs.push([Math.abs(r.on - e.on), i, j]); }));
  pairs.sort((a, b) => a[0] - b[0]);
  const usedR = new Set(), hitPairs = [];
  for (const [, i, j] of pairs) if (!usedR.has(i) && !usedE.has(j)) { usedR.add(i); usedE.add(j); hitPairs.push([i, j]); }
  res.hit = hitPairs.length;
  for (const [i, j] of hitPairs) { const r = ref[i], e = est[j]; if (Math.abs(r.off - e.off) <= Math.max(0.05, 0.2 * (r.off - r.on))) res.hitEnd++; }
  est.forEach((e, j) => {                                                                // the wrong ones: what were they near?
    if (usedE.has(j)) return;
    for (const r of ref) if (Math.abs(r.on - e.on) <= tol * 2) { const d = Math.abs(r.midi - e.midi); if (d === 12 || d === 24 || d === 7 || d === 19) { res.octave++; return; } if (d === 1 || d === 2) { res.semi++; return; } }
  });
  return res;
}
export const add = (a, b) => { for (const k of Object.keys(b)) a[k] = (a[k] || 0) + b[k]; return a; };
export function prf(c, key = 'hit') {
  const p = c.est ? c[key] / c.est : 0, r = c.ref ? c[key] / c.ref : 0;
  return { p, r, f: p + r ? (2 * p * r) / (p + r) : 0 };
}
