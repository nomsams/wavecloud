#!/usr/bin/env node
// Trains the cut fly (fly/eye.js) on the cuts you set in the clip lab, and measures it on clips it has not seen.
//   node train/cutfly.mjs --cv                    5 folds, clips left out: how good it is on clips it never saw (and the cut finder it has to beat)
//   node train/cutfly.mjs --final                 trains on all the clips and writes fly/cut.json
//   --extra            also feeds it the colour change, the change in one part of the screen and the grey histogram of every picture (node tools/picfeat.mjs makes them from the
//                      small copies; clips/local/picfeat.json). Only the clips whose pictures it could pair with the lab's are used, for the fly and for the cut finder alike.
//   --sound            also feeds it what the clip's own sound does around every picture (tools/audiofeat.mjs: new sound in four bands and the rise of the loudness; clips/local/audiofeat.json)
//   --native           the clip's own frame rate instead of the lab's pictures (about 24 a second): every frame of the small copy (node tools/nativefeat.mjs; clips/local/nativefeat.json), the cuts you set moved to the frame
//                      where the jump peaks. Uses the clips that --paired uses, so the two compare.
//   --made-file=name   which set: clips/local/<name>.json (default made)
//   --made=N           also learns from N clips made by tools/make-trainclips.mjs (free footage cut by ffmpeg, every cut known; clips/local/made.json). They are only for learning: the cuts set by hand stay the test.
//   --no-real          (with --cv) learn from the made clips only, none of the clips you labelled: how far footage with known cuts alone gets on yours
//   --paired           the same clips as --extra (or --sound) but with the grey movement only (the fair baseline for it)
//   options: --epochs=120 --A=20 --W=16 --aug=40 (made-up clips per epoch, spliced from the real ones) --seed=1 --lr=0.004
// Reads clips/clips.full.json (the clips by id: motion of every picture, the cuts you set). No video, no name.
import fs from 'node:fs';
import { FEATS, setFeats, featsFor, features, makeEye, cutCurve, pickPeaks } from '../fly/eye.js';
import { findCuts } from '../js/clipcuts.js';
import { init, zeros, forward, backward, adam } from './snn.mjs';
import { soundAt } from '../tools/audiofeat.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? Number(a.split('=')[1]) : d; };
const flag = (k) => process.argv.includes('--' + k);
const MADE_FILE = (process.argv.find((x) => x.startsWith('--made-file=')) || '--made-file=made').split('=')[1], MADE = arg('made', 0), NATIVE = flag('native'), XTRA = flag('extra'), SND = flag('sound'), PAIRED = flag('paired'), XN = [...(XTRA ? ['chroma', 'block', 'hist'] : []), ...(SND ? ['low', 'lowmid', 'highmid', 'high', 'rise'] : []), ...(flag('wide') ? ['mean5', 'mean11'] : []), ...(flag('long') ? ['gap3', 'gap6'] : [])];
const EPOCHS = arg('epochs', 120), A = arg('A', 20), W = arg('W', 16), AUG = arg('aug', 40), SEED = arg('seed', 1), LR = arg('lr', 0.004), POS = arg('pos', 6), DECAY = arg('decay', 1e-4);

