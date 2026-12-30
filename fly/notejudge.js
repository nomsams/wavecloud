// The judge of the note fly: it decides which hunches are notes. The big fly and its second look have a hunch about nine in ten of the right notes, but judged one by one, moment by moment, only about half of them
// are sure enough to be written down. Here every place where a note may have been struck (a small peak of "struck") is a candidate, described by 182 numbers: the curves around it, what sounds and is struck on the other
// notes at that moment, the sound itself at the pitch and its overtones, and what is played in the three seconds on either side (how often this note, which notes of the scale). A small net of two layers, or a few that vote,
// says how sure it is. Trained by train/card/judge/. Pure functions: a whole song takes a second on the processor.
import { wholeSound } from './notefront.js';
const OTHER = [-36, -34, -31, -28, -24, -19, -12, -7, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 7, 12, 19, 24, 28, 31, 34, 36];
const NEAR = [-16, -12, -9, -6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 6, 9, 12, 16, 24], PRE = [-28, -24, -19, -12, -2, -1, 1, 2, 12, 19, 24], EAR = [-16, -8, -4, -2, -1, 0, 1, 2, 3, 4, 6, 8, 12], HARM = [12, 19, 24, 28, 31, -12, -19, -24, -28], WIDE = 150;
export const NAMES = [...NEAR.map((d) => 'own start ' + d), ...NEAR.map((d) => 'own on ' + d), ...OTHER.map((o) => 'other on ' + o), ...OTHER.map((o) => 'other start ' + o), ...PRE.map((o) => 'other before ' + o), ...EAR.map((d) => 'L ' + d), ...EAR.map((d) => 'S ' + d), ...[-2, -1, 1, 2].map((o) => 'L beside ' + o), ...HARM.flatMap((o) => ['L before ' + o, 'L after ' + o, 'S rise ' + o]),
  'ctx sounding', 'ctx strikes', ...Array.from({ length: 12 }, (_, i) => 'ctx class ' + i), 'ctx last', 'ctx last p', 'ctx next', 'ctx next p', 'poly on', 'poly start', 'poly before', 'loud', 'rise', 'pitch', 'len 0.5', 'len 0.8'];
export const NFEAT = NAMES.length;
/** the candidates, note by note: Int32Array of [note index, frame] pairs */
export function candidates(c, K, min = 0.1, gap = 3) {
  const { n, start } = c, out = []; for (let k = 0; k < K; k++) { const o = k * n; let last = -99; for (let t = 1; t < n - 1; t++) { const s = start[o + t]; if (s < min || s < start[o + t - 1] || s <= start[o + t + 1]) continue; if (t - last < gap) { if (s > start[o + last]) { out[out.length - 1] = t; last = t; } } else { out.push(k, t); last = t; } } } return Int32Array.from(out);
}
/** the numbers of all candidates: Float32Array(count * NFEAT) */
export function describe(c, K, noteLo, ear, whole, cand) {
  const { n, on, start } = c, N = cand.length / 2, out = new Float32Array(N * NFEAT), { nb, low, L, S } = ear, run = new Float32Array(K * (n + 1)), cls = new Float32Array(12 * (n + 1)), pOn = new Float32Array(n), pSt = new Float32Array(n);
  for (let k = 0; k < K; k++) { let s = 0; const pc = (noteLo + k) % 12; for (let t = 0; t < n; t++) { const v = on[k * n + t]; s += v; run[k * (n + 1) + t + 1] = s; cls[pc * (n + 1) + t + 1] += s; pOn[t] += v; pSt[t] += start[k * n + t]; } }
  const mean = (k, a, b) => { a = Math.max(0, a); b = Math.min(n, b); return k < 0 || k >= K || b <= a ? 0 : (run[k * (n + 1) + b] - run[k * (n + 1) + a]) / (b - a); }, at = (x, k, t) => (k < 0 || k >= K || t < 0 || t >= n ? 0 : x[k * n + t]), e = (x, m, t) => { const b = m - low; return t < 0 || t >= n || b < 0 || b >= nb ? 0 : x[t * nb + b]; };
  const from = new Int32Array(K + 1); { let i = 0; for (let k = 0; k < K; k++) { from[k] = i; while (i < N && cand[2 * i] === k) i++; } from[K] = i; }
  for (let i = 0; i < N; i++) {
    const k = cand[2 * i], t = cand[2 * i + 1], m = noteLo + k; let q = i * NFEAT; const put = (v) => { out[q++] = v; };
    for (const d of NEAR) put(at(start, k, t + d)); for (const d of NEAR) put(at(on, k, t + d));
    for (const o of OTHER) put(mean(k + o, t + 1, t + 7)); for (const o of OTHER) { let v = 0; for (let d = -2; d <= 2; d++) v = Math.max(v, at(start, k + o, t + d)); put(v); } for (const o of PRE) put(mean(k + o, t - 7, t - 1));
    for (const d of EAR) put(e(L, m, t + d)); for (const d of EAR) put(e(S, m, t + d)); for (const o of [-2, -1, 1, 2]) put(e(L, m + o, t + 3)); for (const o of HARM) { put(e(L, m + o, t - 4)); put(e(L, m + o, t + 4)); put(Math.max(e(S, m + o, t), e(S, m + o, t + 1), e(S, m + o, t + 2)) - e(S, m + o, t - 3)); }
    const a = Math.max(0, t - WIDE), b = Math.min(n, t + WIDE + 1); put(mean(k, a, b)); let hits = 0, lt = -99, lp = 0, nt = 999, np = 0;
    for (let j = from[k]; j < from[k + 1]; j++) { if (j === i) continue; const u = cand[2 * j + 1], p = start[k * n + u]; if (u < a || u >= b) continue; hits += p * p; if (p > 0.3) { if (u < t) { lt = u; lp = p; } else if (nt === 999) { nt = u; np = p; } } } put(hits / ((b - a) / 50));
    let all = 1e-3; for (let x = 0; x < 12; x++) all += cls[x * (n + 1) + b] - cls[x * (n + 1) + a]; for (let x = 0; x < 12; x++) { const z = (m + x) % 12; put((cls[z * (n + 1) + b] - cls[z * (n + 1) + a]) / all); }
    put(Math.min(1, (t - lt) / 100)); put(lp); put(Math.min(1, (nt - t) / 100)); put(np); put(Math.min(3, (pOn[Math.min(n - 1, t + 4)]) / 8)); let ps = 0; for (let d = -2; d <= 2; d++) if (t + d >= 0 && t + d < n) ps = Math.max(ps, pSt[t + d]); put(Math.min(3, ps / 5)); put(Math.min(3, pOn[Math.max(0, t - 4)] / 8));
    put(whole[2 * Math.min(n - 1, t + 2)]); put(Math.max(whole[2 * t + 1], whole[2 * Math.min(n - 1, t + 1) + 1])); put(m / 60 - 1); let l = 0; while (t + l < n && l < 100 && on[k * n + t + l] > 0.5) l++; put(l / 50); let g = 0; while (t + g < n && g < 100 && on[k * n + t + g] > 0.8) g++; put(g / 50);
  }
  return out;
}

