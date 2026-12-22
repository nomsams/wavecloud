// The note fly's ears. Sound in, one table out: 50 times a second, how strong the sound is at every semitone from C2 to D#8, seen twice:
// through a long window (186 ms: tells neighbouring notes apart) and a short one (46 ms: tells WHEN something started).
// Then, for one note at a time, the 16 numbers its own fly looks at: the strength at its pitch, the pitches around it, the octave below and the places below where a lower note's overtones would land on this one
// (energy 12, 19, 24 or 28 semitones under this note may mean this is only an overtone, not a note) and its own overtones (octave, fifth above that, two octaves, major third above that),
// the short-window view of the same places, and how fast they just rose. Every note gets the same fly with the same weights (like the
// legs of an insect), so a tune an octave higher is the same problem and nothing has to be learned per octave.
// Pure functions, no page; train/notefly.mjs trains the weights and tools/test-notefly.mjs tests them.
export const RATE = 22050, HOP = 441, FPS = RATE / HOP, NL = 4096, NS = 1024;
export const LOW = 36, HIGH = 111, NB = HIGH - LOW + 1;        // the semitones (MIDI numbers) the ear keeps
export const NOTE_LO = 48, NOTE_HI = 83, NOTES = NOTE_HI - NOTE_LO + 1;   // the notes the fly names: C3 to B5
export const OFFS_L = [-28, -24, -19, -12, -2, -1, 0, 1, 2, 12, 19, 24, 28], OFFS_S = [0, 12, 19], OFFS_R = [0, 12];
export const NF = OFFS_L.length + OFFS_S.length + OFFS_R.length + 1;
export const OWN = OFFS_L.indexOf(0), BELOW = OFFS_L.indexOf(-12);          // where in a note's inputs its own pitch and the octave below sit
export const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
export const noteName = (m) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][m % 12] + (Math.floor(m / 12) - 1);

const plans = new Map();
function plan(N) {                                                      // window, bit reversal, twiddles, and where each semitone sits between the FFT bins
  let p = plans.get(N); if (p) return p;
  const w = new Float64Array(N), order = new Uint32Array(N), cos = new Float64Array(N / 2), sin = new Float64Array(N / 2), bits = Math.log2(N);
  let sum = 0;
  for (let i = 0; i < N; i++) { w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); sum += w[i]; let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); order[i] = r; }
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = -Math.sin((2 * Math.PI * i) / N); }
  const at = [], bin = RATE / N;
  for (let m = LOW; m <= HIGH; m++) for (const d of [-0.3, 0, 0.3]) at.push(hz(m + d) / bin);       // three looks inside the semitone, the strongest counts
  p = { w, order, cos, sin, norm: 2 / sum, at, re: new Float64Array(N), im: new Float64Array(N) };
  plans.set(N, p); return p;
}
function magnitudes(pcm, centre, N, out) {                              // semitone strengths of the N samples around `centre` (a sine of amplitude 1 gives about 1)
  const p = plan(N), { w, order, cos, sin, re, im } = p;
  for (let i = 0; i < N; i++) { const s = centre - N / 2 + i; re[order[i]] = s >= 0 && s < pcm.length ? pcm[s] * w[i] : 0; im[order[i]] = 0; }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) for (let k = 0, t = 0; k < half; k++, t += step) {
      const a = s + k, b = a + half, xr = re[b] * cos[t] - im[b] * sin[t], xi = re[b] * sin[t] + im[b] * cos[t];
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
  const mag = (b) => { const k = Math.max(0, Math.min(N / 2, b)); const i = Math.floor(k), f = k - i, j = Math.min(N / 2, i + 1); return Math.hypot(re[i], im[i]) * (1 - f) + Math.hypot(re[j], im[j]) * f; };
  for (let b = 0; b < NB; b++) { let m = 0; for (let d = 0; d < 3; d++) m = Math.max(m, mag(p.at[b * 3 + d])); out[b] = m * p.norm; }
}

/** What the ears hear: the whole sound at once. pcm: Float32Array at 22 050 Hz. @returns { n, L, S } n frames; L and S: Float32Array(n * NB), 0 to 1 (log of the strength against the clip's loudest peak) */
export function listen(pcm, gain = 200) {
  const n = Math.floor(pcm.length / HOP) + 1, rawL = new Float32Array(n * NB), rawS = new Float32Array(n * NB), tmp = new Float64Array(NB);
  let top = 1e-9;
  for (let t = 0; t < n; t++) {
    magnitudes(pcm, t * HOP, NL, tmp); for (let b = 0; b < NB; b++) { rawL[t * NB + b] = tmp[b]; if (tmp[b] > top) top = tmp[b]; }
    magnitudes(pcm, t * HOP, NS, tmp); for (let b = 0; b < NB; b++) rawS[t * NB + b] = tmp[b];
  }
  const k = gain / top, c = 1 / Math.log(1 + gain);
  for (let i = 0; i < rawL.length; i++) { rawL[i] = Math.min(1, Math.log(1 + rawL[i] * k) * c); rawS[i] = Math.min(1, Math.log(1 + rawS[i] * k) * c); }
  return { n, L: rawL, S: rawS, low: LOW, nb: NB, noteLo: NOTE_LO, notes: NOTES, fps: FPS };
}

/** The inputs of the fly of one note (index 0 = NOTE_LO) over the whole sound -> Float32Array(n * NF) (out can be given to reuse the memory) */
export function noteInputs(ear, k, out = new Float32Array(ear.n * NF)) {
  const { n, L, S } = ear, nb = ear.nb ?? NB, mid = (ear.noteLo ?? NOTE_LO) + k - (ear.low ?? LOW);        // any ears with the same fields (the wide ones too) work here
  const at = (a, t, o) => { const b = mid + o; return b >= 0 && b < nb && t >= 0 ? a[t * nb + b] : 0; };
  for (let t = 0; t < n; t++) {
    let j = t * NF;
    for (const o of OFFS_L) out[j++] = at(L, t, o);
    for (const o of OFFS_S) out[j++] = at(S, t, o);
    for (const o of OFFS_R) out[j++] = Math.max(0, at(S, t, o) - at(S, t - 2, o));
    out[j++] = Math.max(0, at(L, t, 0) - at(L, t - 3, 0));
  }
  return out;
}
