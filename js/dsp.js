// Audio analysis shared by the build step (Node, tools/build-manifest.mjs) and the browser fallback (spectro-worker.js).
// DOM-free. Input: mono Float32Array + sample rate. Output (all small):
//   spectro   log-frequency magnitude spectrogram, data[col*rows + row], row 0 = lowest frequency
//   key       musical key (note templates on the spectral peaks, see keyPass)
//   bpm       tempo (70-180), beatOffset = time of a beat in seconds (beats at offset + k * 60/bpm), bpmConf
//
// The point of running this at build time: phones never have to decode a whole song just to draw a spectrogram.

import { gridShift } from './gridmap.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// Key profiles: how much each pitch class (relative to the tonic) belongs to a major / minor key.
// Krumhansl-Kessler (1982, listening experiments) and Temperley (2005, from a corpus); a key is scored with both and the scores are averaged,
// which is steadier than either alone (Krumhansl overrates the dominant, Temperley the mediant).
const KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const TP_MAJ = [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0];
const TP_MIN = [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0];

function makeFFT(N, windowed = true) {
  const cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), rev = new Uint32Array(N), win = new Float32Array(N);
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = -Math.sin((2 * Math.PI * i) / N); }
  const bits = Math.log2(N);
  let wsum = 0;
  for (let i = 0; i < N; i++) {
    let r = 0, x = i;
    for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; }
    rev[i] = r;
    win[i] = windowed ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)) : 1;
    wsum += win[i];
  }
  const re = new Float32Array(N), im = new Float32Array(N);
  return {
    N, norm: (wsum * wsum) / 4, re, im,
    /** windowed FFT of x[start .. start+N) into re/im */
    run(x, start) {
      for (let i = 0; i < N; i++) { const s = start + i; re[rev[i]] = s >= 0 && s < x.length ? x[s] * win[i] : 0; im[rev[i]] = 0; }
      for (let size = 2; size <= N; size <<= 1) {
        const half = size >> 1, step = N / size;
        for (let i = 0; i < N; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const a = i + j, b = a + half;
            const tr = re[b] * cosT[k] - im[b] * sinT[k], ti = re[b] * sinT[k] + im[b] * cosT[k];
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
        }
      }
    },
  };
}

function pearson(a, b) {
  const n = a.length; let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/** Score of all 24 keys (0..11 major, 12..23 minor, tonic = index % 12) for a chroma vector, and the best one. */
function detectKey(chroma) {
  const vec = new Array(24);
  for (let t = 0; t < 12; t++) {
    const rot = (p) => p.map((_, i) => p[(i - t + 12) % 12]);
    vec[t] = (pearson(chroma, rot(KK_MAJ)) + pearson(chroma, rot(TP_MAJ))) / 2;
    vec[12 + t] = (pearson(chroma, rot(KK_MIN)) + pearson(chroma, rot(TP_MIN))) / 2;
  }
  let idx = 0;
  for (let i = 1; i < 24; i++) if (vec[i] > vec[idx]) idx = i;
  const mx = Math.max(...chroma) || 1;
  return { idx, name: NOTES[idx % 12] + (idx >= 12 ? ' minor' : ' major'), conf: Math.round(vec[idx] * 100) / 100, vec: vec.map((v) => Math.round(v * 100) / 100), chroma: Array.from(chroma, (v) => Math.round((v / mx) * 100) / 100) };
}

/**
 * Key from the spectral peaks of the whole song: one chroma for everything above 80 Hz and one for the bass alone (below 220 Hz, where the
 * root of the chords sits), each correlated with a plain "which notes belong to the key" template (tonic 3, fifth and third 2, rest of the
 * scale 1). Minor keys get a small head start: most of this music is minor and a relative major shares every note.
 * Adapted from the template detector in recordbox (https://github.com/adamsardo/recordbox, MIT, Copyright (c) 2026 Adam Sardo).
 * On this library it agrees with the Essentia reference on 35 of 41 songs; the Krumhansl/Temperley profiles it replaces got 30.
 */
const TRIAD_MAJ = [3, 0, 1, 0, 2, 1, 0, 2, 0, 1, 0, 1], TRIAD_MIN = [3, 0, 1, 2, 0, 1, 0, 2, 1, 0, 1, 0];
export function keyPass(x, sr) {
  // down to about 11 kHz (four one-pole low-passes against aliasing), then long frames: 1.35 Hz per bin separates bass notes
  const f = Math.max(1, Math.round(sr / 11025)), a = Math.exp((-2 * Math.PI * 3500) / sr), ds = new Float32Array(Math.ceil(x.length / f));
  let s1 = 0, s2 = 0, s3 = 0, s4 = 0;
  for (let i = 0, k = 0; i < x.length; i++) {
    s1 = a * s1 + (1 - a) * x[i]; s2 = a * s2 + (1 - a) * s1; s3 = a * s3 + (1 - a) * s2; s4 = a * s4 + (1 - a) * s3;
    if (i % f === 0) ds[k++] = s4;
  }
  const N = 8192, fft = makeFFT(N), rate = sr / f, hz = rate / N;
  const kLo = Math.max(2, Math.floor(50 / hz)), kHi = Math.min(N / 2 - 2, Math.floor(2000 / hz)), mag = new Float32Array(kHi + 2);
  const frames = [];
  let sC = 0, sS = 0;
  for (let start = 0; start + N <= ds.length; start += 4096) {
    fft.run(ds, start);
    for (let k = kLo - 1; k <= kHi + 1; k++) mag[k] = Math.hypot(fft.re[k], fft.im[k]);
    const pk = [];
    for (let k = kLo; k <= kHi; k++) {
      const l = mag[k - 1], c = mag[k], r = mag[k + 1];
      if (c <= l || c < r || c < 1e-6) continue;
      const freq = (k + (0.5 * (l - r)) / Math.min(l - 2 * c + r, -1e-12)) * hz, p = 69 + 12 * Math.log2(freq / 440);
      pk.push(p, c, freq);
      if (freq >= 100) { const ph = (p - Math.floor(p)) * 2 * Math.PI; sC += c * Math.cos(ph); sS += c * Math.sin(ph); }
    }
    frames.push(pk);
  }
  const tune = sC || sS ? Math.atan2(sS, sC) / (2 * Math.PI) : 0;
  // every frame votes with a normalised chroma, so a loud drop does not outvote the rest of the song
  const full = new Float64Array(12), bass = new Float64Array(12), fr = new Float64Array(12), bs = new Float64Array(12);
  for (const pk of frames) {
    fr.fill(0); bs.fill(0);
    for (let i = 0; i < pk.length; i += 3) {
      const p = pk[i] - tune, near = Math.round(p), dev = Math.abs(p - near);
      if (dev > 0.4) continue;
      const pc = ((near % 12) + 12) % 12, v = pk[i + 1] * (1 - dev / 0.4);
      if (pk[i + 2] < 220) bs[pc] += v;
      if (pk[i + 2] >= 80) fr[pc] += v;
    }
    let sf = 0, sb = 0;
    for (let k = 0; k < 12; k++) { sf += fr[k]; sb += bs[k]; }
    for (let k = 0; k < 12; k++) { if (sf > 1e-9) full[k] += fr[k] / sf; if (sb > 1e-9) bass[k] += bs[k] / sb; }
  }
  const vec = new Array(24), fit = new Array(24);
  for (let t = 0; t < 12; t++) {
    const rot = (p) => p.map((_, i) => p[(i - t + 12) % 12]);
    for (const [mi, prof] of [[0, TRIAD_MAJ], [1, TRIAD_MIN]]) {
      const r = rot(prof), k = t + 12 * mi;
      fit[k] = (pearson(full, r) + 0.45 * pearson(bass, r)) / 1.45;
      vec[k] = fit[k] + (mi * 0.15) / 1.45;
    }
  }
  let idx = 0;
  for (let i = 1; i < 24; i++) if (vec[i] > vec[idx]) idx = i;
  if (!(Math.max(...full) > 0)) return null;                                          // silence: no key
  return { idx, name: NOTES[idx % 12] + (idx >= 12 ? ' minor' : ' major'), fit: fit[idx], vec: vec.map((v) => Math.round(v * 100) / 100) };
}

/** Spectrogram + chroma in one FFT pass. */
function spectrogramPass(x, sr, cols, rows, onProgress) {
  const N = 4096, fft = makeFFT(N), len = x.length, hop = len / cols;
  const fmin = 40, fmax = Math.min(16000, sr * 0.49), ratio = fmax / fmin;
  const lo = new Float32Array(rows), hi = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    lo[r] = (fmin * Math.pow(ratio, (r - 0.5) / (rows - 1)) * N) / sr;
    hi[r] = (fmin * Math.pow(ratio, (r + 0.5) / (rows - 1)) * N) / sr;
  }
  // chroma from the spectral PEAKS (110 Hz - 3.5 kHz): each peak is placed at its exact pitch (parabolic interpolation), so a song that is
  // tuned a little off A440 still lands on the right notes (the tuning is estimated afterwards). (Folding each peak onto the notes it could be
  // a harmonic of, as HPCP does, was tried: on this library it moved a third of the songs a fifth DOWN, because every note then also votes for
  // the note a fifth below it. The key profiles already expect overtones, so the plain peak histogram it is.)
  const kLo = Math.max(2, Math.ceil((110 * N) / sr)), kHi = Math.min(N / 2 - 2, Math.floor((3500 * N) / sr));
  const peakP = [], peakM = [], PERCOL = 14;
  const data = new Uint8Array(cols * rows), pw = new Float32Array(N / 2 + 1), chroma = new Float64Array(12);
  const cand = [];
  const FLOOR = -95, CEIL = -25;
  for (let c = 0; c < cols; c++) {
    fft.run(x, Math.round((c + 0.5) * hop - N / 2));
    for (let k = 0; k <= N / 2; k++) pw[k] = fft.re[k] * fft.re[k] + fft.im[k] * fft.im[k];
    cand.length = 0;
    for (let k = kLo; k <= kHi; k++) if (pw[k] > pw[k - 1] && pw[k] >= pw[k + 1] && pw[k] > 1e-9) cand.push(k);
    if (cand.length) {
      cand.sort((p, q) => pw[q] - pw[p]);
      const top = pw[cand[0]];
      for (let j = 0; j < Math.min(PERCOL, cand.length); j++) {
        const k = cand[j];
        if (pw[k] < top * 0.003) break;                                                 // more than 25 dB below the strongest peak
        const a = Math.log(pw[k - 1] + 1e-12), b = Math.log(pw[k] + 1e-12), g = Math.log(pw[k + 1] + 1e-12), den = a - 2 * b + g;
        const d = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - g)) / den)) : 0;
        peakP.push(69 + 12 * Math.log2((((k + d) * sr) / N) / 440)); peakM.push(Math.pow(pw[k] / top, 0.25));   // level compressed: one loud partial must not decide
      }
    }
    const o = c * rows;
    for (let r = 0; r < rows; r++) {
      let p;
      const a = lo[r], b = hi[r];
      if (b - a < 1) { const m = (a + b) / 2, i = Math.floor(m), f = m - i; p = pw[i] * (1 - f) + pw[Math.min(i + 1, N / 2)] * f; }
      else { const i0 = Math.max(0, Math.ceil(a)), i1 = Math.min(N / 2, Math.floor(b)); let s = 0, n = 0; for (let k = i0; k <= i1; k++) { s += pw[k]; n++; } p = n ? s / n : 0; }
      const db = 10 * Math.log10(p / fft.norm + 1e-12);
      data[o + r] = Math.max(0, Math.min(255, Math.round(((db - FLOOR) / (CEIL - FLOOR)) * 255)));
    }
    if (onProgress && c % 64 === 0) onProgress((c / cols) * 0.7);
  }
  // tuning: where the peaks sit between the semitone lines (circular mean of their fractional pitch, weighted by strength)
  let sC = 0, sS = 0;
  for (let i = 0; i < peakP.length; i++) { const ph = (peakP[i] - Math.floor(peakP[i])) * 2 * Math.PI; sC += peakM[i] * Math.cos(ph); sS += peakM[i] * Math.sin(ph); }
  let tune = Math.atan2(sS, sC) / (2 * Math.PI);                                       // semitones, -0.5 .. 0.5 (0 = A440)
  if (tune > 0.5) tune -= 1;
  for (let i = 0; i < peakP.length; i++) {
    const w = peakM[i];
    const p = peakP[i] - tune, lo = Math.floor(p), f = p - lo;
    chroma[((lo % 12) + 12) % 12] += w * (1 - f); chroma[(((lo + 1) % 12) + 12) % 12] += w * f;
  }
  // The key comes from keyPass; this chroma is kept for harmonic matching, and its profile fit is a second opinion on the confidence.
  const key = detectKey(chroma), kp = keyPass(x, sr);
  if (kp) {
    // confidence: how clearly the winner beats the runner-up, and whether the second opinion lands on the same key or its relative
    const top = [...kp.vec].sort((p, q) => q - p), rel = (i) => (i >= 12 ? ((i % 12) + 3) % 12 : i);
    const agrees = rel(key.idx) === rel(kp.idx);
    key.conf = Math.round(Math.min(0.95, kp.fit < 0.5 ? kp.fit : 0.55 + (top[0] - top[1]) + (agrees ? 0.15 : 0)) * 100) / 100;
    key.idx = kp.idx; key.name = kp.name;
    key.vec = kp.vec.map((v) => Math.round(v * 40) / 100);                            // scaled to the spread harmonyRel is tuned for
  }
  key.tune = Math.round(tune * 100);                                                   // cents
  return { spectro: { cols, rows, fmin, fmax, data }, key };
}

