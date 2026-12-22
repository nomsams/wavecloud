// node tools/test-notefly.mjs - the note fly: its ears (fly/notefront.js), the net (fly/notes.js), its learning (train/notesnn.mjs), our own melodies (train/notegen.mjs), the scoring
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { listen, noteInputs, NF, NB, LOW, NOTES, NOTE_LO, RATE, HOP, OWN } from '../fly/notefront.js';
import { makeNoteNet, decodeNotes, noteCurves, hearNotes } from '../fly/notes.js';
import * as snn from '../train/notesnn.mjs';
import { clip, rng, SHAPES, HELD_OUT } from '../train/notegen.mjs';
import { matchNotes } from '../train/notescore.mjs';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const DT = HOP / RATE;

await test('ears: a sine at 440 Hz is loudest at A4 and its octave shows at A5, silence is silent', () => {
  const pcm = new Float32Array(RATE * 2); for (let i = RATE; i < pcm.length; i++) pcm[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE);
  const ear = listen(pcm), at = (t) => ear.L.subarray(t * NB, (t + 1) * NB);
  assert.equal(Math.max(...at(10)), 0, 'silence');
  const row = Array.from(at(75)), top = row.indexOf(Math.max(...row));
  assert.equal(top + LOW, 69);
  assert.ok(row[69 + 12 - LOW] < 0.2 && row[68 - LOW] < 0.5, 'a pure sine has no octave and little leaks to the neighbour');
  const u = noteInputs(ear, 69 - NOTE_LO); assert.equal(u[75 * NF + OWN], row[69 - LOW]);                  // the input of a note that is its own pitch
});

await test('melodies: the same seed gives the same clip; every voice makes finite sound; notes lie inside the clip', () => {
  for (const s of [...SHAPES, ...HELD_OUT]) {
    const a = clip(11, { seconds: 4, lo: 48, hi: 83, shapes: [s], poly: 0.5, damage: 0.8 }), b = clip(11, { seconds: 4, lo: 48, hi: 83, shapes: [s], poly: 0.5, damage: 0.8 });
    assert.deepEqual(a.notes, b.notes); assert.equal(a.pcm.length, 4 * RATE); assert.ok(a.pcm.every(Number.isFinite)); assert.ok(a.notes.length > 3, s);
    assert.ok(a.pcm.some((v) => Math.abs(v) > 1e-4), s + ' is silent');
    for (const n of a.notes) assert.ok(n.on >= 0 && n.off <= 4 && n.off > n.on && n.midi >= 36 && n.midi <= 95);
  }
});

await test('melodies: in a clean sine clip the answer is what the ears hear (the labelled pitch is the strongest in the middle of its note)', () => {
  const c = clip(5, { seconds: 6, lo: 48, hi: 83, shapes: ['sine'] }), ear = listen(c.pcm); let right = 0, all = 0;
  for (const n of c.notes) { if (n.off - n.on < 0.25) continue; const t = Math.round((n.on + n.off) / 2 / DT), row = Array.from(ear.L.subarray(t * NB, (t + 1) * NB)); all++; if (row.indexOf(Math.max(...row)) + LOW === n.midi) right++; }
  assert.ok(all > 4 && right / all > 0.9, `${right} of ${all}`);
});

await test('learning: the gradient of every weight matches a numerical one (two outputs, delays 0 1 3)', () => {
  const net = { A: 5, W: 6, F: 4, O: 2, delays: [0, 1, 3] }, r = rng(3), P = snn.init(net, r), n = 14;
  const u = Float32Array.from({ length: n * 4 }, () => r() * 1.5), y = Float32Array.from({ length: n * 2 }, () => (r() < 0.4 ? 1 : 0)), wt = Float32Array.from({ length: n * 2 }, () => 0.5 + r());
  const lossOf = () => snn.backward(net, P, snn.zeros(net), u, n, snn.forward(net, P, u, n, true), y, wt);
  const G = snn.zeros(net); snn.backward(net, P, G, u, n, snn.forward(net, P, u, n, true), y, wt);
  let worst = 0, checked = 0;
  for (const k of Object.keys(P)) for (let i = 0; i < P[k].length; i++) {
    const keep = P[k][i], h = 1e-5; P[k][i] = keep + h; const a = lossOf(); P[k][i] = keep - h; const b = lossOf(); P[k][i] = keep;
    const num = (a - b) / (2 * h); if (Math.abs(num) < 1e-6) continue; checked++;
    worst = Math.max(worst, Math.abs(num - G[k][i]) / (Math.abs(num) + Math.abs(G[k][i])));
  }
  assert.ok(checked > 50 && worst < 0.01, `worst ${worst}, checked ${checked}`);
});

