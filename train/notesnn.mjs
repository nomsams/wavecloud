// The note fly's net with its learning. The same kind of net as the cut fly (train/snn.mjs: leaky neurons that spike, delays, a loop, surrogate gradient
// backwards through time) but with F inputs and O outputs as settings, since it reads 16 numbers a note and answers two things:
// is this note sounding now, and did it just start. The forward pass in 'hard' mode is the one fly/notes.js runs (tools/test-notefly.mjs checks that).
export const THETA = 0.5, SLOPE = 6;
// Speed: most neurons are quiet at any moment. Forward (hard spikes) only visits the ones that spike; backward only passes gradient through neurons whose steep-sigmoid
// stand-in still has a slope of at least EPS (a neuron far from its threshold passes nothing on). EPS = 0 is exact (the gradient check uses it).
export let EPS = 1e-4; export const setEps = (e) => { EPS = e; };
const sig = (x) => 1 / (1 + Math.exp(-x));
export const shapes = ({ A, W, F, O, delays }) => ({ WA: A * F, bA: A, aA: A, WU: delays.length * W * A, bW: W, aW: W, loop: W * W, oW: O * W, oA: O * A, bo: O });
export const zeros = (net) => Object.fromEntries(Object.entries(shapes(net)).map(([k, n]) => [k, new Float64Array(n)]));

export function init(net, rand) {
  const { A, W, F, O } = net, P = zeros(net), g = () => { let s = 0; for (let i = 0; i < 6; i++) s += rand(); return s - 3; };
  for (let i = 0; i < P.WA.length; i++) P.WA[i] = (g() * 1.2) / Math.sqrt(F / 5);
  for (let a = 0; a < A; a++) { P.bA[a] = -0.2 + g() * 0.2; P.aA[a] = -0.5 + g() * 0.5; }
  for (let i = 0; i < P.WU.length; i++) P.WU[i] = g() * 0.5 * Math.sqrt(24 / A);
  for (let k = 0; k < W; k++) { P.bW[k] = -0.2 + g() * 0.2; P.aW[k] = -0.5 + g() * 0.5; }
  for (let i = 0; i < P.loop.length; i++) P.loop[i] = g() * 0.15;
  for (let i = 0; i < P.oW.length; i++) P.oW[i] = g() * 0.5;
  for (let i = 0; i < P.oA.length; i++) P.oA[i] = g() * 0.3;
  for (let o = 0; o < O; o++) P.bo[o] = -2;
  return P;
}

