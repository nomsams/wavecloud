// node tools/test-dancestage.mjs - every look of the party stage draws without trouble, at any beat, calm or not, and the see-through levels step down
import assert from 'node:assert/strict';
import { drawStage, STAGE_STYLES, SEE, stackOf } from '../js/dancestage.js';

const ctx = () => { const calls = {}, o = { canvas: { width: 300, height: 500 } }; return new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'calls' ? calls : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => { calls[k] = (calls[k] || 0) + 1; }), set: (t, k, v) => { t[k] = v; return true; } }); };
let ok = 0;
assert.ok(STAGE_STYLES.length >= 8 && STAGE_STYLES[0][0] === 'caramell', 'the Caramell look first, and several more'); ok++;
for (const [id] of [...STAGE_STYLES, ['mix'], ['nonsense']]) for (const beat of [0, 3.7, 33.2, 100.9, -4]) for (const calm of [false, true]) for (const see of ['old', 'slight', 'more', 'x']) {
  const g = ctx(); drawStage(g, 300, 500, 220, beat, [225, 29, 72], calm, id, see);
  assert.ok(Object.keys(g.calls).length > 3, `${id} draws something`);
}
ok++;
const mixed = new Set(); for (let b = 0; b < 32 * 9; b += 32) { const g = ctx(); drawStage(g, 300, 500, 220, b, [0, 0, 0], true, 'mix'); mixed.add(JSON.stringify(g.calls)); } assert.ok(mixed.size >= 6, 'mix goes through different looks: ' + mixed.size); ok++;
assert.ok(SEE.old.base > SEE.slight.base && SEE.slight.base > SEE.more.base && SEE.old.all === 1 && SEE.slight.all > SEE.more.all, 'old is solid, then slightly, then more see-through'); ok++;
// stacks: names joined with '+', at most three, unknown names dropped, nothing valid = the Caramell look
assert.deepEqual(stackOf('synth'), ['synth']); assert.deepEqual(stackOf('synth+hearts+warp+floor'), ['synth', 'hearts', 'warp']); assert.deepEqual(stackOf('x+hearts+hearts'), ['hearts']); assert.deepEqual(stackOf(''), ['caramell']); assert.deepEqual(stackOf('mix+confetti'), ['mix', 'confetti']); ok++;
{ const one = ctx(), three = ctx(); drawStage(one, 300, 500, 220, 5, [1, 2, 3], false, 'hearts', 'slight'); drawStage(three, 300, 500, 220, 5, [1, 2, 3], false, 'hearts+confetti+warp', 'slight');
  assert.ok((three.calls.fill || 0) + (three.calls.stroke || 0) + (three.calls.fillRect || 0) > (one.calls.fill || 0) + (one.calls.stroke || 0) + (one.calls.fillRect || 0), 'a stack draws more than one look'); ok++; }
console.log(ok + ' checks passed');
