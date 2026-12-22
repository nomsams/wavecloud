// The note fly: for every note from C3 to B5 the same small spiking net (weights from fly/notes.json, made by train/notefly.mjs) reads that note's 16 numbers
// (fly/notefront.js) frame by frame and says two things: "this note is sounding now" and "this note was just struck". decodeNotes turns the two curves of
// all 36 notes into a note list: pitch, start, end. Same net family as the cut fly and the beat fly (leaky neurons, delays, a loop): pure functions, no page.
import { NF, NOTES, NOTE_LO, HOP, RATE, listen, noteInputs } from './notefront.js';
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
export const THETA = 0.5;
export const SECONDS_PER_FRAME = HOP / RATE;

/** One net (the same weights serve every note). j: { info: { A, W, F, O, delays }, weights: { WA, bA, aA, WU, bW, aW, loop, oW, oA, bo: { data } } } */
export function makeNoteNet(j) {
  const { A, W, F, O, delays } = j.info, w = (k) => Float64Array.from(j.weights[k].data ?? j.weights[k]);
  const WA = w('WA'), bA = w('bA'), aA = w('aA').map(sigmoid), WU = w('WU'), bW = w('bW'), aW = w('aW').map(sigmoid), loop = w('loop'), oW = w('oW'), oA = w('oA'), bo = w('bo');
  const D = delays.length, keep = Math.max(...delays) + 1;
  const vA = new Float64Array(A), vW = new Float64Array(W), sW = new Float64Array(W), sWprev = new Float64Array(W), out = new Float64Array(O);
  let hist = Array.from({ length: keep }, () => new Float64Array(A));       // hist[0] = the spikes of the first layer now, hist[d] = d frames ago
  return {
    A, W, F, O, delays,
    reset() { vA.fill(0); vW.fill(0); sW.fill(0); for (const h of hist) h.fill(0); },
    /** @param u F inputs of one frame  @returns Float64Array(O): how likely, 0 to 1 (reused: copy it) */
    step(u) {
      const last = hist.pop(); hist.unshift(last);
      const now = hist[0], before = hist[1] || null;
      for (let a = 0; a < A; a++) {
        let I = bA[a]; for (let f = 0; f < F; f++) I += WA[a * F + f] * u[f];
        vA[a] = aA[a] * vA[a] * (before ? 1 - before[a] : 1) + (1 - aA[a]) * I; now[a] = vA[a] > THETA ? 1 : 0;
      }
      sWprev.set(sW);
      for (let k = 0; k < W; k++) {
        let I = bW[k];
        for (let d = 0; d < D; d++) { const s = hist[delays[d]], at = (d * W + k) * A; for (let a = 0; a < A; a++) if (s[a]) I += WU[at + a]; }
        for (let m = 0; m < W; m++) if (sWprev[m]) I += loop[k * W + m];
        vW[k] = aW[k] * vW[k] * (1 - sWprev[k]) + (1 - aW[k]) * I; sW[k] = vW[k] > THETA ? 1 : 0;
      }
      for (let o = 0; o < O; o++) {
        let z = bo[o];
        for (let k = 0; k < W; k++) if (sW[k]) z += oW[o * W + k];
        for (let a = 0; a < A; a++) if (now[a]) z += oA[o * A + a];
        out[o] = sigmoid(z);
      }
      return out;
    },
  };
}

/** The curves of all notes over a whole sound. ear: from listen(). @returns { n, on, start } Float32Array(NOTES * n) each, note k at k * n */
export function noteCurves(net, ear) {
  const n = ear.n, K = ear.notes ?? NOTES, on = new Float32Array(K * n), start = new Float32Array(K * n), u = new Float32Array(n * NF);
  for (let k = 0; k < K; k++) {
    noteInputs(ear, k, u); net.reset();
    for (let t = 0; t < n; t++) { const p = net.step(u.subarray(t * NF, (t + 1) * NF)); on[k * n + t] = p[0]; start[k * n + t] = p[1]; }
  }
  return { n, on, start, notes: K, noteLo: ear.noteLo ?? NOTE_LO, dt: ear.fps ? 1 / ear.fps : SECONDS_PER_FRAME };
}

/** Curves to a note list. opts: { on (level of "sounding", 0.5), start (level of "struck", 0.5), minFrames (3), hold (frames below the level that end a note, 2), gap (fewest frames between two strikes of one note, 3),
 *  smooth (frames averaged over, 1 = none), edge (a rise of "sounding" with no strike near it also starts a note, true) }
 *  @returns [{ midi, on, off (seconds) }] sorted by start */
export function decodeNotes(c, opts = {}) {
  const n = c.n, L = opts.on ?? 0.5, S = opts.start ?? 0.5, minFrames = opts.minFrames ?? 3, hold = opts.hold ?? 2, gap = opts.gap ?? 3, edge = opts.edge ?? true, out = [];
  const on = blur(c.on, n, opts.smooth ?? 1), start = blur(c.start, n, opts.smooth ?? 1);
  const K = c.notes ?? NOTES, lo = c.noteLo ?? NOTE_LO, dt = c.dt ?? SECONDS_PER_FRAME;
  for (let k = 0; k < K; k++) {
    const o = k * n, starts = [];
    for (let t = 1; t < n - 1; t++) {                                                       // the strongest "struck" in a short stretch, or a rise of "sounding" with none near
      const s = start[o + t];
      if (s >= S && s >= start[o + t - 1] && s > start[o + t + 1]) { if (starts.length && t - starts[starts.length - 1] < gap) { if (s > start[o + starts[starts.length - 1]]) starts[starts.length - 1] = t; } else starts.push(t); }
    }
    if (edge) for (let t = 1; t < n; t++) if (on[o + t] >= L && on[o + t - 1] < L && !starts.some((s) => Math.abs(s - t) <= 3)) starts.push(t);
    starts.sort((a, b) => a - b);
    for (let i = 0; i < starts.length; i++) {
      const s = starts[i], limit = i + 1 < starts.length ? starts[i + 1] : n;
      let e = s, quiet = 0, first = s;
      while (e < limit) { if (on[o + e] < L * 0.8) { if (!quiet) first = e; quiet++; if (quiet >= hold) break; } else quiet = 0; e++; }
      if (quiet) e = Math.max(s, first);                                                  // it ended where the first quiet frame came
      if (e - s < minFrames) continue;
      out.push({ midi: lo + k, on: s * dt, off: e * dt });
    }
  }
  return out.sort((a, b) => a.on - b.on || a.midi - b.midi);
}

const blur = (a, n, w) => { if (w <= 1) return a; const out = new Float32Array(a.length), h = w >> 1; for (let k = 0; k < a.length / n; k++) for (let t = 0; t < n; t++) { let s = 0, c = 0; for (let d = -h; d <= h; d++) { const u = t + d; if (u >= 0 && u < n) { s += a[k * n + u]; c++; } } out[k * n + t] = s / c; } return out; };

/** the whole thing: sound to notes. Float32Array at 22 050 Hz with the narrow ears (C3 to B5), or at 44 100 Hz with the wide ears from notewide.js (E0 to D#10): hearNotes(net, pcm, opts, wideListen) */
export function hearNotes(net, pcm, opts, ears = listen) { return decodeNotes(noteCurves(net, ears(pcm)), opts); }
