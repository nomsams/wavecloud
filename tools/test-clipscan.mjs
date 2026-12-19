// node tools/test-clipscan.mjs - js/clipscan.js: the frame period of a clip from the pictures a pass saw, and when a pass counts as complete (the part that needs no video)
import assert from 'node:assert/strict';
import { framePeriod, passComplete } from '../js/clipscan.js';
let ran = 0;
const test = (name, fn) => { fn(); ran++; console.log('ok  ', name); };
const every = (p, n, drop = []) => Array.from({ length: n }, (_, i) => i * p).filter((_, i) => !drop.includes(i));

test('framePeriod: the clip\'s own period, also when some pictures were dropped; 0 for too few pictures', () => {
  assert.ok(Math.abs(framePeriod(every(33.333, 200)) - 33.333) < 1e-9);
  assert.ok(Math.abs(framePeriod(every(33.333, 200, [10, 50, 51, 120])) - 33.333) < 1e-9);
  assert.ok(Math.abs(framePeriod(every(63.3, 100)) - 63.3) < 1e-9);
  assert.equal(framePeriod(every(40, 5)), 0);
});
test('passComplete: every picture, a few dropped, and too many dropped (a slow machine at 2x)', () => {
  assert.equal(passComplete(every(33.333, 300)), true);
  assert.equal(passComplete(every(33.333, 300, [20, 90, 200])), true);                      // 1 % of the gaps
  assert.equal(passComplete(every(33.333, 300, Array.from({ length: 40 }, (_, i) => 5 + i * 7))), false);
  assert.equal(passComplete(every(66.667, 150), 0), true);                                    // a clip of 15 a second
  assert.equal(passComplete(every(66.667, 150), 150), false);                                 // every other picture written down: even gaps, but the browser presented twice as many
  assert.equal(passComplete(every(33.333, 300), 5), true);
  assert.equal(passComplete([]), false);
});
console.log(`${ran} checks passed`);
