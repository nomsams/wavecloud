// node tools/test-clipgrid.mjs  - checks of js/clipgrid.js (the rhythm of a clip, in milliseconds)
import assert from 'node:assert/strict';
import * as G from '../js/clipgrid.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const impulses = (start, period, n, w = 1) => Array.from({ length: n }, (_, k) => ({ t: start + k * period, w }));

await test('grid from beat times: period, start, and a skipped beat does not confuse it', () => {
  const g = G.gridFromBeats([1000, 1500, 2001, 2499, 3500, 4001]);            // 500 ms beats, one beat (3000) not heard
  near(g.period, 500, 3, 'period'); near(g.start, 1000, 4, 'start'); assert.ok(g.error < 5);
});

await test('grid from taps with a steady drift (a human a little behind a growing tempo) still lands near the truth', () => {
  const taps = Array.from({ length: 16 }, (_, k) => 400 + k * 468 + (k % 2 ? 6 : -6));
  const g = G.gridFromBeats(taps);
  near(g.period, 468, 3); near(g.start, 400, 12);
});

await test('grid from the picture: finds the period and where the hits are', () => {
  const g = G.gridFromImpacts([...impulses(130, 520, 12), ...impulses(130 + 260, 520, 12, 0.1)]);   // strong hits every 520 ms, weak ones between
  near(g.period, 520, 6); near(g.start, 130, 30, 'start'); assert.equal(g.every, 1);
});

await test('grid from the picture of a loop: the period divides the loop (a whole number of beats)', () => {
  const loop = 2400, g = G.gridFromImpacts(impulses(100, 600, 4), { loopMs: loop });
  near(g.period, 600, 1); assert.equal(Math.round(loop / g.period), 4); near(g.start, 100, 25);
});

await test('half time is not mistaken for the beat: hits on every beat win over every second beat', () => {
  const g = G.gridFromImpacts(impulses(0, 300, 24));
  near(g.period, 300, 4);
});

await test('editing: shift the start, change the tempo, change the spacing', () => {
  const g = { start: 100, period: 500, every: 1 };
  assert.equal(G.shiftStart(g, -30).start, 70);
  assert.equal(G.stretch(g, 0.5).period, 250); assert.equal(G.stretch(g, 0.5).start, 100);
  assert.equal(G.spacing(g, 2).every, 2);
});

await test('a loop: whole beats (power of two), starting on a beat, the lead-in cropped away', () => {
  const grid = { start: 1700, period: 500, every: 1 };                          // 1.7 s of nothing, then the rhythm; clip is 12 s long
  const impacts = impulses(1700, 500, 20);
  const l = G.autoLoop(grid, 12000, impacts);
  assert.equal(l.beats, 16); near(l.in % 500, 200, 1, 'starts on a beat');
  assert.ok(l.in >= 1700 - 1e-6 && l.out <= 12000 + 1e-6); near(l.out - l.in, 8000, 1e-6);
});

await test('a loop slides to where the clip is on the grid when the rhythm only starts later', () => {
  const grid = { start: 0, period: 500, every: 1 };
  const impacts = [...impulses(100, 360, 5, 0.9), ...impulses(2500, 500, 8)];      // an off-beat scramble first, then clean hits every 500
  const l = G.autoLoop(grid, 6500, impacts);
  assert.equal(l.beats, 8); assert.ok(l.in >= 2400, `starts at ${l.in}`);
});

await test('hit times, marks and loop beats of a rhythm; every=2 and every=0.5', () => {
  const r = { in: 1000, out: 5000, grid: { start: 1000, period: 500, every: 1 } };
  assert.deepEqual(G.hitTimes(r), [1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500]); assert.equal(G.loopBeats(r), 8);
  assert.deepEqual(G.hitTimes({ ...r, grid: { ...r.grid, every: 2 } }), [1000, 2000, 3000, 4000]);
  assert.equal(G.hitTimes({ ...r, grid: { ...r.grid, every: 0.5 } }).length, 16);
  const cum = Float64Array.from({ length: 101 }, (_, i) => i * 100);             // 100 frames of 100 ms
  assert.deepEqual(G.marksOf(r, cum), [10, 15, 20, 25, 30, 35, 40, 45]);
  assert.equal(G.frameAtMs(cum, 0), 0); assert.equal(G.frameAtMs(cum, 99.9), 0); assert.equal(G.frameAtMs(cum, 100), 1); assert.equal(G.frameAtMs(cum, 9999), 99);
});

await test('rhythm made from taps that are not steady keeps its own hits and maps the loop through them', () => {
  const r = { in: 0, out: 4000, grid: { start: 0, period: 1000, every: 1 }, anchors: [0, 700, 2000, 3000] };
  assert.deepEqual(G.hitTimes(r), [0, 700, 2000, 3000]);
  near(G.clipTimeAt(r, 0), 0, 1e-6); near(G.clipTimeAt(r, 0.25), 700, 1e-6); near(G.clipTimeAt(r, 0.5), 2000, 1e-6); near(G.clipTimeAt(r, 0.375), 1350, 1e-6);
  near(G.clipTimeAt({ in: 1000, out: 5000, grid: { start: 1000, period: 1000, every: 1 } }, 0.5), 3000, 1e-6);
});

await test('a tap near the grid is flagged, the taps are refitted into a grid', () => {
  let r = { in: 0, out: 4000, grid: { start: 0, period: 500, every: 1 }, anchors: [] };
  assert.equal(G.addTap(r, 1010).tapNear, true); assert.equal(G.addTap(r, 1250).tapNear, false);
  for (const t of [20, 523, 1018, 1522, 2021]) r = G.addTap(r, t);
  const f = G.refitFromTaps(r); near(f.grid.period, 500, 5); assert.equal(f.source, 'tap');
});

await test('makeRhythm: from a found grid to a ready rhythm in one go', () => {
  const r = G.makeRhythm({ start: 300, period: 480, every: 1 }, 5000, impulses(300, 480, 10), 'visual');
  assert.equal(r.source, 'visual'); assert.equal(r.grid.every, 1); assert.ok(r.out > r.in); assert.equal(G.hitTimes(r)[0], r.in);
});

await test('autoLoop whole: all the bars the clip has; niceBpm: round unless that drifts', () => {
  const grid = { start: 199, period: 460.98, every: 1 }, w = G.autoLoop(grid, 29967, [], { whole: true }), p = G.autoLoop(grid, 29967, []);
  assert.equal(w.beats, 64); assert.equal(p.beats, 32); assert.ok(w.out <= 29967); assert.ok(w.in >= 199);
  assert.equal(G.autoLoop({ start: 0, period: 500, every: 1 }, 3000, [], { whole: true }).beats, 4);        // a short clip: as before
  assert.equal(G.niceBpm(132.49, 14700), 132.5); assert.equal(G.niceBpm(178.92, 8000), 179); assert.equal(G.niceBpm(130.2, 29000), 130.2);
  assert.equal(G.niceBpm(120.02, 29000), 120); assert.equal(G.niceBpm(130.2, 3000), 130);
});

console.log(`${ran} checks passed`);
