// The cut fly's net with its learning: forward through a clip, then backwards through time (surrogate gradient: a spike is a step, learned as if it were a
// steep sigmoid). Plain loops over typed arrays, no libraries. The forward pass in 'hard' mode is the same as fly/eye.js (tools/test-cutfly.mjs checks that).
import { FEATS, DELAYS, THETA, SLOPE } from '../fly/eye.js';

const sig = (x) => 1 / (1 + Math.exp(-x));
export const shapes = (A, W) => ({ WA: A * FEATS, bA: A, aA: A, WU: DELAYS.length * W * A, bW: W, aW: W, loop: W * W, oW: W, oA: A, bo: 1 });
export const zeros = (A, W) => Object.fromEntries(Object.entries(shapes(A, W)).map(([k, n]) => [k, new Float64Array(n)]));

export function init(A, W, rand) {
  const P = zeros(A, W), g = () => { let s = 0; for (let i = 0; i < 6; i++) s += rand(); return (s - 3) / 1.0; };            // about normal
  for (let i = 0; i < P.WA.length; i++) P.WA[i] = g() * 1.2;
  for (let a = 0; a < A; a++) { P.bA[a] = -0.2 + g() * 0.2; P.aA[a] = -0.5 + g() * 0.5; }
  for (let i = 0; i < P.WU.length; i++) P.WU[i] = g() * 0.5;
  for (let k = 0; k < W; k++) { P.bW[k] = -0.2 + g() * 0.2; P.aW[k] = -0.5 + g() * 0.5; }
  for (let i = 0; i < P.loop.length; i++) P.loop[i] = g() * 0.15;
  for (let i = 0; i < P.oW.length; i++) P.oW[i] = g() * 0.5;
  for (let i = 0; i < P.oA.length; i++) P.oA[i] = g() * 0.3;
  P.bo[0] = -2;
  return P;
}

/** Runs a clip. u: Float32Array(n * FEATS). Returns the curve p and what backward needs. */
export function forward(P, A, W, u, n, smooth = false) {
  const aA = P.aA.map(sig), aW = P.aW.map(sig), D = DELAYS.length;
  const vA = new Float64Array((n + 1) * A), sA = new Float64Array((n + 1) * A), IA = new Float64Array(n * A);       // slot t+1 holds time t (slot 0 = before the start)
  const vW = new Float64Array((n + 1) * W), sW = new Float64Array((n + 1) * W), IW = new Float64Array(n * W), p = new Float64Array(n);
  const spike = smooth ? (v) => sig(SLOPE * 2 * (v - THETA)) : (v) => (v > THETA ? 1 : 0);
  for (let t = 0; t < n; t++) {
    for (let a = 0; a < A; a++) {
      let I = P.bA[a]; for (let f = 0; f < FEATS; f++) I += P.WA[a * FEATS + f] * u[t * FEATS + f];
      IA[t * A + a] = I;
      const v = aA[a] * vA[t * A + a] * (1 - sA[t * A + a]) + (1 - aA[a]) * I;
      vA[(t + 1) * A + a] = v; sA[(t + 1) * A + a] = spike(v);
    }
    let z = P.bo[0];
    for (let k = 0; k < W; k++) {
      let I = P.bW[k];
      for (let d = 0; d < D; d++) { const s = t - DELAYS[d]; if (s < 0) continue; const at = (d * W + k) * A, o = (s + 1) * A; for (let a = 0; a < A; a++) I += P.WU[at + a] * sA[o + a]; }
      for (let m = 0; m < W; m++) I += P.loop[k * W + m] * sW[t * W + m];
      IW[t * W + k] = I;
      const v = aW[k] * vW[t * W + k] * (1 - sW[t * W + k]) + (1 - aW[k]) * I;
      vW[(t + 1) * W + k] = v; sW[(t + 1) * W + k] = spike(v);
      z += P.oW[k] * sW[(t + 1) * W + k];
    }
    for (let a = 0; a < A; a++) z += P.oA[a] * sA[(t + 1) * A + a];
    p[t] = sig(z);
  }
  return { p, vA, sA, IA, vW, sW, IW, aA, aW, smooth };
}