/** Runs one note's inputs u (n * F) through the net. Returns the curves p (n * O) and what backward needs. smooth: spikes as steep sigmoids (training), else hard steps. */
export function forward(net, P, u, n, smooth = false) {
  const { A, W, F, O, delays } = net, D = delays.length, aA = P.aA.map(sig), aW = P.aW.map(sig);
  const vA = new Float64Array((n + 1) * A), sA = new Float64Array((n + 1) * A), IA = new Float64Array(n * A);       // slot t+1 holds time t (slot 0 = before the start)
  const vW = new Float64Array((n + 1) * W), sW = new Float64Array((n + 1) * W), IW = new Float64Array(n * W), p = new Float64Array(n * O);
  const spike = smooth ? (v) => sig(SLOPE * 2 * (v - THETA)) : (v) => (v > THETA ? 1 : 0);
  const spA = smooth ? null : Array.from({ length: n + 1 }, () => []), spW = smooth ? null : Array.from({ length: n + 1 }, () => []);       // who spiked, per slot (hard spikes only)
  for (let t = 0; t < n; t++) {
    for (let a = 0; a < A; a++) {
      let I = P.bA[a]; for (let f = 0; f < F; f++) I += P.WA[a * F + f] * u[t * F + f];
      IA[t * A + a] = I;
      const v = aA[a] * vA[t * A + a] * (1 - sA[t * A + a]) + (1 - aA[a]) * I;
      vA[(t + 1) * A + a] = v; sA[(t + 1) * A + a] = spike(v); if (spA && sA[(t + 1) * A + a]) spA[t + 1].push(a);
    }
    for (let k = 0; k < W; k++) {
      let I = P.bW[k];
      for (let d = 0; d < D; d++) {
        const s = t - delays[d]; if (s < 0) continue; const at = (d * W + k) * A, o = (s + 1) * A;
        if (spA) { const L = spA[s + 1]; for (let i = 0; i < L.length; i++) I += P.WU[at + L[i]]; } else for (let a = 0; a < A; a++) I += P.WU[at + a] * sA[o + a];
      }
      if (spW) { const L = spW[t]; for (let i = 0; i < L.length; i++) I += P.loop[k * W + L[i]]; } else for (let m = 0; m < W; m++) I += P.loop[k * W + m] * sW[t * W + m];
      IW[t * W + k] = I;
      const v = aW[k] * vW[t * W + k] * (1 - sW[t * W + k]) + (1 - aW[k]) * I;
      vW[(t + 1) * W + k] = v; sW[(t + 1) * W + k] = spike(v); if (spW && sW[(t + 1) * W + k]) spW[t + 1].push(k);
    }
    for (let o = 0; o < O; o++) {
      let z = P.bo[o];
      if (spW) { for (const k of spW[t + 1]) z += P.oW[o * W + k]; for (const a of spA[t + 1]) z += P.oA[o * A + a]; }
      else { for (let k = 0; k < W; k++) z += P.oW[o * W + k] * sW[(t + 1) * W + k]; for (let a = 0; a < A; a++) z += P.oA[o * A + a] * sA[(t + 1) * A + a]; }
      p[t * O + o] = sig(z);
    }
  }
  return { p, vA, sA, IA, vW, sW, IW, aA, aW, spA, spW };
}