/**
 * Is the tempo off by a ratio like 3:2 or 5:4? The autocorrelation sometimes locks onto a syncopated pattern (a 176 BPM track read as 117).
 * The test: the hits of a song fall on the beats, eighths and sixteenths of its REAL tempo. For each related tempo the onsets are folded onto
 * those three grids (12 s windows, each free to pick its own phase) and the one they cluster on best wins, if it wins clearly. Half and double
 * are not touched here (both grids hold the same hits): the octave check below decides those.
 * @returns the corrected tempo (or bpm0 itself)
 */
export function tempoAlias(x, sr, bpm0, dbg) {
  const B = Math.round(sr * 0.005), n = Math.floor(x.length / B), full = new Float32Array(n), high = new Float32Array(n), low = new Float32Array(n);
  const al = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  let l = 0, prev = 0;
  for (let k = 0; k < n; k++) {
    let sl = 0, sh = 0, sf = 0;
    for (let i = k * B; i < (k + 1) * B; i++) { const v = x[i]; l += al * (v - l); const h = v - prev; prev = v; sl += l * l; sh += h * h; sf += v * v; }
    full[k] = Math.log(1e-4 + Math.sqrt(sf / B)); high[k] = Math.log(1e-4 + Math.sqrt(sh / B)); low[k] = Math.log(1e-4 + Math.sqrt(sl / B));
  }
  const f = new Float32Array(n), at = [], w = [];
  for (let k = 1; k < n; k++) f[k] = Math.max(0, full[k] - full[k - 1]) + Math.max(0, high[k] - high[k - 1]) + Math.max(0, low[k] - low[k - 1]);
  for (let k = 2; k < n - 2; k++) if (f[k] > 0.6 && f[k] > f[k - 1] && f[k] >= f[k + 1] && f[k] > f[k - 2] && f[k] >= f[k + 2]) { at.push((k * B) / sr); w.push(f[k]); }
  const windows = [];
  for (let i = 0; i < at.length;) { let j = i; while (j < at.length && at[j] < at[i] + 12) j++; if (j - i >= 20) windows.push([i, j]); i = j; }
  if (windows.length < 3) return bpm0;
  const coherence = (bpm, div) => {
    const per = windows.map(([i0, i1]) => {
      let best = 0;
      for (let k = -8; k <= 8; k++) {
        const om = (2 * Math.PI * bpm * (1 + k * 0.0006) * div) / 60;
        let c = 0, q = 0, tot = 0;
        for (let i = i0; i < i1; i++) { c += w[i] * Math.cos(om * at[i]); q += w[i] * Math.sin(om * at[i]); tot += w[i]; }
        const r = Math.hypot(c, q) / tot;
        if (r > best) best = r;
      }
      return best;
    }).sort((p, q) => p - q);
    return per[per.length >> 1];
  };
  const score = (bpm) => coherence(bpm, 1) + coherence(bpm, 2) + coherence(bpm, 4);
  const own = score(bpm0);
  let best = bpm0, top = own;
  for (const r of [2 / 3, 3 / 4, 4 / 5, 5 / 4, 4 / 3, 3 / 2]) {
    const b = bpm0 * r;
    if (b < 66 || b > 200) continue;
    const v = score(b);
    if (v > top) { top = v; best = b; }
  }
  if (dbg) dbg.push({ bpm0, own, best, top });
  return top >= 0.18 && top >= 1.4 * own ? best : bpm0;
}

