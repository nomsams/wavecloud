#!/usr/bin/env node
// Trains the black fly: the same net as the cut fly (fly/eye.js), but its eye is the depth of the dark dips (fly/dark.js) and it is taught what a transition through black looks like on
// made-up brightness: the brightness of your real clips (the ones with no dip of their own) with fades to black and back put in at known places (fast and slow, with and without a
// stretch of black, now and then on a steady beat), and things that are NOT a transition put in as well (a flash of light, a slow dimming, a long dark stretch). Nothing of what you labelled is used
// to learn, so your clips are a fair test.
//   node train/blackfly.mjs [--n=300] [--epochs=120] [--seed=1] [--out=black] [--A=20 --W=16]      writes fly/<out>.json and clips/local/black-curves.json; prints the scores
// Needs clips/local/eye/<id>.bin (node tools/eyefeat.mjs) and clips/local/nativefeat.json.
import fs from 'node:fs';
process.argv.push('--aug=0');
const { train, weightsJson, rng, match, score, add, prepare } = await import('./cutfly.mjs');
const { makeEye, cutCurve, pickPeaks } = await import('../fly/eye.js');
const { depthOf } = await import('../fly/dark.js');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const N = Number(arg('n', 300)), SEED = Number(arg('seed', 1)), EPOCHS = Number(arg('epochs', 120)), OUT = arg('out', 'black'), dir = new URL('../clips/local/', import.meta.url);
const nf = JSON.parse(fs.readFileSync(new URL('nativefeat.json', dir), 'utf8'));
const clips = [];
for (const id of Object.keys(nf)) {
  const f = new URL(`eye/${id}.bin`, dir); if (!fs.existsSync(f)) continue; const E = fs.readFileSync(f), n = E.length / 108, b = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < 108; j++) s += E[i * 108 + j]; b[i] = s / 108; }
  clips.push({ id, step: nf[id].fms, b });
}
/** dips of a plain brightness series, as the plain rule sees them: a picture below 30 % of the brightest within 0.3 s (used to keep the clips that have dips of their own out of the background) */
function ruleDips(c) { const w = Math.round(300 / c.step), out = []; for (let i = 1; i < c.b.length - 1; i++) { if (!(c.b[i] <= c.b[i - 1] && c.b[i] < c.b[i + 1] + 1e-9)) continue; let mx = 0; for (let q = Math.max(0, i - w); q <= Math.min(c.b.length - 1, i + w); q++) mx = Math.max(mx, c.b[q]); if (mx > 25 && c.b[i] < 0.3 * mx) out.push(i); } return out; }
const back = clips.filter((c) => !ruleDips(c).length && c.b.length > 150);
console.log(`${clips.length} real clips, ${back.length} without a dip of their own are the background`);

