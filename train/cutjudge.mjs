#!/usr/bin/env node
// A swarm with a judge, after the fly lab (nomsams/flyfy: "A swarm of flies", the judges, "Pushing past 66%"). In every fold a fifth of the clips the fly may learn from is set aside: the flies never
// practise on them, and a judge learns from the flies' answers on them (the clips left out for the exam stay untouched). Judges, from the simplest:
//   equal    every fly counts the same (the margins added up), only the level is fitted on the set-aside clips
//   hebb     each fly is weighted by how far apart its margin is on a cut and on a picture with no cut ("leaned the right way"), flies that lean the wrong way get nothing
//   lr       logistic regression on the flies' margins, any weights
//   lrpos    the same but weights of 0 or more only (a judge that can only trust or ignore a fly)
// Two swarms: --mode=div (flies that practised on a random 80 % of the clips, three gaze widths) and --mode=boost (a fly after the first practises on what the swarm so far gets wrong, 2.5 to 4 times
// as much: the judge then also has the flies that are poor alone and valuable together).
//   --judge-made=name   the judge practises on clips we made ourselves (clips/local/<name>.json, cuts known exactly, from footage the flies never saw) and the flies keep every real clip: far more for the judge to learn from
//   node train/cutjudge.mjs --native --made=60 --made-file=made-free2 --mode=div --K=9 --fold=0     trains the flies of one fold, writes clips/local/judge-<mode>-<fold>.json
//   node train/cutjudge.mjs --native --mode=div --K=9 --report                                       fits the judges on the set-aside clips and scores them on the clips left out
import fs from 'node:fs';
import { loadClips, loadMade, train, eyeOf, match, score, add, idxOf, prepare, rng } from './cutfly.mjs';
import { cutCurve, pickPeaks } from '../fly/eye.js';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const MODE = arg('mode', 'div'), K = Number(arg('K', 9)), FOLD = arg('fold', null), FOLDS = 5, SEED = Number(arg('seed', 1)), REACH = [12, 6, 24], TAG = arg('tag', 'j');
const LEVELS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96];
const file = (k) => new URL(`../clips/local/judge-${MODE}-${TAG}-${k}.json`, import.meta.url);
const JM = arg('judge-made', null), JMN = Number(arg('judge-n', 200));
const madeClips = (name, n) => JSON.parse(fs.readFileSync(new URL(`../clips/local/${name}.json`, import.meta.url), 'utf8')).clips.slice(0, n).map((c, i) => { const m = Float64Array.from(c.motion), y = new Uint8Array(m.length); for (const q of c.cuts) y[q] = 1; return { id: name + '-' + i, step: c.step, m, y, n: m.length, tuned: false }; });
const lg = (p) => Math.log(Math.max(1e-4, Math.min(1 - 1e-4, p)) / (1 - Math.max(1e-4, Math.min(1 - 1e-4, p)))), sig = (z) => 1 / (1 + Math.exp(-z));
const meanLogit = (ps) => Float64Array.from(ps[0], (_, i) => sig(ps.reduce((s, p) => s + lg(p[i]), 0) / ps.length));
const bestLevel = (set, curves) => { let bl = 0.5, bf = -1; for (const L of LEVELS) { const f = score(set.reduce((a, c, i) => add(a, match(pickPeaks(curves[i], L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } } return bl; };

if (FOLD != null) {
  const k = Number(FOLD), clips = loadClips(); clips.forEach((c) => prepare(c));
  const te = clips.filter((_, i) => i % FOLDS === k), rest = clips.filter((_, i) => i % FOLDS !== k), judge = JM ? JM.split('+').flatMap((nm) => madeClips(nm, JMN)) : rest.filter((_, j) => j % 5 === 0), fly = JM ? rest : rest.filter((_, j) => j % 5 !== 0);
  const made = loadMade().map((c) => prepare(c)), pool = [...fly, ...made], rand = rng(SEED * 100 + k + 7), flies = [], base = pool.map((c) => ({ c, wt0: Float64Array.from(c.wt) }));
  for (let f = 0; f < K; f++) {
    const reach = f === 0 ? 12 : REACH[f % 3];
    let set = pool;
    if (MODE === 'div' && f > 0) set = pool.filter(() => rand() < 0.8);
    if (MODE === 'boost' && f > 0) {
      const eyes = flies.map((x) => x.eye), curves = pool.map((c) => meanLogit(eyes.map((e) => cutCurve(e, c.m, c.step, c.x)))), lv = bestLevel(pool, curves);
      pool.forEach((c, i) => {
        const wt = Float64Array.from(base[i].wt0), truth = new Set(idxOf(c.y)), found = pickPeaks(curves[i], lv);
        for (const t of truth) if (!found.some((d) => Math.abs(d - t) <= 1)) wt[t] = Math.min(base[i].wt0[t] * 4, wt[t] * 2.5);
        for (const d of found) if (![d - 1, d, d + 1].some((q) => truth.has(q))) wt[d] = Math.min(4, Math.max(wt[d], 1) * 3);
        c.wt = wt;
      });
    }
    const P = train(set, rng(SEED * 1000 + k * 31 + f * 7919), { reach });
    flies.push({ eye: eyeOf(P, { reach }), reach });
    if (MODE === 'boost') pool.forEach((c, i) => { c.wt = Float64Array.from(base[i].wt0); });
    console.log(`  fold ${k}: fly ${f + 1}/${K} (reach ${reach}, ${set.length} clips)`);
  }
  const rows = (set, role) => set.map((c) => ({ id: c.id, role, tuned: c.tuned, y: idxOf(c.y), curves: flies.map((x) => Array.from(cutCurve(x.eye, c.m, c.step, c.x), (v) => Math.round(v * 10000) / 10000)) }));
  fs.writeFileSync(file(k), JSON.stringify({ fold: k, K, mode: MODE, reach: flies.map((x) => x.reach), clips: [...rows(fly, 'fly'), ...rows(judge, 'judge'), ...rows(te, 'test')] })); console.log('wrote ' + file(k).pathname);
}

// the judges: a score per picture from the flies' margins
function fitJudges(J, nF) {
  const X = [], Y = [];                                                                       // margins of every picture of the set-aside clips; positive = the picture of a cut
  for (const c of J) { const pos = new Set(c.y); for (let i = 0; i < c.curves[0].length; i++) { X.push(c.curves.map((q) => lg(q[i]))); Y.push(pos.has(i) ? 1 : 0); } }
  const n = X.length, np = Y.reduce((a, b) => a + b, 0), judges = { equal: Array(nF).fill(1 / nF) };
  const mu = Array.from({ length: nF }, (_, f) => X.reduce((a, x, i) => a + (Y[i] ? x[f] : 0), 0) / Math.max(1, np)), mn = Array.from({ length: nF }, (_, f) => X.reduce((a, x, i) => a + (Y[i] ? 0 : x[f]), 0) / Math.max(1, n - np));
  const sd = Array.from({ length: nF }, (_, f) => Math.sqrt(X.reduce((a, x) => a + (x[f] - mn[f]) ** 2, 0) / n) + 1e-6), hw = mu.map((m, f) => Math.max(0, (m - mn[f]) / sd[f])), hs = hw.reduce((a, b) => a + b, 0) || 1;
  judges.hebb = hw.map((w) => w / hs);
  const lr = (nonneg) => {                                                                    // logistic regression, a cut counted 8 times (cuts are rare), small pull to equal weights
    const w = Array(nF).fill(1 / nF); let b = -3; const pw = 8;
    for (let it = 0; it < 400; it++) {
      const g = Array(nF).fill(0); let gb = 0;
      for (let i = 0; i < n; i++) { const z = b + X[i].reduce((a, x, f) => a + x * w[f], 0), e = (sig(z) - Y[i]) * (Y[i] ? pw : 1); for (let f = 0; f < nF; f++) g[f] += e * X[i][f]; gb += e; }
      for (let f = 0; f < nF; f++) { w[f] -= (0.5 * (g[f] / n + 0.01 * (w[f] - 1 / nF))); if (nonneg && w[f] < 0) w[f] = 0; } b -= 0.5 * gb / n;
    }
    return { w, b };
  };
  const a = lr(false), p = lr(true); judges.lr = a.w; judges.lrpos = p.w; judges.bias = { equal: 0, hebb: 0, lr: a.b, lrpos: p.b };
  return judges;
}
const judged = (c, w, b) => Float64Array.from(c.curves[0], (_, i) => sig(b + c.curves.reduce((s, q, f) => s + w[f] * lg(q[i]), 0)));

if (process.argv.includes('--report')) {
  const folds = Array.from({ length: FOLDS }, (_, k) => JSON.parse(fs.readFileSync(file(k), 'utf8')));
  const labels = (c) => ({ ...c, yy: c.y });
  for (const [name, sel] of [['all clips', () => true], ['clips you tuned', (c) => c.tuned]]) {
    console.log(`\n${MODE} swarm, ${K} flies, ${name} (the clips left out of each fold; a cut counts within one picture):`);
    const res = {}, add2 = (key, m) => { res[key] = add(res[key] || { tp: 0, fp: 0, fn: 0 }, m); };
    for (const fd of folds) {
      const J = fd.clips.filter((c) => c.role === 'judge'), T = fd.clips.filter((c) => c.role === 'test' && sel(c)), tr = fd.clips.filter((c) => c.role !== 'test');
      // one fly alone, level fitted on the clips the fly learnt from
      const lvl = (set, mk) => bestLevel(set.map((c) => ({ y: Uint8Array.from({ length: c.curves[0].length }, (_, i) => (c.y.includes(i) ? 1 : 0)) })), set.map(mk));
      const l0 = lvl(tr, (c) => Float64Array.from(c.curves[0])); for (const c of T) add2('one fly (level on its practice clips)', match(pickPeaks(Float64Array.from(c.curves[0]), l0), c.y));
      const le = lvl(tr, (c) => meanLogit(c.curves.map((q) => Float64Array.from(q)))); for (const c of T) add2('equal votes, level on practice clips (as shipped)', match(pickPeaks(meanLogit(c.curves.map((q) => Float64Array.from(q))), le), c.y));
      const ws = fitJudges(J, fd.K);
      for (const [jn, w] of Object.entries(ws)) { if (jn === 'bias') continue; const b = ws.bias[jn] || 0, lv = lvl(J, (c) => judged(c, w, b)); for (const c of T) add2(`judge ${jn} (all fitted on the set-aside clips)`, match(pickPeaks(judged(c, w, b), lv), c.y)); }
      const used = ws.lrpos.filter((x) => x > 0.01).length; add2('_used', { tp: used, fp: 0, fn: 0 });
    }
    for (const [key, r] of Object.entries(res)) { if (key === '_used') { console.log(`  (the judge that can only trust or ignore used ${(r.tp / FOLDS).toFixed(1)} of ${K} flies on average)`); continue; } const s = score(r); console.log(`  ${key.padEnd(58)} P ${s.p.toFixed(2)}  R ${s.r.toFixed(2)}  F1 ${s.f.toFixed(3)}   (found ${r.tp}, wrong ${r.fp}, missed ${r.fn})`); }
  }
}
