// node tools/test-herofly.mjs - the note fly in Hero: the work shared out over workers, the notes put together, and the TUNE and LEAD lanes made from them (js/herofly.js, fly/notes.worker.js's steps, js/hero.js)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { share, pickNet, joinCurves, HeroFly, HERO_LO, HERO_HI } from '../js/herofly.js';
import { makeNoteNet, noteCurves, secondCurves, decodeNotes } from '../fly/notes.js';
import { gpuFly, odds } from '../fly/notegpu.js';
import { makeJudge, judgeNotes, candidates, describe, NAMES, NFEAT } from '../fly/notejudge.js';
import { packNet, readNet, toHalf, fromHalf } from '../fly/netfile.js';
import { listen, NOTE_LO } from '../fly/notewide.js';
import { extractNotes, LANES } from '../js/hero.js';
import { clip } from '../train/notegen.mjs';
import { matchNotes } from '../train/notescore.mjs';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const bin = (f) => { const b = fs.readFileSync(new URL(f, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));

await test('sharing: the notes E1 to E7 are cut into stretches that cover them all, once, whatever the number of workers', () => {
  for (const n of [1, 2, 3, 4]) {
    const parts = share(n), seen = new Set();
    assert.equal(parts.length, n);
    for (const [a, b] of parts) { assert.ok(b > a); for (let k = a; k < b; k++) { assert.ok(!seen.has(k)); seen.add(k); } }
    assert.equal(seen.size, HERO_HI - HERO_LO + 1); assert.ok(seen.has(HERO_LO - NOTE_LO) && seen.has(HERO_HI - NOTE_LO));
  }
});

await test('device: a phone or laptop with few cores or little memory gets the small fly and fewer workers, a strong one the big fly', () => {
  assert.deepEqual(pickNet({ hardwareConcurrency: 8, deviceMemory: 8 }), ['notes-big3.f16', 3]);
  assert.deepEqual(pickNet({ hardwareConcurrency: 8, deviceMemory: 2 }), ['notes-wide.json', 2]);
  assert.deepEqual(pickNet({ hardwareConcurrency: 2, deviceMemory: 8 }), ['notes-wide.json', 1]);
  assert.deepEqual(pickNet({}), ['notes-wide.json', 1]);
});

await test('the half-precision file: the number conversion is exact, the file is what tools/pack-fly.mjs makes of the JSON', () => {
  const vals = [0, -0, 1, -1, 0.5, 1 / 3, 0.1, 6e-8, 3e-8, 6.1e-5, 65504, 65519, 65520, 2049, -430.87499]; for (let i = 0; i < 20000; i++) vals.push((Math.random() - 0.5) * 10 ** (Math.random() * 12 - 8));
  if (typeof Float16Array !== 'undefined') for (const x of vals) { const h = new Float16Array(1); h[0] = x; assert.ok(Object.is(h[0], fromHalf(toHalf(x))), 'half of ' + x); }
  assert.ok(Number.isNaN(fromHalf(toHalf(NaN)))); assert.equal(fromHalf(toHalf(1e9)), Infinity); assert.equal(fromHalf(toHalf(-1e9)), -Infinity);
  for (const name of ['notes-big3']) {
  const src = json(`../fly/${name}.json`), packed = packNet(src), file = bin(`../fly/${name}.f16`);
  assert.equal(file.byteLength, packed.byteLength); assert.ok(Buffer.from(file).equals(Buffer.from(packed)), `fly/${name}.f16 is out of date: node tools/pack-fly.mjs fly/${name}.json fly/${name}.f16`);
  const back = readNet(file); assert.deepEqual(back.info, src.info); let worst = 0;
  for (const k of Object.keys(src.weights)) { const a = src.weights[k].data ?? src.weights[k]; assert.equal(back.weights[k].length, a.length); for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(back.weights[k][i] - a[i])); }
  assert.ok(worst < 1e-3, 'largest change ' + worst); assert.ok(file.byteLength < 1.6e6, 'the file is ' + file.byteLength + ' bytes');
  }
  assert.ok(bin('../fly/notes-second2.f16').byteLength < 1.6e6 && bin('../fly/notes-judge.f16').byteLength < 5e5);
  assert.throws(() => readNet(new ArrayBuffer(64)), /not a note fly file/);
});