/** Binary cross entropy of the curves against the labels y (n * O), weight wt (n * O) per value; its gradient goes into G (added). Returns the loss. */
export function backward(net, P, G, u, n, Fw, y, wt) {
  const { A, W, F, O, delays } = net, D = delays.length, { p, vA, sA, IA, vW, sW, IW, aA, aW, spA, spW } = Fw;
  const spd = (v) => { const e = sig(SLOPE * 2 * (v - THETA)); return SLOPE * 2 * e * (1 - e); };       // the learned slope of a spike
  const liveA = Array.from({ length: n + 1 }, () => null), liveW = Array.from({ length: n + 1 }, () => null);        // per slot: the neurons whose spike still has a slope worth passing gradient to
  for (let s = 0; s <= n; s++) {
    const la = [], lw = [];
    for (let a = 0; a < A; a++) if (s === 0 || spd(vA[s * A + a]) >= EPS) la.push(a);
    for (let k = 0; k < W; k++) if (s === 0 || spd(vW[s * W + k]) >= EPS) lw.push(k);
    liveA[s] = la; liveW[s] = lw;
  }
  const dsA = new Float64Array((n + 1) * A), dsW = new Float64Array((n + 1) * W), dvA = new Float64Array((n + 2) * A), dvW = new Float64Array((n + 2) * W);
  let loss = 0;
  for (let i = 0; i < n * O; i++) { const e = 1e-9; loss += wt[i] * -(y[i] * Math.log(p[i] + e) + (1 - y[i]) * Math.log(1 - p[i] + e)); }
  for (let t = n - 1; t >= 0; t--) {
    for (let o = 0; o < O; o++) {
      const dz = wt[t * O + o] * (p[t * O + o] - y[t * O + o]);
      if (dz === 0) continue;
      G.bo[o] += dz;
      if (spW) { for (const k of spW[t + 1]) G.oW[o * W + k] += dz; for (const a of spA[t + 1]) G.oA[o * A + a] += dz; }
      else { for (let k = 0; k < W; k++) G.oW[o * W + k] += dz * sW[(t + 1) * W + k]; for (let a = 0; a < A; a++) G.oA[o * A + a] += dz * sA[(t + 1) * A + a]; }
      for (const k of liveW[t + 1]) dsW[(t + 1) * W + k] += dz * P.oW[o * W + k];
      for (const a of liveA[t + 1]) dsA[(t + 1) * A + a] += dz * P.oA[o * A + a];
    }
    for (let k = 0; k < W; k++) {                                                                      // the hidden layer at time t
      const v = vW[(t + 1) * W + k], prevV = vW[t * W + k], prevS = sW[t * W + k];
      const dv = dsW[(t + 1) * W + k] * spd(v) + dvW[(t + 2) * W + k] * aW[k] * (1 - sW[(t + 1) * W + k]);
      dvW[(t + 1) * W + k] = dv;
      if (dv === 0) continue;
      const dI = dv * (1 - aW[k]), I = IW[t * W + k];
      G.aW[k] += dv * (prevV * (1 - prevS) - I) * aW[k] * (1 - aW[k]);
      G.bW[k] += dI;
      for (let d = 0; d < D; d++) {
        const s = t - delays[d]; if (s < 0) continue; const at = (d * W + k) * A, o = (s + 1) * A;
        if (spA) { const L = spA[s + 1]; for (let i = 0; i < L.length; i++) G.WU[at + L[i]] += dI; } else for (let a = 0; a < A; a++) G.WU[at + a] += dI * sA[o + a];
        const live = liveA[s + 1]; for (let i = 0; i < live.length; i++) { const a = live[i]; dsA[o + a] += dI * P.WU[at + a]; }
      }
      if (spW) { const L = spW[t]; for (let i = 0; i < L.length; i++) G.loop[k * W + L[i]] += dI; } else for (let m = 0; m < W; m++) G.loop[k * W + m] += dI * sW[t * W + m];
      { const live = liveW[t]; for (let i = 0; i < live.length; i++) { const m = live[i]; dsW[t * W + m] += dI * P.loop[k * W + m]; } }
      dsW[t * W + k] += -dv * aW[k] * prevV;                                                         // the reset: a spike now clears the membrane for the next step
    }
    for (let a = 0; a < A; a++) {                                                                      // the first layer at time t
      const v = vA[(t + 1) * A + a], prevV = vA[t * A + a], prevS = sA[t * A + a];
      const dv = dsA[(t + 1) * A + a] * spd(v) + dvA[(t + 2) * A + a] * aA[a] * (1 - sA[(t + 1) * A + a]);
      dvA[(t + 1) * A + a] = dv;
      if (dv === 0) continue;
      const dI = dv * (1 - aA[a]), I = IA[t * A + a];
      G.aA[a] += dv * (prevV * (1 - prevS) - I) * aA[a] * (1 - aA[a]);
      G.bA[a] += dI;
      for (let f = 0; f < F; f++) G.WA[a * F + f] += dI * u[t * F + f];
      dsA[t * A + a] += -dv * aA[a] * prevV;
    }
  }
  return loss;
}

/** plain Adam over the dict of arrays; decay is weight decay on the weights (not the biases or time constants) */
export function adam(P, G, state, { lr = 0.003, b1 = 0.9, b2 = 0.999, decay = 1e-4, scale = 1 } = {}) {
  state.t = (state.t || 0) + 1;
  const c1 = 1 - Math.pow(b1, state.t), c2 = 1 - Math.pow(b2, state.t);
  for (const k of Object.keys(P)) {
    const m = (state.m ||= {})[k] ||= new Float64Array(P[k].length), v = (state.v ||= {})[k] ||= new Float64Array(P[k].length), w = P[k], g = G[k];
    const dec = /^(WA|WU|loop|oW|oA)$/.test(k) ? decay : 0;
    for (let i = 0; i < w.length; i++) { const gi = g[i] * scale; m[i] = b1 * m[i] + (1 - b1) * gi; v[i] = b2 * v[i] + (1 - b2) * gi * gi; w[i] -= lr * ((m[i] / c1) / (Math.sqrt(v[i] / c2) + 1e-8) + dec * w[i]); }
  }
}
