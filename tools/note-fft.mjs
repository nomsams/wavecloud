// Which note is this sound? A plain FFT answer next to the fly's, on one steady tone at a time, across the range of hearing (20 Hz to 20 kHz).
//   node tools/note-fft.mjs [--fly=fly/notes-wide.json] [--per=12] [--seed=1] [--secs=1.2] [--snr=99]     (--secs: how long the tone lasts, --snr: dB of noise below it)
// The FFT ways (software that names a note from the spectrum):
//   peak: the strongest bin of one big FFT (a window as long as the tone, up to 1 s), refined between bins
//   hps:  harmonic product spectrum: multiply the spectrum with itself squeezed by 2, 3, 4, 5, so the pitch whose overtones all line up wins
// A tone counts as right when the answer is the right semitone (the tone is up to 35 cents off, so "nearest note" is what is asked).
import fs from 'node:fs';
import { makeNoteNet, noteCurves } from '../fly/notes.js';
import * as wide from '../fly/notewide.js';
import * as narrow from '../fly/notefront.js';
import { rng } from '../train/notegen.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const RATE = 44100, hz = (m) => 440 * Math.pow(2, (m - 69) / 12), midiOf = (f) => 69 + 12 * Math.log2(f / 440);

function tone(shape, f, secs, r) {
  const n = Math.floor(secs * RATE), x = new Float32Array(n), parts = { sine: [[1, 1]], saw: Array.from({ length: 30 }, (_, i) => [i + 1, 1 / (i + 1)]), square: Array.from({ length: 15 }, (_, i) => [2 * i + 1, 1 / (2 * i + 1)]), organ: [[1, 1], [2, 0.8], [3, 0.5], [4, 0.4], [6, 0.25]] }[shape];
  const use = parts.filter(([h]) => h * f < 0.45 * RATE), norm = use.reduce((s, [, a]) => s + a, 0) || 1, ph = use.map(() => r() * 6.28);
  for (let i = 0; i < n; i++) { let v = 0; use.forEach(([h, a], k) => { v += a * Math.sin(2 * Math.PI * h * f * i / RATE + ph[k]); }); const fade = Math.min(1, i / 1300, (n - i) / 1300); x[i] = 0.5 * fade * v / norm; }
  return x;
}
function fftMag(x, N) {                                                            // magnitude spectrum of x (Hann window, zero padded to N), N a power of 2
  const re = new Float64Array(N), im = new Float64Array(N), len = Math.min(x.length, N);
  for (let i = 0; i < len; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1)));
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let size = 2; size <= N; size <<= 1) { const half = size >> 1, ang = (-2 * Math.PI) / size; for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) { const c = Math.cos(ang * k), sn = Math.sin(ang * k), a = s + k, b = a + half, xr = re[b] * c - im[b] * sn, xi = re[b] * sn + im[b] * c; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } }
  const mag = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) mag[i] = Math.hypot(re[i], im[i]); return mag;
}
const refine = (m, k) => { const a = Math.log(m[k - 1] + 1e-12), b = Math.log(m[k] + 1e-12), c = Math.log(m[k + 1] + 1e-12), d = a - 2 * b + c; return k + (d ? (0.5 * (a - c)) / d : 0); };
function peakNote(x) {
  const N = 65536, m = fftMag(x, N), bin = RATE / N; let best = 3; for (let k = 3; k < m.length - 2; k++) if (m[k] > m[best] && k * bin > 17) best = k;
  return Math.round(midiOf(refine(m, best) * bin));
}
function hpsNote(x) {
  const N = 65536, m = fftMag(x, N), bin = RATE / N, top = Math.floor(4300 / bin); let best = 0, score = -1;
  for (let k = Math.ceil(17 / bin); k < top; k++) { let p = m[k]; for (let h = 2; h <= 5; h++) p *= m[k * h] ?? 0; if (p > score) { score = p; best = k; } }
  return Math.round(midiOf(refine(m, Math.max(3, best)) * bin));
}

const per = +arg('per', 12), r = rng(+arg('seed', 1)), flyFile = arg('fly', null), fly = flyFile ? JSON.parse(fs.readFileSync(flyFile, 'utf8')) : null, wideFly = fly && /wide/.test(flyFile);
const net = fly ? makeNoteNet(fly) : null, FE = wideFly ? wide : narrow;
const shapes = ['sine', 'saw', 'square', 'organ'], rows = [];
for (let oct = 0; oct < 10; oct++) {
  const lo = 16 + 12 * oct, hi = Math.min(135, lo + 11), res = {};
  for (const shape of shapes) {
    let n = 0, ok = { peak: 0, hps: 0, fly: 0 };
    for (let i = 0; i < per; i++) {
      const m = lo + Math.floor(r() * (hi - lo + 1)), f = hz(m + (r() * 2 - 1) * 0.35); if (f > 20000) continue;
      const x = tone(shape, f, +arg('secs', 1.2), r); n++;
      if (+arg('snr', 99) < 90) { let e = 0; for (const v of x) e += v * v; const k = Math.sqrt(e / x.length) * Math.pow(10, -arg('snr', 99) / 20); for (let j = 0; j < x.length; j++) x[j] += k * (r() * 3.46 - 1.73); }
      if (peakNote(x) === m) ok.peak++; if (hpsNote(x) === m) ok.hps++;
      if (net && m >= FE.NOTE_LO && m <= FE.NOTE_HI) {
        const pcm = FE === wide ? x : x.filter((_, j) => j % 2 === 0), c = noteCurves(net, FE.listen(pcm)), t = Math.floor(c.n / 2); let best = 0, bp = -1;
        for (let k = 0; k < c.notes; k++) { const p = c.on[k * c.n + t]; if (p > bp) { bp = p; best = k; } }
        if (best + c.noteLo === m) ok.fly++;
      }
    }
    res[shape] = { n, ...ok };
  }
  rows.push({ oct, lo, hi, res });
}
const pct = (a, n) => (n ? String(Math.round((100 * a) / n)).padStart(3) : '  -');
console.log(`one steady tone, named to the nearest semitone (up to 35 cents off); right answers in %   [${fly ? 'fly: ' + flyFile : 'no fly given'}]`);
console.log('octave (MIDI)           ' + shapes.map((s) => s.padEnd(18)).join(''));
console.log('                        ' + shapes.map(() => 'peak hps  fly       ').join(''));
for (const { oct, lo, hi, res } of rows) console.log(`${String(oct).padStart(2)} ${String(lo).padStart(3)}-${String(hi).padEnd(3)} ${(Math.round(hz(lo)) + '-' + Math.round(hz(hi + 1)) + ' Hz').padEnd(15)}` + shapes.map((s) => `${pct(res[s].peak, res[s].n)}  ${pct(res[s].hps, res[s].n)}  ${fly ? pct(res[s].fly, res[s].n) : '  -'}      `).join(''));
const tot = (k) => { let a = 0, n = 0; for (const { res } of rows) for (const s of shapes) { a += res[s][k]; n += res[s].n; } return Math.round((100 * a) / n); };
console.log(`\nall: peak ${tot('peak')}%   hps ${tot('hps')}%${fly ? `   fly ${tot('fly')}%` : ''}`);
