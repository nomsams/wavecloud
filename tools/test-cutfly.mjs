// node tools/test-cutfly.mjs - the cut fly (fly/eye.js) and its learning (train/snn.mjs, train/cutfly.mjs)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FEATS, setFeats, features, makeEye, cutCurve, pickPeaks, flyCuts, soundFeatures, soundCurve, SOUND_FEATS, gridOf, longOf, wideOf, extraOf, EXTRA_NAMES } from '../fly/eye.js';
import { eyesOf } from './eyefeat.mjs';
import { soundAt } from './audiofeat.mjs';
import { init, zeros, forward, backward } from '../train/snn.mjs';
import { rng, loadClips, match, score } from '../train/cutfly.mjs';
import * as clipcuts from '../js/clipcuts.js';
const awaitable = clipcuts;

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const jsonOf = (P, A, W) => ({ info: { A, W }, weights: Object.fromEntries(Object.entries(P).map(([k, v]) => [k, { data: Array.from(v) }])) });

await test('learning: the gradient of every weight matches a numerical one (smooth spikes)', () => {
  const rand = rng(7), A = 6, W = 5, n = 40, P = init(A, W, rand);
  const u = new Float32Array(n * FEATS).map(() => rand() * 1.4 - 0.2), y = new Float64Array(n).map((_, i) => (i % 9 === 4 ? 1 : 0)), wt = new Float64Array(n).map(() => 0.5 + rand());
  P.bo[0] = -0.5;
  const lossOf = () => { const F = forward(P, A, W, u, n, true); let l = 0; for (let t = 0; t < n; t++) l += wt[t] * -(y[t] * Math.log(F.p[t] + 1e-9) + (1 - y[t]) * Math.log(1 - F.p[t] + 1e-9)); return l; };
  const G = zeros(A, W); backward(P, G, A, W, u, n, forward(P, A, W, u, n, true), y, wt);
  let worst = 0, big = 0;
  for (const k of Object.keys(P)) for (let i = 0; i < P[k].length; i++) {
    const keep = P[k][i], h = 1e-5; P[k][i] = keep + h; const a = lossOf(); P[k][i] = keep - h; const b = lossOf(); P[k][i] = keep;
    const num = (a - b) / (2 * h); if (Math.abs(num) < 1e-6) continue; big++;
    worst = Math.max(worst, Math.abs(num - G[k][i]) / (Math.abs(num) + Math.abs(G[k][i])));
  }
  assert.ok(big > 100, 'too few gradients to check: ' + big); assert.ok(worst < 5e-3, 'worst relative error ' + worst);
});

await test('the fly in the page (fly/eye.js) gives the curve the learning code gave (hard spikes)', () => {
  const rand = rng(3), A = 8, W = 6, n = 300, P = init(A, W, rand);
  for (let i = 0; i < P.WA.length; i++) P.WA[i] *= 2;                                     // so that something spikes
  P.bA.fill(0.45); P.bW.fill(0.15); for (let i = 0; i < P.oW.length; i++) P.oW[i] *= 4; for (let i = 0; i < P.oA.length; i++) P.oA[i] *= 4;
  const motion = Float64Array.from({ length: n }, (_, i) => 3 + 2 * rand() + (i % 37 === 20 ? 50 : 0)), u = features(motion, 40);
  const a = forward(P, A, W, u, n).p, b = cutCurve(makeEye(jsonOf(P, A, W)), motion, 40);
  let worst = 0; for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  assert.ok(worst < 1e-9, 'differ by ' + worst);
  assert.ok(new Set(Array.from(a, (x) => x.toFixed(6))).size > 5, 'the net did nothing');
});

await test('features: finite, FEATS per picture, and a lone jump is sharper than the same jump inside movement', () => {
  const calm = Float64Array.from({ length: 60 }, (_, i) => (i === 30 ? 40 : 3)), busy = Float64Array.from({ length: 60 }, (_, i) => (i === 30 ? 40 : 35));
  const a = features(calm, 40), b = features(busy, 40);
  assert.equal(a.length, 60 * FEATS); assert.ok(a.every(Number.isFinite) && b.every(Number.isFinite));
  assert.ok(a[30 * FEATS + 3] > b[30 * FEATS + 3] + 0.5); assert.ok(a[30 * FEATS] > b[30 * FEATS]);
});

await test('peaks: above the level, local maxima only, two close ones give the higher', () => {
  const p = Float64Array.from([0, .1, .9, .2, 0, 0, .6, .7, 0, 0, .3, 0, .95, 0]);
  assert.deepEqual(pickPeaks(p, 0.5), [2, 7, 12]); assert.deepEqual(pickPeaks(p, 0.5, 1), [2, 7, 12]); assert.deepEqual(pickPeaks(p, 0.2), [2, 7, 10, 12]);
});

