// Trains the note fly (fly/notes.json) on tunes we make ourselves (train/notegen.mjs), in steps that each add something to the same net:
//   1 clean   one octave, a plain sine, nothing else
//   2 damage  distortion, bit crushing, filters, noise, echo, drums over it, any loudness
//   3 octaves the tune sits anywhere from C3 to B5, one to three octaves wide
//   4 shapes  ten kinds of voice (sine, triangle, square, saw, organ, pluck, two FM, flute, chorus), a little out of tune, vibrato
//   5 poly    a bass line or chords under the melody
// and after each step it is tested on tunes it has never heard, in every condition (held-out voices too: pulse, supersaw, fm3, organ2).
//   node train/notefly.mjs --out=DIR [--stages=clean,damage,octaves,shapes,poly] [--steps=300] [--clips=1] [--A=24 --W=24] [--workers=8] [--lr=0.004] [--wide=1] [--hardfrom=5]
//   (steps and lr may be lists, one per step; --hardfrom=N: from the N-th step on (0 first) the net runs with hard spikes while it learns, as it really runs. A step name may come twice.)
//   node train/notefly.mjs --eval=file.json [--n=24]         tests a saved fly (and the plain peak-picking detector next to it)
// All the sound is made here from seeds; nothing is read from anybody's music.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as narrow from '../fly/notefront.js';
import * as wideFE from '../fly/notewide.js';
const { noteInputs, NF, OWN, BELOW } = narrow;
const WIDE = workerData?.wide ?? process.argv.includes('--wide=1');                       // --wide=1: the fly that hears 20 Hz to 20 kHz (fly/notewide.js, 44.1 kHz, 120 notes)
const FE = WIDE ? wideFE : narrow, { listen, NOTES, NOTE_LO, NOTE_HI, HOP, RATE } = FE;
import { makeNoteNet, decodeNotes } from '../fly/notes.js';
import { clip, rng, SHAPES, HELD_OUT } from './notegen.mjs';
import * as snn from './notesnn.mjs';
import { matchNotes, add, prf } from './notescore.mjs';

const DT = HOP / RATE;
const DELAYS = [0, 1, 2, 4];
const STAGES = ['clean', 'damage', 'octaves', 'shapes', 'poly'];

/** the recipe of one training clip at a step (cumulative: step i includes everything before) */
function trainCfg(stage, seed) {
  const r = rng(seed * 31 + 7), i = STAGES.indexOf(stage), c = { seconds: 6, lo: 60, hi: 71, shapes: ['sine'], poly: 0, damage: null, repeat: 0.12, rate: RATE, minMidi: NOTE_LO, maxMidi: NOTE_HI };
  if (i >= 1) c.damage = r() < 0.15 ? null : r();
  if (i >= 2) { const w = (WIDE ? [12, 12, 24, 36, 60] : [12, 12, 18, 24, 36])[Math.floor(r() * 5)]; c.lo = NOTE_LO + Math.floor(r() * (NOTES - w + 1)); c.hi = c.lo + w - 1; }
  if (i >= 3) { c.shapes = SHAPES; c.detune = 20; c.jitter = 6; }
  if (i >= 4) c.poly = 0.5;
  return c;
}

