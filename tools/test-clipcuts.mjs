// Tests of js/clipcuts.js: finding cuts, parts on the grid, orders. Run: node tools/test-clipcuts.mjs
import { cutModeOf, cutRhythm, cutPhase, segmentsFree, partsFor, onBeatCount, trimLoop, findCuts, segmentsOf, orderCount, arrangement, rankOfPass, strideFor, clipTimeIn, freshFor, NOVELTY_SEC, phrases } from '../js/clipcuts.js';
import { readFileSync, existsSync } from 'node:fs';

let ok = 0;
const check = (name, cond, extra = '') => { if (!cond) { console.error('FAIL', name, extra); process.exitCode = 1; } else ok++; };

// findCuts: an isolated jump is a cut, fast movement (a jump with big neighbours) and small wobbles are not
const times = Array.from({ length: 60 }, (_, i) => i * 50), motion = new Array(60).fill(2);
motion[20] = 80;                                                      // a cut
motion[40] = 60; motion[39] = 40; motion[41] = 45;                    // fast movement: rises and falls
const cuts = findCuts(times, motion);
check('one cut found', cuts.length === 1 && cuts[0].t === 1000, JSON.stringify(cuts));
check('no cuts in calm', findCuts(times, new Array(60).fill(2)).length === 0);

// segmentsOf: a loop of 32 beats of 500 ms (0..16000), cuts at beat 4, 12, 16, 20 (a bit off the grid), and one off the grid (beat 25.5)
const r = { in: 0, out: 16000, grid: { start: 0, period: 500, every: 1 }, source: 'audio' };
const mk = (...beats) => beats.map((b) => ({ t: b * 500 + 20, v: 50 + b }));
const s1 = segmentsOf(mk(4, 12, 16, 20, 25.5), r);
check('parts', s1.segments.map((s) => s.beats).join() === '4,8,4,4,12', s1.segments.map((s) => s.beats).join());
check('total is the loop', s1.total === 32);
check('parts on the grid', s1.segments.every((s, i) => i === 0 || Math.abs(s.from % 500) < 1e-9));
check('parts are in order and touch', s1.segments.every((s, i) => i === 0 || Math.abs(s.from - s1.segments[i - 1].to) < 1e-9) && s1.segments[0].from === 0 && s1.segments.at(-1).to === 16000);
// too short: a cut one beat after another: the weaker goes
const s2 = segmentsOf([{ t: 4000, v: 10 }, { t: 4500, v: 90 }, { t: 9000, v: 30 }], r);
check('short part merged', s2.segments.every((s) => s.beats >= 2), s2.segments.map((s) => s.beats).join());
check('strong cut stays', s2.segments.some((s) => Math.abs(s.from - 4500) < 1e-6) || s2.segments.some((s) => Math.abs(s.to - 4500) < 1e-6));
// no cuts, or only off the grid: one part
check('no cuts is one part', segmentsOf([], r).segments.length === 1);
check('off grid cuts are not used', segmentsOf([{ t: 1250, v: 99 }, { t: 3750, v: 99 }], r).segments.length === 1);
// taps: no even beats, one part
check('taps: one part', segmentsOf(mk(4, 12), { ...r, anchors: [0, 400, 1000] }).segments.length === 1);
// many cuts: at most 9 parts, all at least 2 beats
const many = Array.from({ length: 15 }, (_, i) => ({ t: (2 + 2 * i) * 500, v: 30 + i }));
const s3 = segmentsOf(many, r);
check('at most 9 parts', s3.segments.length <= 9 && s3.segments.length >= 2, String(s3.segments.length));
check('each part >= 2 beats', s3.segments.every((s) => s.beats >= 2));
check('total kept', s3.total === 32);
// a loop that starts off the grid starts at its first hit
const s4 = segmentsOf(mk(8), { ...r, in: 130 });
check('starts at the first hit', s4.segments[0].from === 500);