/** Tempo + beat grid from the onset envelope (low band weighted double, so kicks dominate). opts.noOctave keeps the old picker (for comparisons). */
export function rhythmPass(x, sr, onProgress, opts = {}) {
  const N = 1024, hop = 512, fft = makeFFT(N), frames = Math.floor((x.length - N) / hop);
  if (frames < 300) return { bpm: 0, beatOffset: 0, bpmConf: 0 };
  const fps = sr / hop, kLow = Math.floor((300 * N) / sr), kMax = Math.min(N / 2 - 1, Math.floor((5000 * N) / sr));
  const env = new Float32Array(frames), prev = new Float32Array(N / 2);
  for (let f = 0; f < frames; f++) {
    fft.run(x, f * hop);
    let flux = 0;
    for (let k = 1; k <= kMax; k++) {
      const m = Math.sqrt(fft.re[k] * fft.re[k] + fft.im[k] * fft.im[k]), d = m - prev[k];
      if (d > 0) flux += k < kLow ? 2 * d : d;
      prev[k] = m;
    }
    env[f] = Math.sqrt(flux);
    if (onProgress && f % 2000 === 0) onProgress(0.7 + (f / frames) * 0.3);
  }
  // remove the slow trend (0.5 s moving average) and keep only positive peaks
  const w = Math.max(2, Math.round(fps * 0.5)), pre = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) pre[i + 1] = pre[i] + env[i];
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - w), b = Math.min(frames, i + w), m = (pre[b] - pre[a]) / (b - a);
    env[i] = Math.max(0, env[i] - m);
  }
  // autocorrelation over the beat range 70-180 BPM (the base estimate)
  const lmin = Math.floor((60 * fps) / 180), lmax = Math.ceil((60 * fps) / 70);
  const ac = new Float64Array(lmax + 2);
  let zero = 0;
  for (let i = 0; i < frames; i++) zero += env[i] * env[i];
  if (!zero) return { bpm: 0, beatOffset: 0, bpmConf: 0 };
  for (let lag = lmin - 1; lag <= lmax + 1; lag++) { let s = 0; for (let i = 0; i + lag < frames; i++) s += env[i] * env[i + lag]; ac[lag] = s / zero; }
  let best = lmin;
  for (let l = lmin; l <= lmax; l++) if (ac[l] > ac[best]) best = l;
  const half = Math.round(best / 2);
  if (half >= lmin && ac[half] >= 0.85 * ac[best]) best = half;                 // prefer the beat over the bar
  const a = ac[best - 1], b = ac[best], c = ac[best + 1], den = a - 2 * b + c;
  const lag = den ? best + (0.5 * (a - c)) / den : best;
  let bpm0 = (60 * fps) / lag;
  if (!opts.noAlias) bpm0 = tempoAlias(x, sr, bpm0, opts.debugAlias);
  // Octave check. The estimate above can be half or double the tempo you would tap (a 176 BPM drum & bass track read as 88).
  // For each of x0.5, x1, x2: how much stronger are the beats than the points halfway between them? Taken together with a
  // preference for 90-175 BPM, that picks the tempo a person would count.
  let bpmBase = bpm0;
  if (!opts.noOctave) {
    const cands = [bpm0 / 2, bpm0, bpm0 * 2].filter((b) => b >= 66 && b <= 200);
    const stats = cands.map((b) => {
      const P = (60 * fps) / b; let on = -1, at = 0;
      for (let ph = 0; ph < P; ph += 1) {
        let s = 0, n = 0;
        for (let t = ph; t < frames - 2; t += P) { const i = Math.floor(t), fr = t - i; s += env[i] * (1 - fr) + env[i + 1] * fr; n++; }
        s /= n || 1; if (s > on) { on = s; at = ph; }
      }
      let off = 0, n = 0;
      for (let t = at + P / 2; t < frames - 2; t += P) { const i = Math.floor(t), fr = t - i; off += env[i] * (1 - fr) + env[i + 1] * fr; n++; }
      off /= n || 1;
      const ratio = on / (on + off + 1e-9), prior = Math.exp(-0.5 * Math.pow(Math.log2(b / 128) / 0.6, 2));
      return { bpm: b, ratio, prior, score: Math.pow(ratio, 3) * prior };
    });
    let pick = stats[0];
    for (const c of stats) if (c.score > pick.score) pick = c;
    if (opts.debug) opts.debug.push(stats.map((c) => ({ bpm: Math.round(c.bpm * 10) / 10, ratio: Math.round(c.ratio * 100) / 100, prior: Math.round(c.prior * 100) / 100, score: Math.round(c.score * 1000) / 1000 })));
    bpmBase = pick.bpm;
  }
  // refine: pick the tempo + phase whose beat grid collects the most onset energy over the WHOLE song
  let bestScore = -1, bestBpm = bpmBase, bestPhase = 0, mean = 0;
  for (let i = 0; i < frames; i++) mean += env[i];
  mean /= frames;
  for (let bpm = bpmBase - 1.5; bpm <= bpmBase + 1.5; bpm += 0.05) {
    const P = (60 * fps) / bpm;
    for (let ph = 0; ph < P; ph += 1) {
      let s = 0, n = 0;
      for (let t = ph; t < frames - 1; t += P) { const i = Math.floor(t), f = t - i; s += env[i] * (1 - f) + env[i + 1] * f; n++; }
      s /= n;
      if (s > bestScore) { bestScore = s; bestBpm = bpm; bestPhase = ph; }
    }
  }
  // Fine grid: the search above is quantised (0.05 BPM, one frame of phase). A 0.03 BPM error is 0.25 s of drift by the end of a 5 minute
  // song, which is what matters when two songs are lined up near the end of one and the start of the other. So fit the grid again:
  // measure where the beats really fall in short segments (sub-frame), and fit a straight line through those phases (robust, weighted).
  const g = fitGrid(env, fps, bestBpm, bestPhase, opts.debug2);
  /** adds the tempo spread and (when the song leaves the straight grid) the warp points to a result */
  const withWarp = (r) => {
    // Half time: under 95 BPM with drums hitting as hard HALFWAY between the beats as on them, the real count is double (drum & bass is 174,
    // not 87). It matters because bars, phrases and the length of a mix are all counted in beats.
    if (r.bpm && r.bpm < 95 && !opts.noOctave) {
      const acc = beatAccents(x, sr, r.bpm * 2, r.beatOffset);
      if (acc) {
        const sum = [0, 0, 0, 0];
        for (let k = 0; k < acc.n; k++) { sum[k % 2] += acc.low[k]; sum[2 + (k % 2)] += acc.mid[k]; }
        if (sum[1] >= 0.8 * sum[0] || sum[3] >= 0.8 * sum[2]) r.bpm = Math.round(r.bpm * 2000) / 1000;
      }
    }
    r.tempoVar = tempoSpread(env, fps, r.bpm);
    const mp = meterAndPhase(beatAccents(x, sr, r.bpm, r.beatOffset));                          // meter and the accents of the beats of the bar, on the final grid
    if (mp) Object.assign(r, mp);
    if (opts.noWarp) return r;
    const w = warpPoints(env, fps, r.bpm, (r.beatOffset - N / 2 / sr) * fps);
    r.dpGain = Math.round(w.gain * 100) / 100; r.dpRange = Math.round(w.range * 1000) / 1000; r.dpSteady = Math.round((w.steady || 0) * 100) / 100;
    // only where the straight grid demonstrably fails (it fits under 85 % of the song), the path is a steady beat and follows the music much better
    if (w.pts && w.range > 0.025 && w.gain > 1.3 && w.steady >= 0.8 && (r.gridOk ?? 0) < 0.85) {
      // anchor: the shift at the start of the song equals the kick-fitted dIn, the shape comes from the tracker (only the variation matters)
      const base = w.pts[0][1] / fps, toS = (f) => (f * hop) / sr + N / 2 / sr;
      r.wp = w.pts.map(([f, d]) => [Math.round(toS(f) * 100) / 100, Math.round(((d / fps - base) + (r.dIn || 0)) * 1000) / 1000]);
      r.dIn = r.wp[0][1]; r.dOut = r.wp[r.wp.length - 1][1];
    }
    return r;
  };
  const toSec = (fr) => (fr * hop) / sr;
  const out0 = { bpm: g.bpm, off: toSec(g.phase) + N / 2 / sr, dIn: toSec(g.dIn), dOut: toSec(g.dOut), ok: g.ok, gridMs: toSec(g.resid) * 1000 };
  if (!opts.noKick) {
    const k = kickGrid(x, sr, out0.bpm, out0.off);
    if (opts.debug3) opts.debug3.push({ old: out0, kick: k });
    // take the kick grid when the kicks are clearly a pulse of their own and it is close to the grid we had (otherwise something else won)
    if (k && k.ratio >= 2.2 && Math.abs(k.bpm / out0.bpm - 1) < 0.0015 && Math.abs((((k.beatOffset - out0.off) / (60 / out0.bpm)) % 1 + 1.5) % 1 - 0.5) * (60 / out0.bpm) < 0.06 && k.ok >= 0.5) {
      return withWarp({
        bpm: Math.round(k.bpm * 1000) / 1000, beatOffset: Math.round(k.beatOffset * 1000) / 1000, bpmConf: Math.round((bestScore / (mean || 1)) * 100) / 100,
        dIn: Math.round(k.dIn * 1000) / 1000, dOut: Math.round(k.dOut * 1000) / 1000, gridOk: Math.round(k.ok * 100) / 100, gridMs: Math.round(k.resid * 10000) / 10, kick: Math.round(k.ratio * 10) / 10,
      });
    }
  }
  return withWarp({
    bpm: Math.round(g.bpm * 1000) / 1000, beatOffset: Math.round((toSec(g.phase) + N / 2 / sr) * 1000) / 1000, bpmConf: Math.round((bestScore / (mean || 1)) * 100) / 100,
    dIn: Math.round(toSec(g.dIn) * 1000) / 1000, dOut: Math.round(toSec(g.dOut) * 1000) / 1000, gridOk: Math.round(g.ok * 100) / 100, gridMs: Math.round(toSec(g.resid) * 10000) / 10,
  });
}

