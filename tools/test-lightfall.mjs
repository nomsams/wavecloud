// node tools/test-lightfall.mjs - the Light fall look of Disco mode (js/lightfall.js): the shared path, the trails, how the music lights them
import assert from 'node:assert/strict';
import { profileFor, makeTrails, stepTrails, SAMPLES } from '../js/lightfall.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const engine = (level, kick = 0) => ({ bands: new Float32Array(48).fill(level), kickSharp: kick, melodyFlash: 0 });
const run = (trails, eng, dt = 0.016) => { const out = new Float32Array(trails.length * 8); stepTrails(trails, eng, { dt, turn: 0, colours: 'mixed', accent: [255, 85, 0], out }); return out; };

await test('the path comes from above the screen, only goes down, leaves below it and fans out on the way, on a phone and on a wide screen', () => {
  for (const [w, h] of [[375, 812], [1920, 1080]]) {
    const p = profileFor(w, h);
    assert.ok(p.y[0] <= 0 && p.y[SAMPLES - 1] > h, `${p.y[0]} ${p.y[SAMPLES - 1]}`);
    for (let i = 1; i < SAMPLES; i++) assert.ok(p.y[i] > p.y[i - 1] && p.spread[i] >= p.spread[i - 1] - 1e-3, 'at ' + i);
    assert.ok(p.spread[SAMPLES - 1] > p.spread[0] * 3);
  }
});

await test('the trails stand on both sides, the same every time, each with a band from the lows in the middle to the highs at the sides', () => {
  const a = makeTrails(300), b = makeTrails(300);
  assert.deepEqual(a, b);
  assert.ok(a.filter((t) => t.u < 0).length > 130 && a.filter((t) => t.u > 0).length > 130);
  assert.ok(a.every((t) => t.band >= 0 && t.band <= 1 && t.len > 0 && t.wide > 0));
  const mean = (list) => list.reduce((s, t) => s + t.band, 0) / list.length;
  assert.ok(mean(a.filter((t) => t.far < 0.3)) < 0.3 && mean(a.filter((t) => t.far > 0.7)) > 0.6);
});

await test('quiet trails are dim blue; music lights them in their colours and hurries the comets', () => {
  const quiet = makeTrails(100), loud = makeTrails(100);
  const q = run(quiet, engine(0)), l = run(loud, engine(1, 1));
  for (let i = 0; i < 100; i++) {
    const [r, g, bl, lit] = q.subarray(i * 8 + 4, i * 8 + 8);
    assert.ok(lit === 0 && bl > 0.7 && r < 0.2 && g < 0.3, 'idle colour');
    assert.equal(l[i * 8 + 7], 1);
    assert.ok(Math.max(...l.subarray(i * 8 + 4, i * 8 + 7)) > 0.9);
  }
  const moved = (t, i) => t.phase - makeTrails(100)[i].phase;
  assert.ok(quiet.every((t, i) => moved(t, i) < 0 || moved(t, i) < moved(loud[i], i) || moved(loud[i], i) < 0));
  assert.ok(l.every(Number.isFinite) && q.every(Number.isFinite));
});

await test('a comet that has left the bottom comes in again at the top', () => {
  const t = makeTrails(20);
  for (let i = 0; i < 2000; i++) run(t, engine(1, 1), 0.05);
  assert.ok(t.every((x) => x.phase >= 0 && x.phase < 1 + x.len));
});
console.log(`${ran} checks passed`);
