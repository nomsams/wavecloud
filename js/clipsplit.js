// Where to cut a long video into parts: a stream with several songs has no single tempo, so it is cut where the sound changes (a new song:
// another sound and often another tempo, a dip in loudness between two) and where the picture cuts. Pure functions, no files: the finder
// in tools/split-points.mjs reads the video and gives these the numbers.
//   bandFrames(x, sr)            the sound as a row of band levels every half second
//   audioChanges(frames, ...)    the places where the sound before is not the sound after, with how sure it is
//   quietSpots(frames)           dips in loudness (the gap between two songs)
//   tempoChange(...)             how much the tempo differs before and after a place (octaves ignored: 87 and 174 are the same tempo)
//   splitPoints(...)             all of it put together with the picture cuts, one list of places
//   partsOf(points, duration)    the parts between the places

export const HOP = 0.5;                                  // seconds per sound frame
const BANDS = 24, FFT = 2048;

function fftInPlace(re, im) {                            // radix 2, in place
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** log levels (dB) of 24 bands from 60 Hz to a bit under half the rate, every HOP seconds (four short windows averaged), plus the loudness */
export function bandFrames(x, sr) {
  const top = Math.min(5000, sr / 2 * 0.9), edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round(((60 * Math.pow(top / 60, i / BANDS)) * FFT) / sr));
  for (let i = 1; i <= BANDS; i++) if (edges[i] <= edges[i - 1]) edges[i] = edges[i - 1] + 1;
  const win = Float64Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT - 1))), re = new Float64Array(FFT), im = new Float64Array(FFT);
  const n = Math.floor(x.length / sr / HOP), out = [], loud = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    const acc = new Float64Array(BANDS); let e = 0;
    for (let w = 0; w < 4; w++) {
      const start = Math.floor((f * HOP + (w * HOP) / 4) * sr);
      if (start + FFT > x.length) break;
      for (let i = 0; i < FFT; i++) { re[i] = x[start + i] * win[i]; im[i] = 0; }
      fftInPlace(re, im);
      for (let b = 0; b < BANDS; b++) { let s = 0; for (let k = edges[b]; k < edges[b + 1]; k++) s += re[k] * re[k] + im[k] * im[k]; acc[b] += s / (edges[b + 1] - edges[b]); e += s; }
    }
    const row = new Float64Array(BANDS); for (let b = 0; b < BANDS; b++) row[b] = 10 * Math.log10(acc[b] / 4 + 1e-9);
    out.push(row); loud[f] = 10 * Math.log10(e / 4 + 1e-9);
  }
  return { rows: out, loud };
}

// the frames in [a, b) that are not near silence (a gap would otherwise be the loudest "change" there is and blow up the spread)
const live = (loud, a, b) => { let top = -Infinity; for (let i = a; i < b; i++) top = Math.max(top, loud[i]); const keep = []; for (let i = a; i < b; i++) if (loud[i] >= top - 20) keep.push(i); return keep; };
const mean = (rows, idx) => { const m = new Float64Array(BANDS); for (const i of idx) for (let k = 0; k < BANDS; k++) m[k] += rows[i][k]; for (let k = 0; k < BANDS; k++) m[k] /= Math.max(1, idx.length); return m; };
const spread = (rows, idx, m) => { let s = 0; for (const i of idx) for (let k = 0; k < BANDS; k++) s += (rows[i][k] - m[k]) ** 2; return Math.sqrt(s / (Math.max(1, idx.length) * BANDS)); };

/**
 * How different the sound after each frame is from the sound before it: the distance between the two averages (each over `win` seconds) in
 * units of how much the sound moves about inside them. About 1 inside one song, 2 to 4 and more where one ends and another starts.
 */
export function noveltyCurve(rows, win = 12, loud = null) {
  const w = Math.round(win / HOP), out = new Float64Array(rows.length), all = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  for (let t = w; t + w <= rows.length; t++) {
    const ia = loud ? live(loud, t - w, t) : all(t - w, t), ib = loud ? live(loud, t, t + w) : all(t, t + w);
    if (ia.length < 4 || ib.length < 4) continue;
    const a = mean(rows, ia), b = mean(rows, ib);
    let d = 0; for (let k = 0; k < BANDS; k++) d += (a[k] - b[k]) ** 2;
    out[t] = Math.sqrt(d / BANDS) / (0.5 * (spread(rows, ia, a) + spread(rows, ib, b)) + 1);
  }
  return out;
}

/** the peaks of a curve at least `gap` seconds apart and over `level`, strongest first kept: [{ t, v }] */
export function peaksOf(curve, level, gap = 20) {
  const g = Math.round(gap / HOP), cand = [];
  for (let i = 1; i < curve.length - 1; i++) if (curve[i] >= level && curve[i] >= curve[i - 1] && curve[i] > curve[i + 1]) cand.push({ i, v: curve[i] });
  cand.sort((a, b) => b.v - a.v);
  const kept = []; for (const c of cand) if (kept.every((k) => Math.abs(k.i - c.i) >= g)) kept.push(c);
  return kept.sort((a, b) => a.i - b.i).map((c) => ({ t: c.i * HOP, v: c.v }));
}