await test('the big fly, its second look and the judge: they hear a played note and write no overtones, and shared out over workers they say the very same', () => {
  const j = json('../fly/notes-big3.json'), k = readNet(bin('../fly/notes-second2.f16')), judge = makeJudge(readNet(bin('../fly/notes-judge.f16'))), net = makeNoteNet(j), two = makeNoteNet(k);
  assert.deepEqual([j.info.A, j.info.W, j.info.F, k.info.A, k.info.W, k.info.F], [384, 384, 64, 384, 384, 64]); assert.ok(judge.cut > 0.2 && judge.cut < 0.9 && judge.sounding > 0.3);
  const pcm = new Float32Array(44100 * 2); for (let i = 22050; i < pcm.length; i++) for (const [h, g] of [[1, 0.3], [2, 0.2], [3, 0.1]]) pcm[i] += g * Math.sin((2 * Math.PI * 440 * h * i) / 44100);
  const ear = listen(pcm), a4 = 69 - NOTE_LO, from = a4 - 2, to = a4 + 21, said = noteCurves(net, ear, from, to), last = secondCurves(two, ear, said, from, to), got = judgeNotes(judge, last, ear);
  assert.ok(got.some((x) => x.midi === 69 && x.on > 0.4 && x.on < 0.6 && x.p > 0.8), JSON.stringify(got)); assert.ok(got.every((x) => x.midi === 69), 'only A4 is a note: ' + JSON.stringify(got));
  const cut = [[from, a4 + 4], [a4 + 4, a4 + 11], [a4 + 11, to]], joined = joinCurves(cut.map(([x, y]) => ({ ...noteCurves(net, ear, x, y), from: x, to: y })));
  assert.equal(joined.noteLo, said.noteLo); assert.deepEqual(joined.on, said.on); assert.deepEqual(joined.start, said.start);
  const again = judgeNotes(judge, joinCurves(cut.map(([x, y]) => ({ ...secondCurves(two, ear, joined, x, y), from: x, to: y }))), ear); assert.deepEqual(again, got);
});

await test('the judge: every small peak of "struck" is looked at, a note ends where it is struck again or falls silent, and what is said is within bounds', () => {
  const n = 200, c = { n, notes: 3, noteLo: 60, dt: 0.02, on: new Float32Array(3 * n), start: new Float32Array(3 * n) }, ear = { n, nb: 122, low: 16, L: new Float32Array(n * 122), S: new Float32Array(n * 122) };
  for (const [k, t, p] of [[1, 50, 0.9], [1, 80, 0.7], [1, 82, 0.8], [2, 30, 0.05], [2, 120, 0.3]]) c.start[k * n + t] = p; for (let t = 50; t < 100; t++) c.on[n + t] = 0.95;
  const cand = candidates(c, 3); assert.deepEqual(Array.from(cand), [1, 50, 1, 82, 2, 120], 'two strikes closer than 3 frames are one (the surer), a whisper is none');
  const x = describe(c, 3, 60, ear, new Float32Array(2 * n), cand); assert.equal(x.length, 3 * NFEAT); assert.equal(NAMES.length, NFEAT); assert.ok(x.every(Number.isFinite)); assert.ok(Math.abs(x[NAMES.indexOf('own start 0')] - 0.9) < 1e-6);
  const yes = { cut: 0.5, sounding: 0.76, sure: () => Float32Array.of(0.9, 0.9, 0.1) }, notes = judgeNotes(yes, c, { ...ear, whole: new Float32Array(2 * n) });
  assert.deepEqual(notes.map((q) => [q.midi, Math.round(q.on * 50), Math.round(q.off * 50)]), [[61, 50, 82], [61, 82, 100]]); assert.ok(notes.every((q) => q.p > 0.9 && q.p <= 1));
});

