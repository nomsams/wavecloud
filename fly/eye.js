// The cut fly: a small spiking net that watches how much a clip's picture changes from one picture to the next and says where the cuts are.
// Same family as the beat fly (fly/net.js): leaky neurons that spike, delays, a loop, adaptation-free and tiny. What it sees per picture:
// how big the jump is against the clip's own pace and against its neighbourhood (so a cut inside fast movement counts, a calm clip's small
// cuts count), how sharp it is against the pictures before and after, and how long a picture is. What it says: how likely a cut is here (0..1).
// Weights come from fly/cut.json (made by train/cutfly.mjs). Pure functions, no page: tools/test-cutfly.mjs tests them.
// FEATS: inputs per picture. 5 from the grey movement alone; each extra measure of a picture (colour change, change in one part of the screen, grey histogram: tools/picfeat.mjs)
// adds 2 more. A net knows its own size from its weights (makeEye); setFeats is for the training script.
export let FEATS = 5; export const setFeats = (n) => { FEATS = n; };
export const DELAYS = [0, 1, 2, 3], THETA = 0.5, SLOPE = 6;
export const featsFor = (extra) => 5 + 2 * (extra ? extra.length : 0);
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

/** the inputs of every picture of a clip: motion (mean grey step to the picture before, one per picture), step (ms between pictures) -> Float32Array(n * FEATS) */
export function features(motion, step = 40, reach = 12, extra = null) {
  const n = motion.length, F = featsFor(extra), out = new Float32Array(n * F), m = median(motion) + 0.5;
  for (let i = 0; i < n; i++) {
    const v = motion[i], lo = Math.max(0, i - reach), hi = Math.min(n, i + reach + 1), lm = median(motion.slice(lo, hi)) + 0.5;
    const prev = i > 0 ? motion[i - 1] : v, next = i < n - 1 ? motion[i + 1] : v;
    const at = i * F;
    out[at] = Math.log1p(v / m) / 3;                                              // against the pace of the whole clip
    out[at + 1] = Math.log1p(v / lm) / 3;                                         // against the half second around it
    out[at + 2] = Math.log1p(v / 10) / 2.5;                                       // how big in itself
    out[at + 3] = Math.max(-1.5, Math.min(2.5, Math.log((v + 1) / (Math.max(prev, next) + 1)) / 1.5));   // how sharp: a cut is alone, movement is not
    out[at + 4] = step / 80;
    (extra || []).forEach((x, e) => {                                              // the same two looks at every extra measure: against the clip's pace, and how alone the jump is
      const me = median(x) + 0.5, pv = i > 0 ? x[i - 1] : x[i], nx = i < n - 1 ? x[i + 1] : x[i];
      out[at + 5 + 2 * e] = Math.log1p(x[i] / me) / 3;
      out[at + 6 + 2 * e] = Math.max(-1.5, Math.min(2.5, Math.log((x[i] + 1) / (Math.max(pv, nx) + 1)) / 1.5));
    });
  }
  return out;
}

/** The sound cut maker's inputs (the same net, fed with the song instead of the picture): at every moment of a timeline, where it is in the beat (sine and cosine of the position in 1, 2, 4 and 8 beats)
 *  and what the sound does (new sound in four bands, rise of the loudness, each against the song's own median, a log so a drum hit and a soft one both count).
 *  @param a { fps, flux: [4][frames], level: [frames] } from tools/audiofeat.mjs or the ear  @param times ms of every moment  @param grid { start, period } ms of the beat
 *  @returns Float32Array(times.length * SOUND_FEATS) */
export const SOUND_FEATS = 13;
export function soundFeatures(a, times, grid) {
  const n = times.length, out = new Float32Array(n * SOUND_FEATS), lv = a.level, rise = Float64Array.from(lv, (v, i) => Math.max(0, v - (i ? lv[i - 1] : v)));
  const series = [...a.flux, rise].map((s) => { const m = median(s) + 0.02; return { s, m }; });
  for (let i = 0; i < n; i++) {
    const t = times[i], at = i * SOUND_FEATS, beats = (t - grid.start) / grid.period;
    [1, 2, 4, 8].forEach((len, k) => { const ph = 2 * Math.PI * (((beats / len) % 1) + 1); out[at + 2 * k] = Math.sin(ph); out[at + 2 * k + 1] = Math.cos(ph); });
    const from = Math.max(0, Math.round(((t - 40) / 1000) * a.fps)), to = Math.min(lv.length - 1, Math.round(((t + 60) / 1000) * a.fps));
    series.forEach(({ s, m }, k) => { let v = 0; for (let j = from; j <= to; j++) if (s[j] > v) v = s[j]; out[at + 8 + k] = Math.min(1.5, Math.log1p(v / m) / 3); });
  }
  return out;
}

/** how likely a cut is at every moment, from the sound: curve of the net over soundFeatures */
export function soundCurve(eye, u, n) {
  const F = eye.F, p = new Float64Array(n); eye.reset();
  for (let i = 0; i < n; i++) p[i] = eye.step(u.subarray(i * F, (i + 1) * F));
  return p;
}