// orders
check('orderCount', orderCount(1) === 1 && orderCount(4) === 24 && orderCount(6) === 720);
check('arrangement 0 is as shot', arrangement(5, 0).join() === '0,1,2,3,4');
check('arrangement last is reversed', arrangement(4, 23).join() === '3,2,1,0');
for (const k of [2, 3, 4, 5, 6]) {
  const n = orderCount(k), seen = new Set(), starts = new Set();
  for (let p = 0; p < n; p++) { const a = arrangement(k, rankOfPass(k, p)); seen.add(a.join()); starts.add(a[0]); if (new Set(a).size !== k) check('order is a permutation', false); }
  check(`all ${n} orders come before one repeats (k=${k})`, seen.size === n);
  check(`passes start with different parts (k=${k})`, starts.size === k);
  check(`stride coprime (k=${k})`, strideFor(n) >= 1 && strideFor(n) < Math.max(2, n));
}
check('pass 0 is as shot', arrangement(6, rankOfPass(6, 0)).join() === '0,1,2,3,4,5');
check('negative pass works', arrangement(4, rankOfPass(4, -1)).length === 4);
// consecutive passes: different
let same = 0; for (let p = 0; p < 50; p++) if (arrangement(6, rankOfPass(6, p)).join() === arrangement(6, rankOfPass(6, p + 1)).join()) same++;
check('consecutive passes differ', same === 0);

// clipTimeIn: parts 0 (0..2000, 4 beats), 1 (2000..6000, 8 beats) played 1 then 0
const segs = [{ from: 0, to: 2000, beats: 4 }, { from: 2000, to: 6000, beats: 8 }];
check('time in order 1,0 at 0', clipTimeIn(segs, [1, 0], 0) === 2000);
check('time in order 1,0 at 4', clipTimeIn(segs, [1, 0], 4) === 4000);
check('time in order 1,0 at 8', clipTimeIn(segs, [1, 0], 8) === 0);
check('time in order 1,0 at 10', clipTimeIn(segs, [1, 0], 10) === 1000);
check('time in as shot', clipTimeIn(segs, [0, 1], 6) === 3000);


// trimLoop: a cut just before the end of the loop, or just after the start, is where the loop ends / starts
const rl = { in: 0, out: 16000, grid: { start: 0, period: 500, every: 1 }, source: 'audio' };
check('cut 1 beat before the end: loop ends there', trimLoop([{ t: 15020, v: 50 }], rl).out === 15000);
check('cut 1 beat after the start: loop starts there', trimLoop([{ t: 520, v: 50 }], rl).in === 500);
check('cuts far from the ends: nothing', trimLoop([{ t: 8020, v: 50 }], rl) === rl);
check('off-grid cut near the end: nothing', trimLoop([{ t: 15250, v: 50 }], rl) === rl);
check('taps: nothing', trimLoop([{ t: 15020, v: 50 }], { ...rl, anchors: [0, 500, 1000, 1500, 2000, 2600] }).out === 16000);
const tl = trimLoop([{ t: 520, v: 50 }, { t: 15020, v: 50 }], rl);
check('both ends', tl.in === 500 && tl.out === 15000 && Math.abs((tl.out - tl.in) / 500 - 29) < 1e-9);
check('parts of a trimmed loop add up', segmentsOf([{ t: 8020, v: 60 }], tl).total === 29);


// findCuts with a threshold X: neighbouring pictures that differ by more than X (and stand out from what is around them)
const tms = Array.from({ length: 40 }, (_, i) => i * 33), mot = tms.map(() => 2); mot[10] = 40; mot[20] = 18; mot[30] = 60; mot[31] = 50;
check('threshold 30: the 40 and the 60/50 pair (60 is the peak)', JSON.stringify(findCuts(tms, mot, { threshold: 30, iso: 1 }).map((c) => c.t)) === JSON.stringify([330, 990]));
check('threshold 10: also the 18', findCuts(tms, mot, { threshold: 10, iso: 1 }).length === 3);
check('threshold 50: only the 60', findCuts(tms, mot, { threshold: 50, iso: 1 }).map((c) => c.t).join() === '990');
check('fast movement (60 next to 50) is not a cut when it must stand out', findCuts(tms, mot, { threshold: 30, iso: 2.5 }).map((c) => c.t).join() === '330');

