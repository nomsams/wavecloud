#!/usr/bin/env node
// Two eyes for the cut fly: instead of one number per picture (how much it changed), the fly is given what the two pictures look like, 6 x 6 colour each (tools/eyefeat.mjs): eye A is picture i - 1, eye B is
// picture i, and the net decides from them (and from the five movement inputs it always has) whether a cut lies between. Same net, same cross-validation as train/cutfly.mjs --cv; run the folds one per core.
//   node train/cuteyes.mjs --native --variant=base|diff|two --fold=k --made=120 --made-file=made-free2e --aug=0
//   base: the five movement inputs only (the control, same data and no made-up clips, so the comparison is fair)   diff: also |B - A| of the 108 cells   two: also A, B and |B - A|
// Made clips need their pictures: node tools/make-trainclips.mjs --from=<folder> --out=made-free2e --eyes. Prints FOLDRESULT lines; tools/cv-merge.mjs adds the folds up.
import fs from 'node:fs';
import { setFeats, features, pickPeaks, makeEye } from '../fly/eye.js';
import { loadClips, train, eyeOf, prepare, rng, idxOf, match, score, add } from './cutfly.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const VARIANT = arg('variant', 'two'), FOLD = Number(arg('fold', 0)), MADE = Number(arg('made', 120)), MADE_FILE = arg('made-file', 'made-free2e'), SC = 0.2, K = 5;
if (!process.argv.includes('--aug=0')) throw new Error('give --aug=0: the made-up clips that cutfly.mjs splices from movement numbers have no pictures');
const F = VARIANT === 'base' ? 5 : VARIANT === 'diff' ? 5 + 108 : 5 + 324;
setFeats(F);

/** the inputs of every picture: the five movement inputs, then (diff, two) what the eyes see; eye A is the picture before, eye B this one */
function inputs(m, step, E) {
  const base = features(m, step, 12, null), n = m.length, u = new Float32Array(n * F);
  for (let i = 0; i < n; i++) {
    const at = i * F; for (let f = 0; f < 5; f++) u[at + f] = base[i * 5 + f];
    if (VARIANT === 'base') continue;
    const a = Math.max(0, i - 1) * 108, b = i * 108;
    for (let j = 0; j < 108; j++) {
      const A = E[a + j] / 255, B = E[b + j] / 255, d = Math.abs(B - A);
      if (VARIANT === 'diff') u[at + 5 + j] = d * SC * 2; else { u[at + 5 + j] = A * SC; u[at + 113 + j] = B * SC; u[at + 221 + j] = d * SC * 2; }
    }
  }
  return u;
}
const real = loadClips().filter((c) => fs.existsSync(new URL(`../clips/local/eye/${c.id}.bin`, import.meta.url)));
for (const c of real) { const E = fs.readFileSync(new URL(`../clips/local/eye/${c.id}.bin`, import.meta.url)); (c.us ||= {})[12] = inputs(c.m, c.step, E); prepare(c); }
const made = JSON.parse(fs.readFileSync(new URL(`../clips/local/${MADE_FILE}.json`, import.meta.url), 'utf8')).clips.slice(0, MADE).map((c, k) => {
  const m = Float64Array.from(c.motion), y = new Uint8Array(m.length); for (const i of c.cuts) y[i] = 1;
  const o = { id: 'made-' + k, step: c.step, t: Array.from(m, (_, i) => i * c.step), m, x: null, y, n: m.length, tuned: true }; (o.us ||= {})[12] = inputs(m, c.step, new Uint8Array(Buffer.from(c.eye, 'base64'))); return prepare(o);
});
const curve = (eye, c) => { const p = new Float64Array(c.n); eye.reset(); for (let i = 0; i < c.n; i++) p[i] = eye.step(c.u.subarray(i * F, (i + 1) * F)); return p; };
const tr = real.filter((_, i) => i % K !== FOLD), te = real.filter((_, i) => i % K === FOLD);
console.log(`variant ${VARIANT}: ${F} inputs, ${real.length} real clips, ${made.length} made, fold ${FOLD + 1}`);
const P = train([...tr, ...made], rng(100 + FOLD), { onEpoch: (e, l) => { if (e % 5 === 0) console.log(`  epoch ${e} loss ${l.toFixed(4)}  ${new Date().toISOString().slice(11, 19)}`); } }), eye = eyeOf(P);
const levels = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96], trc = tr.map((c) => curve(eye, c)); let bl = 0.5, bf = -1;
for (const L of levels) { const f = score(tr.reduce((a, c, i) => add(a, match(pickPeaks(trc[i], L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } }
const r = { all: { tp: 0, fp: 0, fn: 0 }, tuned: { tp: 0, fp: 0, fn: 0 } };
for (const c of te) { const m = match(pickPeaks(curve(eye, c), bl), idxOf(c.y)); r.all = add(r.all, m); if (c.tuned) r.tuned = add(r.tuned, m); }
console.log('FOLDRESULT ' + JSON.stringify(r));