/**
 * What is hit on every beat, and in which of the beats of the bar: the basis for "which beat is the ONE" and "is this 4/4".
 * Two envelopes in 2 ms blocks: below 130 Hz (kick, bass) and above 1.5 kHz (snare, clap, hats). The accent of a beat is how much
 * louder the 60 ms after the beat are than the 70 ms before it, relative to the level of the two bars around it, so quiet parts count as much as loud ones.
 * @returns per-beat accents { low, mid } (beat k at t0 + k * P) or null
 */
export function beatAccents(x, sr, bpm, beatOffset) {
  const P = 60 / bpm, t0 = ((beatOffset % P) + P) % P, n = Math.floor((x.length / sr - t0) / P) - 1;
  if (n < 32) return null;
  const B = Math.max(8, Math.round(sr * 0.002)), nb = Math.floor(x.length / B), lowE = new Float32Array(nb), midE = new Float32Array(nb);
  const aL = 1 - Math.exp((-2 * Math.PI * 130) / sr), aH = 1 - Math.exp((-2 * Math.PI * 1500) / sr);
  let l1 = 0, l2 = 0, h1 = 0, h2 = 0;
  for (let b = 0; b < nb; b++) {
    let sl = 0, sm = 0;
    for (let i = b * B, e = i + B; i < e; i++) { const v = x[i]; l1 += aL * (v - l1); l2 += aL * (l1 - l2); h1 += aH * (v - h1); h2 += aH * (h1 - h2); const hp = v - h2; sl += l2 * l2; sm += hp * hp; }
    lowE[b] = Math.sqrt(sl / B); midE[b] = Math.sqrt(sm / B);
  }
  const bps = sr / B, mean = (arr, a, b) => { const i = Math.max(0, Math.round(a * bps)), j = Math.min(nb, Math.max(i + 1, Math.round(b * bps))); let q = 0; for (let k = i; k < j; k++) q += arr[k]; return q / (j - i); };
  const low = new Float32Array(n), mid = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const t = t0 + k * P;
    for (const [arr, out] of [[lowE, low], [midE, mid]]) {
      const after = mean(arr, t - 0.005, t + 0.06), before = mean(arr, t - 0.09, t - 0.02), around = mean(arr, t - 4 * P, t + 4 * P) + 1e-5;                // the same for every beat of a bar (two bars around), so a beat is not boosted for being surrounded by quiet
      out[k] = Math.max(0, after - before) / around;
    }
  }
  return { low, mid, n, t0, P };
}

/**
 * From the accents: the meter (beats per bar, 3 or 4) and, for that meter, how strongly each beat of the bar is hit.
 * Meter: the accent of every beat is correlated with itself 3, 4, 6 and 8 beats later; a waltz repeats after 3 and 6, 4/4 after 4 and 8.
 * 4/4 is the prior: 3 needs a clear win. Phases: the average low / mid accent of the beats k = p (mod meter), as shares that sum to 1.
 */
export function meterAndPhase(acc) {
  if (!acc) return null;
  const { low, mid, n } = acc;
  const norm = (a) => { let m = 0; for (let i = 0; i < n; i++) m += a[i]; m /= n || 1; return Array.from(a, (v) => v / (m || 1)); };
  const nl = norm(low), nm = norm(mid), tot = nl.map((v, i) => v + nm[i]);
  let mu = 0; for (const v of tot) mu += v; mu /= n;
  let den = 0; for (const v of tot) den += (v - mu) * (v - mu);
  const r = (l) => { let q = 0; for (let i = 0; i + l < n; i++) q += (tot[i] - mu) * (tot[i + l] - mu); return den ? q / den : 0; };
  const r3 = (r(3) + r(6)) / 2, r4 = (r(4) + r(8)) / 2;
  const meter = r3 > 0.2 && r3 - r4 > 0.1 ? 3 : 4;
  const ph = (a) => { const o = new Array(meter).fill(0), c = new Array(meter).fill(0); for (let k = 0; k < n; k++) { o[k % meter] += a[k]; c[k % meter]++; } const m = o.map((v, i) => v / (c[i] || 1)), s = m.reduce((p, q) => p + q, 0) || 1; return m.map((v) => Math.round((v / s) * 1000) / 1000); };
  return { meter, meterScore: Math.round((r3 - r4) * 100) / 100, phLow: ph(nl), phMid: ph(nm) };
}

/**
 * Dynamic-programming beat tracker (Ellis, "Beat Tracking by Dynamic Programming", 2007).
 * Every frame t gets the best score of a beat sequence that ENDS at t:
 *     C(t) = O(t) + max over tau of [ C(tau) - alpha * ln((t - tau) / P)^2 ]
 * O is the onset strength, P the beat period; the log-squared term charges a gap for being longer or shorter than P (a gap of 2P costs
 * the same as a gap of P/2), alpha ("tightness") says how strictly. The best end is traced back through the stored predecessors.
 * Unlike a fixed grid the path may speed up and slow down, and it bridges quiet bars (a breakdown) by itself.
 * @returns beat positions in frames (fractional: each beat is refined to the peak of the onset envelope around it)
 */
function beatPath(env, fps, bpm, tightness = 60) {
  const n = env.length, P = (60 * fps) / bpm;
  let sd = 0, mu = 0;
  for (let i = 0; i < n; i++) mu += env[i];
  mu /= n;
  for (let i = 0; i < n; i++) sd += (env[i] - mu) * (env[i] - mu);
  sd = Math.sqrt(sd / n) || 1;
  const O = new Float32Array(n);
  for (let i = 0; i < n; i++) O[i] = env[i] / sd;
  const C = new Float64Array(n), back = new Int32Array(n).fill(-1);
  const gMin = Math.max(1, Math.round(P / 2)), gMax = Math.round(2 * P);
  const pen = new Float64Array(gMax + 1);
  for (let g = gMin; g <= gMax; g++) pen[g] = tightness * Math.log(g / P) * Math.log(g / P);
  for (let t = 0; t < n; t++) {
    let best = -1e18, arg = -1;
    for (let g = gMin; g <= gMax && g <= t; g++) { const v = C[t - g] - pen[g]; if (v > best) { best = v; arg = t - g; } }
    if (arg >= 0 && best > 0) { C[t] = O[t] + best; back[t] = arg; } else C[t] = O[t];          // a path with a negative score is not worth continuing: start afresh
  }
  // the best path ends in the last beat period
  let end = Math.max(0, n - Math.round(P)), tail = -1e18;
  for (let t = end; t < n; t++) if (C[t] > tail) { tail = C[t]; end = t; }
  const beats = [];
  for (let t = end; t >= 0; t = back[t]) { beats.push(t); if (back[t] < 0) break; }
  beats.reverse();
  return beats.map((b) => {                                                                       // refine to the peak (parabola through three frames)
    const a = env[Math.max(0, b - 1)], m = env[b], c = env[Math.min(n - 1, b + 1)], den = a - 2 * m + c;
    return b + (den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0);
  });
}

/**
 * Tempogram: the tempo in every 12 s stretch of the song (autocorrelation of the onset envelope around the tempo we have, +-12 %), as a
 * time series. Returns the spread of the local tempo in percent (p90 - p10 over the median): a machine-made song is ~0.1 %, a live
 * drummer 1-3 %, and a song that speeds up or has a half-time part is way more.
 */
