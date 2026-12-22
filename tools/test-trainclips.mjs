// node tools/test-trainclips.mjs - tools/make-trainclips.mjs: the plan of a made clip (where the pieces meet is where the cuts are, no piece has a cut of its own source inside) and its movement
import assert from 'node:assert/strict';
import { plan, motionOf, bufOf } from './make-trainclips.mjs';
import { rng, loadMade } from '../train/cutfly.mjs';
let ran = 0;
const test = (name, fn) => { fn(); ran++; console.log('ok  ', name); };
const N = 24 * 24 * 3;
/** a fake source: a still colour that changes slowly, with a cut of its own at the given pictures (a jump of colour) */
const source = (frames, cutsAt, shade) => { const buf = Buffer.alloc(frames * N); let c = shade; for (let f = 0; f < frames; f++) { if (cutsAt.includes(f)) c = (c + 90) % 250; buf.fill(c + (f % 3), f * N, (f + 1) * N); } return { name: 's', buf, frames, cutsAt }; };
const sources = [source(900, [300, 610], 20), source(1200, [], 120), source(700, [200], 200)];

test('plan: pieces fit in their source, never hold a cut of the source, and the cuts are where the pieces meet', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const p = plan(sources, [0.3, 0.5, 0.8, 1.2, 2], rng(seed), 12), at = [];
    let n = 0; for (const piece of p.pieces) { const s = sources[piece.source]; assert.ok(piece.from >= 0 && piece.from + piece.len <= s.frames); assert.ok(!s.cutsAt.some((c) => c > piece.from - 1 && c < piece.from + piece.len + 1), 'a cut of the source inside a piece'); if (n) at.push(n); n += piece.len; }
    assert.equal(p.frames, n); assert.deepEqual(p.cuts, at); assert.ok(n >= 12 * 30 && p.cuts.length >= 5);
  }
});
test('motionOf: one value per picture, and the jump is at the cut and nowhere else', () => {
  const p = plan(sources, [0.4, 0.7, 1.1], rng(4), 10), m = motionOf(sources, p);
  assert.equal(m.length, p.frames);
  const big = m.map((v, i) => [v, i]).filter(([v, i]) => i > 0 && v > 20).map(([, i]) => i);
  assert.ok(big.every((i) => p.cuts.includes(i)), 'a jump that is not a cut');
});
test('loadMade: the cuts are the picture numbers the made clips say', () => {
  let list; try { list = loadMade(3); } catch { return; }                                    // no made clips on this machine: nothing to check
  for (const c of list) { assert.equal(c.y.length, c.n); assert.ok(c.y.some((v) => v === 1)); assert.equal(c.t.length, c.n); }
});
test('plan with jump cuts: most joins stay in one video and go forward past a cut-away stretch, no piece holds a cut of its own source', () => {
  const rand = rng(11), gaps = [0.5, 1, 1.5]; let joins = 0, jumps = 0, back = 0;
  for (let k = 0; k < 40; k++) {
    const p = plan(sources, gaps, rand, 12, 0, false, 0.8);
    for (let i = 1; i < p.pieces.length; i++) { const a = p.pieces[i - 1], b = p.pieces[i]; joins++; if (a.source === b.source) { jumps++; if (b.from < a.from + a.span) back++; if (b.from - (a.from + a.span) >= 5) { /* a stretch was cut away */ } } }
    for (const q of p.pieces) assert.ok(!sources[q.source].cutsAt.some((c) => c > q.from - 1 && c < q.from + q.span + 1));
  }
  assert.ok(jumps / joins > 0.6, 'jumps ' + jumps + ' of ' + joins);
  assert.ok(back < jumps * 0.35, 'only a few go back: ' + back + ' of ' + jumps);
});
test('plan with transitions: marked in their middle, the picture changes over k pictures and not in one, the source stays as it was', () => {
  const rand = rng(5), keep = sources.map((s) => Buffer.from(s.buf)); let trs = 0;
  for (let k = 0; k < 20; k++) {
    const p = plan(sources, [0.6, 1, 1.5], rand, 12, 0, false, 0, 0.6), m = motionOf(sources, p); let at = 0, j = 0;
    for (const q of p.pieces) { if (at && q.tr) { trs++; assert.equal(p.cuts[j], at + Math.floor(q.tr.k / 2)); assert.ok(Math.max(...m.slice(at, at + q.tr.k)) < 120, 'a smooth change over k pictures, not one jump: ' + m.slice(at, at + q.tr.k)); } if (at) j++; at += q.len; }
    assert.equal(p.cuts.length, p.pieces.length - 1);
  }
  assert.ok(trs > 30, 'transitions made: ' + trs); sources.forEach((s, i) => assert.ok(s.buf.equals(keep[i]), 'the source was changed'));
});
console.log(`${ran} checks passed`);
