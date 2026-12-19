// node tools/test-hero.mjs - the notes of the Hero view (js/hero.js extractNotes), on a made-up spectrogram with known hits
import assert from 'node:assert/strict';
import { extractNotes, LANES, levelOf, stepOf, playNotes, HeroGame, laneAtX, DIFFS } from '../js/hero.js';

const dur = 20, per = 50, C = dur * per, R = 100, data = new Uint8Array(C * R);
const band = (r0, r1, t0, len, v = 230) => { for (let c = Math.floor(t0 * per); c < Math.min(C, Math.floor((t0 + len) * per)); c++) for (let r = r0; r < r1; r++) data[c * R + r] = v; };
for (let c = 0; c < C; c++) for (let r = 0; r < R; r++) data[c * R + r] = 12;                         // a quiet floor
const grid = { at: () => ({ o: 0.1, P: 0.5 }) };                                                     // 120 BPM, a beat at 0.1 + 0.5 k
const LATE = 0.04;                                                                                   // the spectrogram sees every hit a little late: the grid puts it right
for (let t = 1.1; t < 19; t += 0.5) band(0, 14, t + LATE, 0.08);                                     // a kick on every beat
for (let t = 1.6; t < 19; t += 1) band(22, 55, t + LATE, 0.07);                                      // a snare on every second beat (the 2 and the 4)
for (let t = 4.1; t < 9; t += 0.25) band(80, 100, t + LATE, 0.04);                                   // hats on every eighth for a while
const tone = (row, t0, len) => band(row, row + 2, t0, len);                                          // a narrow peak: a pitch, not a drum
tone(40, 11, 0.7); tone(62, 12.2, 0.8); tone(40, 14, 0.6); tone(70, 15, 1.1);                        // a little tune: two low notes and two high ones
const spec = { cols: C, rows: R, data }, song = extractNotes(spec, dur, grid), plain = extractNotes({ ...spec }, dur);

let ok = 0;
const near = (lane, t, tol = 0.06) => song.lanes[lane].find((n) => Math.abs(n.t - t) < tol);
assert.equal(song.lanes.length, 5); assert.deepEqual(LANES.map((l) => l.name), ['kick', 'snare', 'hats', 'tune', 'lead']); ok++;
let miss = 0; for (let t = 1.1; t < 19; t += 0.5) if (!near(0, t, 0.02)) miss++;
assert.ok(miss <= 2, 'the kicks are found, and sit on the grid: ' + miss + ' missed'); ok++;
assert.ok(song.lanes[0].length <= 38 && song.lanes[0].every((n) => n.len === 0), 'no more kick notes than kicks, and a kick has no tail: ' + song.lanes[0].length); ok++;
const onGrid = song.lanes[0].filter((n) => Math.abs(((n.t - 0.1) / 0.5) - Math.round((n.t - 0.1) / 0.5)) < 0.01).length;
assert.ok(onGrid >= song.lanes[0].length - 1, 'kicks are on the beat grid to the millisecond: ' + onGrid + '/' + song.lanes[0].length); ok++;
let offFree = 0; for (const n of plain.lanes[0]) if (Math.abs(((n.t - 0.1) / 0.5) - Math.round((n.t - 0.1) / 0.5)) > 0.01) offFree++;
assert.ok(offFree > 5, 'without a grid they stay where the spectrogram puts them'); ok++;
let missS = 0; for (let t = 1.6; t < 19; t += 1) if (!near(1, t, 0.02)) missS++;
assert.ok(missS <= 2, 'the snares are found on the grid: ' + missS + ' missed'); ok++;
assert.ok(song.lanes[1].length <= 20, 'a snare lane has snares only: ' + song.lanes[1].length); ok++;
const hatsIn = song.lanes[2].filter((n) => n.t > 4 && n.t < 9.2).length, hatsOut = song.lanes[2].filter((n) => n.t < 3.8 || n.t > 9.4).length;
assert.ok(hatsIn >= 12 && hatsOut === 0, 'hats where there are hats: ' + hatsIn + ' in, ' + hatsOut + ' outside'); ok++;
assert.ok(near(3, 11, 0.1) && near(3, 14, 0.1) && !near(4, 11, 0.1), 'the low tune notes are in the tune lane'); assert.ok(near(4, 12.2, 0.1) && near(4, 15, 0.1) && !near(3, 15, 0.1), 'and the high ones in the lead lane'); ok++;
assert.ok(near(4, 15, 0.1).len >= 0.75, 'a held note has a tail: ' + near(4, 15, 0.1)?.len); assert.ok(song.lanes[3].length + song.lanes[4].length <= 8, 'drums are not taken for a tune: ' + (song.lanes[3].length + song.lanes[4].length) + ' tune notes'); ok++;
assert.ok(song.env[0][Math.floor(1.2 * per)] > 0.5 && song.env[4][Math.floor(15.3 * per)] > 0.3 && song.env[4][Math.floor(3 * per)] < 0.1, 'the frets light with what plays: kick, then the lead, and not in a quiet part'); ok++;
for (const l of song.lanes) for (let i = 1; i < l.length; i++) assert.ok(l[i].t - l[i - 1].t >= 0.1, 'no two notes of a lane closer than 0.1 s'); ok++;
assert.equal(extractNotes(spec, dur, grid), song, 'kept for the next frame'); assert.equal(extractNotes(null, dur), null); ok++;
assert.deepEqual([0.1, 0.44, 0.45, 0.74, 0.75, 1].map(levelOf), [1, 1, 2, 2, 3, 3], 'three levels of a note'); assert.deepEqual([0, 0.3, 0.6, 0.9].map(stepOf), [0, 0.4, 0.7, 1], 'four steps of a light'); ok++;
assert.ok(song.lanes.flat().every((n) => [1, 2, 3].includes(n.lv) && (n.len === 0 || (n.len * 4) % 1 === 0)), 'every note has a level, and a tail is a whole number of quarter seconds'); ok++;

// ---- the game
{
  const easy = playNotes(song, 'easy'), hard = playNotes(song, 'hard'), all = easy.flat().sort((a, b) => a.t - b.t);
  for (let i = 1; i < all.length; i++) assert.ok(all[i].t - all[i - 1].t >= 0.5 - 1e-9, 'easy: not two notes within half a second');
  assert.ok(easy.flat().every((n) => n.lv === 3) && easy.flat().length < hard.flat().length, 'easy has fewer notes, all strong'); ok++;
  assert.equal(hard.flat().length, song.lanes.flat().length, 'hard has all of them'); ok++;
  assert.ok(easy[0].length >= 5, 'easy keeps some kicks: ' + easy[0].length); const lane = 0, n0 = easy[lane][2], g = new HeroGame(); g.start('easy'); g.update(song, n0.t - 1);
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