function tempoSpread(env, fps, bpm) {
  const W = Math.round(12 * fps), H = Math.round(4 * fps), P = (60 * fps) / bpm, lmin = Math.floor(P * 0.88), lmax = Math.ceil(P * 1.12), loc = [];
  for (let a = 0; a + W <= env.length; a += H) {
    let e0 = 0; for (let i = a; i < a + W; i++) e0 += env[i] * env[i];
    if (e0 < 1e-6) continue;
    let best = lmin, bv = -1; const ac = new Float64Array(lmax + 2);
    for (let l = lmin - 1; l <= lmax + 1; l++) { let q = 0; for (let i = a; i + l < a + W; i++) q += env[i] * env[i + l]; ac[l] = q; if (l >= lmin && l <= lmax && q > bv) { bv = q; best = l; } }
    const A = ac[best - 1], B = ac[best], Cc = ac[best + 1], den = A - 2 * B + Cc;
    loc.push((60 * fps) / (den < 0 ? best + (0.5 * (A - Cc)) / den : best));
  }
  if (loc.length < 4) return 0;
  loc.sort((x, y) => x - y);
  const q = (p) => loc[Math.min(loc.length - 1, Math.floor(p * loc.length))];
  return Math.round(((q(0.9) - q(0.1)) / q(0.5)) * 1000) / 10;
}

/**
 * Warp points: where the real beats sit relative to the straight grid (bpm, first beat at 'off' seconds), as [time, shift] pairs every ~8 beats.
 * The tracker's beats give the shape, medians over 8 beats take out single bad beats. Returned only when the song really leaves the straight
 * grid (shift range over 25 ms) AND following the beats collects clearly more onset energy than the straight grid (otherwise the "beats" are noise).
 */
function warpPoints(env, fps, bpm, offFrames, shiftStartSec = 0) {
  const P = (60 * fps) / bpm, beats = beatPath(env, fps, bpm);
  if (beats.length < 32) return { wp: null, gain: 0, range: 0 };
  const at = (t) => { const i = Math.floor(t); if (i < 0 || i >= env.length - 1) return 0; const f = t - i; return env[i] * (1 - f) + env[i + 1] * f; };
  const dev = [];                                                                                 // [frame, deviation in frames] for beats near the grid
  for (const b of beats) {
    const k = Math.round((b - offFrames) / P), d = b - (offFrames + k * P);
    if (Math.abs(d) < 0.45 * P) dev.push([b, d]);
  }
  if (dev.length < 32) return { wp: null, gain: 0, range: 0 };
  const pts = [];
  for (let i = 0; i + 4 <= dev.length; i += 8) {
    const seg = dev.slice(i, i + 8), ds = seg.map((p) => p[1]).sort((x, y) => x - y), ts = seg.map((p) => p[0]).sort((x, y) => x - y);
    pts.push([ts[ts.length >> 1], ds[ds.length >> 1]]);
  }
  // onset energy at the beats of the straight grid vs of the warped grid
  const warpAt = (t) => { if (t <= pts[0][0]) return pts[0][1]; for (let j = 1; j < pts.length; j++) if (t <= pts[j][0]) { const u = (t - pts[j - 1][0]) / (pts[j][0] - pts[j - 1][0]); return pts[j - 1][1] * (1 - u) + pts[j][1] * u; } return pts[pts.length - 1][1]; };
  let eS = 0, eW = 0;
  for (let k = Math.ceil(-offFrames / P); offFrames + k * P < env.length - 2; k++) { const t = offFrames + k * P; if (t < 0) continue; eS += at(t); eW += at(t + warpAt(t)); }
  const gain = eS > 0 ? eW / eS : 1;
  const ds = pts.map((p) => p[1]), range = (Math.max(...ds) - Math.min(...ds)) / fps;
  // is the path a steady beat or a scatter? the share of gaps between its beats within 12 % of the beat period
  let good = 0;
  for (let i = 1; i < beats.length; i++) if (Math.abs((beats[i] - beats[i - 1]) / P - 1) < 0.12) good++;
  return { pts, warpAt, gain, range, P, steady: good / (beats.length - 1) };
}

/**
 * Kick refinement of the grid. The grid above is fitted to broad spectral onsets (hats, snares, synths all count), so it can be a few
 * tens of milliseconds away from the kick drum, which is what the ear lines up when two songs are synced. A kick is a short transient in the
 * low band (below ~130 Hz) followed by bass, repeating at the beat. So: low-pass the song, take its amplitude in 64-sample blocks, keep
 * only the sudden rises, and fit the grid again to those (same fit as above, but with a narrow search window around the grid we have).
 * Returns null when the song has no clear kick pulse (then the first grid stays).
 */
function kickGrid(x, sr, bpm, beatOffset) {
  const B = 64, nb = Math.floor(x.length / B);
  if (nb < 2000) return null;
  // 2nd order Butterworth low-pass, 130 Hz
  const w0 = (2 * Math.PI * 130) / sr, cw = Math.cos(w0), al = Math.sin(w0) / Math.SQRT2, a0 = 1 + al;
  const b0 = (1 - cw) / 2 / a0, b1 = (1 - cw) / a0, b2 = b0, a1 = (-2 * cw) / a0, a2 = (1 - al) / a0;
  const E = new Float32Array(nb);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let b = 0; b < nb; b++) {
    let s = 0;
    for (let i = b * B, e = i + B; i < e; i++) {
      const xi = x[i], y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; s += y * y;
    }
    E[b] = s;
  }
  // amplitude envelope: the energy smoothed over about 12 ms (a bass note is 10-20 ms per cycle, so anything shorter just ripples)
  const fps = sr / B, SM = Math.max(2, Math.round(fps * 0.006)), nb2 = nb, pe = new Float64Array(nb + 1);
  for (let i = 0; i < nb; i++) pe[i + 1] = pe[i] + E[i];
  const A = new Float32Array(nb);
  for (let i = 0; i < nb; i++) { const lo = Math.max(0, i - SM), hi = Math.min(nb, i + SM); A[i] = Math.sqrt((pe[hi] - pe[lo]) / ((hi - lo) * B)); }
  // sudden rises of that envelope (+-6 ms around the block), relative to the level around it so quiet parts count as much as loud ones
  const L = Math.max(2, Math.round(fps * 0.006)), w = Math.round(fps * 0.4), pre = new Float64Array(nb + 1);
  for (let i = 0; i < nb; i++) pre[i + 1] = pre[i] + A[i];
  const env = new Float32Array(nb2);
  for (let i = L; i < nb - 40; i++) {
    const lo = Math.max(0, i - w), hi = Math.min(nb, i + w), m = (pre[hi] - pre[lo]) / (hi - lo) + 1e-4;
    const rise = A[i + L] - A[i - L];
    if (rise <= 0) continue;
    // "...then a low bass thing after": the bass has to stay up for a while after the hit (a click does not), 20-70 ms later
    let after = 0, cnt = 0; for (let k = Math.round(fps * 0.02); k <= Math.round(fps * 0.07); k += 3) { after += A[Math.min(nb - 1, i + k)]; cnt++; }
    env[i] = (rise / m) * Math.min(1.5, after / cnt / (A[i] + 0.25 * m));
  }
  // the filter delays the low band by about 2 ms
  const tOff = -0.002;
  const P0 = (60 * fps) / bpm, ph0 = (((beatOffset - tOff) * fps) % P0 + P0) % P0;
  // is there a kick pulse at all? compare the grid beats with the average
  let s = 0, n = 0, mean = 0;
  for (let t = ph0; t < nb - 2; t += P0) { const i = Math.floor(t), f = t - i; s += env[i] * (1 - f) + env[i + 1] * f; n++; }
  for (let i = 0; i < nb; i++) mean += env[i];
  mean /= nb;
  const g = fitGrid(env, fps, bpm, ph0, null, 0.05 * fps);
  let s2 = 0, n2 = 0;
  for (let t = g.phase; t < nb - 2; t += (60 * fps) / g.bpm) { const i = Math.floor(t), f = t - i; s2 += env[i] * (1 - f) + env[i + 1] * f; n2++; }
  const ratio = n2 && mean ? s2 / n2 / mean : 0;
  return { bpm: g.bpm, beatOffset: g.phase / fps + tOff, dIn: g.dIn / fps, dOut: g.dOut / fps, ok: g.ok, resid: g.resid / fps, ratio, was: n && mean ? s / n / mean : 0 };
}