/** the changes of sound, strongest over `level` (a number of "moves inside a song": 1.4 by default; 2 and more is a sure change), from the two scales 8 and 16 seconds, as { t, strength } */
export function audioChanges(rows, { level = 1.4, gap = 20, loud = null } = {}) {
  const a = noveltyCurve(rows, 8, loud), b = noveltyCurve(rows, 16, loud), c = Float64Array.from(a, (v, i) => Math.sqrt(v * b[i]));          // both scales have to agree
  return peaksOf(c, level, gap).map(({ t, v }) => ({ t, strength: +v.toFixed(2) }));
}

/** dips in loudness well under the level around them that last at least `minSec`: the gap or fade between two songs, as { t, depth, len } (t in the middle) */
export function quietSpots(loud, { minSec = 1.5, drop = 12 } = {}) {
  const out = [], w = Math.round(30 / HOP);
  const med = (a, b) => { const v = Array.from(loud.subarray(Math.max(0, a), Math.min(loud.length, b))).sort((p, q) => p - q); return v[v.length >> 1] ?? 0; };
  let from = -1, ref = 0;
  for (let i = 0; i <= loud.length; i++) {
    const quiet = i < loud.length && loud[i] < med(i - w, i + w) - drop;
    if (quiet && from < 0) { from = i; ref = med(i - w, i + w); }
    if (!quiet && from >= 0) { const len = (i - from) * HOP; if (len >= minSec) out.push({ t: ((from + i) / 2) * HOP, len: +len.toFixed(1), depth: +(ref - Math.min(...loud.subarray(from, i))).toFixed(0) }); from = -1; }
  }
  return out;
}

/**
 * how far apart two tempi are, in octaves, ignoring a doubling or a halving (87 and 174 are the same tempo) and also 3:2 and 4:3 (128, 85 and 171 are the one
 * tempo to a tempo finder: it picks the beat, the triplet or the dotted note): 0 for the same, up to about 0.1 for the furthest apart there is
 */
export function tempoGap(a, b) {
  if (!a || !b) return 0;
  const o = Math.log2(a / b);
  return Math.min(...[0, Math.log2(1.5), Math.log2(4 / 3)].map((q) => { const d = o - q; return Math.abs(d - Math.round(d)); }), ...[Math.log2(1.5), Math.log2(4 / 3)].map((q) => { const d = o + q; return Math.abs(d - Math.round(d)); }));
}

/**
 * Everything together. `changes` from audioChanges, `quiet` from quietSpots, `tempo` as [{ t, bpm, conf }] (the tempo of the stretch around t), `cuts` the picture
 * cuts in seconds. Places that are within `merge` seconds are one place and say what it was: kind 'song' (sound), 'quiet', 'cut' (picture) or several of them
 * joined with '+'. A change of tempo over 4 % across a place makes a sound change count that is a little under the level.
 */
export function splitPoints({ changes = [], quiet = [], tempo = [], cuts = [], duration, merge = 3, near = 8 }) {
  const all = [...changes.map((c) => ({ t: c.t, kind: 'song', strength: c.strength })), ...quiet.map((q) => ({ t: q.t, kind: 'quiet', strength: q.depth / 12 })), ...cuts.map((t) => ({ t, kind: 'cut', strength: 1 }))].sort((a, b) => a.t - b.t);
  const out = [];
  for (const p of all) {
    const last = out[out.length - 1];
    if (last && p.t - last.t < merge) { if (!last.kinds.includes(p.kind)) last.kinds.push(p.kind); if (p.kind === 'cut') last.t = p.t; last.strength = Math.max(last.strength, p.strength); }
    else out.push({ t: p.t, kinds: [p.kind], strength: p.strength });
  }
  const at = (t) => { let best = null; for (const k of tempo) if (k.conf > 0.2 && (!best || Math.abs(k.t - t) < Math.abs(best.t - t))) best = k; return best; };
  return out.filter((p) => p.t > 1 && p.t < duration - 1).map((p) => {
    const before = at(p.t - near - 10), after = at(p.t + near + 10), gap = before && after ? tempoGap(before.bpm, after.bpm) : 0;
    const tempoChange = gap > 0.04, sure = p.kinds.length > 1 || (p.kinds[0] === 'song' && p.strength >= 2) || (p.kinds[0] === 'song' && tempoChange) || p.kinds[0] === 'cut';
    return { t: +p.t.toFixed(2), kind: p.kinds.join('+'), strength: +p.strength.toFixed(2), bpmBefore: before ? Math.round(before.bpm) : 0, bpmAfter: after ? Math.round(after.bpm) : 0, tempoChange, sure };
  });
}

/** the parts between the places (only those of `kinds`, if given, and with `sure` only the sure ones; a part shorter than `minLen` seconds is joined to the one before it): [{ from, to }] */
export function partsOf(points, duration, { kinds = null, minLen = 0, sure = false } = {}) {
  const ts = points.filter((p) => (!kinds || p.kind.split('+').some((k) => kinds.includes(k))) && (!sure || p.sure)).map((p) => p.t);
  const edges = [0, ...ts, duration], parts = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const from = edges[i], to = edges[i + 1];
    if (parts.length && to - from < minLen) parts[parts.length - 1].to = to; else parts.push({ from, to });
  }
  if (parts.length > 1 && parts[0].to - parts[0].from < minLen) { parts[1].from = parts[0].from; parts.shift(); }
  return parts.map((p) => ({ from: +p.from.toFixed(2), to: +p.to.toFixed(2) }));
}
