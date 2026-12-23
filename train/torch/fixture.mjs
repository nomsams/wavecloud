// A small test fixture for the GPU port: a random net, a few channels, and what train/notesnn.mjs answers (curves, loss, exact gradient with EPS = 0).
// node train/torch/fixture.mjs > fixture.json     notetorch.py selftest fixture.json   must agree (curves within 1e-9, gradient within 1e-6 relative)
import * as snn from '../notesnn.mjs';
import { rng } from '../notegen.mjs';
snn.setEps(0);
const net = { A: 14, W: 10, F: 19, O: 2, delays: [0, 1, 2, 4] }, r = rng(5), P = snn.init(net, r), n = 60, B = 4;
for (const k of ['bA', 'bW']) for (let i = 0; i < P[k].length; i++) P[k][i] += 0.15;           // so that plenty of neurons spike
const us = [], ys = [], wts = [], ps = [], G = snn.zeros(net); let loss = 0;
for (let b = 0; b < B; b++) {
  const u = new Float32Array(n * net.F).map((_, i) => (Math.sin(i * 0.37 + b) * 0.5 + 0.5) * (r() < 0.8 ? 1 : 0) * (0.3 + r()));
  const y = new Float32Array(n * 2).map(() => (r() < 0.2 ? 1 : 0)), wt = new Float32Array(n * 2).map((_, i) => (y[i] ? (i % 2 ? 8 : 3) : 1));
  const f = snn.forward(net, P, u, n, false); loss += snn.backward(net, P, G, u, n, f, y, wt);
  us.push(Array.from(u)); ys.push(Array.from(y)); wts.push(Array.from(wt)); ps.push(Array.from(f.p));
}
const spikes = ps.length;   // (kept for readability)
const weights = (X) => Object.fromEntries(Object.keys(X).map((k) => [k, { shape: [X[k].length], data: Array.from(X[k]) }]));
console.log(JSON.stringify({ info: { ...net }, weights: weights(P), n, B, u: us, y: ys, wt: wts, p: ps, loss, G: weights(G) }));