/** a made-up clip: a stretch of real brightness, with transitions (labelled at the darkest picture) and look-alikes (not labelled) */
function made(rand, k) {
  const c = back[Math.floor(rand() * back.length)], len = Math.min(c.b.length, 200 + Math.floor(rand() * 300)), from = Math.floor(rand() * (c.b.length - len + 1)), scale = 0.6 + rand() * 0.7;
  const b0 = Float64Array.from(c.b.subarray(from, from + len), (x) => x * scale), g = new Float64Array(len).fill(1), y = new Uint8Array(len), ms = (t) => Math.max(1, Math.round(t / c.step));
  const spots = [], free = (i, gap) => spots.every((s) => Math.abs(s - i) > gap);
  // the edges of a clip: it starts in black and fades in, or fades out into black at its end (the label sits where the picture is about 60 % there, as in c81020: next to the picture, not in the black)
  let lo = 0, hi = len;
  if (rand() < 0.3) { const hold = Math.floor(rand() * ms(2000)), up = ms(80 + rand() * 320); for (let j = 0; j < hold + up && j < len; j++) g[j] = j < hold ? 0 : (j - hold) / up; let k = hold; while (k < len && g[k] < 0.6) k++; if (k + 1 < len) y[k + 1] = 1; lo = hold + up + ms(150); }
  if (rand() < 0.3) { const hold = Math.floor(rand() * ms(2000)), down = ms(80 + rand() * 320); for (let j = 0; j < hold + down && j < len; j++) g[len - 1 - j] = Math.min(g[len - 1 - j], j < hold ? 0 : (j - hold) / down); let k = len - 1 - hold - down; while (k < len && g[k] >= 0.6) k++; if (k < len) y[k] = 1; hi = len - hold - down - ms(150); }
  const beat = rand() < 0.3 ? ms(450 + rand() * 700) : 0, count = beat ? Math.floor(len / beat) - 1 : Math.floor(rand() * 8);
  let at = ms(300) + Math.floor(rand() * ms(600));
  for (let q = 0; q < count; q++) {
    const down = ms(60 + rand() * 260), hold = rand() < 0.5 ? 0 : Math.floor(rand() * ms(160)), up = ms(60 + rand() * 260), i = beat ? at + Math.round((rand() - 0.5) * 2) : ms(250) + Math.floor(rand() * Math.max(1, len - ms(500)));
    if (i - down < Math.max(1, lo) || i + hold + up >= Math.min(len - 1, hi) || !free(i, down + up + hold + 3)) { if (beat) at += beat; continue; }
    const depth = rand() < 0.8 ? 0 : 0.05 + rand() * 0.15, ease = rand() < 0.5;      // not always fully black
    for (let j = -down; j <= hold + up; j++) { const t = j < 0 ? -j / down : j > hold ? (j - hold) / up : 0, s = ease ? t * t * (3 - 2 * t) : t, v = depth + (1 - depth) * s; if (i + j >= 0 && i + j < len) g[i + j] = Math.min(g[i + j], v); }
    y[i + Math.floor(hold / 2)] = 1; spots.push(i); if (beat) at += beat;
  }
  for (let q = Math.floor(rand() * 6); q > 0; q--) {                                  // look-alikes: nothing to mark
    const i = Math.floor(rand() * len), kind = Math.floor(rand() * 3);
    if (!free(i, 40)) continue;
    if (kind === 0) for (let j = 0; j < ms(120); j++) if (i + j < len) b0[i + j] = Math.min(255, b0[i + j] * 1.6);                           // a flash of light
    else if (kind === 1) { const l = ms(600 + rand() * 2200), lo = 0.2 + rand() * 0.45; for (let j = 0; j < l && i + j < len; j++) g[i + j] = Math.min(g[i + j], 1 - (1 - lo) * Math.sin(Math.PI * j / l)); }   // a slow dimming
    else { const l = ms(1500 + rand() * 2000); for (let j = 0; j < l && i + j < len; j++) g[i + j] = Math.min(g[i + j], 0.03); }                                                                                    // a long dark stretch
  }
  const b = Float64Array.from(b0, (x, i) => Math.max(0, Math.min(255, x * g[i] + (rand() - 0.5) * 3)));
  const m = depthOf(b, c.step);
  return { id: 'dark-' + k, step: c.step, t: Array.from(m, (_, i) => i * c.step), m, x: null, y, n: len, tuned: true, b };
}
const rand = rng(SEED), set = Array.from({ length: N }, (_, k) => made(rand, k)), test = Array.from({ length: 100 }, (_, k) => made(rng(900 + k), 1000 + k));
const nmarks = set.reduce((s, c) => s + c.y.reduce((a, v) => a + v, 0), 0);
console.log(`${N} made clips with ${nmarks} transitions; training ${EPOCHS} epochs`);
const P = train(set, rand, { epochs: EPOCHS, onEpoch: (ep, loss) => { if (ep % 10 === 0) console.log(`  epoch ${ep} loss ${loss.toFixed(4)}`); } });
const j = weightsJson(P, { level: 0.5, eye: 'dark-depth' }), eye = makeEye(j);
const LEVELS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96], tolOf = (c) => Math.max(2, Math.round(150 / c.step));
const evalSet = (cs, level) => cs.reduce((a, c) => add(a, match(pickPeaks(cutCurve(eye, c.m, c.step), level), c.y.reduce((r, v, i) => (v ? [...r, i] : r), []), tolOf(c))), { tp: 0, fp: 0, fn: 0 });
let bl = 0.5, bf = -1; for (const L of LEVELS) { const f = score(evalSet(test, L)).f; if (f > bf) { bf = f; bl = L; } }
j.info.level = bl; const s = score(evalSet(test, bl)); console.log(`made-up test clips (not trained on): level ${bl}  P ${s.p.toFixed(2)} R ${s.r.toFixed(2)} F1 ${s.f.toFixed(3)}`);
fs.writeFileSync(new URL(`../fly/${OUT}.json`, import.meta.url), JSON.stringify(j) + '\n');
// the real clips: the marks of the black fly on every one (seconds), for tools/dark-check.mjs
const out = {}; for (const c of clips) { const m = depthOf(c.b, c.step), p = cutCurve(eye, m, c.step); out[c.id] = { step: c.step, marks: pickPeaks(p, bl).map((i) => +(i * c.step / 1000).toFixed(3)) }; }
fs.writeFileSync(new URL(`${OUT}-marks.json`, dir), JSON.stringify({ level: bl, clips: out })); console.log('wrote fly/' + OUT + '.json and clips/local/' + OUT + '-marks.json');