/** test conditions: [name, cfg]. Fixed seeds, never used in training (those are below 1e6). */
function conditions() {
  const R = { rate: RATE, minMidi: NOTE_LO, maxMidi: NOTE_HI };
  const sine = { ...R, seconds: 6, shapes: ['sine'], lo: 60, hi: 71 }, wide = { ...R, seconds: 6, lo: WIDE ? 24 : NOTE_LO, hi: WIDE ? 108 : NOTE_HI };
  const fx = (o) => ({ ...sine, fx: { drive: 0, crush: 0, decimate: 1, lp: 0, hp: 0, noise: 99, echo: 0, drums: 0, gain: 0.3, ...o } });
  const list = [
    ...(WIDE ? Array.from({ length: 10 }, (_, b) => [`sine octave ${b}: ${wideFE.noteName(16 + 12 * b)}-${wideFE.noteName(Math.min(NOTE_HI, 27 + 12 * b))}`, { ...sine, lo: 16 + 12 * b, hi: Math.min(NOTE_HI, 27 + 12 * b) }])
      : [['clean sine C4-B4', sine], ['clean sine C3-B3 (low)', { ...sine, lo: 48, hi: 59 }], ['clean sine C5-B5 (high)', { ...sine, lo: 72, hi: 83 }]]),
    ['clean sine, whole range', { ...wide, shapes: ['sine'], ...(WIDE ? { lo: NOTE_LO, hi: NOTE_HI } : {}) }],
    ...[...SHAPES, ...HELD_OUT].map((s) => [`voice ${s}${HELD_OUT.includes(s) ? ' (held out)' : ''}`, { ...wide, shapes: [s] }]),
    ['fx drive', fx({ drive: 8 })], ['fx bitcrush 6 bit', fx({ crush: 6 })], ['fx decimate 4', fx({ decimate: 4 })], ['fx noise 10 dB', fx({ noise: 10 })], ['fx lowpass 1500', fx({ lp: 1500 })], ['fx highpass 400', fx({ hp: 400 })],
    ['fx echo', fx({ echo: 0.45 })], ['fx drums', fx({ drums: 1 })], ['out of tune 40 cents', { ...wide, shapes: ['saw'], detune: 40 }],
    ['melody + bass/chords', { ...wide, shapes: SHAPES, poly: 1 }],
    ['hard mix, with bass/chords', { ...wide, shapes: [...SHAPES, ...HELD_OUT], poly: 0.5, damage: 0.7, detune: 20, jitter: 6 }],
    ['hard mix, one voice (val)', { ...wide, shapes: [...SHAPES, ...HELD_OUT], poly: 0, damage: 0.7, detune: 20, jitter: 6, valid: true }],
  ];
  return list.map(([name, cfg], i) => ({ name, cfg, seed0: 1e6 + i * 1000 }));
}

/* ---------------- a worker: makes clips, gives gradients or scores ---------------- */
function labels(notes, n, k) {
  const m = NOTE_LO + k, on = new Float32Array(n), st = new Float32Array(n), wtOn = new Float32Array(n).fill(1), wtSt = new Float32Array(n).fill(1);
  for (const x of notes) {
    if (x.midi !== m) continue;
    const a = Math.round(x.on / DT), b = Math.min(n, Math.round(x.off / DT));
    for (let t = a; t < b; t++) on[t] = 1;
    if (a >= 0 && a < n) { st[a] = 1; if (a > 0 && !st[a - 1]) wtSt[a - 1] = 0; if (a + 1 < n && !st[a + 1]) wtSt[a + 1] = 0; }
  }
  for (let t = 0; t < n; t++) { if (on[t]) wtOn[t] = 3; if (st[t]) wtSt[t] = 8; }
  return { on, st, wtOn, wtSt };
}

/** The channels (one per note: its inputs u, answers y, weights wt, all n * NF / n * 2) that one training clip gives: the notes that sound, hard neighbours of them, 5 at random.
 *  Used by the trainer here and by train/torch/noteexport.mjs (the same channels for the GPU port). Returns null for a clip with bad numbers. */