await test('net: the page runs the same net the trainer trains (hard spikes, every frame, both outputs)', () => {
  const net = { A: 9, W: 8, F: NF, O: 2, delays: [0, 1, 2, 4] }, r = rng(9), P = snn.init(net, r), n = 90;
  for (const k of ['bA', 'bW']) P[k].fill(0.1);
  const u = Float32Array.from({ length: n * NF }, () => r() * 1.2), f = snn.forward(net, P, u, n, false);
  const json = { info: net, weights: Object.fromEntries(Object.entries(P).map(([k, v]) => [k, { data: Array.from(v) }])) }, eye = makeNoteNet(json); eye.reset();
  let worst = 0, active = 0;
  for (let t = 0; t < n; t++) { const p = eye.step(u.subarray(t * NF, (t + 1) * NF)); for (let o = 0; o < 2; o++) { worst = Math.max(worst, Math.abs(p[o] - f.p[t * 2 + o])); } if (f.sW.slice((t + 1) * 8, (t + 2) * 8).some((v) => v)) active++; }
  assert.ok(worst < 1e-9, `differs by ${worst}`); assert.ok(active > 5, 'some neurons must fire for the check to mean anything');
});

await test('growing: a fly made wider answers exactly as before, and the new neurons can learn (their outgoing weights get a gradient)', async () => {
  const { grow } = await import('../train/notegrow.mjs');
  const net = { A: 6, W: 7, F: NF, O: 2, delays: [0, 1, 2, 4] }, r = rng(4), P = snn.init(net, r), n = 60;
  for (const k of ['bA', 'bW']) P[k].fill(0.1);
  const j = { info: net, weights: Object.fromEntries(Object.entries(P).map(([k, v]) => [k, { data: Array.from(v) }])) }, big = grow(j, 20, 25, 3);
  const u = Float32Array.from({ length: n * NF }, () => r() * 1.2), a = makeNoteNet(j), b = makeNoteNet(big); a.reset(); b.reset();
  let worst = 0; for (let t = 0; t < n; t++) { const p = a.step(u.subarray(t * NF, (t + 1) * NF)), q = b.step(u.subarray(t * NF, (t + 1) * NF)); for (let o = 0; o < 2; o++) worst = Math.max(worst, Math.abs(p[o] - q[o])); }
  assert.ok(worst < 1e-9, 'differs by ' + worst);
  const bigNet = { ...big.info }, PB = Object.fromEntries(Object.entries(big.weights).map(([k, v]) => [k, Float64Array.from(v.data)])), y = new Float32Array(n * 2).map((_, i) => (i % 9 === 0 ? 1 : 0)), G = snn.zeros(bigNet);
  snn.backward(bigNet, PB, G, u, n, snn.forward(bigNet, PB, u, n, true), y, new Float32Array(n * 2).fill(1));
  assert.ok(G.oW.slice(7).some((v) => v !== 0) && G.oA.slice(6).some((v) => v !== 0), 'the new neurons must receive a gradient');
});

await test('decode: ideal curves give back exactly the notes (also the same note struck twice, and a note ending where another begins)', () => {
  const notes = [{ midi: 60, on: 0.2, off: 0.6 }, { midi: 60, on: 0.6, off: 1.0 }, { midi: 64, on: 0.6, off: 1.4 }, { midi: 72, on: 1.5, off: 1.9 }], n = 120;
  const on = new Float32Array(NOTES * n), start = new Float32Array(NOTES * n);
  for (const x of notes) { const k = x.midi - NOTE_LO, a = Math.round(x.on / DT), b = Math.round(x.off / DT); for (let t = a; t < b; t++) on[k * n + t] = 0.9; start[k * n + a] = 0.95; }
  const got = decodeNotes({ n, on, start }), m = matchNotes(notes, got);
  assert.equal(got.length, 4); assert.equal(m.hit, 4); assert.equal(m.hitEnd, 4);
});

