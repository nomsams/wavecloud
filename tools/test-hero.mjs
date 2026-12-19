// node tools/test-hero.mjs - the notes of the Hero view (js/hero.js extractNotes), on a made-up spectrogram with known hits
import assert from 'node:assert/strict';
import { extractNotes, LANES, levelOf, stepOf, playNotes, HeroGame, laneAtX, DIFFS } from '../js/hero.js';

const dur = 20, per = 50, C = dur * per, R = 100, data = new Uint8Array(C * R);
const put = (lane, t0, len, v = 220) => { const r0 = Math.floor(LANES[lane].from * R), r1 = Math.floor(LANES[lane].to * R); for (let c = Math.floor(t0 * per); c < Math.min(C, Math.floor((t0 + len) * per)); c++) for (let r = r0; r < r1; r++) data[c * R + r] = v; };
for (let c = 0; c < C; c++) for (let r = 0; r < R; r++) data[c * R + r] = 12;                       // a quiet floor
for (let t = 1; t < 19; t += 0.5) put(0, t, 0.08);                                                    // a kick every half second
for (let t = 1.25; t < 19; t += 1) put(2, t, 0.06);                                                   // a snare on the off beats
put(3, 4, 1.5); put(3, 12, 1.2);                                                                      // two held chords
const spec = { cols: C, rows: R, data }, song = extractNotes(spec, dur);

let ok = 0;
const near = (lane, t) => song.lanes[lane].find((n) => Math.abs(n.t - t) < 0.06);
let miss = 0; for (let t = 1; t < 19; t += 0.5) if (!near(0, t)) miss++;
assert.ok(miss <= 1, 'the kicks are found: ' + miss + ' missed'); ok++;
assert.ok(song.lanes[0].length <= 38, 'and there are no more notes than kicks: ' + song.lanes[0].length); ok++;
let missS = 0; for (let t = 1.25; t < 19; t += 1) if (!near(2, t)) missS++;
assert.ok(missS <= 1, 'the snares are found: ' + missS + ' missed'); ok++;
assert.equal(song.lanes[1].length + song.lanes[4].length, 0, 'quiet lanes have no notes'); ok++;
const ch = [near(3, 4), near(3, 12)]; assert.ok(ch[0] && ch[1], 'the held chords are notes'); assert.ok(ch[0].len > 1 && ch[1].len > 0.9, 'with tails: ' + ch.map((n) => n.len.toFixed(2)).join(', ')); ok++;
assert.ok(song.lanes[0].every((n) => n.len === 0), 'a kick has no tail'); ok++;
for (const l of song.lanes) for (let i = 1; i < l.length; i++) assert.ok(l[i].t - l[i - 1].t >= 0.12, 'no two notes of a lane closer than 0.13 s'); ok++;
assert.equal(extractNotes(spec, dur), song, 'kept for the next frame'); assert.equal(extractNotes(null, dur), null); ok++;
assert.deepEqual([0.1, 0.44, 0.45, 0.74, 0.75, 1].map(levelOf), [1, 1, 2, 2, 3, 3], 'three levels of a note'); assert.deepEqual([0, 0.3, 0.6, 0.9].map(stepOf), [0, 0.4, 0.7, 1], 'four steps of a light'); ok++;
assert.ok(song.lanes.flat().every((n) => [1, 2, 3].includes(n.lv) && (n.len === 0 || (n.len * 4) % 1 === 0)), 'every note has a level, and a tail is a whole number of quarter seconds'); ok++;

// ---- the game
{
  const easy = playNotes(song, 'easy'), hard = playNotes(song, 'hard'), all = easy.flat().sort((a, b) => a.t - b.t);
  for (let i = 1; i < all.length; i++) assert.ok(all[i].t - all[i - 1].t >= 0.5 - 1e-9, 'easy: not two notes within half a second');
  assert.ok(easy.flat().every((n) => n.lv === 3) && easy.flat().length < hard.flat().length, 'easy has fewer notes, all strong'); ok++;
  assert.equal(hard.flat().length, song.lanes.flat().length, 'hard has all of them'); ok++;
  const lane = 0, n0 = easy[lane][2], g = new HeroGame(); g.start('easy'); g.update(song, n0.t - 1);
  assert.equal(g.tap(song, lane + 1 > 4 ? 0 : lane + 1, n0.t, 0), null, 'a tap in the wrong lane misses'); assert.equal(g.combo, 0);
  assert.equal(g.tap(song, lane, n0.t + 0.02, 0).grade, 'perfect'); assert.equal(g.combo, 1); assert.ok(g.score >= 300, 'a strong note: 3 x 100');
  assert.equal(g.tap(song, lane, n0.t + 0.02, 0), null, 'a note is hit once');
  const n1 = easy[lane][3]; assert.equal(g.tap(song, lane, n1.t - 0.2, 0).grade, 'good', 'off by a bit is Good'); assert.equal(g.combo, 2); ok++;
  const before = g.misses; for (let x = n1.t; x < easy[lane][4].t + 1; x += 0.1) g.update(song, x); assert.ok(g.misses > before, 'notes that went by are missed'); assert.equal(g.combo, 0, 'and break the combo'); ok++;
  g.update(song, 3); assert.ok(g.lanes.flat().every((n) => n.t >= 3 - g.window || n.st === 3) && g.lanes.flat().filter((n) => n.t > 3 + g.window).every((n) => n.st === 0), 'a jump back: ahead waits again, behind is skipped'); ok++;
  const h = new HeroGame(); h.start('hard'); h.update(song, 1); h.tap(song, 2, 50, 0); assert.equal(h.misses, 1, 'hard: a wrong tap costs'); const e = new HeroGame(); e.start('easy'); e.update(song, 1); e.tap(song, 2, 50, 0); assert.equal(e.misses, 0, 'easy: it does not'); ok++;
  assert.ok(DIFFS.easy.window > DIFFS.hard.window);
  assert.equal(laneAtX(200, 400, 1000), 2); assert.equal(laneAtX(0, 400, 1000), 0); assert.equal(laneAtX(400, 400, 1000), 4); ok++;
}
console.log(ok + ' checks passed');