export function channelsOf(seed, stage, O = 2) {
  const c = clip(seed, trainCfg(stage, seed));
  if (!c.pcm.every(Number.isFinite)) return null;
  const ear = listen(c.pcm), n = ear.n, out = [];
  const sound = new Set(); for (const x of c.notes) if (x.midi >= NOTE_LO && x.midi <= NOTE_HI) sound.add(x.midi - NOTE_LO);
  const chosen = new Set(sound), r = rng(seed + 99);
  for (const k of sound) for (const d of [-1, 1, -2, 2, -12, 12, -7, 7, -5, 5]) if (k + d >= 0 && k + d < NOTES && (Math.abs(d) <= 2 || r() < 0.6)) chosen.add(k + d);
  for (let i = 0; i < 5; i++) chosen.add(Math.floor(r() * NOTES));
  for (const k of chosen) {
    const u = new Float32Array(n * NF); noteInputs(ear, k, u);
    const lab = labels(c.notes, n, k), y = new Float32Array(n * O), wt = new Float32Array(n * O);
    for (let t = 0; t < n; t++) { y[t * O] = lab.on[t]; y[t * O + 1] = lab.st[t]; wt[t * O] = lab.wtOn[t]; wt[t * O + 1] = lab.wtSt[t]; }
    out.push({ k, u, y, wt });
  }
  return { n, channels: out };
}

function gradTask({ net, P, seeds, stage, hard }) {
  const G = snn.zeros(net), { O } = net;
  let loss = 0, frames = 0;
  for (const seed of seeds) {
    const ch = channelsOf(seed, stage, O);
    if (!ch) { console.error('clip with bad numbers skipped, seed', seed); continue; }
    for (const { u, y, wt } of ch.channels) {
      const f = snn.forward(net, P, u, ch.n, !hard);          // hard: the net as it really runs (spikes are steps), the gradient still goes through the steep-sigmoid stand-in
      loss += snn.backward(net, P, G, u, ch.n, f, y, wt); frames += ch.n;
    }
  }
  return { G, loss, frames };
}

