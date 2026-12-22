// node tools/test-blackfly.mjs - the black fly (fly/black.json, fly/dark.js, train/blackfly.mjs)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeEye, cutCurve, pickPeaks } from '../fly/eye.js';
import { depthOf } from '../fly/dark.js';
let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const j = JSON.parse(fs.readFileSync(new URL('../fly/black.json', import.meta.url), 'utf8')), eye = makeEye(j), level = j.info.level ?? 0.5, STEP = 33.3;
const marks = (b) => pickPeaks(cutCurve(eye, depthOf(Float64Array.from(b), STEP), STEP), level);
const flat = (n, v = 90) => Array.from({ length: n }, (_, i) => v + 4 * Math.sin(i / 7));
const dip = (b, at, down, hold, up) => { const o = b.slice(); for (let j = -down; j <= hold + up; j++) { const t = j < 0 ? -j / down : j > hold ? (j - hold) / up : 0; if (o[at + j] != null) o[at + j] *= t; } return o; };

await test('depth: zero in a steady picture, the size of the brightness at the bottom of a dip', () => {
  const d = depthOf(Float64Array.from(flat(100)), STEP); assert.ok(Math.max(...d) < 12);
  const e = depthOf(Float64Array.from(dip(flat(100), 50, 5, 0, 6)), STEP); assert.ok(e[50] > 80 && e[44] < 40);
});
await test('the black fly marks a fade to black and back, at its darkest picture', () => {
  for (const [down, hold, up] of [[5, 0, 6], [3, 2, 3], [8, 3, 9], [4, 0, 4]]) { const m = marks(dip(flat(200), 100, down, hold, up)); assert.equal(m.length, 1, `${down}/${hold}/${up}: ${m}`); assert.ok(Math.abs(m[0] - (100 + hold / 2)) <= 2, `at ${m[0]}`); }
});
await test('it marks a steady beat of them, and nothing in a plain, a slowly dimming or a flashing picture', () => {
  let b = flat(400); for (let k = 0; k < 8; k++) b = dip(b, 40 + 45 * k, 5, 0, 6); assert.equal(marks(b).length, 8);
  assert.equal(marks(flat(300)).length, 0);
  assert.equal(marks(flat(300).map((v, i) => v * (1 - 0.65 * Math.sin(Math.PI * Math.min(1, Math.max(0, (i - 100) / 60)))))).length, 0);
  assert.equal(marks(flat(300).map((v, i) => (i >= 150 && i < 154 ? v * 1.6 : v))).length, 0);
});
await test('it marks the fade-in at the start of a clip and the fade-out at its end, where the picture is about 60 % there, and not a clip that simply starts dark and stays dark', () => {
  const start = flat(200).map((v, i) => (i < 20 ? 0 : i < 28 ? v * (i - 20) / 8 : v)), m = marks(start); assert.ok(m.some((i) => i >= 24 && i <= 28), 'start: ' + m);
  const end = flat(200).map((v, i) => (i >= 180 ? 0 : i >= 172 ? v * (180 - i) / 8 : v)), e = marks(end); assert.ok(e.some((i) => i >= 175 && i <= 179), 'end: ' + e);
  assert.equal(marks(flat(200, 6)).length, 0);
});
console.log(`${ran} checks passed`);