await test('no graphics card (as here): the page is told so and listens on the processor', async () => {
  assert.equal(await gpuFly(json('../fly/notes-big3.json')), null);
  assert.ok(Math.abs(odds(0.5, 0.8) - 0.8) < 1e-12 && Math.abs(odds(0.8, 0.5) - 0.8) < 1e-12 && odds(1, 0.5) < 1 && odds(0, 0.5) > 0);
});

await test('the pieces: curves worked out in stretches and decoded give the very notes that one pass gives (what the workers do)', () => {
  const j = json('../fly/notes-wide.json'), net = makeNoteNet(j), c = clip(9e6 + 1, { seconds: 4, rate: 44100, minMidi: 16, maxMidi: 135, lo: 48, hi: 76, shapes: ['sine', 'triangle'] }), ear = listen(c.pcm);
  const key = (x) => `${x.midi}:${x.on.toFixed(3)}:${x.off.toFixed(3)}`, whole = decodeNotes(noteCurves(net, ear, 40, 80), j.info.level), pieces = [];
  for (const [a, b] of [[40, 56], [56, 70], [70, 80]]) for (let k = a; k < b; k += 3) pieces.push(...decodeNotes(noteCurves(net, ear, k, Math.min(b, k + 3)), j.info.level));
  pieces.sort((x, y) => x.on - y.on || x.midi - y.midi);
  assert.deepEqual(pieces.map(key), whole.map(key)); assert.ok(whole.length > 3);
  assert.ok(whole.every((x) => x.p > 0 && x.p <= 1), 'every note says how surely it sounds');
});

await test('lanes: with the fly\'s notes, TUNE and LEAD are what it heard (low and high), on the beat grid, the kick/snare/hats lanes stay, and without the fly nothing changes', () => {
  const dur = 12, per = 50, C = dur * per, R = 100, data = new Uint8Array(C * R).fill(12), spec = { cols: C, rows: R, data }, grid = { at: () => ({ o: 0.1, P: 0.5 }) };
  for (let t = 1.1; t < 11; t += 0.5) for (let c = Math.floor((t + 0.04) * per); c < Math.floor((t + 0.12) * per); c++) for (let r = 0; r < 14; r++) data[c * R + r] = 230;
  const plain = extractNotes(spec, dur, grid), fly = [
    { midi: 40, on: 2.1, off: 2.6, p: 0.95 }, { midi: 43, on: 2.12, off: 2.6, p: 0.9 }, { midi: 40, on: 4.1, off: 5.4, p: 0.9 },   // low: a chord (the tune keeps the lowest), then a long note
    { midi: 72, on: 3.1, off: 3.5, p: 0.97 }, { midi: 76, on: 3.11, off: 3.5, p: 0.8 }, { midi: 79, on: 6.1, off: 6.14, p: 0.9 }, { midi: 74, on: 7.6, off: 8.0, p: 0.85 },  // high: a chord (the lead keeps the highest), a blip too short, a note
  ];
  const song = extractNotes(spec, dur, grid, fly);
  assert.notEqual(song, plain); assert.equal(extractNotes(spec, dur, grid, fly), song, 'the same notes come from the cache'); assert.deepEqual(extractNotes(spec, dur, grid).lanes, plain.lanes, 'without the fly the lanes are what they were'); assert.equal(plain.fly, null);
  assert.equal(song.lanes.length, LANES.length); assert.deepEqual(song.lanes[0].map((n) => n.t), plain.lanes[0].map((n) => n.t), 'the kicks are the same');
  const near = (lane, t) => song.lanes[lane].find((n) => Math.abs(n.t - t) < 0.08);
  assert.ok(near(3, 2.1) && !song.lanes[3].some((n) => Math.abs(n.t - 2.12) < 0.03 && n !== near(3, 2.1)), 'a chord in the tune is one note'); assert.ok(near(3, 4.1)?.len >= 1, 'a long note has a tail');
  assert.ok(near(4, 3.1) && near(4, 7.6), 'the lead has the high notes'); assert.equal(song.lanes[4].length, 2, 'a blip is no note, a chord one');
  assert.equal(song.lanes[3].length, 2); assert.ok(song.lanes[3].every((n) => n.lv >= 1 && n.lv <= 3));
  assert.ok(song.env[3].some((v) => v > 0) && song.env[4].some((v) => v > 0), 'the frets light with the fly\'s notes');
});