/** --wide: the movement averaged over 5 and over 11 pictures (a dissolve or a wipe is a stretch of movement, not one jump): two more series for the fly to look at */
export const wideOf = (m) => [2, 5].map((r) => Float64Array.from(m, (_, i) => { let s = 0, k = 0; for (let q = Math.max(0, i - r); q <= Math.min(m.length - 1, i + r); q++) { s += m[q]; k++; } return s / k; }));
/** --long: how much the colour picture (the 6 x 6 colour grids of tools/eyefeat.mjs) differs between 3 and between 6 pictures before and after every picture: a cut or a dissolve shows as a hump of it, ordinary movement much less */
export const longOf = (E) => { const n = E.length / 108; return [3, 6].map((r) => Float64Array.from({ length: n }, (_, i) => { const a = Math.max(0, i - r) * 108, b = Math.min(n - 1, i + r) * 108; let s = 0; for (let j = 0; j < 108; j++) s += Math.abs(E[a + j] - E[b + j]); return s / 108; })); };
export function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** the clips with their labels: y[i] = 1 at the picture where a cut is (the peak of the jump within 2 pictures of the time you set) */
export function loadClips(file = new URL('../clips/clips.full.json', import.meta.url)) {
  const db = JSON.parse(fs.readFileSync(file, 'utf8')).clips, out = [];
  for (const id of Object.keys(db).sort()) {
    const c = db[id], p = c.picture; if (!p || !p.times || p.step > 100) continue;
    let t = p.times, m = Float64Array.from(p.motion), n = m.length, y = new Uint8Array(n), step = p.step;
    if (NATIVE) {
      const f = picfeat()[id], nf = nativefeat()[id]; if (!f || f.r < 0.95 || f.motion.length !== n || !nf) continue;
      m = Float64Array.from(nf.motion); n = m.length; step = nf.fms; t = Array.from(m, (_, i) => i * nf.fms); y = new Uint8Array(n);
    }
    for (const k of p.cuts || []) {
      let best = 0, bd = 1e18; for (let i = 0; i < n; i++) { const d = Math.abs(t[i] - k.t); if (d < bd) { bd = d; best = i; } }
      let pk = best; for (let i = Math.max(1, best - 2); i <= Math.min(n - 2, best + 2); i++) if (m[i] > m[pk]) pk = i;
      y[pk] = 1;
    }
    let x = null;
    if (NATIVE && (SND || PAIRED)) { const a = soundfeat()[id]; if (!a) continue; if (SND && !PAIRED) x = soundAt(a, t); }      // --native --sound: what the clip's own sound does at every picture (the clips that have sound; --paired: the same clips without it)
    if (NATIVE && flag('wide')) x = wideOf(m);
    if (NATIVE && flag('long')) { const f = new URL(`../clips/local/eye/${id}.bin`, import.meta.url); if (!fs.existsSync(f)) continue; const E = fs.readFileSync(f); if (E.length / 108 !== n) continue; x = [...(x || []), ...longOf(E)]; }
    if (NATIVE) { out.push({ id, step, t, m, x, y, n, tuned: !!((p.cuts || []).some((k) => k.hand) || p.cutX != null) }); continue; }
    if (XTRA || SND || PAIRED) {                                                           // --paired: the same clips as --extra / --sound, without the extra inputs (to compare the two fairly)
      x = [];
      if (XTRA || (PAIRED && !SND)) {
        const f = picfeat()[id]; if (!f || f.r < 0.95 || f.motion.length !== n) continue;
        if (XTRA && !PAIRED) x.push(...['chroma', 'block', 'hist'].map((k) => Float64Array.from(f[k])));
      }
      if (SND) {
        const a = soundfeat()[id]; if (!a) continue;
        if (!PAIRED) x.push(...soundAt(a, t));
      }
      if (!x.length) x = null;
    }
    out.push({ id, step: p.step, t, m, x, y, n, tuned: !!((p.cuts || []).some((k) => k.hand) || p.cutX != null) });
  }
  return out;
}
let sf = null; const soundfeat = () => (sf ||= JSON.parse(fs.readFileSync(new URL('../clips/local/audiofeat.json', import.meta.url), 'utf8')));
/** the made clips (tools/make-trainclips.mjs): picture-exact cuts, the movement of every picture; at most `MADE` of them */
export function loadMade(count = MADE, name = MADE_FILE) {
  if (!count) return [];
  const file = new URL(`../clips/local/${name}.json`, import.meta.url); if (!fs.existsSync(file)) throw new Error(`no clips/local/${name}.json: node tools/make-trainclips.mjs first`);
  return JSON.parse(fs.readFileSync(file, 'utf8')).clips.slice(0, count).map((c, k) => {
    const m = Float64Array.from(c.motion), y = new Uint8Array(m.length); for (const i of c.cuts) y[i] = 1;
    return { id: 'made-' + k, step: c.step, t: Array.from(m, (_, i) => i * c.step), m, x: flag('long') ? [...(flag('wide') ? wideOf(m) : []), ...longOf(Buffer.from(c.eye, 'base64'))] : flag('wide') ? wideOf(m) : null, y, n: m.length, tuned: true };
  });
}
let nfs = null; const nativefeat = () => (nfs ||= JSON.parse(fs.readFileSync(new URL('../clips/local/nativefeat.json', import.meta.url), 'utf8')));
let pf = null; const picfeat = () => (pf ||= JSON.parse(fs.readFileSync(new URL('../clips/local/picfeat.json', import.meta.url), 'utf8')));
export const idxOf = (y) => { const r = []; for (let i = 0; i < y.length; i++) if (y[i]) r.push(i); return r; };

