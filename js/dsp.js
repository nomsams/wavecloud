// Audio analysis shared by the build step (Node, tools/build-manifest.mjs) and the browser fallback (spectro-worker.js).
// DOM-free. Input: mono Float32Array + sample rate. Output (all small):
//   spectro   log-frequency magnitude spectrogram, data[col*rows + row], row 0 = lowest frequency
//   key       musical key (Krumhansl-Schmuckler on a chroma vector)
//   bpm       tempo (70-180), beatOffset = time of a beat in seconds (beats at offset + k * 60/bpm), bpmConf
//
// The point of running this at build time: phones never have to decode a whole song just to draw a spectrogram.

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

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

function detectKey(chroma) {
  let best = -2, idx = 0;
  for (let t = 0; t < 12; t++) {
    const maj = MAJOR.map((_, i) => MAJOR[(i - t + 12) % 12]), min = MINOR.map((_, i) => MINOR[(i - t + 12) % 12]);
    const cM = pearson(chroma, maj), cm = pearson(chroma, min);
    if (cM > best) { best = cM; idx = t; }
    if (cm > best) { best = cm; idx = 12 + t; }
  }
  return { idx, name: NOTES[idx % 12] + (idx >= 12 ? ' minor' : ' major'), conf: Math.round(best * 100) / 100 };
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
  const kLo = Math.ceil((65 * N) / sr), kHi = Math.floor((2000 * N) / sr);
  const pc = new Int8Array(N / 2);
  for (let k = kLo; k <= kHi; k++) pc[k] = ((Math.round(12 * Math.log2((k * sr) / N / 440) + 69) % 12) + 12) % 12;
  const data = new Uint8Array(cols * rows), pw = new Float32Array(N / 2 + 1), chroma = new Float64Array(12), fr = new Float64Array(12);
  const FLOOR = -95, CEIL = -25;
  let used = 0;
  for (let c = 0; c < cols; c++) {
    fft.run(x, Math.round((c + 0.5) * hop - N / 2));
    fr.fill(0);
    for (let k = 0; k <= N / 2; k++) {
      pw[k] = fft.re[k] * fft.re[k] + fft.im[k] * fft.im[k];
      if (k >= kLo && k <= kHi) fr[pc[k]] += Math.sqrt(pw[k]);
    }
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += fr[i];
    if (sum > 1e-6) { for (let i = 0; i < 12; i++) chroma[i] += fr[i] / sum; used++; }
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
  for (let i = 0; i < 12; i++) chroma[i] /= used || 1;
  return { spectro: { cols, rows, fmin, fmax, data }, key: detectKey(chroma) };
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
  const bpm0 = (60 * fps) / lag;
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
  const toSec = (fr) => (fr * hop) / sr;
  const out0 = { bpm: g.bpm, off: toSec(g.phase) + N / 2 / sr, dIn: toSec(g.dIn), dOut: toSec(g.dOut), ok: g.ok, gridMs: toSec(g.resid) * 1000 };
  if (!opts.noKick) {
    const k = kickGrid(x, sr, out0.bpm, out0.off);
    if (opts.debug3) opts.debug3.push({ old: out0, kick: k });
    // take the kick grid when the kicks are clearly a pulse of their own and it is close to the grid we had (otherwise something else won)
    if (k && k.ratio >= 2.2 && Math.abs(k.bpm / out0.bpm - 1) < 0.0015 && Math.abs((((k.beatOffset - out0.off) / (60 / out0.bpm)) % 1 + 1.5) % 1 - 0.5) * (60 / out0.bpm) < 0.06 && k.ok >= 0.5) {
      return {
        bpm: Math.round(k.bpm * 1000) / 1000, beatOffset: Math.round(k.beatOffset * 1000) / 1000, bpmConf: Math.round((bestScore / (mean || 1)) * 100) / 100,
        dIn: Math.round(k.dIn * 1000) / 1000, dOut: Math.round(k.dOut * 1000) / 1000, gridOk: Math.round(k.ok * 100) / 100, gridMs: Math.round(k.resid * 10000) / 10, kick: Math.round(k.ratio * 10) / 10,
      };
    }
  }
  return {
    bpm: Math.round(g.bpm * 1000) / 1000, beatOffset: Math.round((toSec(g.phase) + N / 2 / sr) * 1000) / 1000, bpmConf: Math.round((bestScore / (mean || 1)) * 100) / 100,
    dIn: Math.round(toSec(g.dIn) * 1000) / 1000, dOut: Math.round(toSec(g.dOut) * 1000) / 1000, gridOk: Math.round(g.ok * 100) / 100, gridMs: Math.round(toSec(g.resid) * 10000) / 10,
  };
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

export function analyzeAudio(x, sr, { cols, rows = 64, onProgress } = {}) {
  const duration = x.length / sr;
  cols = cols || Math.max(400, Math.min(4800, Math.round(duration * 10)));
  const s = spectrogramPass(x, sr, cols, rows, onProgress);
  const r = rhythmPass(x, sr, onProgress);
  return { duration: Math.round(duration * 100) / 100, spectro: s.spectro, key: s.key, bpm: r.bpm, beatOffset: r.beatOffset, bpmConf: r.bpmConf, dIn: r.dIn, dOut: r.dOut, gridOk: r.gridOk, gridMs: r.gridMs, rmsDb: loudnessDb(x, sr), detail: detailPass(x, sr) };
}