/** one layer of the net: out = W a + B, and what is below zero counts a twentieth (not in the last layer). Four cells at a time, which the processor does about three times faster than one by one; the sums are the same */
function layer(W, B, a, out, n, m, last) {
  let q = 0;
  for (; q + 4 <= m; q += 4) {
    const o0 = q * n, o1 = o0 + n, o2 = o1 + n, o3 = o2 + n; let z0 = B[q], z1 = B[q + 1], z2 = B[q + 2], z3 = B[q + 3];
    for (let k = 0; k < n; k++) { const v = a[k]; z0 += W[o0 + k] * v; z1 += W[o1 + k] * v; z2 += W[o2 + k] * v; z3 += W[o3 + k] * v; }
    out[q] = last || z0 > 0 ? z0 : 0.05 * z0; out[q + 1] = last || z1 > 0 ? z1 : 0.05 * z1; out[q + 2] = last || z2 > 0 ? z2 : 0.05 * z2; out[q + 3] = last || z3 > 0 ? z3 : 0.05 * z3;
  }
  for (; q < m; q++) { let z = B[q]; const o = q * n; for (let k = 0; k < n; k++) z += W[o + k] * a[k]; out[q] = last || z > 0 ? z : 0.05 * z; }
}

/** the judge from its weights file. j: { info: { nets: [{ use: [which numbers], S: [layer sizes] }], cut, sounding }, weights: { mu0, sd0, w0_0, b0_0, ... } } */
export function makeJudge(j) {
  const get = (k) => Float32Array.from(j.weights[k].data ?? j.weights[k]), nets = j.info.nets.map(({ use, S }, i) => ({ use, S, mu: get('mu' + i), sd: get('sd' + i), w: S.slice(1).map((_, l) => get(`w${i}_${l}`)), b: S.slice(1).map((_, l) => get(`b${i}_${l}`)), act: S.map((n) => new Float32Array(n)) }));
  /** how sure each candidate is a note, 0 to 1. x: what describe() gave */
  const sure = (x) => { const N = x.length / NFEAT, out = new Float32Array(N); for (const { use, S, mu, sd, w, b, act } of nets) { const L = S.length - 1; for (let i = 0; i < N; i++) { for (let f = 0; f < S[0]; f++) act[0][f] = Math.max(-5, Math.min(5, (x[i * NFEAT + use[f]] - mu[f]) / sd[f])); for (let l = 0; l < L; l++) layer(w[l], b[l], act[l], act[l + 1], S[l], S[l + 1], l === L - 1); out[i] += act[L][0] / nets.length; } } return out.map((v) => 1 / (1 + Math.exp(-v))); };
  return { sure, cut: j.info.cut, sounding: j.info.sounding };
}

/** The notes of a sound. c: the curves of the second look (all notes that are listened for), ear: what the wide ears heard. @returns [{ midi, on, off (seconds), p (how surely it sounds, the mean of "sounding" over the note) }] sorted by start, like decodeNotes */
export function judgeNotes(judge, c, ear) {
  const { n, on } = c, K = c.notes, cand = candidates(c, K), N = cand.length / 2, sure = judge.sure(describe(c, K, c.noteLo, ear, ear.whole ||= wholeSound(ear), cand)), out = [];
  for (let j = 0; j < N; j++) {
    if (sure[j] < judge.cut) continue;
    const k = cand[2 * j], t = cand[2 * j + 1], o = k * n; let lim = n; for (let q = j + 1; q < N && cand[2 * q] === k; q++) if (sure[q] >= judge.cut) { lim = cand[2 * q + 1]; break; }
    let e = t + 1, quiet = 0, first = -1; while (e < lim) { if (on[o + e] < judge.sounding) { if (!quiet) first = e; if (++quiet >= 2) break; } else quiet = 0; e++; }          // it sounds until its curve falls, or until the note is struck again
    if (quiet) e = first; e = Math.max(e, t + 3); let sum = 0, m = 0; for (let u = t; u < Math.min(n, e); u++) { sum += on[o + u]; m++; } out.push({ midi: c.noteLo + k, on: t * c.dt, off: e * c.dt, p: sum / m });
  }
  return out.sort((a, b) => a.on - b.on || a.midi - b.midi);
}