/** Beat grid refinement (see rhythmPass). Frames are the unit of time; returns bpm, phase (frames), the local phase shifts near the start / end of the song and the residual. */
function fitGrid(env, fps, bpm, phase0, dbg, rangeFrames = 0) {
  const frames = env.length, P0 = (60 * fps) / bpm;
  const at = (t) => { const i = Math.floor(t); if (i < 0 || i >= frames - 1) return 0; const f = t - i; return env[i] * (1 - f) + env[i + 1] * f; };
  const SEG = 16, STEP = rangeFrames ? 0.25 : 0.1, range = rangeFrames || 0.42 * P0;
  /** phases (frames, relative to the grid given by P and ph) of every segment of 16 beats that has a clear pulse */
  const measure = (P, ph, from = 0, to = frames) => {
    const pts = [];
    const k0 = Math.max(0, Math.ceil((from - ph) / P)), k1 = Math.floor((to - ph) / P);
    for (let k = k0; k + SEG <= k1; k += SEG / 2) {
      let best = -1, bd = 0, sum = 0, n = 0;
      const sc = [];
      for (let d = -range; d <= range; d += STEP) {
        let s = 0;
        for (let j = 0; j < SEG; j++) s += at(ph + (k + j) * P + d);
        sc.push(s); sum += s; n++;
        if (s > best) { best = s; bd = d; }
      }
      const i = Math.round((bd + range) / STEP), a = sc[i - 1], b = sc[i], c = sc[i + 1];
      if (a !== undefined && c !== undefined && a - 2 * b + c < 0) bd += (0.5 * (a - c) / (a - 2 * b + c)) * STEP;
      const strength = best / ((sum / n) || 1);
      pts.push({ t: ph + (k + SEG / 2) * P, d: bd, w: Math.max(0, strength - 1.15) * best, at: k });
    }
    return pts;
  };
  const rms = (pts) => { let s = 0, w = 0; for (const p of pts) { s += p.w * p.d * p.d; w += p.w; } return w ? Math.sqrt(s / w) : 0; };
  let P = P0, ph = phase0, pts = measure(P, ph);
  const first = rms(pts);
  for (let round = 0; round < 3 && pts.length >= 6; round++) {
    // weighted least squares line d = a + b * t, dropping outliers (breakdowns, tempo changes) between rounds
    let use = pts.filter((p) => p.w > 0);
    let a = 0, b = 0;
    for (let it = 0; it < 4 && use.length >= 4; it++) {
      let sw = 0, st = 0, sd = 0, stt = 0, std = 0;
      for (const p of use) { sw += p.w; st += p.w * p.t; sd += p.w * p.d; stt += p.w * p.t * p.t; std += p.w * p.t * p.d; }
      const den = sw * stt - st * st;
      b = den ? (sw * std - st * sd) / den : 0; a = (sd - b * st) / sw;
      const res = use.map((p) => Math.abs(p.d - (a + b * p.t))).sort((x, y) => x - y), mad = res[Math.floor(res.length / 2)] || 0.01;
      use = use.filter((p) => Math.abs(p.d - (a + b * p.t)) <= Math.max(2.5 * mad, 0.15));
    }
    P = P * (1 + b); ph = ph + a + b * ph;
    pts = measure(P, ph);
  }
  const resid = rms(pts);
  // how trustworthy is the grid? the share of the clear segments whose beats fall within 30 ms of it (a steady machine tempo: ~1, a drummer: lower)
  let okW = 0, allW = 0;
  for (const p of pts) { allW += p.w; if (Math.abs(p.d) * (1000 / fps) < 30) okW += p.w; }
  const ok = allW ? okW / allW : 0;
  // local phase near the start and the end (a live drummer or a tempo wobble makes the global line wrong there)
  const local = (from, to) => {
    const p = measure(P, ph, from, to).filter((x) => x.w > 0);
    if (!p.length) return 0;
    let s = 0, w = 0; for (const x of p) { s += x.w * x.d; w += x.w; }
    return s / w;
  };
  const span = 90 * fps;
  const dIn = local(0, span), dOut = local(frames - span, frames);
  if (dbg) dbg.push({ first: first / fps * 1000, resid: resid / fps * 1000, bpm0: bpm, bpm: (60 * fps) / P });
  return { bpm: (60 * fps) / P, phase: ph - Math.floor(ph / P) * P, resid, dIn, dOut, ok };
}

/**
 * Integrated loudness in LUFS, ITU-R BS.1770-4 (the measure behind EBU R128, streaming loudness targets and ReplayGain 2):
 *   1. K-weighting per channel: a high shelf (+4 dB above ~1.7 kHz: the head) followed by a 38 Hz high-pass (RLB). The two biquads
 *      are derived from the analogue prototypes at the sample rate, as in the standard's reference design.
 *   2. mean square of every 400 ms block (75 % overlap), summed over the channels, L = -0.691 + 10 log10(sum)
 *   3. gating: blocks below -70 LUFS are dropped; then blocks more than 10 LU below the average of the rest; the loudness of what is left.
 * `chans` is an array of Float32Array (one per channel, at least one). A mono signal is treated as dual mono (+3 dB), which is what
 * the standard does when a mono file is played through two speakers. Returns -70 for silence.
 */
export function lufsOf(chans, sr) {
  const shelf = (() => {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196, K = Math.tan((Math.PI * f0) / sr);
    const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416), a0 = 1 + K / Q + K * K;
    return [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  })();
  const rlb = (() => {
    const f0 = 38.13547087602444, Q = 0.5003270373238773, K = Math.tan((Math.PI * f0) / sr), a0 = 1 + K / Q + K * K;
    return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  })();
  const blk = Math.round(0.4 * sr), step = Math.round(0.1 * sr), len = chans[0].length;
  if (len < blk) return -70;
  const nb = Math.floor((len - blk) / step) + 1, z = new Float64Array(nb), sq = new Float64Array(len);
  for (const x of chans) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0, d1 = 0, d2 = 0;                  // the two biquads (direct form I)
    for (let i = 0; i < len; i++) {
      const v = x[i];
      const y = shelf[0] * v + shelf[1] * a1 + shelf[2] * a2 - shelf[3] * b1 - shelf[4] * b2;
      a2 = a1; a1 = v; b2 = b1; b1 = y;
      const w = rlb[0] * y + rlb[1] * c1 + rlb[2] * c2 - rlb[3] * d1 - rlb[4] * d2;
      c2 = c1; c1 = y; d2 = d1; d1 = w;
      sq[i] += w * w;
    }
  }
  const dual = chans.length === 1 ? 2 : 1;
  const pre = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) pre[i + 1] = pre[i] + sq[i];
  for (let b = 0; b < nb; b++) z[b] = (dual * (pre[b * step + blk] - pre[b * step])) / blk;
  const lk = (m) => -0.691 + 10 * Math.log10(m + 1e-12);
  let s = 0, n = 0;
  for (let b = 0; b < nb; b++) if (lk(z[b]) > -70) { s += z[b]; n++; }
  if (!n) return -70;
  const rel = lk(s / n) - 10;
  s = 0; n = 0;
  for (let b = 0; b < nb; b++) if (lk(z[b]) > -70 && lk(z[b]) > rel) { s += z[b]; n++; }
  return n ? Math.round(lk(s / n) * 10) / 10 : -70;
}

/** Average level in dBFS of everything louder than -50 dB (so silence and fade tails do not drag it down). */
export function loudnessDb(x, sr) {
  const win = Math.max(1, Math.round(sr * 0.05));
  let sum = 0, n = 0;
  for (let i = 0; i + win <= x.length; i += win) {
    let s = 0;
    for (let k = 0; k < win; k++) s += x[i + k] * x[i + k];
    const ms = s / win;
    if (ms > 1e-5) { sum += ms; n++; }           // -50 dBFS
  }
  return n ? Math.round(10 * Math.log10(sum / n) * 10) / 10 : -60;
}

/**
 * Detailed waveform for the DJ controller: 100 columns per second, 4 bytes each: [peak, low, mid, high], 0..255.
 * The bands come from simple filters (low < 150 Hz, high > 2.5 kHz, the rest is mid); every band is scaled by its own 99th percentile and
 * compressed, so the colour shows what is in the song (kick and bass red, vocals / synths green, hats and cymbals blue) whatever the mastering.
 */
export function detailPass(x, sr, perSec = 100) {
  const n = Math.max(1, Math.ceil((x.length / sr) * perSec)), k = perSec / sr;
  const aL = 1 - Math.exp((-2 * Math.PI * 150) / sr), aH = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  const pk = new Float32Array(n), lo = new Float32Array(n), mi = new Float32Array(n), hi = new Float32Array(n);
  let l1 = 0, l2 = 0, h1 = 0, h2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    l1 += aL * (v - l1); l2 += aL * (l1 - l2);
    h1 += aH * (v - h1); h2 += aH * (h1 - h2);
    const c = Math.floor(i * k), hp = v - h2, md = h2 - l2;
    const a = v < 0 ? -v : v, b = l2 < 0 ? -l2 : l2, m = md < 0 ? -md : md, h = hp < 0 ? -hp : hp;
    if (a > pk[c]) pk[c] = a; if (b > lo[c]) lo[c] = b; if (m > mi[c]) mi[c] = m; if (h > hi[c]) hi[c] = h;
  }
  const out = new Uint8Array(n * 4);
  [pk, lo, mi, hi].forEach((arr, ch) => {
    const s = Array.from(arr).sort((p, q) => p - q), p99 = s[Math.floor(s.length * 0.99)] || s[s.length - 1] || 1e-6;
    for (let c = 0; c < n; c++) out[c * 4 + ch] = Math.round(255 * Math.pow(Math.min(1, arr[c] / p99), 0.65));
  });
  return { perSec, cols: n, data: out };
}

