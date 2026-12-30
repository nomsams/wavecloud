import { makeTrainer } from './gpu.js'; import { FEATURES, SECOND } from './features.mjs';
const post = (path, body) => fetch('/runs/' + path, { method: 'POST', body });
async function ship(T, at, url, size) {                                                                    // a pool file straight on to the card, piece by piece
  const rd = (await fetch(url)).body.getReader(); let hold = new Uint8Array(size), k = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; let p = 0; while (p < value.length) { const c = Math.min(size - k, value.length - p); hold.set(value.subarray(p, p + c), k); k += c; p += c; if (k === size) { T.writeEars(at++, hold); k = 0; if (at % 200 === 0) await T.dev.queue.onSubmittedWorkDone(); } } } return at;
}
const rng = (seed) => { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const NEAR = [-1, 1, -2, 2, -12, 12, -7, 7, -5, 5, -3, 3, -4, 4, -19, 19, -24, 24, 28, 31, 36, 34];
function sample(meta, base, B, n, r, live = null) {
  const pick = new Uint32Array(B * 2), lab = new Uint32Array(B * n), real = [];
  for (let b = 0; b < B; b++) {
    let c, i; do { i = Math.floor(r() * meta.clips.length); c = meta.clips[i]; } while (!c.notes.length); let k; const x = r(), own = c.notes[Math.floor(r() * c.notes.length)][0]; if (c.kind === 1 || x < 0.42) k = own; else if (x < 0.8) k = own + NEAR[Math.floor(r() * NEAR.length)]; else k = 16 + Math.floor(r() * 120); if (live && c.kind !== 1 && live[i].length && r() < 0.6) k = live[i][Math.floor(r() * live[i].length)]; k = Math.max(16, Math.min(135, k)); pick[2 * b] = base + i; pick[2 * b + 1] = k - 16;
    const on = new Uint8Array(n), st = new Uint8Array(n), w0 = new Uint8Array(n).fill(c.kind === 1 ? 0 : 8), w1 = new Uint8Array(n).fill(c.kind === 1 ? 0 : 8);
    for (const [m, a_, b_] of c.notes) { if (m !== k) continue; const a = Math.round(a_ * 50), e = Math.min(n, Math.round(b_ * 50)); for (let t = a; t < e; t++) { on[t] = 1; w0[t] = 24; if (t > a + 3) w1[t] = 8; } if (a < n) st[a] = 1; }
    for (let t = 0; t < n; t++) if (st[t]) { w1[t] = 64; if (t && !st[t - 1]) w1[t - 1] = 0; if (t + 1 < n && !st[t + 1]) w1[t + 1] = 0; }
    for (let t = 0; t < n; t++) lab[t * B + b] = (on[t] | (st[t] << 8) | (w0[t] << 16) | (w1[t] << 24)) >>> 0;
  }
  return { pick, lab };
}
let cur = null;
async function open({ B = 256, train = true, init, resume, valSet = 'val', testSet = 'test', trainSets = ['train'] }, say) {
  const j = await (await fetch(init)).json(), get = async (s) => (await fetch(`/pool/${s}.json`)).json(), val = await get(valSet), test = await get(testSet), tr = { clips: [], n: val.n, row: val.row, sets: train ? trainSets : [] }; for (const x of tr.sets) { const p = await get(x); if (p.n !== val.n || p.row !== val.row) throw new Error('pool ' + x); tr.clips.push(...p.clips); }
  const T = await makeTrainer(j.info, { B, n: val.n }); T.setWeights(j.weights); T.setEars(val.clips.length + test.clips.length + tr.clips.length, val.row, FEATURES); const size = val.n * val.row * 4;
  let at = 0; for (const x of [valSet, testSet, ...tr.sets]) at = await ship(T, at, `/pool/${x}.bin`, size); say(`${at} clips on the card`); if (resume) T.setState(await (await fetch(resume)).json());
  return { sets: [valSet, testSet, ...tr.sets], T, j, val, test, tr, B, n: val.n, vb: 0, sb: val.clips.length, tb: val.clips.length + test.clips.length };
}
const save = async (C, name, extra = {}) => post(name, JSON.stringify({ info: { ...C.j.info, ...extra }, weights: Object.fromEntries(Object.entries(await C.T.getWeights()).map(([k, v]) => [k, Array.from(v)])) }));
async function valLoss(C) { let s = 0; for (let i = 0; i < 6; i++) { C.T.setBatch(sample(C.val, C.vb, C.B, C.n, rng(500 + i), C.live?.val)); s += await C.T.train({ fromEars: true, backward: false }); } return s / 6 / C.T.N; }
/** the curves of whole clips, all 120 notes, as 16-bit numbers (on, start) */
async function curves(C, set, name) {
  const [meta, base] = set === 'test' ? [C.test, C.sb] : [C.val, C.vb], { B, n } = C, K = 120, jobs = []; meta.clips.forEach((_, i) => { for (let k = 0; k < K; k++) jobs.push([i, k]); }); const out = new Uint16Array(jobs.length * n * 2);
  for (let q = 0; q < jobs.length; q += B) { const pick = new Uint32Array(B * 2); for (let b = 0; b < B; b++) { const [i, k] = jobs[Math.min(jobs.length - 1, q + b)]; pick[2 * b] = base + i; pick[2 * b + 1] = k; } C.T.setBatch({ pick, lab: new Uint32Array(1) }); const z = await C.T.packed(); for (let b = 0; b < B && q + b < jobs.length; b++) for (let t = 0; t < n; t++) { const w = z[t * B + b], o = (q + b) * n * 2 + t; out[o] = w & 65535; out[o + n] = w >>> 16; } }
  await post(`${name}-${set}.u16`, out);
}
export async function run(m, say) {
  if (m.do === 'open') { cur = await open(m, say); return { ok: 1, errors: cur.T.errors, val: await valLoss(cur) }; }
  if (m.do === 'second') { cur = await second(cur, m, say); return { ok: 1, errors: cur.T.errors, val: await valLoss(cur) }; }
  if (m.do === 'curves') { const t = performance.now(); for (const s of m.sets) await curves(cur, s, m.name); return { s: (performance.now() - t) / 1000, errors: cur.T.errors }; }
  const { T, tr, B, n, tb } = cur, { name, steps, lr = 0.0015, warm = 100, from = 0, floor = 0.05 } = m, r = rng(31 + from + (m.seed || 0)), t0 = performance.now(); let s = 0, q = 0;
  (async () => { for (let i = from; i < steps; i++) {
    const rate = lr * Math.min(1, (i - from + 1) / warm) * (floor + (1 - floor) * 0.5 * (1 + Math.cos((Math.PI * i) / steps))), want = i % 10 === 9; T.setBatch(sample(tr, tb, B, n, r, cur.live?.tr)); const l = await T.train({ lr: rate, scale: (30 / T.N).toExponential(6), fromEars: true, wantLoss: want }); if (want) { s += l / T.N; q++; }
    if (i % 100 === 99) { const line = `step ${i + 1}/${steps} loss ${(s / q).toFixed(4)} ${((performance.now() - t0) / 60000).toFixed(1)} min` + (i % 500 === 499 ? ` val ${(await valLoss(cur)).toFixed(4)}` : '') + (T.errors.length ? ' ERR ' + T.errors[0] : ''); s = q = 0; say(line); await post(name + '.log?append', line + '\n'); }
    if (i % 500 === 499 || i === steps - 1) { await save(cur, name + '.json', { step: i + 1 }); if (i % 1000 === 999 || i === steps - 1) await post(name + '-state.json', JSON.stringify(Object.fromEntries(Object.entries(await T.getState()).map(([k, v]) => [k, k === 'step' ? v : Object.fromEntries(Object.entries(v).map(([a, b]) => [a, Array.from(b)]))])))); }
  } await post(name + '.log?append', 'done\n'); say('done'); })().catch(async (e) => { say('failed ' + e); await post(name + '.log?append', 'failed ' + (e?.stack || e) + '\n'); });
  return { started: name };
}

/** the first flies listen to every clip on the card; then a second, smaller fly is set up that reads what they said */
async function second(C, { A = 128, W = 128, B = 512, init }, say) {
  const { T, n } = C, total = C.tb + C.tr.clips.length, said = Array.from({ length: total }, () => new Uint32Array(n * 120)), t0 = performance.now();
  for (let q = 0; q < total * 120; q += C.B) { const pick = new Uint32Array(C.B * 2); for (let b = 0; b < C.B; b++) { const j = Math.min(total * 120 - 1, q + b); pick[2 * b] = Math.floor(j / 120); pick[2 * b + 1] = j % 120; } T.setBatch({ pick, lab: new Uint32Array(1) }); const z = await T.packed(); for (let b = 0; b < C.B && q + b < total * 120; b++) { const j = q + b, o = said[Math.floor(j / 120)], k = j % 120; for (let t = 0; t < n; t++) o[t * 120 + k] = z[t * C.B + b]; } if (q % (C.B * 400) === 0) say(`listened to ${Math.floor(q / 120)} of ${total} clips, ${((performance.now() - t0) / 1000).toFixed(0)} s`); }
  const active = said.map((o) => { const l = []; for (let k = 0; k < 120; k++) { let m = 0; for (let t = 0; t < n; t++) m = Math.max(m, o[t * 120 + k] >>> 16); if (m > 65535 * 0.3) l.push(k + 16); } return l; });
  T.dev.destroy(); const r = rng(9), g = () => { let s = 0; for (let i = 0; i < 6; i++) s += r(); return s - 3; }, F = 64, arr = (k, f) => Float32Array.from({ length: k }, f), info = { A, W, F, O: 2, delays: [0, 1, 2, 4], second: true };
  const w = init ? (await (await fetch(init)).json()).weights : { WA: arr(A * F, () => g() * 0.35), bA: arr(A, () => g() * 0.3), aA: arr(A, () => -0.5 + g() * 0.5), WU: arr(4 * W * A, () => g() * 0.5 * Math.sqrt(24 / A)), bW: arr(W, () => -0.2 + g() * 0.2), aW: arr(W, () => -0.5 + g() * 0.5), loop: arr(W * W, () => g() * 0.08), oW: arr(2 * W, () => 0), oA: arr(2 * A, () => 0), bo: arr(2, () => 0) };
  const T2 = await makeTrainer(info, { B, n, second: true }); T2.setWeights(w); T2.setEars(total, C.val.row, SECOND); T2.setHeard(total); const size = n * C.val.row * 4; let at = 0; for (const x of C.sets) at = await ship(T2, at, `/pool/${x}.bin`, size);
  for (let i = 0; i < total; i++) { T2.writeHeard(i, said[i]); said[i] = null; if (i % 200 === 199) await T2.dev.queue.onSubmittedWorkDone(); } say('the second fly is ready');
  return { ...C, T: T2, j: { info }, B, live: { val: active.slice(0, C.sb), tr: active.slice(C.tb) } };
}