/** the net, one picture at a time. weights: { WA [A][F], bA, aA, WU [D][W][A], bW, aW, loop [W][W], oW [W], oA [A], bo } as flat arrays (the shapes in info) */
export function makeEye(j) {
  if (j.nets) { const nets = j.nets.map(makeNet); return { swarm: nets, F: nets[0].F, reach: nets[0].reach, A: nets[0].A, W: nets[0].W, reset() { for (const n of nets) n.reset(); } }; }       // a swarm: several nets whose answers are averaged (cutCurve)
  return makeNet(j);
}
function makeNet({ info, weights }) {
  const { A, W } = info, reach = info.reach || 12, F = weights.WA.shape ? weights.WA.shape[1] : FEATS, w = (k) => Float64Array.from(weights[k].data);
  const WA = w('WA'), bA = w('bA'), aA = w('aA').map(sigmoid), WU = w('WU'), bW = w('bW'), aW = w('aW').map(sigmoid), loop = w('loop'), oW = w('oW'), oA = w('oA'), bo = w('bo')[0];
  const vA = new Float64Array(A), sA = Array.from({ length: DELAYS.length }, () => new Float64Array(A)), vW = new Float64Array(W), sW = new Float64Array(W), sWprev = new Float64Array(W);
  return {
    A, W, F, reach,
    reset() { vA.fill(0); vW.fill(0); sW.fill(0); for (const s of sA) s.fill(0); },
    /** @param u FEATS inputs of one picture  @returns how likely a cut is here, 0 to 1 */
    step(u) {
      const last = sA[DELAYS.length - 1]; sA.pop(); sA.unshift(last);               // sA[d] = the spikes d pictures ago (sA[0] is written now)
      const now = sA[0];
      for (let a = 0; a < A; a++) {
        let I = bA[a]; for (let f = 0; f < F; f++) I += WA[a * F + f] * u[f];
        const reset = sA[1] ? sA[1][a] : 0;
        vA[a] = aA[a] * vA[a] * (1 - reset) + (1 - aA[a]) * I; now[a] = vA[a] > THETA ? 1 : 0;
      }
      sWprev.set(sW);
      let z = bo;
      for (let k = 0; k < W; k++) {
        let I = bW[k];
        for (let d = 0; d < DELAYS.length; d++) { const s = sA[DELAYS[d]], at = (d * W + k) * A; for (let a = 0; a < A; a++) if (s[a]) I += WU[at + a]; }
        for (let m = 0; m < W; m++) if (sWprev[m]) I += loop[k * W + m];
        vW[k] = aW[k] * vW[k] * (1 - sWprev[k]) + (1 - aW[k]) * I; sW[k] = vW[k] > THETA ? 1 : 0;
        if (sW[k]) z += oW[k];
      }
      for (let a = 0; a < A; a++) if (now[a]) z += oA[a];
      return sigmoid(z);
    },
  };
}

/** how likely a cut is at every picture of a clip */
export function cutCurve(eye, motion, step, extra = null) {
  if (eye.swarm) {                                                               // a swarm: the answers of its nets added up as margins (logits), the rule that worked best in the fly lab (a plain majority and a learned judge were worse)
    const cs = eye.swarm.map((e) => cutCurve(e, motion, step, extra)), out = new Float64Array(motion.length), lg = (p) => Math.log(Math.max(1e-4, Math.min(1 - 1e-4, p)) / (1 - Math.max(1e-4, Math.min(1 - 1e-4, p))));
    for (let i = 0; i < out.length; i++) { let z = 0; for (const c of cs) z += lg(c[i]); out[i] = sigmoid(z / cs.length); }
    return out;
  }
  const F = eye.F, u = features(motion, step, eye.reach || 12, F > 5 ? extra : null), n = motion.length, p = new Float64Array(n); eye.reset();
  for (let i = 0; i < n; i++) p[i] = eye.step(u.subarray(i * F, (i + 1) * F));
  return p;
}

/** the pictures where the curve peaks above `level`; two peaks closer than `gap` pictures: the higher one */
export function pickPeaks(p, level = 0.5, gap = 2) {
  const out = [];
  for (let i = 1; i < p.length - 1; i++) {
    if (!(p[i] >= level && p[i] >= p[i - 1] && p[i] > p[i + 1])) continue;
    const last = out[out.length - 1];
    if (last != null && i - last < gap) { if (p[i] > p[last]) out[out.length - 1] = i; } else out.push(i);
  }
  return out;
}

/** the cuts of a clip (the fly's own level is info.level; a higher one finds fewer, a lower one more). @returns [{ t (ms), v (the jump), p }] */
export function flyCuts(eye, times, motion, step, level = 0.5, gap = 2) {
  const p = cutCurve(eye, motion, step);
  return pickPeaks(p, level, gap).map((i) => ({ t: times[i], v: motion[i], p: Math.round(p[i] * 1000) / 1000 }));
}