/** Weights of the loss: a cut counts POS times; the picture next to a cut is left alone (the net may be a picture off); in a clip whose cuts you did not go over, a place
 *  without a cut counts less (you may have missed one) */
function weightsOf(c) {
  const wt = new Float64Array(c.n).fill(c.tuned ? 1 : 0.5);
  for (let i = 0; i < c.n; i++) if (c.y[i]) { wt[i] = POS; if (i > 0 && !c.y[i - 1]) wt[i - 1] = 0.15; if (i < c.n - 1 && !c.y[i + 1]) wt[i + 1] = 0.15; }
  return wt;
}

/** A made-up clip: pieces of real clips (the stretches between their cuts) joined with real cuts (the size of their jump). The cuts are known exactly, the surroundings are
 *  new every time, so the fly learns a cut from what a cut looks like and not from which clip it came from. */
function splice(pool, rand) {
  const segs = [], jumps = [];
  for (const c of pool) {
    const cuts = idxOf(c.y); let from = 0;
    for (const i of [...cuts, c.n]) { if (i - 2 - from >= 3) segs.push({ v: c.m.subarray(from, i - 1), x: c.x && c.x.map((a) => a.subarray(from, i - 1)), step: c.step }); if (i < c.n) { jumps.push({ m: c.m[i], x: c.x && c.x.map((a) => a[i]) }); from = i + 2; } }
  }
  if (segs.length < 4 || !jumps.length) return null;
  const target = 150 + Math.floor(rand() * 250), scale = Math.exp((rand() - 0.5) * 1.2), step = segs[Math.floor(rand() * segs.length)].step, v = [], y = [], xs = XN.length && !PAIRED ? XN.map(() => []) : null;
  while (v.length < target) {
    const s = segs[Math.floor(rand() * segs.length)];
    for (let k = 0; k < s.v.length; k++) { v.push(s.v[k] * scale); y.push(0); if (xs) xs.forEach((a, e) => a.push(s.x[e][k] * scale)); }
    const j = jumps[Math.floor(rand() * jumps.length)], jit = 0.8 + rand() * 0.4;
    v.push(j.m * jit); y.push(1); if (xs) xs.forEach((a, e) => a.push(j.x[e] * jit));
  }
  const m = Float64Array.from(v), t = Array.from(m, (_, i) => i * step);
  return { id: 'made', step, t, m, x: xs && xs.map((a) => Float64Array.from(a)), y: Uint8Array.from(y), n: m.length, tuned: true };
}

export function prepare(c, reach = 12) { (c.us ||= {}); c.u = c.us[reach] ||= features(c.m, c.step, reach, c.x); c.wt ||= weightsOf(c); return c; }

/** trains a net on `train` clips; returns the weights */
export function train(train, rand, { epochs = EPOCHS, onEpoch, reach = 12 } = {}) {
  const P = init(A, W, rand), state = {}, G = zeros(A, W);
  train.forEach((c) => prepare(c, reach));
  for (let ep = 0; ep < epochs; ep++) {
    const clips = [...train]; for (let i = 0; i < AUG; i++) { const s = splice(train, rand); if (s) clips.push(prepare(s, reach)); }
    for (let i = clips.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [clips[i], clips[j]] = [clips[j], clips[i]]; }
    let loss = 0, wsum = 0;
    for (let b = 0; b < clips.length; b += 4) {
      for (const k of Object.keys(G)) G[k].fill(0);
      let bw = 0;
      for (const c of clips.slice(b, b + 4)) { const F = forward(P, A, W, c.u, c.n); loss += backward(P, G, A, W, c.u, c.n, F, c.y, c.wt); bw += c.wt.reduce((x, y) => x + y, 0); }
      wsum += bw;
      for (const k of Object.keys(G)) for (let i = 0; i < G[k].length; i++) G[k][i] /= bw;
      let norm = 0; for (const k of Object.keys(G)) for (const g of G[k]) norm += g * g; norm = Math.sqrt(norm); if (norm > 2) for (const k of Object.keys(G)) for (let i = 0; i < G[k].length; i++) G[k][i] *= 2 / norm;     // clipped
      adam(P, G, state, { lr: LR, decay: DECAY });
    }
    if (onEpoch) onEpoch(ep, loss / wsum);
  }
  return P;
}

