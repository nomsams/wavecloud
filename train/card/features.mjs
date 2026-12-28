// The 64 inputs of one note's fly (the first 19 are those of notefront.js, in the same order, so the old weights can be the start).
// Each is [kind, semitones from the note, frames from now]: 0 long view, 1 short view, 2 rise of the short view, 3 rise of the long view, 4 coming rise of the short view, 5 whole sound (0: loudness, 1: rise), 6 where the note lies
const L = (o, t = 0) => [0, o, t], S = (o, t = 0) => [1, o, t];
export const FEATURES = [
  ...[-28, -24, -19, -12, -2, -1, 0, 1, 2, 12, 19, 24, 28].map((o) => L(o)), S(0), S(12), S(19), [2, 0, 0], [2, 12, 0], [3, 0, 0],
  ...[-36, -34, -31, -7, -5, -4, -3, 3, 4, 5, 7, 31, 34, 36].map((o) => L(o)),
  ...[-16, -8, -4, 2, 4, 8, 16].map((t) => L(0, t)), ...[-8, -4, -2, 1, 2, 4, 8].map((t) => S(0, t)),
  S(-24), S(-19), S(-12), S(-1), S(1), S(24), S(28), [4, 0, 0], [4, 12, 0], [4, 19, 0], L(-12, 4), L(-12, -4), L(12, 4), L(12, -4), [5, 0, 0], [5, 1, 0], [6, 0, 0],
];
if (FEATURES.length !== 64) throw new Error('features: ' + FEATURES.length);
/** loudness and rise of the whole sound per frame: Float32Array(n * 2) */
export function whole({ n, nb, L, S }) { const o = new Float32Array(n * 2); for (let t = 0; t < n; t++) { let a = 0, b = 0; for (let i = 0; i < nb; i++) { a += L[t * nb + i]; if (t > 1) b += Math.max(0, S[t * nb + i] - S[(t - 2) * nb + i]); } o[2 * t] = a / nb; o[2 * t + 1] = Math.min(1, (b / nb) * 8); } return o; }
/** the inputs of note k over the whole sound */
export function inputs64(ear, k, out = new Float32Array(ear.n * 64)) {
  const { n, nb, L, S } = ear, mid = ear.noteLo + k - ear.low, w = ear.whole ||= whole(ear), at = (a, t, b) => (t >= 0 && t < n && b >= 0 && b < nb ? a[t * nb + b] : 0);
  FEATURES.forEach(([kind, o, dt], f) => { const b = mid + o; for (let t = 0; t < n; t++) { let v = 0;
    if (kind === 0) v = at(L, t + dt, b); else if (kind === 1) v = at(S, t + dt, b); else if (kind === 2) v = Math.max(0, at(S, t, b) - at(S, t - 2, b)); else if (kind === 3) v = Math.max(0, at(L, t, b) - at(L, t - 3, b)); else if (kind === 4) v = at(S, t + 2, b) - at(S, t, b);
    else if (kind === 5) v = w[2 * t + o]; else v = mid / 60 - 1; out[t * 64 + f] = v; } });
  return out;
}

/** What the second fly reads for one note: 7 "sounding" and 8 "struck" are the first flies' answers for the note that many semitones away. The first two are this note's own answers. */
const H = (o, t = 0) => [7, o, t], C = (o, t = 0) => [8, o, t];
export const SECOND = [H(0), C(0), ...[-36, -34, -31, -28, -24, -19, -12, -7, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 7, 12, 19, 24, 28, 31, 34, 36].map((o) => H(o)), ...[-8, -4, -2, -1, 1, 2, 4, 8].map((t) => H(0, t)), ...[-28, -24, -19, -12, -1, 1, 12, 19, 24].map((o) => C(o)), ...[-2, -1, 1, 2].map((t) => C(0, t)), C(-12, -2), C(-12, 2), C(-19, -2), C(-19, 2),
  L(0), L(-12), L(-19), L(-24), L(-28), L(12), S(0), [2, 0, 0], [5, 0, 0], [5, 1, 0], [6, 0, 0]];
if (SECOND.length !== 64) throw new Error('second: ' + SECOND.length);
