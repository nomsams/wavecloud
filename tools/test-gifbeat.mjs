// node tools/test-gifbeat.mjs   - checks of the beat retimer (js/giftime.js) and the GIF decoder (js/gifdecode.js)
import assert from 'node:assert/strict';
import { FEELS, cumulative, pickLoopBeats, suggestMarks, frameAt, phaseAt, centiseconds, motionOf, impactOf } from '../js/giftime.js';
import { decodeGif } from '../js/gifdecode.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };

await test('loop length: the power of two closest to the GIF in beats', () => {
  assert.equal(pickLoopBeats(4000, 0.5), 8);      // 4 s at 120 BPM = 8 beats
  assert.equal(pickLoopBeats(4000, 0.25), 16);    // twice the tempo
  assert.equal(pickLoopBeats(1000, 0.5), 2);
  assert.equal(pickLoopBeats(300, 0.5), 0.5);     // a quick flick hits twice per beat
  assert.equal(pickLoopBeats(60000, 0.5), 16);    // never longer than 16
  assert.equal(pickLoopBeats(NaN, 0.5), 4);
});

await test('feels start at 0, end at 1, never go backwards', () => {
  for (const f of Object.values(FEELS)) {
    assert.ok(Math.abs(f(0)) < 1e-9 && Math.abs(f(1) - 1) < 1e-9);
    let p = -1; for (let i = 0; i <= 100; i++) { const v = f(i / 100); assert.ok(v >= p - 1e-9); p = v; }
  }
  assert.ok(Math.abs(FEELS.snap(FEELS.smooth(0.3)) - 0.3) < 1e-9);   // snap is the inverse of smooth
});

await test('marks: right count, sorted, distinct, on an even grid without motion', () => {
  assert.deepEqual(suggestMarks(16, 4), [0, 4, 8, 12]);
  const m = suggestMarks(30, 8, Float32Array.from({ length: 30 }, (_, i) => (i % 5 === 2 ? 9 : 1)));
  assert.equal(m.length, 8); assert.deepEqual(m, [...m].sort((a, b) => a - b)); assert.equal(new Set(m).size, 8);
  assert.deepEqual(suggestMarks(3, 8), [0, 1, 2]);                  // more beats than frames
});

await test('marks are turned to where the movement is', () => {
  const motion = new Float32Array(20).fill(1); motion[3] = motion[8] = motion[13] = motion[18] = 50;
  assert.deepEqual(suggestMarks(20, 4, motion), [3, 8, 13, 18]);
});

await test('motion of a frame is its difference to the one before (the first to the last)', () => {
  const m = motionOf([Uint8Array.of(0, 0), Uint8Array.of(10, 10), Uint8Array.of(10, 10)]);
  assert.deepEqual([...m], [10, 10, 0]);
});

await test('impact: the hit is where the motion stops short, not where it is fastest', () => {
  const m = Float32Array.from([1, 3, 9, 9, 2, 1]);           // fast into frames 2 and 3, then it stops: the pose arrives at frame 3
  const imp = impactOf(m);
  assert.equal([...imp].indexOf(Math.max(...imp)), 3);
  assert.ok(imp[3] > imp[2]);
  assert.ok([...imp].every((v) => v >= 0 && v <= 1.0001));
  assert.equal(impactOf(new Float32Array(4)).length, 4);      // a GIF that never moves does not break it
});

await test('frameAt: every beat lands on its mark and the frames run in order between', () => {
  const cum = cumulative(new Array(16).fill(50)), marks = [0, 4, 8, 12];
  for (let k = 0; k < 4; k++) assert.equal(frameAt(marks, cum, k), marks[k]);
  assert.deepEqual([0, 0.25, 0.5, 0.75].map((u) => frameAt(marks, cum, u)), [0, 1, 2, 3]);
  assert.equal(frameAt(marks, cum, 4), 0);                           // the loop wraps
  assert.equal(frameAt(marks, cum, -0.25), 15);                      // and runs backwards for a seek
});

await test('frameAt: a long-held frame stays held', () => {
  const delays = [50, 50, 500, 50, 50], cum = cumulative(delays);    // frame 2 is the long one
  const seen = new Set(); let held = 0;
  for (let i = 0; i < 1000; i++) { const f = frameAt([0], cum, i / 1000); seen.add(f); if (f === 2) held++; }
  assert.equal(seen.size, 5);
  assert.ok(held > 700 && held < 730, `held ${held}`);               // 500 of 700 ms
});

await test('frameAt: uneven marks, snap and smooth still hit the marks and wrap', () => {
  const cum = cumulative(new Array(10).fill(100)), marks = [1, 2, 7];
  for (const feel of Object.values(FEELS)) {
    marks.forEach((f, k) => assert.equal(frameAt(marks, cum, k, feel), f));
    for (let i = 0; i < 300; i++) { const f = frameAt(marks, cum, (i / 300) * 3, feel); assert.ok(f >= 0 && f < 10); }
  }
});

await test('phase follows the beat grid exactly', () => {
  assert.equal(phaseAt(8, 8, 8), 8);              // 8 beats, 8 marks: one mark per beat
  assert.equal(phaseAt(3, 4, 4), 3);
  assert.equal(phaseAt(1, 0.5, 1), 2);            // a half-beat loop runs twice in a beat
  assert.equal(phaseAt(2.5, 4, 4, 0.5), 2);       // the hit shift moves it
});

await test('centiseconds add up exactly (Septem151 / gifsync reference: 128 BPM, 10 frames, 1 beat)', () => {
  const cs = centiseconds(10, 60000 / 128);
  assert.equal(cs.reduce((a, v) => a + v, 0), 47);
  assert.deepEqual(cs, [5, 5, 5, 4, 5, 5, 4, 5, 5, 4]);
  assert.ok(Math.max(...cs) - Math.min(...cs) <= 1);
});

// ---- decoder: a hand-made GIF with a transparent pixel on top of an opaque frame ----
await test('decoder: a tiny hand-made GIF', async () => {
  const bytes = Uint8Array.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 2, 0, 2, 0, 0x80, 0, 0,              // GIF89a, 2x2, global table of 2
    255, 0, 0, 0, 0, 255,                                                    // red, blue
    0x21, 0xf9, 4, 0x04, 5, 0, 0, 0,                                         // frame 1: 50 ms, keep
    0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 3, 0x04, 0x80, 0x02, 0,             // all index 0 (red): codes clear,0,0,0,0,end (min size 2)
    0x21, 0xf9, 4, 0x05, 0, 0, 1, 0,                                         // frame 2: 0 ms (shown 100), transparent index 1
    0x2c, 1, 0, 1, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0,                   // one pixel at (1,1): index 1 = transparent
    0x3b]);
  const seen = [];
  const info = await decodeGif(bytes, (rgba, i, ms) => seen.push([i, ms, [...rgba.slice(0, 4)], [...rgba.slice(12, 16)]]));
  assert.equal(info.count, 2); assert.equal(info.width, 2);
  assert.deepEqual(info.delays, [50, 100]);
  assert.deepEqual(seen[0][2], [255, 0, 0, 255]);
  assert.deepEqual(seen[1][3], [255, 0, 0, 255]);                           // the transparent pixel left the red underneath
});
console.log(`${ran} checks passed`);