const GRID = []; for (const L of [0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) for (const S of [0.5, 0.7, 0.9]) for (const sm of [1, 3, 5]) GRID.push({ on: L, start: S, smooth: sm });
const BASE_GRID = [0.25, 0.35, 0.45, 0.55, 0.65, 0.75];

function baseCurves(ear, thr) {                                                    // no learning: a peak of the long view, stronger than its neighbours, not an overtone of a note an octave below
  const n = ear.n, on = new Float32Array(NOTES * n), start = new Float32Array(NOTES * n), u = new Float32Array(n * NF);
  for (let k = 0; k < NOTES; k++) {
    noteInputs(ear, k, u);
    for (let t = 0; t < n; t++) { const q = t * NF, v = u[q + OWN]; on[k * n + t] = v >= thr && v >= u[q + OWN - 1] && v >= u[q + OWN + 1] && u[q + BELOW] < v - 0.15 ? 1 : 0; }
    for (let t = 1; t < n; t++) start[k * n + t] = on[k * n + t] && !on[k * n + t - 1] ? 1 : 0;
  }
  return { n, on, start, notes: NOTES, noteLo: NOTE_LO, dt: DT };
}

function evalTask({ net, P, cond, count, baseline }) {
  const grid = baseline ? BASE_GRID.map((thr) => ({ thr })) : GRID, sums = grid.map(() => ({})), eye = baseline ? null : makeNoteNet(toJson(net, P));
  for (let i = 0; i < count; i++) {
    const c = clip(cond.seed0 + i, cond.cfg), ear = listen(c.pcm);
    let curves = null;
    if (!baseline) {
      const n = ear.n, on = new Float32Array(NOTES * n), start = new Float32Array(NOTES * n), u = new Float32Array(n * NF);
      for (let k = 0; k < NOTES; k++) { noteInputs(ear, k, u); eye.reset(); for (let t = 0; t < n; t++) { const p = eye.step(u.subarray(t * NF, (t + 1) * NF)); on[k * n + t] = p[0]; start[k * n + t] = p[1]; } }
      curves = { n, on, start, notes: NOTES, noteLo: NOTE_LO, dt: DT };
    }
    grid.forEach((g, gi) => { const cu = baseline ? baseCurves(ear, g.thr) : curves; add(sums[gi], matchNotes(c.notes, decodeNotes(cu, baseline ? { on: 0.5, start: 0.5 } : g), 0.05, NOTE_LO, NOTE_HI)); });
  }
  return { sums };
}

function toJson(net, P, extra = {}) {
  const weights = {}; for (const k of Object.keys(P)) weights[k] = { shape: [P[k].length], data: Array.from(P[k], (v) => Math.round(v * 1e5) / 1e5) };
  return { info: { A: net.A, W: net.W, F: net.F, O: net.O, delays: net.delays, ...extra }, weights };
}
const fromJson = (j) => ({ net: { ...j.info }, P: Object.fromEntries(Object.entries(j.weights).map(([k, v]) => [k, Float64Array.from(v.data)])) });

if (!isMainThread && !process.env.NOTEFLY_LIB) {
  parentPort.on('message', (m) => {
    const net = m.net, P = Object.fromEntries(Object.entries(m.P).map(([k, v]) => [k, Float64Array.from(v)]));
    if (m.type === 'grad') { const r = gradTask({ net, P, seeds: m.seeds, stage: m.stage, hard: m.hard }); parentPort.postMessage({ id: m.id, G: Object.fromEntries(Object.entries(r.G).map(([k, v]) => [k, v])), loss: r.loss, frames: r.frames }); }
    else parentPort.postMessage({ id: m.id, ...evalTask({ net, P, cond: m.cond, count: m.count, baseline: m.baseline }) });
  });
} else if (isMainThread && !process.env.NOTEFLY_LIB) {          // NOTEFLY_LIB=1: only use the functions (channelsOf), do not start training
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const here = fileURLToPath(import.meta.url), WORKERS = +arg('workers', 8);
  const workers = Array.from({ length: WORKERS }, () => new Worker(here, { workerData: { wide: WIDE } })), pending = new Map(), queue = []; let idle = [...workers], next = 1;
  const pump = () => { while (idle.length && queue.length) { const w = idle.pop(), job = queue.shift(); w.job = job; w.postMessage(job.msg); } };
  workers.forEach((w) => w.on('message', (m) => { const j = w.job; w.job = null; idle.push(w); pending.get(m.id)(m); pending.delete(m.id); pump(); }));
  workers.forEach((w) => w.on('error', (e) => { console.error('worker error', e); process.exit(1); }));
  const call = (msg) => new Promise((res) => { const id = next++; pending.set(id, res); queue.push({ msg: { ...msg, id } }); pump(); });
  const plain = (P) => Object.fromEntries(Object.entries(P).map(([k, v]) => [k, Array.from(v)]));
  const fmt = (x) => (100 * x).toFixed(1).padStart(5);

  async function evaluate(net, P, { n = 24, baseline = false, names = null } = {}) {
    const conds = conditions(), val = conds.find((c) => c.cfg.valid), valRes = await Promise.all(conds.map((cond) => call({ type: 'eval', net, P: baseline ? {} : plain(P), cond, count: cond === val ? Math.max(n, 30) : n, baseline })));
    const pool = (gi) => prf(valRes[conds.indexOf(val)].sums[gi]).f, best = valRes[0].sums.map((_, gi) => gi).reduce((a, b) => (pool(b) > pool(a) ? b : a));
    const rows = conds.map((c, i) => ({ name: c.name, ...valRes[i].sums[best] }));
    return { best, level: baseline ? { thr: BASE_GRID[best] } : GRID[best], rows };
  }
  function show(title, res, base) {
    console.log(`\n${title}   (level ${JSON.stringify(res.level)}; start found within 50 ms: precision / recall / F1, and F1 with the end right; octave and semitone mistakes)`);
    res.rows.forEach((r, i) => { const a = prf(r), e = prf(r, 'hitEnd'), b = base ? prf(base.rows[i]) : null; console.log(`  ${r.name.padEnd(32)} ${fmt(a.p)} ${fmt(a.r)} ${fmt(a.f)} | end ${fmt(e.f)} | oct ${String(r.octave).padStart(3)} semi ${String(r.semi).padStart(3)} | notes ${String(r.ref).padStart(4)}${b ? ` | plain detector F1 ${fmt(b.f)}` : ''}`); });
    const tot = res.rows.reduce((s, r) => add(s, r), {}); console.log(`  ${'all conditions'.padEnd(32)} F1 ${fmt(prf(tot).f)}   with end ${fmt(prf(tot, 'hitEnd').f)}`);
  }

  const evalFile = arg('eval', null);
  if (evalFile) {
    const { net, P } = fromJson(JSON.parse(fs.readFileSync(evalFile, 'utf8'))), n = +arg('n', 24);
    const base = await evaluate(net, P, { n, baseline: true }); show('plain detector', base);
    show(`fly ${path.basename(evalFile)}`, await evaluate(net, P, { n }), base);
    process.exit(0);
  }

  const out = arg('out', 'notes-out'), stages = arg('stages', STAGES.join(',')).split(','), steps = arg('steps', '300').split(',').map(Number), clips = +arg('clips', 1), lrs = arg('lr', '0.004').split(',').map(Number);
  const net = { A: +arg('A', 24), W: +arg('W', 24), F: NF, O: 2, delays: DELAYS };
  fs.mkdirSync(out, { recursive: true });
  const resume = arg('resume', null);
  let P = resume ? fromJson(JSON.parse(fs.readFileSync(resume, 'utf8'))).P : snn.init(net, rng(+arg('seed', 1)));
  const opt = {}; let seedAt = 1000 * (+arg('seedbase', 1)), t0 = Date.now(), logEvery = +arg('log', 25);
  const base = await evaluate(net, P, { n: +arg('n', 24), baseline: true });
  if (arg('baseline', '0') === '1') show('plain detector (no learning)', base);
  for (const [si, stage] of stages.entries()) {
    let sumLoss = 0, sumFrames = 0; const nSteps = steps[Math.min(si, steps.length - 1)], hard = si >= +arg('hardfrom', 99), lr0 = lrs[Math.min(si, lrs.length - 1)];
    for (let s = 0; s < nSteps; s++) {
      const lr = lr0 * (0.1 + 0.9 * 0.5 * (1 + Math.cos((Math.PI * s) / nSteps)));
      const jobs = Array.from({ length: WORKERS }, () => { const seeds = Array.from({ length: clips }, () => seedAt++); return call({ type: 'grad', net, P: plain(P), seeds, stage, hard }); });
      const rs = await Promise.all(jobs), G = snn.zeros(net); let loss = 0, frames = 0;
      for (const r of rs) {
        if (!Number.isFinite(r.loss) || !Object.values(r.G).every((a) => a.every(Number.isFinite))) { console.error('a bad gradient was left out'); continue; } for (const k of Object.keys(G)) for (let i = 0; i < G[k].length; i++) G[k][i] += r.G[k][i]; loss += r.loss; frames += r.frames; }
      snn.adam(P, G, opt, { lr, scale: 1 / Math.max(1, frames) * 30 });
      sumLoss += loss; sumFrames += frames;
      if ((s + 1) % logEvery === 0 && sumFrames) { console.log(`${stage} step ${s + 1}/${nSteps}  loss/frame ${(sumLoss / sumFrames).toFixed(4)}  ${((Date.now() - t0) / 60000).toFixed(1)} min`); sumLoss = sumFrames = 0; }
    }
    const res = await evaluate(net, P, { n: +arg('n', 24) });
    fs.writeFileSync(path.join(out, `notes-${si + 1}-${stage}${hard ? '-hard' : ''}.json`), JSON.stringify(toJson(net, P, { level: res.level, stage })));
    show(`after step ${si + 1} "${stage}"${hard ? ' (hard spikes)' : ''}`, res, base);
  }
  process.exit(0);
}