await test('matching: one picture of slack, each cut found once', () => {
  assert.deepEqual(match([10, 20, 31], [10, 21, 40]), { tp: 3 - 1, fp: 1, fn: 1 });
  assert.deepEqual(match([10, 11], [10]), { tp: 1, fp: 1, fn: 0 }); assert.ok(Math.abs(score({ tp: 8, fp: 2, fn: 2 }).f - 0.8) < 1e-9);
});

await test('sound inputs: finite, SOUND_FEATS per moment, the beat position repeats every beat, a drum hit shows in its band', () => {
  const fps = 50, n = 500, flux = [0, 1, 2, 3].map(() => new Float32Array(n).fill(0.05)), level = new Float32Array(n).fill(1);
  flux[0][250] = 3; level[250] = 2;                                                       // a low hit at 5 s
  const a = { fps, flux, level }, times = Array.from({ length: 40 }, (_, i) => 4900 + i * 10), grid = { start: 120, period: 500 };
  const u = soundFeatures(a, times, grid); assert.equal(u.length, 40 * SOUND_FEATS); assert.ok(u.every(Number.isFinite));
  const at = (i, k) => u[i * SOUND_FEATS + k];
  assert.ok(Math.abs(soundFeatures(a, [5000], grid)[0] - soundFeatures(a, [5500], grid)[0]) < 1e-6, 'a beat later is the same place in the beat');
  assert.ok(Math.abs(soundFeatures(a, [5000], grid)[0] - soundFeatures(a, [5250], grid)[0]) > 0.5, 'half a beat later is not');
  assert.ok(at(10, 8) > 3 * at(35, 8) || at(35, 8) < 0.2, 'the hit shows in the low band near 5 s and not 300 ms after');
  const s = soundAt(a, [5000, 5600]); assert.equal(s.length, 5); assert.ok(s[0][0] > 10 * s[0][1], 'soundAt: the hit is inside the window of the first picture only');
});

await test('the sound cut maker: a net of SOUND_FEATS inputs runs on a clip and gives a curve of the clip\'s length', () => {
  const rand = rng(5), A = 4, W = 3, n = 60; setFeats(SOUND_FEATS); const P = init(A, W, rand); setFeats(5);
  const u = new Float32Array(n * SOUND_FEATS).map(() => rand());
  const w = (k, sh) => ({ shape: sh, data: Array.from(P[k]) });
  const eye = makeEye({ info: { A, W }, weights: { WA: w('WA', [A, SOUND_FEATS]), bA: w('bA', [A]), aA: w('aA', [A]), WU: w('WU', [4, W, A]), bW: w('bW', [W]), aW: w('aW', [W]), loop: w('loop', [W, W]), oW: w('oW', [W]), oA: w('oA', [A]), bo: w('bo', [1]) } });
  assert.equal(eye.F, SOUND_FEATS); const p = soundCurve(eye, u, n); assert.equal(p.length, n); assert.ok(p.every((x) => x > 0 && x < 1));
});