// the cut grid of its own: cuts that do not follow the beat
const rf = { in: 0, out: 16000, grid: { start: 0, period: 500, every: 1 }, source: 'audio' };
const off = [{ t: 3230, v: 50 }, { t: 7810, v: 70 }, { t: 12090, v: 40 }];
check('beat mode: off-beat cuts are ignored', segmentsOf(off, rf).segments.length === 1);
const fr = segmentsFree(off, rf);
check('own grid: every cut is kept where it is', fr.segments.length === 4 && fr.segments[1].from === 3230 && fr.segments[2].from === 7810 && fr.segments[3].from === 12090);
check('own grid: the parts add up to the loop', Math.abs(fr.segments.reduce((s, x) => s + x.beats, 0) - fr.total) < 1e-9 && fr.total === 32);
check('own grid: beats are not whole numbers', Math.abs(fr.segments[0].beats - 6.46) < 1e-9);
check('own grid: too close cut gives way to the stronger', segmentsFree([{ t: 5000, v: 30 }, { t: 5300, v: 80 }], rf).segments.map((s) => s.from).join() === '0,5300');
check('own grid: a cut set by hand (999) stays', segmentsFree([{ t: 5000, v: 999 }, { t: 5300, v: 80 }], rf).segments[1].from === 5000);
check('own grid: at most MAX_PARTS parts', segmentsFree(Array.from({ length: 20 }, (_, i) => ({ t: 800 * (i + 1), v: i })), rf).segments.length === 9);
check('own grid: works for taps (anchors) too', segmentsFree(off, { ...rf, anchors: [0, 500, 1100, 1500, 2100, 2500] }).segments.length >= 2);
check('own grid: the order maths still plays through', (() => { const k = fr.segments.length, o = arrangement(k, 5); return Math.abs(clipTimeIn(fr.segments, o, 0) - fr.segments[o[0]].from) < 1e-9; })());
const pf = partsFor(off, rf, 'own'), pb = partsFor(off, rf, 'beat');
check('partsFor own / beat', pf.parts.segments.length === 4 && pb.parts.segments.length === 1);
check('own grid trims the loop to a cut near the end', partsFor([{ t: 15180, v: 70 }], rf, 'own').rhythm.out === 15180 && partsFor([{ t: 15180, v: 70 }], rf, 'beat').rhythm.out === 16000);
check('on the beat count', onBeatCount([{ t: 1010 }, { t: 1260 }, { t: 3000 }], rf) === 2);

// cuts that sit a little after the kick (the editors of these clips do that): an offset moves the grid the cuts are measured against
const ro = { in: 0, out: 16000, grid: { start: 0, period: 500, every: 1 }, source: 'audio' };
const late = [{ t: 2070, v: 50 }, { t: 6070, v: 50 }, { t: 10070, v: 50 }];                 // 70 ms after beats 4, 12, 20
check('late cuts are off the beat grid (0.14 beat is outside 0.15? no: just inside) with no offset', segmentsOf(late, ro).segments.length === 4);
const late2 = late.map((c) => ({ ...c, t: c.t + 40 }));                                      // 110 ms after = 0.22 beat: too far
check('cuts 0.22 beat late are ignored without an offset', segmentsOf(late2, ro).segments.length === 1);
const so = segmentsOf(late2, ro, { offset: 110 });
check('with the offset they are parts, and the parts start exactly at the cut', so.segments.length === 4 && so.segments[1].from === 2110 && so.segments[2].from === 6110 && so.segments[3].from === 10110, JSON.stringify(so.segments.map((s) => s.from)));
check('the lengths are whole beats', so.segments.every((s) => Number.isInteger(s.beats)) && so.total === 32);
check('onBeatCount with the offset', onBeatCount(late2, ro) === 0 && onBeatCount(late2, ro, 0.17, 110) === 3);
check('cutPhase finds the offset', cutPhase(late2, ro).offset === 110 && cutPhase(late2, ro).spread === 0);
check('cutPhase: before the beat is negative', cutPhase([{ t: 1920 }, { t: 3925 }, { t: 5915 }], ro).offset < 0);
check('cutPhase of nothing', cutPhase([], ro).n === 0);
check('trimLoop with the offset moves the end to the cut', trimLoop([{ t: 15110, v: 70 }], ro, { offset: 110 }).out === 15110 && trimLoop([{ t: 15110, v: 70 }], ro).out === 16000);
// the 47 seconds
check('novelty number', NOVELTY_SEC === 47);
check('6 parts of an 8 s loop are fresh for long', freshFor(6, 8).enough && freshFor(6, 8).orders === 720);
check('1 part is not', !freshFor(1, 8).enough);

