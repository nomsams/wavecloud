// node tools/test-hero.mjs - the notes of the Hero view (js/hero.js extractNotes), on a made-up spectrogram with known hits
import assert from 'node:assert/strict';
import { extractNotes, LANES, levelOf, stepOf } from '../js/hero.js';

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
console.log(ok + ' checks passed');