/** Binary cross entropy of the curve against the labels (weight per picture), and its gradient into G (added). Returns the loss (sum of weights * bce). */
export function backward(P, G, A, W, u, n, F, y, wt) {
  const { p, vA, sA, IA, vW, sW, IW, aA, aW } = F, D = DELAYS.length;
  const spd = (v) => { const e = sig(SLOPE * 2 * (v - THETA)); return SLOPE * 2 * e * (1 - e); };       // the learned slope of a spike
  const dsA = new Float64Array((n + 1) * A), dsW = new Float64Array((n + 1) * W), dvA = new Float64Array((n + 2) * A), dvW = new Float64Array((n + 2) * W);
  let loss = 0;
  for (let t = 0; t < n; t++) { const e = 1e-9; loss += wt[t] * -(y[t] * Math.log(p[t] + e) + (1 - y[t]) * Math.log(1 - p[t] + e)); }
  for (let t = n - 1; t >= 0; t--) {
    const dz = wt[t] * (p[t] - y[t]);
    G.bo[0] += dz;
    for (let k = 0; k < W; k++) { G.oW[k] += dz * sW[(t + 1) * W + k]; dsW[(t + 1) * W + k] += dz * P.oW[k]; }
    for (let a = 0; a < A; a++) { G.oA[a] += dz * sA[(t + 1) * A + a]; dsA[(t + 1) * A + a] += dz * P.oA[a]; }
    // the hidden layer at time t
    for (let k = 0; k < W; k++) {
      const v = vW[(t + 1) * W + k], prevV = vW[t * W + k], prevS = sW[t * W + k];
      const dv = dsW[(t + 1) * W + k] * spd(v) + dvW[(t + 2) * W + k] * aW[k] * (1 - sW[(t + 1) * W + k]);
      dvW[(t + 1) * W + k] = dv;
      const dI = dv * (1 - aW[k]), I = IW[t * W + k];
      G.aW[k] += dv * (prevV * (1 - prevS) - I) * aW[k] * (1 - aW[k]);
      G.bW[k] += dI;
      for (let d = 0; d < D; d++) { const s = t - DELAYS[d]; if (s < 0) continue; const at = (d * W + k) * A, o = (s + 1) * A; for (let a = 0; a < A; a++) { G.WU[at + a] += dI * sA[o + a]; dsA[o + a] += dI * P.WU[at + a]; } }
      for (let m = 0; m < W; m++) { G.loop[k * W + m] += dI * sW[t * W + m]; dsW[t * W + m] += dI * P.loop[k * W + m]; }
      dsW[t * W + k] += -dv * aW[k] * prevV;                                                         // the reset: a spike now clears the membrane for the next step
    }
    // the first layer at time t
    for (let a = 0; a < A; a++) {
      const v = vA[(t + 1) * A + a], prevV = vA[t * A + a], prevS = sA[t * A + a];
      const dv = dsA[(t + 1) * A + a] * spd(v) + dvA[(t + 2) * A + a] * aA[a] * (1 - sA[(t + 1) * A + a]);
      dvA[(t + 1) * A + a] = dv;
      const dI = dv * (1 - aA[a]), I = IA[t * A + a];
      G.aA[a] += dv * (prevV * (1 - prevS) - I) * aA[a] * (1 - aA[a]);
      G.bA[a] += dI;
      for (let f = 0; f < FEATS; f++) G.WA[a * FEATS + f] += dI * u[t * FEATS + f];
      dsA[t * A + a] += -dv * aA[a] * prevV;
    }
  }
  return loss;
}

/** plain Adam over the dict of arrays; decay is weight decay on the weights (not the biases or time constants) */
export function adam(P, G, state, { lr = 0.003, b1 = 0.9, b2 = 0.999, decay = 1e-4 } = {}) {
  state.t = (state.t || 0) + 1;
  const c1 = 1 - Math.pow(b1, state.t), c2 = 1 - Math.pow(b2, state.t);
  for (const k of Object.keys(P)) {
    const m = (state.m ||= {})[k] ||= new Float64Array(P[k].length), v = (state.v ||= {})[k] ||= new Float64Array(P[k].length), w = P[k], g = G[k];
    const dec = /^(WA|WU|loop|oW|oA)$/.test(k) ? decay : 0;
    for (let i = 0; i < w.length; i++) { m[i] = b1 * m[i] + (1 - b1) * g[i]; v[i] = b2 * v[i] + (1 - b2) * g[i] * g[i]; w[i] -= lr * ((m[i] / c1) / (Math.sqrt(v[i] / c2) + 1e-8) + dec * w[i]); }
  }
}