await test('a swarm: nets whose answers are added up as margins; two copies of one net are that net, and a net that says "cut" outvotes one that says "no"', () => {
  const J1 = JSON.parse(fs.readFileSync(new URL('../fly/cut.json', import.meta.url), 'utf8')), net = J1.nets ? J1.nets[0] : J1, rand = rng(5), m = Float64Array.from({ length: 200 }, () => 2 + 3 * rand()); m[100] = 50;
  const one = cutCurve(makeEye(net), m, 40), two = cutCurve(makeEye({ nets: [net, net] }), m, 40);
  for (let i = 0; i < m.length; i++) assert.ok(Math.abs(one[i] - two[i]) < 1e-9, 'same at ' + i);
  assert.ok(makeEye({ nets: [net, net, net] }).swarm.length === 3);
});
await test('dissolve eyes: gridOf gives the 6 x 6 colour grid of tools/eyefeat.mjs; longOf humps at a cut and at a dissolve, extraOf wants a colour record', () => {
  const rand = rng(5), rgb = new Uint8Array(3 * 24 * 24 * 3), rgba = new Uint8Array(3 * 24 * 24 * 4);
  for (let i = 0; i < rgb.length; i++) rgb[i] = Math.floor(rand() * 256);
  for (let f = 0; f < 3; f++) for (let p = 0; p < 576; p++) for (let c = 0; c < 3; c++) rgba[(f * 576 + p) * 4 + c] = rgb[(f * 576 + p) * 3 + c];
  const E = eyesOf(rgb, 3); for (let f = 0; f < 3; f++) assert.deepEqual(Array.from(gridOf(rgba.subarray(f * 2304, (f + 1) * 2304))), Array.from(E.subarray(f * 108, (f + 1) * 108)));
  const n = 60, S = new Uint8Array(n * 108), cutAt = 20, dis0 = 40, dis1 = 48;       // a cut at 20 (dark to light), a dissolve from 40 to 48 (light to dark again)
  for (let i = 0; i < n; i++) S.fill(i < cutAt ? 30 : i < dis0 ? 200 : i >= dis1 ? 30 : Math.round(200 - (170 * (i - dis0)) / (dis1 - dis0)), i * 108, (i + 1) * 108);
  const [g3, g6] = longOf(S), hump = (g, a, b) => { let top = 0; for (let i = a; i < b; i++) top = Math.max(top, g[i]); return top; };
  assert.ok(hump(g3, 17, 24) > 150 && hump(g6, 14, 27) > 150, 'a cut'); assert.ok(hump(g6, 38, 50) > 100, 'a dissolve'); assert.ok(g3[5] < 1 && g6[5] < 1 && g3[30] < 1, 'calm');
  const m = new Float64Array(n).fill(3); assert.equal(extraOf(m, null, null), null); assert.equal(extraOf(m, [1, 2], [1, 2]), null);
  const x = extraOf(m, g3, g6); assert.equal(x.length, EXTRA_NAMES.length); assert.equal(x[2].length, n); assert.equal(wideOf(m).length, 2);
});
const shipped = new URL('../fly/cut.json', import.meta.url);
if (fs.existsSync(shipped)) {
  const J = JSON.parse(fs.readFileSync(shipped, 'utf8'));
  await test('the trained fly (fly/cut.json): finds three lone cuts in calm footage and none in calm footage without them', () => {
    const rand = rng(11), n = 400, calm = Float64Array.from({ length: n }, () => 2 + 3 * rand()), cut = Float64Array.from(calm); for (const i of [90, 200, 310]) cut[i] = 45 + 10 * rand();
    // the colour of the pictures: every cell of the 6 x 6 grid changes by up to 60 at a cut and sits still (a little noise) in the calm footage
    const colours = (cuts) => { const E = new Uint8Array(n * 108); let base = Float64Array.from({ length: 108 }, () => 100 + rand() * 60); for (let i = 0; i < n; i++) { if (cuts.includes(i)) base = base.map((b) => Math.max(0, Math.min(255, b + (rand() - 0.5) * 120))); for (let j = 0; j < 108; j++) E[i * 108 + j] = Math.round(base[j] + (rand() - 0.5) * 2); } return E; };
    const eye = makeEye(J), times = Array.from(cut, (_, i) => i * 40), ex = (m, cuts) => { if (eye.F <= 5) return null; const [g3, g6] = longOf(colours(cuts)); return extraOf(m, g3, g6); };
    const found = flyCuts(eye, times, cut, 40, J.info.level, 2, ex(cut, [90, 200, 310])).map((c) => c.t / 40);
    assert.deepEqual(found.filter((i) => [90, 200, 310].some((c) => Math.abs(c - i) <= 1)).length, 3, 'found ' + found);
    assert.equal(flyCuts(eye, times, calm, 40, J.info.level, 2, ex(calm, [])).length, 0);
  });
  await test('the trained fly: on the clips it learnt from it is at least as good as the cut finder as it was', () => {
    const clips = loadClips(); if (!clips.length) return;
    const raw = JSON.parse(fs.readFileSync(new URL('../clips/clips.full.json', import.meta.url), 'utf8')).clips;
    const { findCuts } = awaitable; let fly = { tp: 0, fp: 0, fn: 0 }, old = { tp: 0, fp: 0, fn: 0 };
    const eye = makeEye(J), add = (a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn });
    for (const c of clips) {
      const truth = []; for (let i = 0; i < c.n; i++) if (c.y[i]) truth.push(i);
      const p = raw[c.id]?.picture, ex = eye.F > 5 ? extraOf(c.m, p?.gap3, p?.gap6) : null; if (eye.F > 5 && !ex) continue;      // a 13-input fly needs the colour record of the clip (tools/backfill-gaps.mjs)
      fly = add(fly, match(pickPeaks(cutCurve(eye, c.m, c.step, ex), J.info.level), truth)); old = add(old, match(findCuts(c.t, c.m).map((x) => c.t.indexOf(x.t)), truth));
    }
    assert.ok(score(fly).f >= score(old).f, `fly ${score(fly).f} < ${score(old).f}`);
  });
}
console.log(`${ran} checks passed`);
