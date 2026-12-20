// node tools/test-clipsplit.mjs - where a long video is cut: three made-up songs (other tempo and other sound each, a gap before the third)
// have their two changes found, a song on its own has none, the places merge with the picture cuts, and the parts are what lies between them
import assert from 'node:assert/strict';
import { bandFrames, audioChanges, quietSpots, splitPoints, partsOf, tempoGap, HOP } from '../js/clipsplit.js';

let ran = 0;
const test = (name, fn) => { fn(); ran++; console.log('ok  ', name); };
const SR = 11025;
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

/** a song: a kick, a hat or a snare on the off beat, and a tone (its pitch and brightness make the sound of it) */
function song(secs, bpm, { tone, bright, kick = 55 }) {
  const n = Math.floor(secs * SR), x = new Float32Array(n), beat = 60 / bpm;
  for (let i = 0; i < n; i++) {
    const t = i / SR, ph = (t % beat) / beat, off = ((t + beat / 2) % beat) / beat;
    x[i] = 0.6 * Math.exp(-ph * 9) * Math.sin(2 * Math.PI * kick * (t % beat) * (1 + 2 * Math.exp(-ph * 20)))
      + bright * 0.25 * Math.exp(-off * 25) * rnd() + 0.12 * Math.sin(2 * Math.PI * tone * t) + 0.08 * Math.sin(2 * Math.PI * tone * 3.01 * t) * bright;
  }
  return x;
}
const join = (...parts) => { const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const A = song(50, 100, { tone: 220, bright: 0.3 }), B = song(50, 128, { tone: 330, bright: 1.2, kick: 48 }), gap = new Float32Array(Math.floor(3 * SR)), C = song(50, 150, { tone: 147, bright: 2.5, kick: 62 });
const stream = join(A, B, gap, C);

test('three songs: the two changes are found within three seconds, and nothing else', () => {
  const { rows, loud } = bandFrames(stream, SR), found = audioChanges(rows, { loud }).map((c) => c.t);
  assert.equal(found.length, 2, 'found ' + found);
  assert.ok(Math.abs(found[0] - 50) < 3, 'first at ' + found[0]); assert.ok(Math.abs(found[1] - 101.5) < 4.5, 'second at ' + found[1]);
});
test('one song on its own has no change', () => {
  const { rows, loud } = bandFrames(join(A, A, A), SR); assert.equal(audioChanges(rows, { loud }).length, 0);
});
test('the gap between two songs is a quiet spot', () => {
  const { loud } = bandFrames(stream, SR), q = quietSpots(loud);
  assert.ok(q.some((s) => Math.abs(s.t - 101.5) < 2 && s.len >= 2), JSON.stringify(q));
});
test('tempo gap ignores octaves', () => {
  assert.ok(tempoGap(87, 174) < 0.01); assert.ok(tempoGap(128, 85.3) < 0.01); assert.ok(tempoGap(128, 170.7) < 0.01); assert.ok(tempoGap(100, 128) > 0.04); assert.equal(tempoGap(0, 120), 0);
});
test('places within three seconds of each other are one place, with all their kinds; places near the ends are dropped', () => {
  const p = splitPoints({ changes: [{ t: 50, strength: 3 }], quiet: [{ t: 51, depth: 20, len: 2 }], cuts: [52, 80, 0.5], duration: 120, tempo: [{ t: 30, bpm: 100, conf: 0.8 }, { t: 70, bpm: 128, conf: 0.8 }] });
  assert.equal(p.length, 2); assert.equal(p[0].kind, 'song+quiet+cut'); assert.equal(p[0].t, 52); assert.equal(p[1].kind, 'cut');
  assert.equal(p[0].bpmBefore, 100); assert.equal(p[0].bpmAfter, 128); assert.ok(p[0].tempoChange);
});
test('parts: what lies between the places, short ones joined to their neighbour, only the kinds asked for', () => {
  const pts = [{ t: 10, kind: 'cut' }, { t: 12, kind: 'song' }, { t: 60, kind: 'song+cut' }];
  assert.deepEqual(partsOf(pts, 100), [{ from: 0, to: 10 }, { from: 10, to: 12 }, { from: 12, to: 60 }, { from: 60, to: 100 }]);
  assert.deepEqual(partsOf(pts, 100, { minLen: 5 }), [{ from: 0, to: 12 }, { from: 12, to: 60 }, { from: 60, to: 100 }]);
  assert.deepEqual(partsOf(pts, 100, { kinds: ['cut'] }), [{ from: 0, to: 10 }, { from: 10, to: 60 }, { from: 60, to: 100 }]);
  assert.deepEqual(partsOf([], 100), [{ from: 0, to: 100 }]);
});
test('a stretch shorter than the window gives no frames and no crash', () => {
  const { rows } = bandFrames(new Float32Array(1000), SR); assert.equal(rows.length, 0); assert.deepEqual(audioChanges(rows), []);
  assert.equal(HOP, 0.5);
});
console.log(`${ran} checks passed`);
