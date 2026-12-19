#!/usr/bin/env node
// The tempo fly: the same net as the cut fly (fly/eye.js), taught to say where the BEATS of a clip are from the pictures alone (every frame of the small copy; the beat grid you set on the clip's
// sound is the teacher), and the tempo is read from where its beats fall. Measured on clips it never saw, against a plain periodicity measure and against always guessing one tempo.
//   node train/tempofly.mjs --cv --native --aug=0        (needs node tools/nativefeat.mjs and tools/picfeat.mjs first)
import fs from 'node:fs';
import { pickPeaks, cutCurve, makeEye } from '../fly/eye.js';
import { rng, loadClips, train, weightsJson, match, score } from './cutfly.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? Number(a.split('=')[1]) : d; };
const EPOCHS = arg('epochs', 100), SEED = arg('seed', 1);
const Z = () => ({ tp: 0, fp: 0, fn: 0 }), add = (a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn });
const idxOf = (y) => { const r = []; for (let i = 0; i < y.length; i++) if (y[i]) r.push(i); return r; };

/** the clips with y = 1 on the frame of every beat of the clip's sound grid */
export function loadBeatClips() {
  const db = JSON.parse(fs.readFileSync(new URL('../clips/clips.full.json', import.meta.url), 'utf8')).clips, out = [];
  for (const c of loadClips()) {
    const g = db[c.id]?.sound?.grid; if (!g?.period) continue;
    c.y = new Uint8Array(c.n); c.period = g.period; c.tuned = true;
    for (let b = Math.ceil(-g.start / g.period); g.start + b * g.period <= c.t[c.n - 1]; b++) { const i = Math.round((g.start + b * g.period) / c.step); if (i >= 0 && i < c.n) c.y[i] = 1; }
    out.push(c);
  }
  return out;
}
/** the tempo (ms) the beat curve points to: the period 290..600 ms at which the curve folds into the sharpest peak; the clip's cuts are not used */
export function tempoOf(p, step) {
  let best = 0, bp = 400; const N = p.length;
  for (let P = 290; P <= 600; P += 2) { const B = 12, bins = new Float64Array(B), cnt = new Float64Array(B); for (let i = 0; i < N; i++) { const b = Math.floor(((i * step) / P % 1) * B); bins[b] += p[i]; cnt[b]++; } const av = Array.from(bins, (v, i) => v / Math.max(1, cnt[i])), s = Math.max(...av) - av.reduce((a, b) => a + b, 0) / B; if (s > best) { best = s; bp = P; } }
  return bp;
}

if (/[\\/]tempofly\.mjs$/.test(process.argv[1] || '')) {
  const clips = loadBeatClips(), K = 5, held = [];
  console.log(`${clips.length} clips with a beat grid, ${clips.reduce((a, c) => a + idxOf(c.y).length, 0)} beats`);
  for (let k = 0; k < K; k++) {
    const tr = clips.filter((_, i) => i % K !== k), te = clips.filter((_, i) => i % K === k), P = train(tr, rng(SEED * 100 + k), { epochs: EPOCHS }), eye = makeEye(weightsJson(P));
    for (const c of te) held.push({ c, p: cutCurve(eye, c.m, c.step) });
    console.log(`  fold ${k + 1}/${K}`);
  }
  const f = (fn) => score(held.reduce((a, { c, p }) => add(a, fn(c, p)), Z())), show = (n, s) => console.log(`  ${n.padEnd(46)} P ${s.p.toFixed(2)}  R ${s.r.toFixed(2)}  F1 ${s.f.toFixed(3)}`);
  console.log('\nbeats found within one frame, clips unseen:');
  show('the tempo fly', f((c, p) => match(pickPeaks(p, 0.3, 3), idxOf(c.y), 1)));
  show('a regular beat at the true tempo, random start', f((c) => { const per = c.period / c.step, ph = (c.id.charCodeAt(1) * 7 % 100) / 100 * per, d = []; for (let x = ph; x < c.n; x += per) d.push(Math.round(x)); return match(d, idxOf(c.y), 1); }));
  const within = (est, tol) => held.filter(({ c }, i) => Math.abs(est(i) / c.period - 1) < tol).length;
  console.log(`\ntempo read from the beat curve, within 4% / 8% of the true one (${held.length} clips): ${within((i) => tempoOf(held[i].p, held[i].c.step), 0.04)} / ${within((i) => tempoOf(held[i].p, held[i].c.step), 0.08)}`);
  console.log(`always guessing 380 ms: ${within(() => 380, 0.04)} / ${within(() => 380, 0.08)}`);
}
