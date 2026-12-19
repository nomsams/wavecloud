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

await test('fitLoop: a loop that is not exactly whole beats is stretched a little, not played at 10x', () => {
  const song = 60000 / 176, r = (bpm, beats) => ({ in: 0, out: (beats * 60000) / bpm, grid: { start: 0, period: 60000 / bpm, every: 1 } });
  for (const [bpm, beats] of [[66, 11.9], [159, 31.9], [104, 16.2], [125, 32], [157, 32]]) { const f = M.fitLoop(r(bpm, beats), song); assert.ok(f.speed > 0.6 && f.speed < 1.7, `${bpm} BPM, ${beats} beats: ${f.speed.toFixed(2)}x`); assert.equal(f.songBeats * 2, Math.round(f.songBeats * 2)); }
  const exact = M.fitLoop(r(124, 8), 60000 / 124); assert.equal(exact.songBeats, 8); assert.ok(Math.abs(exact.speed - 1) < 1e-9);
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

const lookOf = (hue, val = 0.5) => ({ hue, sat: 0.6, val, contrast: 0.4, colour: 0.4 });
const srcClip = (id, over = {}) => ({ id, clip: { w: 1080, h: 1920, look: lookOf(0.1), pace: 0.5, rhythms: [{ in: 0, out: 4000, grid: { start: 0, period: 500, every: 4 } }], duration: 4000, ...over } });

await test('source videos: the lab label wins, else same size and a look that is alike (every member), else alone', () => {
  const items = [srcClip('a', { mother: ' Vid1 ' }), srcClip('b', { mother: 'vid1' }), srcClip('c'), srcClip('d', { look: lookOf(0.103) }), srcClip('e', { look: lookOf(0.6) }), srcClip('f', { h: 1080, w: 1920 }), { id: 'gif' }];
  const g = M.motherGroups(items);
  assert.equal(g.get('a'), g.get('b')); assert.equal(g.get('a'), 'm:vid1');
  assert.equal(g.get('c'), g.get('d'));                                                  // alike and the same size: guessed to be one source
  assert.notEqual(g.get('c'), g.get('e')); assert.notEqual(g.get('c'), g.get('f')); assert.equal(g.get('gif'), 'gif');
  const x = [srcClip('p', { look: lookOf(0.1) }), srcClip('q', { look: lookOf(0.17) }), srcClip('r', { look: lookOf(0.24) })];            // p~q and q~r but p is not near r: not chained into one
  const h = M.motherGroups(x); assert.ok(new Set([h.get('p'), h.get('q'), h.get('r')]).size >= 2);
  assert.deepEqual([...M.motherGroups(items)], [...M.motherGroups([...items].reverse())]);                          // the order of the list does not matter
});

await test('a run: a few clips of one source video, then another source; steady for a slot', () => {
  const items = ['a1', 'a2', 'a3', 'b1', 'b2', 'c1'].map((id) => srcClip(id, { mother: id[0] })), groups = M.motherGroups(items), size = (k) => [...groups.values()].filter((v) => v === k).length;
  assert.equal(M.stayFor(1), 0); assert.ok(M.stayFor(3, 0) >= 2 && M.stayFor(3, 5) <= 4); assert.equal(M.stayFor(2, 2), 3);
  let seg = { item: items[0], mom: M.stepMother(null, groups.get('a1'), size(groups.get('a1')), 0) };
  const order = [seg.item.id], ctx = { energy: 0.5, songBeatMs: 500, recent: [] };
  for (let slot = 1; slot < 30; slot++) {
    const next = M.pickNext(seg.item, items, { ...ctx, recent: order.slice(-4).reverse(), mother: { ...seg.mom, groups } }, slot);
    assert.ok(next !== seg.item); order.push(next.id);
    seg = { item: next, mom: M.stepMother(seg.mom, groups.get(next.id), size(groups.get(next.id)), slot) };
  }
  const runs = []; for (const id of order) { if (runs.at(-1)?.k === id[0]) runs.at(-1).n++; else runs.push({ k: id[0], n: 1 }); }
  assert.ok(runs.slice(0, -1).every((r) => r.n >= 2 || r.k === 'c'), JSON.stringify(runs));                             // each source video plays a few clips in a row (c has only one)
  assert.ok(runs.slice(0, -1).every((r, i) => r.k !== runs[i + 1].k));                                                      // and then a different one
  assert.ok(new Set(runs.map((r) => r.k)).size === 3, 'all three sources come up');
  const again = M.pickNext(items[0], items, { ...ctx, mother: { key: 'm:a', left: 3, groups } }, 7); assert.ok(['a2', 'a3'].includes(again.id));
  const leave = M.pickNext(items[0], items, { ...ctx, mother: { key: 'm:a', left: 0, groups } }, 7); assert.ok(!leave.id.startsWith('a'));
  const alone = M.pickNext(items[5], items, { ...ctx, mother: { key: 'm:c', left: 3, groups } }, 7); assert.ok(alone && alone.id !== 'c1');            // no other clip of that source: it moves on
});

await test('moving on: to a neighbouring source video, and which one depends on where the song is going', () => {
  const items = [srcClip('a1', { mother: 'a', pace: 0.5 }), srcClip('b1', { mother: 'b', pace: 0.1, look: lookOf(0.2) }), srcClip('c1', { mother: 'c', pace: 0.9, look: lookOf(0.2) }), srcClip('d1', { mother: 'd', pace: 0.5, look: lookOf(0.7) })];
  const groups = M.motherGroups(items), graph = M.motherGraph(items, groups);
  assert.ok(graph.dist('m:a', 'm:b') < graph.dist('m:a', 'm:d') && graph.dist('m:a', 'm:b') === graph.dist('m:b', 'm:a'));
  assert.equal(M.pickMother('m:a', graph, { dir: 1, near: 2 }), 'm:c');                        // building up: the faster neighbour
  assert.equal(M.pickMother('m:a', graph, { dir: -1, near: 2 }), 'm:b');                       // calming down: the calmer one
  assert.notEqual(M.pickMother('m:a', graph, { dir: 0, near: 3, hist: ['m:a', 'm:b'] }), 'm:b'); // one seen lately waits
  const ctx = { energy: 0.5, songBeatMs: 500, recent: [], mother: { key: 'm:a', left: 0, groups, graph, dir: 1, hist: ['m:a'] } };
  assert.equal(M.pickNext(items[0], items, { ...ctx, mother: { ...ctx.mother, near: 2 } }, 3).id, M.pickNext(items[0], items, ctx, 3).id);
  const far = M.pickNext(items[0], items, ctx, 3); assert.notEqual(far.id, 'a1'); assert.notEqual(far.id, 'd1');   // never the far one while neighbours are there
});

console.log(`${ran} checks passed`);

// ---- sections of the song, and fillers (mirrored / backwards clips)
{
  const { sectionAt, sectionFit, fillerMode } = await import('../js/clipmix.js');
  const mix = { drops: [64, 160], breaks: [32] };
  const kinds = [[10, 'flow'], [36, 'break'], [40, 'break'], [50, 'build'], [70, 'drop'], [100, 'flow'], [150, 'build'], [170, 'drop']].map(([s, k]) => [sectionAt(mix, s, { barSec: 2 }).kind, k]);
  for (const [got, want] of kinds) assert.equal(got, want);
  assert.equal(sectionAt(null, 5, { energy: 0.9 }).kind, 'drop'); assert.equal(sectionAt(null, 5, { energy: 0.1 }).kind, 'break'); assert.equal(sectionAt(null, 5, { energy: 0.5, trend: 0.8 }).kind, 'build');
  const fast = { pace: 0.9, duration: 10000, style: { cuts: Array(14).fill(1), reveal: 0 } }, calm = { pace: 0.1, duration: 10000, style: { cuts: [], reveal: 0 } }, rev = { pace: 0.55, duration: 10000, style: { cuts: [1, 2, 3, 4, 5], reveal: 1 } };
  assert.ok(sectionFit(fast, 'drop') > sectionFit(calm, 'drop') + 0.3, 'a drop wants the busy clip');
  assert.ok(sectionFit(calm, 'break') > sectionFit(fast, 'break') + 0.3, 'a breakdown wants the calm one');
  assert.ok(sectionFit(rev, 'build') > sectionFit(calm, 'build') && sectionFit(rev, 'build') > sectionFit(fast, 'build'), 'a build-up wants the revealing, medium one');
  let n = 0, fills = 0, firstFill = 0, tot = 0, fill = 0, revBuild = 0, revDrop = 0, fb = 0, fd = 0;
  for (let i = 0; i < 4000; i++) {                                               // 10 clips per source video, 2 bars each
    const first = i % 4 === 0; if (first) { tot = 0; fill = 0; }
    const kind = i % 20 < 10 ? 'build' : 'drop', m = fillerMode(i * 7 + 3, { first, total: tot, fill, bars: 8, kind });
    tot += 8; n++; if (m !== 'normal') { fills++; fill += 8; if (first) firstFill++; if (kind === 'build') { fb++; if (m === 'reverse') revBuild++; } else { fd++; if (m === 'reverse') revDrop++; } }
    assert.ok(fill <= 0.34 * tot + 1e-9, 'never more than a third of a source video');
  }
  assert.equal(firstFill, 0, 'the first clip of a source video is never a filler');
  assert.ok(fills / n > 0.05 && fills / n < 0.2, 'fillers are few: ' + (fills / n).toFixed(3));
  assert.ok(revBuild / fb > revDrop / fd + 0.1, 'backwards more in build-ups than drops');
  const { calmPart, slowChoice } = await import('../js/clipmix.js');
  assert.ok(calmPart({ kind: 'break' }, 0.9) && calmPart({ kind: 'flow' }, 0.2) && !calmPart({ kind: 'flow' }, 0.5) && !calmPart({ kind: 'drop' }, 0.1), 'calm parts');
  const slowClip = { pace: 0.2 }, busy = { pace: 0.8 };
  let sb = 0, sf = 0, sn = 0, sbusy = 0; for (let i = 0; i < 2000; i++) { if (slowChoice(i, slowClip, true, 'marked', true)) sb++; if (slowChoice(i, slowClip, true, 'marked', false)) sf++; if (slowChoice(i, slowClip, false)) sn++; if (slowChoice(i, busy, true, 'marked', true)) sbusy++; }
  assert.ok(sb / 2000 > 0.65 && sb / 2000 < 0.85 && sf / 2000 > 0.3 && sf / 2000 < 0.5 && sn === 0 && sbusy === 0, 'slow motion: ' + [sb, sf, sn, sbusy].join(','));
  assert.ok(!slowChoice(1, slowClip, true, 'off', true) && slowChoice(1, busy, false, 'all') && slowChoice(1, { slow: true, pace: 0.9 }, false, 'marked'), 'the setting still rules');
  assert.ok(sectionFit({ pace: 0.1, duration: 30000, style: { cuts: [], reveal: 0 } }, 'break') > sectionFit({ pace: 0.1, duration: 5000, style: { cuts: [], reveal: 0 } }, 'break'), 'a breakdown prefers the longer clip');
  console.log('sections and fillers: ok (fillers', (100 * fills / n).toFixed(1) + ' %)');
}
