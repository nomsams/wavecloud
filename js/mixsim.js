// What a mix will sound like, estimated from the waveform data of both songs and the knobs of the mix: how loud the sum is, how much bass
// there is, and where something is wrong. DOM-free: the Mix lab draws it, and the same code can be run over the whole library to find the
// weak spots of the planner. It is an estimate (three bands per song, from the .wcdata detail), not a rendering of the audio.

// the detail bytes are (amplitude / 99th percentile of the band) ^ 0.65
const AMP = Float32Array.from({ length: 256 }, (_, v) => Math.pow(v / 255, 1 / 0.65));
const BAND_HZ = [70, 900, 7000], WEIGHT = [0.45, 0.4, 0.15];       // where a band sits, and how much of the loudness it usually carries
const db2amp = (d) => (d == null ? 1 : d <= -40 ? 0 : Math.pow(10, d / 20));

/** mean [overall, low, mid, high] amplitude of a song between two times (0 outside the song) */
function bands(det, t0, t1) {
  const i0 = Math.floor(t0 * det.perSec), i1 = Math.max(i0 + 1, Math.ceil(t1 * det.perSec)), d = det.data, out = [0, 0, 0, 0];
  for (let i = i0; i < i1; i++) {
    if (i < 0 || i >= det.cols) continue;
    for (let k = 0; k < 4; k++) out[k] += AMP[d[i * 4 + k]];
  }
  for (let k = 0; k < 4; k++) out[k] /= i1 - i0;
  return out;
}

/** what one deck puts out: { level, bass, gain } for the band levels b and the knob state c (as mixCurves gives it) */
function deck(b, c = {}) {
  const gain = (c.cf ?? 1) * (c.vol ?? 1) * (c.trim ?? 1), eq = [db2amp(c.lo), db2amp(c.mi), db2amp(c.hi)];
  const hp = c.hp ?? 20, lp = c.lp ?? 20000;
  let full = 0, left = 0, bass = 0;
  for (let k = 0; k < 3; k++) {
    const f = BAND_HZ[k], g = eq[k] / Math.sqrt((1 + Math.pow(hp / f, 4)) * (1 + Math.pow(f / lp, 4)));
    full += WEIGHT[k] * b[k + 1] * b[k + 1];
    left += WEIGHT[k] * (b[k + 1] * g) * (b[k + 1] * g);
    if (!k) bass = gain * b[1] * g;
  }
  return { level: gain * b[0] * (full > 1e-9 ? Math.sqrt(left / full) : 0), bass, gain };
}

const bassCache = new WeakMap();
/** how much low band a song has where it is full (the 75th percentile of its 2 s stretches): "100 % bass" of that song */
export function fullBass(det) {
  let v = bassCache.get(det);
  if (v) return v;
  const all = [];
  for (let t = 0; t + 2 <= det.cols / det.perSec; t += 2) all.push(bands(det, t, t + 2)[1]);
  all.sort((x, y) => x - y);
  v = all[Math.floor(all.length * 0.75)] || 0.1;
  bassCache.set(det, v);
  return v;
}

// 'by' says who is to blame: the knobs (the mix hides or doubles something) or the songs (nothing to hide there: another start would help)
export const PROBLEMS = {
  gap: { text: 'The mix takes the bass away', by: 'knobs' }, early: { text: 'The bass is swapped before the new song has any', by: 'knobs' }, double: { text: 'Two basses at once', by: 'knobs' }, dip: { text: 'The mix turns the level down', by: 'knobs' },
  bump: { text: 'It gets too loud', by: 'knobs' }, voices: { text: 'Two voices at once', by: 'knobs' }, thin: { text: 'Neither song has bass here', by: 'songs' },
};

/**
 * @param o.detA, o.detB   the .wcdata detail of the two songs
 * @param o.timeA, o.timeB time in the song (s) at x bars into the mix
 * @param o.curves         knob state at x: { o, n } in the shape of mixCurves()
 * @param o.from, o.to     first and last bar of the mix
 * @param o.sw             the bar of the bass swap (before it the old song is expected to carry the bass, after it the new one)
 * @param o.trimB          loudness match of the new song
 * @param o.vxA, o.vxB     voice strings (one digit per second), optional
 * @returns { x, level (dB: the sum against what the songs would give with the knobs at rest), bass (1 = full), a, b (bass of each),
 *            problems: [{ kind, from, to, worst }] }
 */
export function simulate({ detA, detB, timeA, timeB, curves, from, to, sw = (from + to) / 2, trimB = 1, vxA, vxB, step = 0.25 }) {
  const fa = fullBass(detA), fb = fullBass(detB);
  const voiced = (s, t) => !!s && t >= 0 && t < s.length && s.charCodeAt(Math.floor(t)) - 48 >= 4;
  const out = { x: [], level: [], bass: [], a: [], b: [], problems: [] }, flags = [];
  for (let x = from; x < to - 1e-6; x += step) {
    const c = curves(x + step / 2), tA = timeA(x), tB = timeB(x);
    const sa = bands(detA, tA, timeA(x + step)), sb = bands(detB, tB, timeB(x + step));
    const A = deck(sa, c.o), B = deck(sb, { trim: trimB, ...c.n }), rawA = deck(sa), rawB = deck(sb, { trim: trimB });
    // what the songs offer here with the knobs at rest: the old one until the middle of the mix, then whichever has more
    const p = Math.min(1, Math.max(0, (x - from) / Math.max(step, to - from)));
    const offer = Math.max(rawA.level * Math.min(1, 2 * (1 - p)), rawB.level * Math.min(1, 2 * p));
    const level = 20 * Math.log10(Math.max(Math.hypot(A.level, B.level), 1e-4) / Math.max(offer, 1e-3));
    const ba = A.bass / fa, bb = B.bass / (fb * trimB), bass = Math.hypot(ba, bb), ra = rawA.bass / fa, rb = rawB.bass / (fb * trimB);
    const owner = x < sw ? ra : rb;                                   // whose bass should be there now
    out.x.push(x); out.level.push(level); out.bass.push(bass); out.a.push(ba); out.b.push(bb);
    flags.push({
      gap: owner > 0.55 && bass < 0.5 * owner && !(x >= sw - 1 && x < sw),      // (the last bar before the swap may thin out: the breath before the drop)
      early: x >= sw && rb < 0.3 && ra > 0.55 && bass < 0.35,
      thin: Math.max(ra, rb) < 0.2,
      double: ba > 0.6 && bb > 0.6,
      dip: offer > 0.1 && level < -4,
      bump: offer > 0.1 && level > 4,
      voices: voiced(vxA, tA) && voiced(vxB, tB) && A.gain > 0.35 && B.gain > 0.35,
    });
  }
  // a problem is something that lasts a bar or more (shorter moments are the breathing of the music)
  const need = Math.max(1, Math.round(1 / step));
  for (const kind of Object.keys(PROBLEMS)) {
    for (let i = 0; i < flags.length;) {
      if (!flags[i][kind]) { i++; continue; }
      let j = i, miss = 0, last = i, hits = 0, worst = 0;
      while (j < flags.length && miss < 2) {                           // (one quiet beat does not end it)
        if (flags[j][kind]) { last = j; hits++; miss = 0; worst = Math.max(worst, kind === 'dip' || kind === 'bump' ? Math.abs(out.level[j]) : 0); } else miss++;
        j++;
      }
      if (hits >= need) out.problems.push({ kind, from: out.x[i], to: out.x[last] + step, worst: Math.round(worst * 10) / 10 });
      i = j;
    }
  }
  out.problems.sort((p, q) => p.from - q.from);
  return out;
}