/**
 * Is there a voice (or another pitched lead in the range of a human voice), and how high is it? Rudimentary, in the spirit of a voiced / unvoiced
 * detector of speech coding: the signal goes to 8 kHz, a high-pass at ~200 Hz takes away kick and bass (their harmonics still make a periodic
 * signal, so frames are only accepted when the periodicity is high AND the pitch moves a little: a note held by a synthesizer is dead steady, a
 * voice never is), then the normalised autocorrelation of 80 ms frames (every 32 ms) is searched for a period of 85..420 Hz.
 * Output: how much of every second is voiced (a digit 0-9 per second) and the median pitch of the clearly voiced stretches (0 = unknown).
 */
export function voicePass(x, sr) {
  const dec = Math.max(1, Math.round(sr / 8000)), fs = sr / dec, n = Math.floor(x.length / dec);
  if (n < fs * 4) return null;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < dec; k++) s += x[i * dec + k]; y[i] = s / dec; }
  const a = 1 - Math.exp((-2 * Math.PI * 200) / fs);                           // two one-pole low-passes subtracted twice: a 200 Hz high-pass of order 2
  let l1 = 0, l2 = 0;
  for (let i = 0; i < n; i++) { l1 += a * (y[i] - l1); l2 += a * (l1 - l2); y[i] = y[i] - l2; }
  const F = Math.round(fs * 0.08), H = Math.round(fs * 0.032), lagMin = Math.floor(fs / 420), lagMax = Math.ceil(fs / 85);
  const nf = Math.floor((n - F - lagMax) / H);
  if (nf < 20) return null;
  const clar = new Float32Array(nf), f0 = new Float32Array(nf), en = new Float32Array(nf), r = new Float32Array(lagMax + 2);
  for (let f = 0; f < nf; f++) {
    const o = f * H; let e0 = 0;
    for (let i = 0; i < F; i++) e0 += y[o + i] * y[o + i];
    en[f] = Math.sqrt(e0 / F);
    if (e0 < 1e-9) continue;
    let best = 0, bl = 0;
    for (let l = lagMin - 1; l <= lagMax + 1; l++) {
      let c = 0, e1 = 0;
      for (let i = 0; i < F; i++) { const v = y[o + i + l]; c += y[o + i] * v; e1 += v * v; }
      r[l] = c / Math.sqrt(e0 * e1 + 1e-12);
    }
    for (let l = lagMin; l <= lagMax; l++) if (r[l] > best && r[l] >= r[l - 1] && r[l] >= r[l + 1]) { best = r[l]; bl = l; }
    if (!bl) continue;
    for (let l = lagMin; l < bl; l++) if (r[l] >= 0.88 * best && r[l] >= r[l - 1] && r[l] >= r[l + 1]) { bl = l; break; }   // the shortest strong period (not a lower octave)
    const d = r[bl - 1] - 2 * r[bl] + r[bl + 1], sh = d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (r[bl - 1] - r[bl + 1])) / d)) : 0;
    clar[f] = best; f0[f] = fs / (bl + sh);
  }
  const sorted = Array.from(en).sort((p, q) => p - q), floor = (sorted[Math.floor(nf * 0.9)] || 0) * 0.08;
  const voiced = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) voiced[f] = clar[f] >= 0.62 && en[f] > floor && f0[f] >= 85 && f0[f] <= 420 ? 1 : 0;
  for (let f = 2; f < nf - 2; f++) {                                           // a note held perfectly steady (pitch within 0.4 % for 5 frames) is a synthesizer, not a voice
    if (!voiced[f] || !voiced[f - 1] || !voiced[f + 1] || !voiced[f - 2] || !voiced[f + 2]) continue;
    let lo = Infinity, hi = 0; for (let k = -2; k <= 2; k++) { lo = Math.min(lo, f0[f + k]); hi = Math.max(hi, f0[f + k]); }
    if ((hi - lo) / lo < 0.004) voiced[f] = 2;
  }
  const per = Math.round(1 / (H / fs)), out = Math.floor(nf / per);
  let vx = ''; const all = [];
  for (let k = 0; k < out; k++) {
    let v = 0; const p = [];
    for (let f = k * per; f < (k + 1) * per; f++) if (voiced[f] === 1) { v++; p.push(f0[f]); }
    const frac = v / per; vx += String(Math.min(9, Math.round(frac * 9)));
    if (frac >= 0.4) all.push(...p);
  }
  all.sort((u, w) => u - w);
  return { vx, f0: all.length >= 40 ? Math.round(all[all.length >> 1]) : 0 };
}

/**
 * The last few milliseconds of the beat grid. The fitted grid is worked out on frames 11 ms apart and can sit tens of ms beside the kick
 * drum; two songs mixed with such errors flam. Here the loudness (1 ms steps, in dB-like log) is averaged over the beats that carry a kick,
 * 48 beats at a time: one hit measured alone is noise (a tail, a pickup, a vocal), the average of 48 shows exactly where they all begin, and
 * the steepest rise of it is the beat. Gives [[time, ms]...] = how much later (+) the hits come than the grid; null when the grid is already
 * within a few ms (or there is no clear hit to measure).
 */
export function kickLock(x, sr, g) {
  if (!g.bpm) return null;
  const P = 60 / g.bpm, dur = x.length / sr, n = Math.floor(dur * 1000), lev = new Float32Array(n), low = new Float32Array(n);
  const a = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  let l1 = 0, l2 = 0, lowPeak = 0;
  for (let i = 0, k = 0; k < n; k++) {
    const end = Math.min(x.length, Math.floor(((k + 1) * sr) / 1000)), from = i;
    let sum = 0, ml = 0;
    for (; i < end; i++) { const v = x[i]; l1 += a * (v - l1); l2 += a * (l1 - l2); sum += v < 0 ? -v : v; if (l2 > ml) ml = l2; else if (-l2 > ml) ml = -l2; }
    lev[k] = Math.log(sum / Math.max(1, i - from) + 0.02); low[k] = ml; if (ml > lowPeak) lowPeak = ml;
  }
  const m = { wp: g.wp, dIn: g.dIn, dOut: g.dOut }, t0 = ((g.beatOffset % P) + P) % P, kicks = [];      // [beat number, its place in ms]
  const REACH = 70, W = REACH + 30;
  for (let b = 0, t = t0; t < dur; b++, t += P) {
    const c = Math.round((t + gridShift(m, t, dur)) * 1000);
    if (c < W || c + W >= n) continue;
    let hi = 0, lo = Infinity;                                                         // does the bass jump here? (a kick, not a hat)
    for (let d = -70; d < 100; d++) if (low[c + d] > hi) hi = low[c + d];
    for (let d = -90; d < 0; d++) if (low[c + d] < lo) lo = low[c + d];
    if (hi - lo > 0.22 * lowPeak) kicks.push([b, c]);
  }
  const med = (v) => { const s = [...v].sort((p, q) => p - q), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  const raw = [], beats = Math.floor(dur / P), avg = new Float64Array(2 * W + 1), sm = new Float64Array(2 * W + 1);
  // the rise of the averaged loudness of some beats: where it is steepest; near = prefer the stage of a two-stage hit (a click, then the boom) that is there
  const hitOf = (w, near) => {
    for (let d = -W; d <= W; d++) { let s = 0; for (const [, at] of w) s += lev[at + d]; avg[d + W] = s / w.length; }
    let min = Infinity, max = -Infinity;
    for (let i = 0; i <= 2 * W; i++) { let s = 0, k = 0; for (let j = Math.max(0, i - 3); j <= Math.min(2 * W, i + 3); j++) { s += avg[j]; k++; } sm[i] = s / k; min = Math.min(min, sm[i]); max = Math.max(max, sm[i]); }
    const rise = (d) => sm[d + W + 5] - sm[d + W - 5];
    let best = 0, at = 0;
    for (let d = -REACH; d <= REACH; d++) if (rise(d) > best) { best = rise(d); at = d; }
    const sharp = best / Math.max(1e-9, max - min), clear = max - min >= 0.12 && sharp >= 0.3;
    if (near != null) {
      let dist = Math.abs(at - near);
      for (let d = -REACH + 1; d < REACH; d++) if (rise(d) >= 0.55 * best && rise(d) >= rise(d - 1) && rise(d) >= rise(d + 1) && Math.abs(d - near) < Math.min(dist, 25)) { at = d; dist = Math.abs(d - near); }
    }
    return { at, sharp, clear };
  };
  const whole = kicks.length >= 10 ? hitOf(kicks) : null, near = whole?.clear ? whole.at : null;       // the same stage all through the song
  for (let c = 8; c < beats; c += 16) {
    const w = kicks.filter((k) => Math.abs(k[0] - c) <= 24);
    if (w.length < 10) continue;
    const h = hitOf(w, near);
    // a slow swell says nothing, and a vague window far from the rest of the song has most likely found something else
    if (h.clear && (near == null || h.sharp >= 0.45 || Math.abs(h.at - near) <= 30)) raw.push([t0 + c * P, h.at]);
  }
  if (!raw.length) return null;
  const pts = raw.map(([t, v], i) => [Math.round(t * 10) / 10, Math.round(med([raw[Math.max(0, i - 1)][1], v, raw[Math.min(raw.length - 1, i + 1)][1]]))]);
  if (pts.every(([, v]) => Math.abs(v) < 4)) return null;
  // keep only the points where the line bends
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) if (Math.abs(pts[i][1] - out[out.length - 1][1]) > 2 || Math.abs(pts[i + 1][1] - pts[i][1]) > 2) out.push(pts[i]);
  if (pts.length > 1) out.push(pts[pts.length - 1]);
  return out;
}

