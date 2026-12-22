#!/usr/bin/env node
// A rhythm sense for the cut fly. Edits on music cut at a steady spacing, so a weak jump one beat after a strong one is probably a cut, though on its own it would be missed (fast footage, similar shots). Per clip the spacing is
// found from the autocorrelation of the jumps (0.2 to 3 s; the shortest lag that is nearly as strong as the strongest), and every picture gets what the jumps one beat before and one beat after look like, two beats before,
// and how regular the clip is. Same net and 5-fold test as train/cutfly.mjs --cv, folds one per core.
//   node train/cutbeat.mjs --native --variant=base|beat --fold=k --made=240 --made-file=made-beat23 --aug=0       (made clips: node tools/make-trainclips.mjs --beat=0.7 --out=made-beat2 ...)
import fs from 'node:fs';
import { setFeats, features, pickPeaks } from '../fly/eye.js';
import { loadClips, train, eyeOf, prepare, rng, idxOf, match, score, add } from './cutfly.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const VARIANT = arg('variant', 'beat'), FOLD = Number(arg('fold', 0)), MADE = Number(arg('made', 240)), MADE_FILE = arg('made-file', 'made-beat23'), K = 5;
if (!process.argv.includes('--aug=0')) throw new Error('give --aug=0: spliced made-up clips have no beat');
const F = VARIANT === 'base' ? 5 : 9;
setFeats(F);

const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };
/** how strong the jump at every picture is against the half second around it (0 where it is not above the pace), and the beat of the clip: { lag (pictures), r (how regular, 0..1) } */
export function beatOf(m, step) {
  const n = m.length, fps = 1000 / step, sp = new Float64Array(n);
  for (let i = 0; i < n; i++) { const lm = median(m.slice(Math.max(0, i - 12), Math.min(n, i + 13))) + 0.5; sp[i] = Math.max(0, Math.log1p(m[i] / lm) - 1); }
  const spd = new Float64Array(n); for (let i = 0; i < n; i++) spd[i] = Math.max(sp[i], i ? sp[i - 1] : 0, i < n - 1 ? sp[i + 1] : 0);
  const e = sp.reduce((a, x) => a + x * x, 0) || 1, lo = Math.max(3, Math.round(0.2 * fps)), hi = Math.min(n - 1, Math.round(3 * fps)), r = [];
  for (let L = lo; L <= hi; L++) { let s = 0; for (let i = 0; i + L < n; i++) s += sp[i] * spd[i + L]; r[L] = s / e; }
  let best = 0, bl = lo; for (let L = lo; L <= hi; L++) if (r[L] > best) { best = r[L]; bl = L; }
  for (let L = lo; L < bl; L++) if (r[L] >= 0.85 * best) { bl = L; best = r[L]; break; }
  return { lag: bl, r: Math.min(1, best), sp, spd };
}
function inputs(m, step) {
  const base = features(m, step, 12, null), n = m.length, u = new Float32Array(n * F);
  const b = VARIANT === 'base' ? null : beatOf(m, step);
  for (let i = 0; i < n; i++) {
    const at = i * F; for (let f = 0; f < 5; f++) u[at + f] = base[i * 5 + f];
    if (!b) continue;
    const g = (j) => (j >= 0 && j < n ? b.spd[j] : 0);
    u[at + 5] = g(i - b.lag) / 2; u[at + 6] = g(i + b.lag) / 2; u[at + 7] = g(i - 2 * b.lag) / 2; u[at + 8] = b.r;
  }
  return u;
}
const real = loadClips();
for (const c of real) { (c.us ||= {})[12] = inputs(c.m, c.step); prepare(c); }
const made = JSON.parse(fs.readFileSync(new URL(`../clips/local/${MADE_FILE}.json`, import.meta.url), 'utf8')).clips.slice(0, MADE).map((c, k) => {
  const m = Float64Array.from(c.motion), y = new Uint8Array(m.length); for (const i of c.cuts) y[i] = 1;
  const o = { id: 'made-' + k, step: c.step, t: Array.from(m, (_, i) => i * c.step), m, x: null, y, n: m.length, tuned: true }; (o.us ||= {})[12] = inputs(m, c.step); return prepare(o);
});
const curve = (eye, c) => { const p = new Float64Array(c.n); eye.reset(); for (let i = 0; i < c.n; i++) p[i] = eye.step(c.u.subarray(i * F, (i + 1) * F)); return p; };
if (process.argv[1].endsWith('cutbeat.mjs')) {
  const tr = real.filter((_, i) => i % K !== FOLD), te = real.filter((_, i) => i % K === FOLD);
  console.log(`variant ${VARIANT}: ${F} inputs, ${real.length} real clips, ${made.length} made, fold ${FOLD + 1}`);
  const P = train([...tr, ...made], rng(100 + FOLD), { onEpoch: (e, l) => { if (e % 10 === 0) console.log(`  epoch ${e} loss ${l.toFixed(4)}`); } }), eye = eyeOf(P);
  const levels = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96], trc = tr.map((c) => curve(eye, c)); let bl = 0.5, bf = -1;
  for (const L of levels) { const f = score(tr.reduce((a, c, i) => add(a, match(pickPeaks(trc[i], L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } }
  const r = { all: { tp: 0, fp: 0, fn: 0 }, tuned: { tp: 0, fp: 0, fn: 0 } };
  for (const c of te) { const m = match(pickPeaks(curve(eye, c), bl), idxOf(c.y)); r.all = add(r.all, m); if (c.tuned) r.tuned = add(r.tuned, m); }
  console.log('FOLDRESULT ' + JSON.stringify(r));
}
