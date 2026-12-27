// node tools/test-drops.mjs - when a song is at its drop (js/drops.js), what the drop does to Light fall, and the Night tunnel's road (js/nighttunnel.js)
import assert from 'node:assert/strict';
import { inDrop, easeDrop } from '../js/drops.js';
import { profileFor, makeTrails, stepTrails, SAMPLES } from '../js/lightfall.js';
import { rings, ringAt, road, RINGS } from '../js/nighttunnel.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };

const mix = { secs: [[0, 'i'], [15, 'm'], [30, 'd'], [60, 'd'], [75, 'b'], [90, 'd'], [120, 'o']], drops: [30, 90] };

await test('the drop lasts from where the bass crashes back to the end of its full part', () => {
  for (const t of [30, 45, 74.9, 90, 119]) assert.ok(inDrop(mix, t), 'in at ' + t);
  for (const t of [0, 20, 29.9, 75, 89, 120, 500]) assert.ok(!inDrop(mix, t), 'out at ' + t);
});

await test('a full part with no marked drop before it is not one, unless the song has none marked: then one that follows a quiet or melodic part is', () => {
  assert.ok(!inDrop({ secs: [[0, 'd'], [30, 'm'], [45, 'd']], drops: [45] }, 10));
  const plain = { secs: [[0, 'i'], [15, 'd'], [40, 'm'], [55, 'd']] };
  assert.ok(!inDrop(plain, 20) && inDrop(plain, 60));
  assert.ok(!inDrop(null, 1) && !inDrop({}, 1) && !inDrop(mix, -1) && !inDrop(mix, NaN));
});

await test('the change is smooth: quick going in, slower coming back, never past the ends', () => {
  let v = 0;
  for (let i = 0; i < 30; i++) { const n = easeDrop(v, true, 1 / 60); assert.ok(n > v && n - v < 0.07 && n <= 1); v = n; }
  assert.ok(v > 0.75);
  for (let i = 0; i < 30; i++) v = easeDrop(v, false, 1 / 60);
  assert.ok(v > 0.35, 'still on the way back after half a second: ' + v);
  for (let i = 0; i < 300; i++) v = easeDrop(v, false, 1 / 60);
  assert.ok(v >= 0 && v < 0.01);
});

await test('on a drop the path of Light fall has a sharp corner and the unlit trails turn from blue to crimson', () => {
  const soft = profileFor(375, 812), sharp = profileFor(375, 812, true);
  const bend = (p) => { let most = 0; for (let i = 2; i < SAMPLES; i++) { const a = (p.spread[i] - p.spread[i - 1]) / (p.y[i] - p.y[i - 1]), b = (p.spread[i - 1] - p.spread[i - 2]) / (p.y[i - 1] - p.y[i - 2]); most = Math.max(most, a - b); } return most; };
  assert.ok(bend(sharp) > bend(soft) * 2, `${bend(sharp)} ${bend(soft)}`);
  const colour = (drop) => { const t = makeTrails(10), out = new Float32Array(80); stepTrails(t, { bands: new Float32Array(48), kickSharp: 0, drop }, { dt: 0.016, turn: 0, colours: 'mixed', accent: [255, 85, 0], out }); return [...out.subarray(4, 7)]; };
  const [quiet, hot] = [colour(0), colour(1)];
  assert.ok(quiet[2] > quiet[0] * 3 && hot[0] > hot[2] * 1.5, `${quiet} ${hot}`);
});

await test('the tunnel: rings come from far to near on the beat, the same road for every ring number, centred where you are', () => {
  const eng = { bpm: 120, grid: { bpm: 128, offset: 0.5 }, songTime: 0.5 + 60 / 128 };
  assert.ok(Math.abs(ringAt(eng, 999) - 2) < 1e-9);
  assert.equal(ringAt({ bpm: 120 }, 10), 40);
  const a = rings(375, 812, 100.25), b = rings(375, 812, 101.25);
  assert.equal(a.length, RINGS);
  for (let i = 1; i < RINGS; i++) assert.ok(a[i].depth < a[i - 1].depth && a[i].r > a[i - 1].r && a[i].n === a[i - 1].n - 1);
  assert.deepEqual(a.map((r) => r.n + 1), b.map((r) => r.n));
  assert.ok(Math.abs(a[RINGS - 1].x - 187.5) < 6, 'the nearest ring is where you are');
  for (let pos = 0; pos < 200; pos += 1.7) for (const r of rings(375, 812, pos, 1)) assert.ok(r.x > 0 && r.x < 375 && Number.isFinite(r.y));
  assert.equal(road(7), road(7));
});
console.log(`${ran} checks passed`);
