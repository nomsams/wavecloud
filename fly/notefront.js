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

/* The big fly hears more: 64 numbers per note and frame. The first 19 are the ones above, then more places below and above (seventh and eighth overtones, the notes in between), what its own pitch did up to a third of
 * a second ago and will do up to a third of a second from now (a song is a file, so the fly may look ahead), and the whole sound: how loud, how much of it just rose (a drum), and where on the keyboard this note lies.
 * Each is [kind, semitones from the note, frames from now]: 0 long view, 1 short view, 2 rise of the short view, 3 rise of the long view, 4 the short view's coming rise, 5 the whole sound (0 loudness, 1 rise), 6 place,
 * and for the second fly 7 and 8: what the first flies said ("sounding", "struck") for the note that many semitones away */
const long = (o, t = 0) => [0, o, t], short = (o, t = 0) => [1, o, t];
export const FEATURES = [
  ...OFFS_L.map((o) => long(o)), ...OFFS_S.map((o) => short(o)), ...OFFS_R.map((o) => [2, o, 0]), [3, 0, 0],
  ...[-36, -34, -31, -7, -5, -4, -3, 3, 4, 5, 7, 31, 34, 36].map((o) => long(o)),
  ...[-16, -8, -4, 2, 4, 8, 16].map((t) => long(0, t)), ...[-8, -4, -2, 1, 2, 4, 8].map((t) => short(0, t)),
  short(-24), short(-19), short(-12), short(-1), short(1), short(24), short(28), [4, 0, 0], [4, 12, 0], [4, 19, 0], long(-12, 4), long(-12, -4), long(12, 4), long(12, -4), [5, 0, 0], [5, 1, 0], [6, 0, 0],
];
export const NF_BIG = FEATURES.length;
/** What the second fly reads for one note: mostly the answers of the first flies for this note and for the places where a lower note's overtones land, so it can tell an overtone from a note. This note's own two answers come first. */
const says = (o, t = 0) => [7, o, t], struck = (o, t = 0) => [8, o, t];
export const SECOND = [says(0), struck(0), ...[-36, -34, -31, -28, -24, -19, -12, -7, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 7, 12, 19, 24, 28, 31, 34, 36].map((o) => says(o)), ...[-8, -4, -2, -1, 1, 2, 4, 8].map((t) => says(0, t)), ...[-28, -24, -19, -12, -1, 1, 12, 19, 24].map((o) => struck(o)), ...[-2, -1, 1, 2].map((t) => struck(0, t)),
  struck(-12, -2), struck(-12, 2), struck(-19, -2), struck(-19, 2), long(0), long(-12), long(-19), long(-24), long(-28), long(12), short(0), [2, 0, 0], [5, 0, 0], [5, 1, 0], [6, 0, 0]];
/** loudness and rise of the whole sound, frame by frame -> Float32Array(n * 2) */
export function wholeSound({ n, nb, L, S }) {
  const o = new Float32Array(n * 2);
  for (let t = 0; t < n; t++) { let a = 0, b = 0; for (let i = 0; i < nb; i++) { a += L[t * nb + i]; if (t > 1) b += Math.max(0, S[t * nb + i] - S[(t - 2) * nb + i]); } o[2 * t] = a / nb; o[2 * t + 1] = Math.min(1, (b / nb) * 8); }
  return o;
}
/** The 64 inputs of the big fly of one note over the whole sound -> Float32Array(n * NF_BIG) (wide ears only: a sound of E0 to D#10). said: for the second fly, the curves of the first ones (fly/notes.js noteCurves) */
export function noteInputsBig(ear, k, out = new Float32Array(ear.n * NF_BIG), said = null) {
  const table = said ? SECOND : FEATURES, first = said ? said.noteLo - ear.noteLo : 0, heard = (a, t, i) => (t >= 0 && t < n && i >= 0 && i < said.notes ? a[i * n + t] : 0);
  const { n, nb, L, S } = ear, mid = ear.noteLo + k - ear.low, w = ear.whole ||= wholeSound(ear), at = (a, t, b) => (t >= 0 && t < n && b >= 0 && b < nb ? a[t * nb + b] : 0);
  for (let f = 0; f < NF_BIG; f++) {
    const [kind, o, dt] = table[f], b = mid + o, i = k + o - first;
    for (let t = 0, j = f; t < n; t++, j += NF_BIG) out[j] = kind === 0 ? at(L, t + dt, b) : kind === 1 ? at(S, t + dt, b) : kind === 2 ? Math.max(0, at(S, t, b) - at(S, t - 2, b)) : kind === 3 ? Math.max(0, at(L, t, b) - at(L, t - 3, b)) : kind === 4 ? at(S, t + 2, b) - at(S, t, b) : kind === 5 ? w[2 * t + o] : kind === 6 ? mid / 60 - 1 : heard(kind === 7 ? said.on : said.start, t + dt, i);
  }
  return out;
}