// the real scan, when there is one: parts are found where the clips are cut on the music
const file = new URL('../clips/clips.full.json', import.meta.url);
if (existsSync(file)) {
  const db = JSON.parse(readFileSync(file, 'utf8')).clips; let multi = 0, parts = 0;
  for (const c of Object.values(db)) {
    const rr = c.rhythms[c.active || 0]; if (!rr) continue;                                  // a clip whose rhythm was deleted in the lab
    const cs = findCuts(c.picture.times, c.picture.motion), sg = segmentsOf(cs, rr);
    if (!sg.segments.every((s) => s.beats >= 1 && s.to > s.from)) check('real parts valid', false, c.file);
    if (sg.segments.length > 1) { multi++; parts += sg.segments.length; }
  }
  check('real: some clips have parts', multi >= 5, String(multi));
  console.log(`real clips: ${multi} of ${Object.keys(db).length} are made of several parts (${parts} parts)`);
}
// cutModeOf: the beat grid unless the cuts do not follow it; cutRhythm: the period the cuts have of their own
{
  const r = { in: 0, out: 8000, grid: { start: 0, period: 500, every: 1 } };
  const on = [1000, 1500, 2500, 3000, 4000].map((t) => ({ t })), off = [1130, 1760, 2290, 3080, 3610, 4400].map((t) => ({ t }));
  check('auto: cuts on the beat -> beat grid', cutModeOf(on, r) === 'beat'); check('auto: cuts off the beat -> own grid', cutModeOf(off, r) === 'own');
  check('set mode wins', cutModeOf(off, r, 'beat') === 'beat' && cutModeOf(on, r, 'own') === 'own'); check('too few cuts to tell', cutModeOf(off.slice(0, 3), r) === 'beat');
  check('partsFor follows the automatic mode', partsFor(off, r).parts.segments.length > 1);
  const melody = [800, 1580, 2360, 3140, 3920, 4700, 5480].map((t) => ({ t })), q = cutRhythm(melody);
  check('cutRhythm period', Math.abs(q.period - 780) <= 12, q.period); check('cutRhythm fit', q.fit > 0.95); check('cutRhythm needs 5 cuts', cutRhythm(melody.slice(0, 4)) === null);
}
// phrases: shots of at least a bar, every cut on beat 1
{
  const mk = (list) => { let t = 0; const segments = list.map((b) => { const s = { from: t * 500, to: (t + b) * 500, beats: b }; t += b; return s; }); return { segments, total: t }; };
  const ph = phrases(mk([1, 1, 2, 4, 1.3, 2.7, 4, 2, 2, 4, 4, 4]), 32), ends = (p) => { let a = 0; return p.segments.map((s) => (a += s.beats)); };
  check('phrases: every shot is at least a bar', ph.segments.every((s) => s.beats >= 4), JSON.stringify(ph.segments.map((s) => s.beats)));
  check('phrases: the cuts fall on beat 1 and the loop is whole', ends(ph).every((e) => e % 4 === 0) && ph.total === 32 && ends(ph).at(-1) === 32, ends(ph));
  check('phrases: the clip is still played from start to end, in order', ph.segments[0].from === 0 && ph.segments.at(-1).to === 32 * 500 && ph.segments.every((s, i) => i === 0 || s.from === ph.segments[i - 1].to));
  check('phrases: no shot is stretched beyond 0.6x..1.7x', ph.segments.every((s) => { const n = (s.to - s.from) / 500; return s.beats / n > 0.6 && s.beats / n < 1.7; }));
  check('phrases: a loop that is one shot after joining is not rearranged', phrases(mk([1, 1, 1]), 3) === null && phrases(mk([2, 2]), 4) === null);
  const half = phrases(mk([1, 1, 2, 4]), 8, { min: 2 }); check('phrases: two beats at least, not snapped to bars', half.segments.every((s) => s.beats >= 2) && half.segments.length >= 2, JSON.stringify(half));
  check('phrases: a loop that is not whole bars keeps its lengths (sum is the loop)', Math.abs(phrases(mk([2, 3, 5]), 10).segments.reduce((s, x) => s + x.beats, 0) - 10) < 1e-9);
}
console.log(`${ok} checks passed`);