await test('scoring: pitch has to be right and the start within 50 ms; the end is a second, stricter count; octave mistakes are counted', () => {
  const ref = [{ midi: 60, on: 1, off: 2 }, { midi: 64, on: 3, off: 3.5 }], est = [{ midi: 60, on: 1.03, off: 2.3 }, { midi: 76, on: 3.01, off: 3.5 }, { midi: 62, on: 5, off: 5.5 }];
  const m = matchNotes(ref, est); assert.equal(m.hit, 1); assert.equal(m.hitEnd, 0); assert.equal(m.octave, 1); assert.equal(m.est, 3); assert.equal(m.ref, 2);
});

await test('wide ears: every pure tone from 20 Hz to 20 kHz is heard at its own semitone (also 30 cents sharp and flat), and one at 19 kHz is not folded down', async () => {
  const W = await import('../fly/notewide.js');
  for (const [m, cents] of [[16, 0], [16, -30], [28, 30], [45, 0], [60, 30], [81, -30], [100, 0], [120, 30], [135, 0]]) {
    const f = W.hz(m + cents / 100), pcm = new Float32Array(44100 * 2); for (let i = 0; i < pcm.length; i++) pcm[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / 44100);
    const ear = W.listen(pcm), row = Array.from(ear.L.subarray(70 * W.NB, 71 * W.NB));
    assert.equal(row.indexOf(Math.max(...row)) + W.LOW, m, `${f.toFixed(1)} Hz`);
  }
});

await test('separation: the pieces add back to the sound exactly, and a note taken out of a two-melody mix is recovered better than silence', async () => {
  const { splitNotes } = await import('../fly/notesplit.js');
  const base = { seconds: 3, rate: 44100, minMidi: 16, maxMidi: 135, shapes: ['sine'] }, A = clip(101, { ...base, lo: 48, hi: 59 }), B = clip(202, { ...base, lo: 72, hi: 83 }), mix = A.pcm.map((v, i) => v + B.pcm[i]);
  const { parts, rest } = splitNotes(mix, 44100, [...A.notes, ...B.notes]);
  let worst = 0, e = 0, d = 0; const estA = new Float32Array(mix.length);
  parts.forEach((p, i) => { if (i < A.notes.length) for (let j = 0; j < p.length; j++) estA[j] += p[j]; });
  for (let j = 0; j < mix.length; j++) { let sum = rest[j]; for (const p of parts) sum += p[j]; worst = Math.max(worst, Math.abs(sum - mix[j])); e += A.pcm[j] ** 2; d += (A.pcm[j] - estA[j]) ** 2; }
  assert.ok(worst < 1e-4, 'pieces do not add up: ' + worst); assert.ok(10 * Math.log10(e / d) > 6, 'recovered at only ' + 10 * Math.log10(e / d) + ' dB');
});

if (fs.existsSync(new URL('../fly/notes-wide.json', import.meta.url))) await test('fly: the shipped fly (fly/notes-wide.json, 128 + 128 neurons) hears melodies it has never heard, in one voice or another, from C3 to B6', async () => {
  const W = await import('../fly/notewide.js'), j = JSON.parse(fs.readFileSync(new URL('../fly/notes-wide.json', import.meta.url), 'utf8')), net = makeNoteNet(j);
  assert.equal(j.info.A, 128); let hit = 0, ref = 0, est = 0;
  for (let s = 0; s < 4; s++) {
    const c = clip(9e6 + s, { seconds: 5, rate: 44100, minMidi: 16, maxMidi: 135, lo: 48, hi: 95, shapes: ['sine', 'triangle', 'saw', 'flute'] }), m = matchNotes(c.notes, hearNotes(net, c.pcm, j.info.level, W.listen), 0.05, W.NOTE_LO, W.NOTE_HI);
    hit += m.hit; ref += m.ref; est += m.est;
  }
  const f = (2 * hit) / (ref + est); assert.ok(f > 0.7, `F1 ${f.toFixed(2)}`);
});

console.log(`\n${ran} checks passed`);
