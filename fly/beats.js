// Every beat of a song where the fly heard it, one by one. No steady tempo is assumed: records drift, and these follow.
// From what the beat brain said in the headphones (50 values a second) the chain of beats is picked that lands on the most "a beat is
// here" while changing its spacing only gradually, so a run of off-beat hats cannot pull it half a beat over.
import { fitGrid } from './grid.js';

const FINE = 8;                     // steps per frame while chaining, so that the spacing can be set finely
const STIFF = 400;                  // how much a change of spacing costs

/** @returns beat times in frames (fractional), first to last */
export function trackBeats(beat, bar) {
  const n = beat.length, period = fitGrid(beat, bar, 0, n).period, N = n * FINE, P = period * FINE;
  const soft = Float32Array.from({ length: n }, (_, i) => 0.25 * (beat[i - 1] || 0) + 0.5 * beat[i] + 0.25 * (beat[i + 1] || 0));
  const at = (x) => { const i = Math.floor(x), u = x - i; return (soft[i] || 0) * (1 - u) + (soft[i + 1] || 0) * u; };
  const lo = Math.floor(0.9 * P), hi = Math.ceil(1.1 * P), cost = Float64Array.from({ length: hi + 1 }, (_, d) => (d < lo ? 0 : STIFF * Math.log(d / P) ** 2));
  const score = new Float64Array(N), from = new Int32Array(N);
  for (let t = 0; t < N; t++) {
    let best = t < hi ? 0 : -Infinity, back = -1;
    for (let d = lo; d <= hi && d <= t; d++) { const v = score[t - d] - cost[d]; if (v > best) { best = v; back = t - d; } }
    score[t] = best + at(t / FINE); from[t] = back;
  }
  let end = N - 1;
  for (let t = N - hi; t < N; t++) if (score[t] > score[end]) end = t;
  const chain = [];
  for (let t = end; t >= 0; t = from[t]) chain.push(t / FINE);
  chain.reverse();
  return settle(chain, at);
}

/** take out the jitter: where little was heard, space the beats evenly between where much was; then a short running line */
function settle(chain, at) {
  const m = chain.length, weight = chain.map((t) => Math.max(0, at(t) - 0.15) ** 2), strong = [];
  weight.forEach((w, i) => { if (w > 0) strong.push(i); });
  if (strong.length < 8) return chain;
  const t = chain.slice();
  for (let s = 0; s + 1 < strong.length; s++) {
    const a = strong[s], b = strong[s + 1];
    for (let i = a + 1; i < b; i++) t[i] = chain[a] + ((chain[b] - chain[a]) * (i - a)) / (b - a);
  }
  const out = new Array(m);
  for (let i = 0; i < m; i++) {
    let W = 0, x = 0, y = 0, xx = 0, xy = 0;
    for (let reach = 8; W < 1.5 && reach <= 64; reach *= 2) {
      W = x = y = xx = xy = 0;
      for (let k = Math.max(0, i - reach); k <= Math.min(m - 1, i + reach); k++) {
        const w = weight[k] * (1 - Math.abs(k - i) / (reach + 1)), d = k - i;
        W += w; x += w * d; y += w * t[k]; xx += w * d * d; xy += w * d * t[k];
      }
    }
    const spread = W * xx - x * x;
    out[i] = W > 0 && spread > 1e-9 ? (y * xx - x * xy) / spread : t[i];
  }
  return out;
}

/** which beat of every four starts a bar, among the beats between the frames `from` and `to`  @returns a beat number */
export function barStart(beats, bar, from = 0, to = Infinity) {
  const votes = [0, 0, 0, 0];
  let first = 0;
  beats.forEach((t, i) => {
    if (t < from) first = i + 1;
    if (t < from || t >= to) return;
    let v = 0;
    for (let d = -3; d <= 3; d++) v = Math.max(v, bar[Math.round(t) + d] || 0);
    votes[i % 4] += v;
  });
  const one = votes.indexOf(Math.max(...votes));
  return first + ((((one - first) % 4) + 4) % 4);
}