/**
 * A second opinion on "which beat is the ONE", from the notes: chords and bass notes change on bar lines, and new sections (other notes, other
 * drums) begin on them. For every beat the pitch classes of the whole range and of the bass plus how hard kick, snare and hats hit are noted.
 * phC = on which beat of four the chords change most, phS = on which beat the biggest section changes of the song begin. Both are shares of
 * beats k % 4 of the grid beatOffset + k * 60/bpm. ph3 = how well the same section changes fit one beat of three (a waltz).
 */
export function barCues(x, sr, g) {
  if (!g.bpm) return null;
  const P = 60 / g.bpm, dur = x.length / sr, t0 = ((g.beatOffset % P) + P) % P, n = Math.floor((dur - t0) / P) - 1;
  if (n < 48) return null;
  const N = 1 << Math.round(Math.log2(sr * 0.18)), f = makeFFT(N), m = { wp: g.wp, dIn: g.dIn, dOut: g.dOut, kl: g.kl };
  const first = Math.max(2, Math.ceil((40 * N) / sr)), last = Math.min(N / 2, Math.floor((2000 * N) / sr)), pc = new Int8Array(last);
  for (let b = first; b < last; b++) pc[b] = ((Math.round(12 * Math.log2((b * sr) / N / 440)) + 69) % 12 + 12) % 12;
  // loudness of bass, snare range and hats in 5 ms steps
  const hop = Math.round(sr / 200), nh = Math.floor(x.length / hop), env = [new Float32Array(nh), new Float32Array(nh), new Float32Array(nh)];
  const k = [130, 1500, 5000, 7000].map((hz) => 1 - Math.exp((-2 * Math.PI * Math.min(hz, sr * 0.45)) / sr));
  const z = new Float64Array(8);
  for (let h = 0, i = 0; h < nh; h++) {
    let a = 0, b = 0, c = 0;
    for (const end = i + hop; i < end; i++) {
      const v = x[i];
      z[0] += k[0] * (v - z[0]); z[1] += k[0] * (z[0] - z[1]);
      z[2] += k[1] * (v - z[2]); z[3] += k[1] * (z[2] - z[3]);
      z[4] += k[2] * (v - z[4]); z[5] += k[2] * (z[4] - z[5]);
      z[6] += k[3] * (v - z[6]); z[7] += k[3] * (z[6] - z[7]);
      const s = z[5] - z[3], t = v - z[7];
      a += z[1] * z[1]; b += s * s; c += t * t;
    }
    env[0][h] = Math.sqrt(a / hop); env[1][h] = Math.sqrt(b / hop); env[2][h] = Math.sqrt(c / hop);
  }
  const jump = (e, at) => { const c = Math.round(at * 200); let hi = 0, lo = 0, q = 0; for (let i = c - 6; i <= c + 10; i++) hi = Math.max(hi, e[i] || 0); for (let i = c - 24; i < c - 6; i++) { lo += e[i] || 0; q++; } return Math.max(0, hi - lo / q); };
  const chroma = [], bass = [], drum = [];
  for (let j = 0; j < n; j++) {
    const t = t0 + j * P + gridShift(m, t0 + j * P, dur), c = new Float64Array(12), b = new Float64Array(12);
    for (const off of [0.02, 0.5 * P]) {
      f.run(x, Math.round((t + off) * sr));
      for (let q = first; q < last; q++) { const mag = Math.hypot(f.re[q], f.im[q]); (q * sr < 220 * N ? b : c)[pc[q]] += mag; }
    }
    chroma.push(c); bass.push(b); drum.push([jump(env[0], t), jump(env[1], t), jump(env[2], t)]);
  }
  const unit = (v) => { let s = 0; for (const y of v) s += y * y; s = Math.sqrt(s) || 1; return Array.from(v, (y) => y / s); };
  const loud = [0, 1, 2].map((i) => drum.map((d) => d[i]).sort((p, q) => p - q)[Math.floor(n * 0.9)] || 1);
  const V = chroma.map((c, j) => [...unit(c).map((v) => 1.2 * v), ...unit(bass[j]), ...drum[j].map((d, i) => (i ? 1 : 1.2) * Math.min(1.5, d / loud[i]))]);
  const share = (a) => { const s = a.reduce((p, q) => p + q, 0) || 1; return a.map((v) => Math.round((v / s) * 1000) / 1000); };
  // chord changes: how different the notes of the bar before and after every beat are
  const sum = (rows, a, b) => { const o = new Float64Array(12); for (let i = a; i < b; i++) for (let q = 0; q < 12; q++) o[q] += rows[i][q]; return unit(o); };
  const apart = (p, q) => 1 - p.reduce((s, v, i) => s + v * q[i], 0);
  const chg = [0, 0, 0, 0], num = [0, 0, 0, 0];
  for (let j = 4; j + 4 <= n; j++) { chg[j % 4] += apart(sum(chroma, j - 4, j), sum(chroma, j, j + 4)) + apart(sum(bass, j - 4, j), sum(bass, j, j + 4)); num[j % 4]++; }
  // section changes: the 14 clearest places where the two bars after sound unlike the two before
  const dim = V[0].length, mean = (a, b) => { const o = new Float64Array(dim); for (let i = a; i < b; i++) for (let q = 0; q < dim; q++) o[q] += V[i][q] / (b - a); return o; };
  const nov = new Float64Array(n);
  for (let j = 8; j + 8 <= n; j++) { const p = mean(j - 8, j), q = mean(j, j + 8); let s = 0; for (let d = 0; d < dim; d++) s += (q[d] - p[d]) ** 2; nov[j] = Math.sqrt(s); }
  const peaks = [];
  for (let j = 8; j + 8 < n; j++) { let top = nov[j] > 0; for (let d = -6; d <= 6 && top; d++) if (d && nov[j + d] > nov[j]) top = false; if (top) peaks.push(j); }
  peaks.sort((p, q) => nov[q] - nov[p]);
  const sec = [0, 0, 0, 0], sec3 = [0, 0, 0];
  for (const j of peaks.slice(0, 14)) { sec[j % 4] += nov[j] * nov[j]; sec3[j % 3] += nov[j] * nov[j]; }
  return { phC: share(chg.map((v, i) => v / (num[i] || 1))), phS: share(sec), ph3: Math.max(...share(sec3)) };
}

export function analyzeAudio(x, sr, { cols, rows = 64, onProgress, lufs } = {}) {
  const duration = x.length / sr;
  cols = cols || Math.max(400, Math.min(4800, Math.round(duration * 10)));
  const s = spectrogramPass(x, sr, cols, rows, onProgress);
  const r = rhythmPass(x, sr, onProgress), vo = voicePass(x, sr), kl = kickLock(x, sr, r) || undefined, cue = barCues(x, sr, { ...r, kl });
  return { duration: Math.round(duration * 100) / 100, spectro: s.spectro, key: s.key, bpm: r.bpm, beatOffset: r.beatOffset, bpmConf: r.bpmConf, dIn: r.dIn, dOut: r.dOut, gridOk: r.gridOk, gridMs: r.gridMs, tempoVar: r.tempoVar, wp: r.wp, meter: r.meter, meterScore: r.meterScore, phLow: r.phLow, phMid: r.phMid, kl, phC: cue?.phC, phS: cue?.phS, ph3: cue?.ph3, vx: vo?.vx, vf0: vo?.f0, kick: r.kick, dpGain: r.dpGain, rmsDb: loudnessDb(x, sr), lufs: lufs ?? lufsOf([x], sr), detail: detailPass(x, sr) };
}
