// node tools/test-bars.mjs - where the bars stand (js/bars.js): the Mirror place starts at the middle
import assert from 'node:assert/strict';
import { layout, BAR_PLACES } from '../js/bars.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const dims = { w: 1000, h: 600, top: 80, bottom: 400, full: false, dpr: 1 };

await test('Mirror is the first place and has an up run and a down run from the same line', () => {
  assert.equal(BAR_PLACES[0][0], 'mirror');
  const p = layout('mirror', 40, dims); assert.equal(p.runs.length, 2);
  const [up, down] = p.runs; assert.equal(up.bars.length, 40); assert.ok(up.bars.every((b) => b.dy === -1 && b.y === p.spine) && down.bars.every((b) => b.dy === 1 && b.y === p.spine));
  assert.equal(p.spine, (dims.top + dims.bottom) / 2);
  assert.equal(layout('mirror', 40, { ...dims, full: true }).spine, 300);
});

await test('Mirror: the bass is in the middle of the screen, the highs at both edges, the same on both sides', () => {
  const [up] = layout('mirror', 40, dims).runs, b = up.bars, mid = b.reduce((best, x) => (x.u < best.u ? x : best), b[0]);
  assert.ok(Math.abs(mid.x - 500) < 30, 'lowest at ' + mid.x); assert.ok(b[0].u > 0.9 && b[39].u > 0.9);
  for (let i = 0; i < 20; i++) assert.ok(Math.abs(b[i].u - b[39 - i].u) < 1e-9);
  assert.ok(b.every((x) => x.u >= 0 && x.u < 1 && x.len > 0 && x.x > 0 && x.x < 1000));
  assert.ok(b.every((x) => x.y - x.len > 0 && x.y + x.len < 600), 'the bars leave the picture');
});

await test('the other places are as they were', () => {
  for (const place of ['middle', 'bottom', 'sides', 'frame', 'ring']) { const p = layout(place, 40, dims); assert.ok(p.runs.length >= 1 && p.runs[0].bars.length > 0, place); assert.equal(p.spine, undefined); }
});
console.log(`${ran} checks passed`);