export function weightsJson(P, extra = {}) {
  const w = {}, shapes = { WA: [A, FEATS], bA: [A], aA: [A], WU: [4, W, A], bW: [W], aW: [W], loop: [W, W], oW: [W], oA: [A], bo: [1] };
  for (const [k, sh] of Object.entries(shapes)) w[k] = { shape: sh, data: Array.from(P[k], (x) => Math.round(x * 1e5) / 1e5) };
  return { info: { net: 'cut-fly', A, W, ...extra }, weights: w };
}
export const eyeOf = (P, extra) => makeEye(weightsJson(P, extra));

export function match(det, truth, tol = 1) {
  const used = new Set(); let tp = 0;
  for (const d of det) { let bi = -1, bd = 1e9; for (const t of truth) { if (used.has(t)) continue; const e = Math.abs(t - d); if (e <= tol && e < bd) { bd = e; bi = t; } } if (bi >= 0) { used.add(bi); tp++; } }
  return { tp, fp: det.length - tp, fn: truth.length - tp };
}
export const add = (a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn });
export const score = ({ tp, fp, fn }) => { const p = tp / Math.max(1, tp + fp), r = tp / Math.max(1, tp + fn); return { p, r, f: p + r ? (2 * p * r) / (p + r) : 0 }; };
const show = (name, r) => { const s = score(r); console.log(`  ${name.padEnd(34)} P ${s.p.toFixed(2)}  R ${s.r.toFixed(2)}  F1 ${s.f.toFixed(3)}   (found ${r.tp}, wrong ${r.fp}, missed ${r.fn})`); return s; };

