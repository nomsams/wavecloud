import { makeTrainer } from './gpu.js';
const say = (line) => postMessage({ line });
async function check() {
  const j = await (await fetch('./fixture.json')).json(), T = await makeTrainer(j.net, j); T.setWeights(j.P); T.setBatch({ u: Float32Array.from(j.u), lab: Uint32Array.from(j.lab) });
  const loss = await T.train({}), G = await T.getWeights(T.G), out = {}; for (const k in j.G) { let d = 0, m = 0; j.G[k].forEach((x, i) => { d = Math.max(d, Math.abs(x - G[k][i])); m = Math.max(m, Math.abs(x)); }); out[k] = (d / m).toExponential(1); } return { loss, ref: j.loss, gradient: out, errors: T.errors.slice(0, 3) };
}
async function bench({ A = 384, W = 384, B = 384, n = 301, reps = 4 }) {
  const T = await makeTrainer({ A, W, F: 64, delays: [0, 1, 2, 4] }, { B, n }), g = (k, s) => Float32Array.from({ length: k }, () => (Math.random() + Math.random() - 1) * s);
  T.setWeights({ WA: g(A * 64, 1), bA: g(A, .2), aA: g(A, 1), WU: g(4 * W * A, .3), bW: g(W, .2), aW: g(W, 1), loop: g(W * W, .1), oW: g(2 * W, 1), oA: g(2 * A, 1), bo: g(2, 1) }); T.setBatch({ u: Float32Array.from({ length: B * n * 64 }, Math.random), lab: new Uint32Array(B * n).fill(0x08080000) });
  const ms = []; for (let i = 0; i < reps; i++) { const t = performance.now(); await T.train({ lr: 1e-4, scale: '0.0003' }); ms.push(Math.round(performance.now() - t)); } T.dev.destroy(); return { ms, errors: T.errors.filter((e) => !/destroy/.test(e)).slice(0, 3) };
}
onmessage = async ({ data }) => { try { const f = { check, bench }[data.do] ?? (await import('./run.js')).run; postMessage(await f(data, say)); } catch (e) { postMessage({ error: String(e?.stack || e) }); } };
