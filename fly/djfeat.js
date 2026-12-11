// What the DJ neurons are told, once per beat. The same code makes the training data (train/dj-data.mjs) and runs in the app, so the
// two cannot drift apart.
//   ears:  how much low, middle and high each deck has on this beat
//   eyes:  the same over the next 16 beats, where A's outro begins, where B's intro ends, how much of A is left
//   clock: beat in the bar, bar in the phrase of 8, how far into the blend
import { BANDS, FPS } from './features.js';

export const SIZE = 27;
export const KNOBS = ['start', 'volA', 'volB', 'hpA', 'hpB'];
export const hpHz = (a) => 20 * 30 ** a;                       // highpass knob 0..1 -> 20 to 600 Hz
export const hpAmount = (hz) => Math.min(1, Math.max(0, Math.log(hz / 20) / Math.log(30)));

const PARTS = [[0, 4], [4, 22], [22, BANDS]];                  // low, middle, high

/** one deck's song cut into beats. frames: Float32Array of BANDS per 20 ms; grid: {beats: the frame of every beat} (the page: beats.js,
 *  the song may drift) or a steady {period, offset} in frames (the training lessons)
 *  @returns {n, first (frame of beat 0), period (usual), at(i) -> [low, mid, high] against the song's own usual level, beatOf, secOf} */
export function perBeat(frames, grid) {
  const total = frames.length / BANDS, times = grid.beats;
  const period = times ? times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)[(times.length - 1) >> 1] : grid.period;
  let first = times ? times[0] : grid.offset;
  if (!times) first -= period * Math.floor(first / period);
  const n = times ? times.length : Math.max(1, Math.floor((total - first) / period)), v = new Float32Array(n * 3);
  const last = n - 1;
  const frameOf = !times ? (i) => first + i * period
    : (i) => (i < 0 ? first + i * period : i > last ? times[last] + (i - last) * period : times[i]);
  const nearest = (f) => {
    if (!times || f <= first) return Math.round((f - first) / period);
    if (f >= times[last]) return last + Math.round((f - times[last]) / period);
    let lo = 0, hi = last;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= f) lo = mid; else hi = mid; }
    return f - times[lo] < times[hi] - f ? lo : hi;
  };
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, Math.round(frameOf(i))), to = Math.min(total, Math.round(frameOf(i + 1)));
    for (let p = 0; p < 3; p++) {
      let s = 0;
      for (let k = from; k < to; k++) for (let b = PARTS[p][0]; b < PARTS[p][1]; b++) s += frames[k * BANDS + b];
      v[i * 3 + p] = s / Math.max(1, (to - from) * (PARTS[p][1] - PARTS[p][0]));
    }
  }
  for (let p = 0; p < 3; p++) {                                // "usual" = the upper quarter, so quiet intros read as quiet
    const sorted = Array.from({ length: n }, (_, i) => v[i * 3 + p]).sort((a, b) => a - b), usual = sorted[Math.floor(n * 0.75)];
    for (let i = 0; i < n; i++) v[i * 3 + p] = (v[i * 3 + p] - usual) / 2;
  }
  const at = (i) => (i < 0 || i >= n ? [-2, -2, -2] : [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]);
  const ahead = (i) => { const s = [0, 0, 0]; for (let k = 0; k < 16; k++) { const x = at(i + k); for (let p = 0; p < 3; p++) s[p] += x[p] / 16; } return s; };
  return { n, first, period, at, ahead, beatOf: (sec) => nearest(sec * FPS), secOf: (i) => frameOf(i) / FPS };
}

/**
 * The 27 numbers for one beat.
 * a, b: perBeat of each deck. s: {ia: A's beat number now, one: A's beat number of a bar start, cue: B's beat number where it starts,
 * k: beats since the blend began (null before it), n: beats the blend lasts, leftA: beats of A left, outA: A's beat number where its
 * outro starts (or null), inB: B's beat number where its intro ends (or null)}
 */
export function features(a, b, s, out = new Float32Array(SIZE)) {
  const ib = s.cue + Math.max(0, s.k ?? 0), inBar = (((s.ia - s.one) % 4) + 4) % 4, bar = Math.floor((((s.ia - s.one) % 32) + 32) % 32 / 4);
  out.set([...a.at(s.ia), ...a.ahead(s.ia), ...b.at(ib), ...b.ahead(ib)], 0);
  for (let i = 0; i < 4; i++) out[12 + i] = inBar === i ? 1 : 0;
  out[16] = Math.sin((2 * Math.PI * bar) / 8); out[17] = Math.cos((2 * Math.PI * bar) / 8);
  out[18] = Math.min(1.5, s.leftA / 256);
  out[19] = s.outA != null && s.ia >= s.outA ? 1 : 0;
  out[20] = s.outA != null ? Math.max(-1, Math.min(1, (s.ia - s.outA) / 64)) : 0;
  out[21] = s.inB != null && ib >= s.inB ? 1 : 0;
  out[22] = s.inB != null ? Math.max(-1, Math.min(1, (ib - s.inB) / 64)) : 0;
  const on = s.k != null;
  out[23] = on ? 1 : 0;
  out[24] = on ? Math.min(1, s.k / s.n) : 0;
  out[25] = on ? Math.min(2, s.k / 64) : 0;
  out[26] = on ? Math.max(0, Math.min(2, (s.n - s.k) / 64)) : 0;
  return out;
}

/** the app's eyes on a song, in that deck's beat numbers: where the outro starts and where the intro ends */
export function marks(mix, song) {
  // mo / md are the listener's own marks of where the outro starts and where the first drop is: they go before the app's guesses
  const out = mix?.mo ?? mix?.out, outA = out != null ? song.beatOf(out) : null;
  const drop = mix?.md ?? mix?.secs?.find(([t]) => t > (mix.intro ?? 0) + 2)?.[0];
  return { outA, inB: drop != null ? song.beatOf(drop) : null };
}

/** How the listener likes it (their "drop mix"): the new song's drop lands where the old song's outro starts. It comes in 12 bars before
 *  (8 if that is all there is) and the old song has left 6 bars after. All in beats of each song. null without both marks or without room.
 *  outro: of A; drop: of B; first: the first beat B can be started from; end: the last beat of A; soonest: the earliest beat of A left. */
export function dropSetup({ outro, drop, first, end, soonest = 0 }) {
  if (outro == null || drop == null) return null;
  let lead = Math.min(48, 4 * Math.floor((drop - first) / 4));
  while (lead >= 32 && outro - lead < soonest) lead -= 4;
  if (lead < 32 || end - outro < 8) return null;
  return { start: outro - lead, cue: drop - lead, lead, n: lead + Math.min(24, 4 * Math.floor((end - outro - 1) / 4)) };
}