if (/[\\/]cutfly\.mjs$/.test(process.argv[1] || '')) {
  if (XN.length && !PAIRED) setFeats(featsFor(XN));
  const clips = loadClips(); clips.forEach((c) => prepare(c));
  const total = clips.reduce((a, c) => a + idxOf(c.y).length, 0);
  console.log(`${clips.length} clips, ${clips.reduce((a, c) => a + c.n, 0)} pictures, ${total} cuts; net ${A} + ${W} neurons, ${EPOCHS} epochs, ${AUG} made-up clips per epoch`);
  if (flag('cv')) {
    const K = 5, levels = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96], held = [];
    const base = { default: { tp: 0, fp: 0, fn: 0 }, global: { tp: 0, fp: 0, fn: 0 } };
    const EVAL = (process.argv.find((x) => x.startsWith('--eval-made=')) || '').slice(12).split('+').filter(Boolean), TOLS = [1, 4, 9], evalMade = Object.fromEntries(EVAL.flatMap((n) => TOLS.map((tl) => [n + '@' + tl, { tp: 0, fp: 0, fn: 0 }])));      // --eval-made=a+b: also how the fold's fly does on those made sets (footage and cuts it never saw), the level picked as for the real clips
    const ONLY = arg('fold', 0);                                     // --fold=3: only the third fold (run the five at once, one per core, and add the lines up: tools/cv-merge.mjs)
    for (let k = 0; k < K; k++) {
      if (ONLY && k !== ONLY - 1) continue;
      const tr = clips.filter((_, i) => i % K !== k), te = clips.filter((_, i) => i % K === k);
      const P = train([...(flag('no-real') ? [] : tr), ...loadMade()], rng(SEED * 100 + k), ONLY ? { onEpoch: (e, l) => { if (e % 5 === 0) console.log(`  fold ${k + 1} epoch ${e} loss ${l.toFixed(4)}  ${new Date().toISOString().slice(11, 19)}`); } } : {}), eye = eyeOf(P);
      // the level is chosen on the clips it learnt from, never on the ones it is tested on
      const curves = (set) => set.map((c) => ({ c, p: cutCurve(eye, c.m, c.step, c.x) }));
      const trc = curves(tr); let bl = 0.5, bf = -1;
      for (const L of levels) { const r = trc.reduce((a, { c, p }) => add(a, match(pickPeaks(p, L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }); const f = score(r).f; if (f > bf) { bf = f; bl = L; } }
      for (const { c, p } of curves(te)) held.push({ c, p, level: bl });
      for (const n of EVAL) for (const c of loadMade(1e9, n)) { prepare(c); const found = pickPeaks(cutCurve(eye, c.m, c.step, c.x), bl); for (const tl of TOLS) evalMade[n + '@' + tl] = add(evalMade[n + '@' + tl], match(found, idxOf(c.y), tl)); }      // within 1, 4 and 9 pictures: a dissolve has no exact picture
      for (const c of te) base.default = add(base.default, match(findCuts(c.t, c.m).map((x) => c.t.indexOf(x.t)), idxOf(c.y)));
      console.log(`  fold ${k + 1}/${K}: trained on ${tr.length}, tested on ${te.length}, level ${bl}`);
    }
    if (ONLY) { const f = (sel) => held.filter(({ c }) => sel(c)).reduce((a, { c, p, level }) => add(a, match(pickPeaks(p, level), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }); console.log('FOLDRESULT ' + JSON.stringify({ all: f(() => true), tuned: f((c) => c.tuned), made: evalMade })); process.exit(0); }
    // the cut finder with the one threshold that is best over all clips (picked on all of them: kinder to it than to the fly)
    let bestTh = null; for (const th of [8, 10, 12, 14, 16, 18, 22]) { const r = clips.reduce((a, c) => add(a, match(findCuts(c.t, c.m, { threshold: th, iso: 2.5 }).map((x) => c.t.indexOf(x.t)), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }); if (!bestTh || score(r).f > score(bestTh.r).f) bestTh = { th, r }; }
    base.global = bestTh.r;
    for (const [name, sel] of [['all clips', () => true], ['clips you tuned', (c) => c.tuned]]) {
      console.log('\n' + name + ' (a cut counts as found within one picture):');
      show('cut finder, as it was', held.filter(({ c }) => sel(c)).reduce((a, { c }) => add(a, match(findCuts(c.t, c.m).map((x) => c.t.indexOf(x.t)), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }));
      show(`cut finder, best one threshold (${bestTh.th})`, held.filter(({ c }) => sel(c)).reduce((a, { c }) => add(a, match(findCuts(c.t, c.m, { threshold: bestTh.th, iso: 2.5 }).map((x) => c.t.indexOf(x.t)), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }));
      show('the fly (clips it had not seen)', held.filter(({ c }) => sel(c)).reduce((a, { c, p, level }) => add(a, match(pickPeaks(p, level), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }));
      show('the fly, exact picture only', held.filter(({ c }) => sel(c)).reduce((a, { c, p, level }) => add(a, match(pickPeaks(p, level), idxOf(c.y), 0)), { tp: 0, fp: 0, fn: 0 }));
    }
  }
  if (flag('final')) {
    const P = train([...clips, ...loadMade()], rng(SEED), { onEpoch: (e, l) => { if (e % 20 === 0) console.log(`  epoch ${e} loss ${l.toFixed(4)}`); } }), eye = eyeOf(P);
    const levels = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96]; let bl = 0.5, bf = -1;
    for (const L of levels) { const r = clips.reduce((a, c) => add(a, match(pickPeaks(cutCurve(eye, c.m, c.step, c.x), L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 }); if (score(r).f > bf) { bf = score(r).f; bl = L; } }
    const out = weightsJson(P, { level: bl, trainedOn: clips.length, epochs: EPOCHS, seed: SEED });
    fs.writeFileSync(new URL('../fly/cut.json', import.meta.url), JSON.stringify(out) + '\n');
    console.log(`wrote fly/cut.json, level ${bl}, F1 on its own clips ${bf.toFixed(3)} (not a test: it learnt from them)`);
  }
}
