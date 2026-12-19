// node tools/test-clipstyle.mjs  - checks of js/clipstyle.js (look, pace, black frames, scratching, edges of clips)
import assert from 'node:assert/strict';
import * as S from '../js/clipstyle.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const N = S.SIDE * S.SIDE;
const flat = (r, g, b) => { const p = new Uint8ClampedArray(N * 4); for (let i = 0; i < N; i++) { p[i * 4] = r; p[i * 4 + 1] = g; p[i * 4 + 2] = b; p[i * 4 + 3] = 255; } return p; };
/** a picture with a bright bar at column x, on dark */
const bar = (x) => { const p = flat(20, 20, 20); for (let y = 0; y < S.SIDE; y++) for (let k = 0; k < 3; k++) { const o = (y * S.SIDE + Math.min(S.SIDE - 1, x + k)) * 4; p[o] = p[o + 1] = p[o + 2] = 240; } return p; };

await test('edge signatures: the same picture joins perfectly, black and white do not', () => {
  const a = S.signature(flat(120, 80, 40)), b = S.signature(flat(120, 80, 40)), black = S.signature(flat(0, 0, 0)), white = S.signature(flat(255, 255, 255));
  assert.equal(a.length, 112); assert.equal(S.edgeDistance(a, b), 0); assert.equal(S.joinScore(a, b), 1);
  assert.ok(S.edgeDistance(black, white) > 0.9); assert.ok(S.edgeDistance(a, black) > S.edgeDistance(a, S.signature(flat(130, 90, 50))));
  assert.equal(S.edgeDistance(null, a), 1);
});

await test('a clip that ends where it starts loops well; join matrix has no diagonal', () => {
  const dark = S.signature(flat(10, 10, 30)), bright = S.signature(flat(240, 220, 200));
  const loops = { edges: { first: dark, last: dark } }, jump = { edges: { first: dark, last: bright } };
  assert.ok(S.loopScore(loops) > 0.99); assert.ok(S.loopScore(jump) < 0.2);
  const m = S.joinMatrix([loops, jump]);
  assert.equal(m[0][0], null); assert.ok(m[1][0] > m[1][1 - 1] - 1 && m[0][1] > 0.99, 'dark -> dark..'); // loops.last (dark) -> jump.first (dark)
  assert.ok(m[1][0] < 0.2, 'jump.last is bright, loops.first is dark');
});

await test('look: colours and light tell clips apart, grey clips ignore hue', () => {
  const red = S.lookOf([flat(220, 30, 30), flat(200, 20, 40)]), red2 = S.lookOf([flat(230, 40, 20)]), blue = S.lookOf([flat(30, 40, 220)]);
  const greyA = S.lookOf([flat(90, 90, 90)]), greyB = S.lookOf([flat(90, 92, 90)]);
  assert.ok(S.lookDistance(red, red2) < 0.1); assert.ok(S.lookDistance(red, blue) > S.lookDistance(red, red2) + 0.2);
  assert.ok(S.lookDistance(greyA, greyB) < 0.05);
  assert.ok(Math.abs(red.hue - 0) < 0.05 || red.hue > 0.95);
});

await test('black runs and reveals: black in between pictures counts, a fade-in at the start does not', () => {
  const pic = (v) => S.lumaOf(flat(v, v, v));
  const reveal = [pic(100), pic(100), pic(0), pic(0), pic(100), pic(100), pic(0), pic(0), pic(100), pic(100), pic(0), pic(100)];
  assert.equal(S.blackRuns(reveal).runs.length, 3); assert.ok(S.revealScore(reveal) > 0.6);
  const fade = [pic(0), pic(0), pic(30), pic(60), pic(100), pic(100), pic(100), pic(100), pic(100), pic(100)];
  assert.equal(S.revealScore(fade), 0);
  assert.equal(S.revealScore([pic(100), pic(100), pic(100), pic(100)]), 0);
});

await test('scratching: back and forth is found, a plain pan is not', () => {
  const pan = Array.from({ length: 24 }, (_, i) => S.lumaOf(bar(i)));
  const order = [0, 4, 2, 6, 3, 8, 5, 10, 6, 12, 8, 14, 10, 16, 12, 18, 14, 20, 16, 22, 18, 21, 17, 20];     // two steps forward, one back, again and again
  const scratch = order.map((x) => S.lumaOf(bar(x)));
  assert.ok(S.scratchScore(scratch, S.motionOfPictures(scratch)) > S.scratchScore(pan, S.motionOfPictures(pan)));
  assert.equal(S.scratchScore(pan, S.motionOfPictures(pan)), 0);
  const swing = Array.from({ length: 30 }, (_, i) => S.lumaOf(bar([0, 3, 6, 9, 6, 3][i % 6]))); // 0 3 6 9 6 3: forward then back
  assert.ok(S.scratchScore(swing, S.motionOfPictures(swing)) > 0.5);
});

await test('cuts: only a jump far above the usual movement', () => {
  const m = Float32Array.from([2, 2, 3, 2, 80, 2, 3, 2, 2, 90, 3, 2]);
  assert.deepEqual(S.cutsOf(m), [4, 9]);
  assert.deepEqual(S.cutsOf(Float32Array.from([5, 6, 7, 6, 5, 6])), []);
});

await test('pace: a slow calm clip is low, a fast cutting one is high', () => {
  assert.ok(S.paceOf({ hitsPerSec: 0.5, cutsPerSec: 0, motion: 3 }) < 0.25);
  assert.ok(S.paceOf({ hitsPerSec: 4, cutsPerSec: 1.5, motion: 25 }) > 0.95);
});

await test('rhythms of the sound: a change of tempo that stays begins a new one, a wobble does not', () => {
  const steady = Array.from({ length: 16 }, (_, k) => 1000 + k * 500);
  assert.equal(S.splitBeats(steady).length, 1);
  const wobble = steady.map((t, k) => t + (k % 2 ? 15 : -15)); assert.equal(S.splitBeats(wobble).length, 1);
  const two = [...Array.from({ length: 10 }, (_, k) => 1000 + k * 500), ...Array.from({ length: 12 }, (_, k) => 5500 + (k + 1) * 400)];
  const parts = S.splitBeats(two);
  assert.equal(parts.length, 2); assert.ok(Math.abs(parts[0].period - 500) < 10 && Math.abs(parts[1].period - 400) < 10);
  assert.deepEqual(S.splitBeats([100]), []);
});

console.log(`${ran} checks passed`);
