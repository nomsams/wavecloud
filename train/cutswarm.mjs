#!/usr/bin/env node
// A swarm of cut flies, after the fly lab (nomsams/flyfy: "A swarm of flies", "Pushing past 66%"): what helps there is flies that see differently, a plain sum of their answers (a learned judge overfits)
// and, best of all, new flies that practise on what the swarm so far gets wrong (boosting). Here a fly differs from the next in what it practised on (a random 80 % of the clips, `--mode=div`) and how wide a
// neighbourhood it compares a jump with (`reach` 6, 12 or 24 pictures, the cut fly's "gaze circle"); with `--mode=boost` each new fly counts the cuts the swarm misses and the places it marks wrongly 2 to 4 times as much.
//   node train/cutswarm.mjs --native --made=60 --made-file=made-free2 --mode=div --K=9 --fold=0       trains the flies of one fold, writes clips/local/swarm-<mode>-<fold>.json (the curves of every clip)
//   node train/cutswarm.mjs --native --mode=div --report                                              reads the 5 folds and scores one fly, 3, 5, 9 flies on the clips left out (never seen)
import fs from 'node:fs';
import { loadClips, loadMade, train, eyeOf, match, score, add, idxOf, prepare, rng, weightsJson, extraNames } from './cutfly.mjs';
import { cutCurve, pickPeaks, makeEye, setFeats, featsFor } from '../fly/eye.js';
if (extraNames().length) setFeats(featsFor(extraNames()));                                  // --wide / --long: more inputs than the 5 of the movement

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const MODE = arg('mode', 'div'), K = Number(arg('K', 9)), FOLD = arg('fold', null), FOLDS = 5, SEED = Number(arg('seed', 1)), REACH = [12, 6, 24];
const LEVELS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96];
const FLY = arg('fly', null), fileFly = (k, f) => new URL(`../clips/local/swarm-${MODE}-${arg('tag', 'a')}-${k}-fly${f}.json`, import.meta.url);      // --fly=f: only fly f of the fold (the flies of a fold can then train on separate cores; --combine puts them together)
const file = (k) => new URL(`../clips/local/swarm-${MODE}-${arg('tag', 'a')}-${k}.json`, import.meta.url);
const VOTE = arg('vote', 'mean'), logit = (p) => Math.log(Math.max(1e-4, Math.min(1 - 1e-4, p)) / (1 - Math.max(1e-4, Math.min(1 - 1e-4, p)))), sig = (z) => 1 / (1 + Math.exp(-z));
// how the flies' curves are put together: mean of the answers, mean of their logits (the margins), the median, or the share of flies above 0.5
const meanCurve = (ps) => Float64Array.from(ps[0], (_, i) => { const v = ps.map((p) => p[i]); if (VOTE === 'logit') return sig(v.reduce((s, p) => s + logit(p), 0) / v.length); if (VOTE === 'median') return v.sort((a, b) => a - b)[v.length >> 1]; if (VOTE === 'share') return v.filter((p) => p > 0.5).length / v.length; return v.reduce((s, p) => s + p, 0) / v.length; });
const bestLevel = (set, curves) => { let bl = 0.5, bf = -1; for (const L of LEVELS) { const f = score(set.reduce((a, c, i) => add(a, match(pickPeaks(curves[i], L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } } return bl; };

if (FOLD != null) {
  const clips = loadClips(); clips.forEach((c) => prepare(c));
  const tr = clips.filter((_, i) => i % FOLDS !== Number(FOLD)), made = loadMade().map((c) => prepare(c)), pool = [...tr, ...made], rand = rng(SEED * 100 + Number(FOLD) + 7 + (FLY != null ? 977 * Number(FLY) : 0));
  const flies = [];                                                                          // every fly: its curve on every clip of the fold (train and test), by clip id
  const base = pool.map((c) => ({ c, wt0: Float64Array.from(c.wt) }));
  for (let f = FLY != null ? Number(FLY) : 0; f < (FLY != null ? Number(FLY) + 1 : K); f++) {
    const reach = f === 0 ? 12 : REACH[f % 3];
    let set = pool;
    if (MODE === 'div' && f > 0) set = pool.filter(() => rand() < 0.8);                      // bagging: a random 80 % of what there is to practise on
    if (MODE === 'boost' && f > 0) {                                                         // what the swarm so far gets wrong counts more
      const eyes = flies.map((x) => x.eye), curves = pool.map((c) => meanCurve(eyes.map((e) => cutCurve(e, c.m, c.step, c.x)))), lv = bestLevel(pool, curves);
      pool.forEach((c, i) => {
        const wt = Float64Array.from(base[i].wt0), truth = new Set(idxOf(c.y)), found = pickPeaks(curves[i], lv);
        for (const t of truth) if (!found.some((d) => Math.abs(d - t) <= 1)) wt[t] = Math.min(base[i].wt0[t] * 4, wt[t] * 2.5);      // a cut missed
        for (const d of found) if (![d - 1, d, d + 1].some((q) => truth.has(q))) wt[d] = Math.min(4, Math.max(wt[d], 1) * 3);          // a place marked that has no cut
        c.wt = wt;
      });
    }
    const P = train(set, rng(SEED * 1000 + Number(FOLD) * 31 + f * 7919), { reach }); eyeOf(P, { reach });
    flies.push({ eye: eyeOf(P, { reach }), reach, bag: set.length });
    if (MODE === 'boost') pool.forEach((c, i) => { c.wt = Float64Array.from(base[i].wt0); });
    console.log(`  fold ${FOLD}: fly ${f + 1}/${K} (reach ${reach}, ${set.length} clips)`);
  }
  const out = { fold: Number(FOLD), K: flies.length, mode: MODE, reach: flies.map((f) => f.reach), clips: clips.map((c, i) => ({ id: c.id, train: i % FOLDS !== Number(FOLD), tuned: c.tuned, y: idxOf(c.y), curves: flies.map((f) => Array.from(cutCurve(f.eye, c.m, c.step, c.x), (x) => Math.round(x * 1000) / 1000)) })) };
  const dest = FLY != null ? fileFly(FOLD, FLY) : file(FOLD); fs.writeFileSync(dest, JSON.stringify(out)); console.log('wrote ' + dest.pathname);
}

// the final swarm: --final-fly=f trains fly f on all the clips (and the made ones), --final-merge writes fly/cut.json from the flies (the level picked on the clips it learnt from, as in cutfly.mjs --cv)
if (process.argv.includes('--combine')) {                                                    // --combine --K=3: the fly files of every fold put together as one swarm per fold
  for (let k = 0; k < FOLDS; k++) { const parts = Array.from({ length: K }, (_, f) => JSON.parse(fs.readFileSync(fileFly(k, f), 'utf8'))), out = { ...parts[0], K, reach: parts.flatMap((p) => p.reach), clips: parts[0].clips.map((c, i) => ({ ...c, curves: parts.flatMap((p) => p.clips[i].curves) })) }; fs.writeFileSync(file(k), JSON.stringify(out)); console.log('combined fold ' + k); }
}
const FF = arg('final-fly', null);
if (FF != null) {
  const clips = loadClips(); clips.forEach((c) => prepare(c)); const made = loadMade().map((c) => prepare(c)), f = Number(FF), rand = rng(SEED * 5000 + f * 131), reach = f === 0 ? 12 : REACH[f % 3];
  let set = [...clips, ...made]; if (f > 0) set = set.filter(() => rand() < 0.8);
  const P = train(set, rng(SEED * 9000 + f * 7919), { reach }); fs.writeFileSync(new URL(`../clips/local/swarmfinal-${f}.json`, import.meta.url), JSON.stringify(weightsJson(P, { reach }))); console.log(`final fly ${f}: reach ${reach}, ${set.length} clips`);
}
if (process.argv.includes('--final-merge')) {
  const nets = Array.from({ length: K }, (_, f) => JSON.parse(fs.readFileSync(new URL(`../clips/local/swarmfinal-${f}.json`, import.meta.url), 'utf8')));
  const clips = loadClips(), eye = makeEye({ nets }), curves = clips.map((c) => cutCurve(eye, c.m, c.step, c.x)), bl = bestLevel(clips, curves);
  const f1 = score(clips.reduce((a, c, i) => add(a, match(pickPeaks(curves[i], bl), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 })).f;
  fs.writeFileSync(new URL('../fly/cut.json', import.meta.url), JSON.stringify({ info: { net: 'cut-fly-swarm', flies: K, vote: 'logit', level: bl, trainedOn: clips.length, seed: SEED, ...(extraNames().length ? { extra: ['mean5', 'mean11', 'gap3', 'gap6'].slice(0, extraNames().length) } : {}) }, nets }) + '\n');
  console.log(`wrote fly/cut.json: a swarm of ${K}, level ${bl}, F1 on its own clips ${f1.toFixed(3)} (not a test: it learnt from them)`);
}

if (process.argv.includes('--report')) {
  const folds = Array.from({ length: FOLDS }, (_, k) => JSON.parse(fs.readFileSync(file(k), 'utf8'))), Ks = [1, 3, 5, K].filter((v, i, a) => v <= K && a.indexOf(v) === i);
  for (const [name, sel] of [['all clips', () => true], ['clips you tuned', (c) => c.tuned]]) {
    console.log(`\n${name} (the clips left out of each fold; a cut counts within one picture):`);
    for (const k of Ks) {
      let r = { tp: 0, fp: 0, fn: 0 };
      for (const f of folds) {
        const tr = f.clips.filter((c) => c.train), te = f.clips.filter((c) => !c.train && sel(c));
        const mix = (c) => meanCurve(c.curves.slice(0, k).map((x) => Float64Array.from(x))), lv = bestLevel(tr.map((c) => ({ y: Uint8Array.from({ length: c.curves[0].length }, (_, i) => (c.y.includes(i) ? 1 : 0)) })), tr.map(mix));
        for (const c of te) r = add(r, match(pickPeaks(mix(c), lv), c.y));
      }
      const s = score(r); console.log(`  ${MODE} swarm of ${String(k).padStart(2)}  P ${s.p.toFixed(2)}  R ${s.r.toFixed(2)}  F1 ${s.f.toFixed(3)}   (found ${r.tp}, wrong ${r.fp}, missed ${r.fn})`);
    }
  }
}