await test('the split: a part that is played high all through (above the middle of the whole song) still has notes in both lanes, and a low one too', () => {
  const dur = 80, spec = { cols: dur * 50, rows: 100, data: new Uint8Array(dur * 5000).fill(12) }, fly = [];
  for (let i = 0; i < 80; i++) { const t = i + 0.3, high = i < 40; fly.push({ midi: (high ? 70 : 40) + (i % 2 ? 9 : 0), on: t, off: t + 0.25, p: 0.95 }); }       // 40 s around B4, then 40 s around E2, the high and the low note of each in turn
  const { lanes } = extractNotes(spec, dur, null, fly), count = (l, a, b) => lanes[l].filter((n) => n.t >= a && n.t < b).length;
  for (const [a, b] of [[0, 30], [50, 80]]) for (const l of [3, 4]) assert.ok(count(l, a, b) >= 10, `lane ${l} from ${a} to ${b} s has ${count(l, a, b)} notes`);
});

await test('only what was heard before (a phone in Drive): notes from the cache are used, a new song is not fetched, and can be listened to afterwards', async () => {
  const old = { caches: globalThis.caches, location: globalThis.location, Worker: globalThis.Worker, fetch: globalThis.fetch }; let fetched = 0;
  Object.assign(globalThis, { location: { origin: 'http://x' }, Worker: class {}, fetch: async () => { fetched++; throw new Error('no net'); }, caches: { open: async () => ({ match: async (r) => (r.url.includes('/heard/') ? new Response('[{"midi":60,"on":1,"off":2,"p":1}]') : undefined), put: async () => {} }) } });
  const fly = new HeroFly({ base: 'http://x/fly/' }), soon = () => new Promise((r) => setTimeout(r, 20)), heard = { id: 'heard', url: 'http://x/a' }, fresh = { id: 'fresh', url: 'http://x/b' };
  fly.want(heard, true); await soon(); assert.equal(fly.notes(heard)?.length, 1); fly.want(fresh, true); await soon(); assert.equal(fetched, 0); assert.equal(fly.state(fresh).status, 'idle');
  fly.want(fresh); await soon(); assert.equal(fetched, 1, 'now it listens'); Object.assign(globalThis, old);
});

await test('end to end: the shipped small fly hears a made-up melody the way the lanes need it, in the time a page can afford', () => {
  const j = json('../fly/notes-wide.json'), net = makeNoteNet(j), c = clip(9e6 + 7, { seconds: 8, rate: 44100, minMidi: 16, maxMidi: 135, lo: 52, hi: 88, shapes: ['sine', 'triangle', 'saw', 'flute'] }), t0 = performance.now();
  const ear = listen(c.pcm), notes = []; for (const [a, b] of share(1)) for (let k = a; k < b; k += 3) notes.push(...decodeNotes(noteCurves(net, ear, k, Math.min(b, k + 3)), j.info.level));
  const secs = (performance.now() - t0) / 1000, m = matchNotes(c.notes, notes, 0.05, NOTE_LO, 135), f = (2 * m.hit) / (m.ref + m.est);
  assert.ok(f > 0.6, `F1 ${f.toFixed(2)}`); assert.ok(secs < 8 * 3, `${secs.toFixed(1)} s for 8 s of sound`);
  const dur = 8, per = 50, spec = { cols: dur * per, rows: 100, data: new Uint8Array(dur * per * 100).fill(12) }, song = extractNotes(spec, dur, null, notes);
  assert.ok(song.lanes[3].length + song.lanes[4].length >= 5, 'the lanes have notes: ' + (song.lanes[3].length + song.lanes[4].length));
});

console.log(`\n${ran} checks passed`);
