// The wide ears of the note fly: every tone from 20 Hz to 20 kHz (the range of human hearing), as MIDI notes 16 (E0, 20.6 Hz) to 135 (D#10, 19.9 kHz).
// Sampling at 44 100 Hz is what lets 20 kHz be heard at all (it has to be sampled more than twice a second as often as the highest tone: Nyquist, 22 050 Hz).
// The catch is the bottom: two tones a semitone apart at 20 Hz are 1.2 Hz apart, so telling them apart takes a window of over a second, while at 5 kHz 40 ms is plenty.
// So the sound is cut into octaves and each octave is looked at on its own copy of the sound, thinned out (half the samples for every octave down) so a small FFT of
// the same number of points is always enough, with a window that is as long as the pitch needs (28 periods of the lowest tone of the octave, at least 40 ms, 20 ms up in the treble).
// What comes out has the shape of fly/notefront.js's ears (L: long view, S: short view, one strength per semitone, 50 frames a second), so the same per-note
// flies (fly/notes.js, noteInputs of notefront.js) read it, only with 120 notes instead of 36. Pure functions, no page.
import { OFFS_L, OFFS_S, OFFS_R, NF, OWN, BELOW, hz, noteName } from './notefront.js';
export { NF, OWN, BELOW, hz, noteName, OFFS_L, OFFS_S, OFFS_R };
export const RATE = 44100, HOP = 882, FPS = RATE / HOP;                           // 50 frames a second, as before
export const NOTE_LO = 16, NOTE_HI = 135, NOTES = NOTE_HI - NOTE_LO + 1;
export const LOW = 16, HIGH = 137, NB = HIGH - LOW + 1;                            // semitones kept: up to the top that 44.1 kHz can hold

const plans = new Map();
function plan(N) {
  let p = plans.get(N); if (p) return p;
  const w = new Float64Array(N), order = new Uint32Array(N), cos = new Float64Array(N / 2), sin = new Float64Array(N / 2), bits = Math.log2(N);
  let sum = 0;
  for (let i = 0; i < N; i++) { w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); sum += w[i]; let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); order[i] = r; }
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = -Math.sin((2 * Math.PI * i) / N); }
  p = { w, order, cos, sin, norm: 2 / sum, re: new Float64Array(N), im: new Float64Array(N) }; plans.set(N, p); return p;
}
const HALF = (() => { const T = 63, h = new Float64Array(T), c = 0.225; let s = 0;                       // lowpass before dropping every second sample: passes to 0.45 of the new rate
  for (let i = 0; i < T; i++) { const x = i - (T - 1) / 2, sinc = x === 0 ? 2 * c : Math.sin(2 * Math.PI * c * x) / (Math.PI * x), b = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (T - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (T - 1)); h[i] = sinc * b; s += h[i]; }
  return h.map((v) => v / s); })();
function halve(x) {
  const T = HALF.length, m = (T - 1) >> 1, out = new Float32Array(Math.ceil(x.length / 2));
  for (let o = 0; o < out.length; o++) { let a = 0; const c = 2 * o; for (let i = 0; i < T; i++) { const j = c + i - m; if (j >= 0 && j < x.length) a += HALF[i] * x[j]; } out[o] = a; }
  return out;
}
const pow2 = (v) => { let n = 64; while (n < v) n <<= 1; return n; };

/** the octave bands: which semitones, at what thinning (rate / 2^j), with which window lengths */
export function bands() {
  const out = [];
  for (let b = 0; b < 10; b++) {
    const lo = LOW + 12 * b, hi = b === 9 ? HIGH : lo + 11, fLow = hz(lo - 0.5), fTop = hz(hi + 1), j = Math.max(0, Math.floor(Math.log2(RATE / (2.4 * fTop)))), fs = RATE / 2 ** j;
    const T = Math.max(28 / fLow, fLow > 1500 ? 0.02 : 0.04), TS = Math.max(T / 6, 0.01);
    out.push({ b, lo, hi, j, fs, N: pow2(T * fs), NS: pow2(TS * fs) });
  }
  return out;
}

function band(x, bd, n, outL, outS, tmp) {
  for (const [N, out] of [[bd.N, outL], [bd.NS, outS]]) {
    const p = plan(N), { w, order, cos, sin, re, im } = p, binHz = bd.fs / N, at = [];
    for (let m = bd.lo; m <= bd.hi; m++) for (const d of [-0.3, 0, 0.3]) at.push(hz(m + d) / binHz);
    for (let t = 0; t < n; t++) {
      const centre = Math.round((t * HOP) / 2 ** bd.j);
      for (let i = 0; i < N; i++) { const s = centre - N / 2 + i; re[order[i]] = s >= 0 && s < x.length ? x[s] * w[i] : 0; im[order[i]] = 0; }
      for (let size = 2; size <= N; size <<= 1) { const half = size >> 1, step = N / size; for (let s = 0; s < N; s += size) for (let k = 0, q = 0; k < half; k++, q += step) { const a = s + k, c = a + half, xr = re[c] * cos[q] - im[c] * sin[q], xi = re[c] * sin[q] + im[c] * cos[q]; re[c] = re[a] - xr; im[c] = im[a] - xi; re[a] += xr; im[a] += xi; } }
      const mag = (f) => { const k = Math.max(0, Math.min(N / 2, f)), i = Math.floor(k), fr = k - i, j2 = Math.min(N / 2, i + 1); return Math.hypot(re[i], im[i]) * (1 - fr) + Math.hypot(re[j2], im[j2]) * fr; };
      for (let m = bd.lo; m <= bd.hi; m++) { let v = 0; for (let d = 0; d < 3; d++) v = Math.max(v, mag(at[(m - bd.lo) * 3 + d])); out[t * NB + (m - LOW)] = v * p.norm; }
    }
  }
}

/** What the wide ears hear. pcm: Float32Array at 44 100 Hz. @returns the same shape as notefront's listen(), with low, nb, noteLo, notes, fps for noteInputs */
export function listen(pcm, gain = 200) {
  const n = Math.floor(pcm.length / HOP) + 1, L = new Float32Array(n * NB), S = new Float32Array(n * NB), bs = bands(), xs = [pcm];
  for (const bd of bs) { while (xs.length <= bd.j) xs.push(halve(xs[xs.length - 1])); band(xs[bd.j], bd, n, L, S); }
  let top = 1e-9; for (let i = 0; i < L.length; i++) if (L[i] > top) top = L[i];
  const k = gain / top, c = 1 / Math.log(1 + gain);
  for (let i = 0; i < L.length; i++) { L[i] = Math.min(1, Math.log(1 + L[i] * k) * c); S[i] = Math.min(1, Math.log(1 + S[i] * k) * c); }
  return { n, L, S, low: LOW, nb: NB, noteLo: NOTE_LO, notes: NOTES, fps: FPS };
}
