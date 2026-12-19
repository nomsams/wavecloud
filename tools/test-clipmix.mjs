// node tools/test-clipmix.mjs  - checks of js/clipmix.js (how a loop fits the song, which clip comes next, how it comes in)
import assert from 'node:assert/strict';
import * as M from '../js/clipmix.js';
import { signature } from '../js/clipstyle.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const flat = (r, g, b) => { const p = new Uint8ClampedArray(24 * 24 * 4); for (let i = 0; i < 576; i++) { p[i * 4] = r; p[i * 4 + 1] = g; p[i * 4 + 2] = b; p[i * 4 + 3] = 255; } return p; };
const rhythm = (bpm, beats) => ({ in: 0, out: (beats * 60000) / bpm, grid: { start: 0, period: 60000 / bpm, every: 1 } });
const clip = (id, { pace = 0.5, bpm = 120, beats = 8, look = { hue: 0.1, sat: 0.5, val: 0.5, contrast: 0.3, colour: 0.5 }, first = [200, 100, 50], last = [200, 100, 50] } = {}) =>
  ({ id, clip: { pace, look, rhythms: [rhythm(bpm, beats)], active: 0, edges: { first: signature(flat(...first)), last: signature(flat(...last)) } } });

await test('fitLoop: a 202 BPM clip at a 124 BPM song plays at about its own speed, with a whole number of song beats', () => {
  const f = M.fitLoop(rhythm(202, 16), 60000 / 124);
  assert.ok(f.speed > 0.8 && f.speed < 1.3, `speed ${f.speed}`); assert.equal(f.songBeats * 2, Math.round(f.songBeats * 2));
  const same = M.fitLoop(rhythm(124, 8), 60000 / 124); assert.equal(same.n, 1); assert.equal(same.songBeats, 8); assert.ok(Math.abs(same.speed - 1) < 1e-9);
  const slow = M.fitLoop(rhythm(62, 4), 60000 / 124); assert.equal(slow.n, 0.5); assert.equal(slow.songBeats, 8);        // half-time clip: every song beat is half a clip beat
});

await test('tempoFit: the clip the right speed for the song scores high, one needing a 2x change low', () => {
  assert.ok(M.tempoFit(rhythm(124, 8), 60000 / 124) > 0.99);
  assert.ok(M.tempoFit(rhythm(124, 3), 60000 / 124) >= 0);                         // odd length: no whole fit, still a number
  const odd = M.tempoFit(rhythm(180, 8), 60000 / 124); assert.ok(odd < 0.99 && odd > 0);
});

await test('paceFit: quiet parts want calm clips, loud parts fast ones', () => {
  assert.ok(M.paceFit(0.15, 0.0) > M.paceFit(0.9, 0.0)); assert.ok(M.paceFit(0.9, 1) > M.paceFit(0.15, 1));
});

await test('next clip: the one that joins the last picture and suits the pace wins, the one just shown does not repeat', () => {
  const now = clip('now', { last: [20, 20, 30] });
  const joins = clip('joins', { first: [22, 22, 32], pace: 0.8 }), jumps = clip('jumps', { first: [250, 240, 230], pace: 0.8 });
  const ctx = { energy: 0.9, songBeatMs: 60000 / 120, recent: [] };
  assert.equal(M.pickNext(now, [now, joins, jumps], ctx).id, 'joins');
  const calm = clip('calm', { first: [22, 22, 32], pace: 0.1 });
  assert.equal(M.pickNext(now, [now, calm, joins], ctx).id, 'joins');                                   // same join, but the loud part wants the fast one
  assert.equal(M.pickNext(now, [now, calm, joins], { ...ctx, energy: 0.0 }).id, 'calm');
  assert.equal(M.pickNext(now, [now, joins, calm], { ...ctx, recent: ['joins'] }).id, 'calm');          // not the one that just played
  assert.equal(M.pickNext(now, [now], ctx), null);
});

await test('pickNext is steady: the same slot gives the same clip, so a frame redrawn twice does not flicker', () => {
  const items = ['a', 'b', 'c', 'd'].map((id, i) => clip(id, { pace: 0.3 + 0.1 * i }));
  const ctx = { energy: 0.5, songBeatMs: 500, recent: [] };
  assert.equal(M.pickNext(items[0], items, ctx, 7).id, M.pickNext(items[0], items, ctx, 7).id);
});

await test('clips without a record (plain GIFs) still get chosen, on neutral scores', () => {
  const gif = { id: 'g' }, now = clip('now');
  assert.equal(M.pickNext(now, [now, gif], { energy: 0.5, songBeatMs: 500 }).id, 'g');
});

await test('transition: a fast clip is cut in on the beat, a calm one fades', () => {
  assert.equal(M.transitionFor(clip('f', { pace: 0.8 })).kind, 'cut'); assert.equal(M.transitionFor(clip('c', { pace: 0.2 })).kind, 'fade');
  assert.equal(M.transitionFor({ id: 'gif' }).kind, 'fade');
});

await test('half speed: the same loop over twice the beats, at half the speed, only where it fits', () => {
  const r = rhythm(120, 8), a = M.fitLoop(r, 500), b = M.fitLoop(r, 500, true);
  assert.equal(a.songBeats, 8); assert.equal(b.songBeats, 16); assert.ok(Math.abs(b.speed - a.speed / 2) < 1e-9); assert.equal(b.slow, true);
  assert.equal(M.fitLoop(r, 500, false).slow, undefined);
  const long = rhythm(120, 40), c = M.fitLoop(long, 500, true);                                       // 40 beats would become 80: refused, played as it is
  assert.equal(c.songBeats, 40); assert.equal(c.slow, undefined);
  assert.equal(M.canSlow(r, 500).ok, true); assert.equal(M.canSlow(r, 500).songBeats, 16); assert.equal(M.canSlow(long, 500).ok, false);
  const edge = M.canSlow(rhythm(60, 8), 1000 / 3);                                                       // 32 beats now, 64 at half speed: just allowed
  assert.equal(edge.ok, true); assert.equal(edge.songBeats, 64);
  assert.ok(M.tempoFit(r, 500, true) < M.tempoFit(r, 500), 'at its own tempo half speed fits worse than normal');
  const now = clip('now'), sl = clip('s'); sl.clip.slow = true;
  assert.ok(M.mixScore(now, sl, { songBeatMs: 500 }) < M.mixScore(now, clip('p'), { songBeatMs: 500 }), 'a clip marked slow is judged at half speed');
  assert.equal(M.mixScore(now, sl, { songBeatMs: 500, slow: 'off' }), M.mixScore(now, clip('p'), { songBeatMs: 500 }));
});

console.log(`${ran} checks passed`);
