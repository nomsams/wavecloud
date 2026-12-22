// Pulling notes apart: FFT, give every frequency to the note whose overtones it belongs to, back to the time domain.
// Given a sound and the notes believed to be in it (pitch, start, end), every short stretch of the sound is turned into its spectrum (FFT); each note claims the
// frequencies around its pitch and every multiple of it (its overtones); where two notes claim the same frequency (an octave, a fifth) they share it equally;
// every note's share goes back to the time domain (inverse FFT, overlap-add). What nobody claimed is the rest. The pieces add up to the original exactly.
//   parts[i] is the sound of note i alone (as well as the spectrum can tell), rest is what is left when all the notes are taken out:
// listening again to `rest` finds the quieter notes the loud ones were covering (the second pass of fly/notes.js's hearing, tools/note-lab.html).
// Pure functions, no page.
function fft(re, im, inverse) {
  const N = re.length;
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, ang = ((inverse ? 2 : -2) * Math.PI) / size, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let s = 0; s < N; s += size) { let cr = 1, ci = 0; for (let k = 0; k < half; k++) { const a = s + k, b = a + half, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
  if (inverse) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
}
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** @param pcm Float32Array  @param rate Hz  @param notes [{ midi, on, off }] (seconds)  @param opts { N: window, 16384 (0.37 s at 44.1 kHz); width: half width of a claim in semitones, 0.4 }
 *  @returns { parts: Float32Array[] (one per note), rest: Float32Array } */
export function splitNotes(pcm, rate, notes, opts = {}) {
  const N = opts.N ?? 16384, hop = N / 4, width = opts.width ?? 0.4, bin = rate / N, n = pcm.length;
  const w = new Float64Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const parts = notes.map(() => new Float32Array(n)), norm = new Float64Array(n);
  const re = new Float64Array(N), im = new Float64Array(N), xr = new Float64Array(N), xi = new Float64Array(N), count = new Uint8Array(N / 2 + 1);
  for (let start = -N + hop; start < n; start += hop) {
    const mid = (start + N / 2) / rate, active = [];
    notes.forEach((x, i) => { if (mid >= x.on - 0.5 * N / rate * 0.25 && mid <= x.off + 0.5 * N / rate * 0.25) active.push(i); });
    for (let i = 0; i < N; i++) { const s = start + i; if (s >= 0 && s < n) norm[s] += w[i] * w[i]; }
    if (!active.length) continue;
    for (let i = 0; i < N; i++) { const s = start + i; re[i] = s >= 0 && s < n ? pcm[s] * w[i] : 0; im[i] = 0; }
    fft(re, im, false); xr.set(re); xi.set(im);
    const claims = active.map((i) => {                                                            // bin ranges this note claims: around every multiple of its pitch
      const f0 = hz(notes[i].midi), out = [];
      for (let h = 1; h * f0 < rate / 2; h++) { const f = h * f0, half = Math.max(2.5, (f * (Math.pow(2, width / 12) - 1)) / bin); out.push([Math.max(0, Math.ceil(f / bin - half)), Math.min(N / 2, Math.floor(f / bin + half))]); }
      return out;
    });
    count.fill(0); for (const c of claims) { const seen = new Set(); for (const [a, b] of c) for (let k = a; k <= b; k++) if (!seen.has(k)) { seen.add(k); count[k]++; } }
    active.forEach((ni, ci) => {
      re.fill(0); im.fill(0); const seen = new Set();
      for (const [a, b] of claims[ci]) for (let k = a; k <= b; k++) { if (seen.has(k)) continue; seen.add(k); const g = 1 / count[k]; re[k] = xr[k] * g; im[k] = xi[k] * g; if (k > 0 && k < N / 2) { re[N - k] = xr[N - k] * g; im[N - k] = xi[N - k] * g; } }
      fft(re, im, true);
      const out = parts[ni]; for (let i = 0; i < N; i++) { const s = start + i; if (s >= 0 && s < n) out[s] += re[i] * w[i]; }
    });
  }
  for (const p of parts) for (let s = 0; s < n; s++) p[s] = norm[s] > 1e-9 ? p[s] / norm[s] : 0;
  const rest = Float32Array.from(pcm); for (const p of parts) for (let s = 0; s < n; s++) rest[s] -= p[s];
  return { parts, rest };
}
