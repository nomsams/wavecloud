// Where the clips lie in relation to each other: a distance between two clips (how alike their look, pace, tempo and joins are), a flat map of
// all of them in which the distance on the screen is that distance as well as it can be (dots), and the tree of nearest links between them.
// Pure functions: no screen, no files. tools/clip-lab.html draws it; tools/test-clipmap.mjs tests it.
import { lookDistance, joinScore } from './clipstyle.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

export const WEIGHTS = { look: 0.35, pace: 0.2, tempo: 0.15, join: 0.3 };

/** The tempo of a clip's active rhythm in beats per minute (0 when it has none). */
export function bpmOf(clip) {
  const r = clip.rhythms?.[clip.active || 0];
  return r ? 60000 / (r.grid.period * (r.grid.every || 1)) : 0;
}

/** How far apart two clips are tempo-wise, 0 (the same, or one is a double of the other) to 1 (a half-octave apart): a clip can be played at twice the speed. */
export function tempoDistance(a, b) {
  const pa = bpmOf(a), pb = bpmOf(b);
  if (!pa || !pb) return 0.5;
  const d = Math.abs(Math.log2(pa / pb)) % 1;
  return Math.min(d, 1 - d) * 2;
}

/** 0 = the same picture where one ends and the other begins, 1 = nothing alike. Either order counts, a loop's ends are used when it has them. */
export function joinDistance(a, b) {
  const ea = a.loopEdges || a.edges, eb = b.loopEdges || b.edges;
  if (!ea || !eb) return 0.5;
  return 1 - Math.max(joinScore(ea.last, eb.first), joinScore(eb.last, ea.first));
}

/** The distance between two clips, 0 to 1, from how different their look, pace, tempo and joins are (weights: how much each counts). */
export function clipDistance(a, b, w = WEIGHTS) {
  const parts = { look: lookDistance(a.look, b.look), pace: clamp(Math.abs(a.pace - b.pace) * 1.5), tempo: tempoDistance(a, b), join: joinDistance(a, b) };
  let s = 0, t = 0;
  for (const k of Object.keys(parts)) { s += (w[k] ?? 0) * parts[k]; t += w[k] ?? 0; }
  return t ? s / t : 0;
}

/** The distances between all clips as a matrix (array of arrays). */
export function distanceMatrix(clips, w = WEIGHTS) {
  const n = clips.length, D = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) D[i][j] = D[j][i] = clipDistance(clips[i], clips[j], w);
  return D;
}

/** Flat positions [[x, y], ...] whose distances match D as well as they can: a first guess from the two main directions of the distances
 *  (classical scaling), then moved bit by bit so that the worst mismatches shrink (stress majorization). The same input always gives the same map. */
export function layout(D, iterations = 300) {
  const n = D.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  if (n === 2) return [[-D[0][1] / 2, 0], [D[0][1] / 2, 0]];
  // double centring of the squared distances
  const B = Array.from({ length: n }, () => new Array(n).fill(0)), rm = new Array(n).fill(0);
  let gm = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const d2 = D[i][j] * D[i][j]; rm[i] += d2 / n; gm += d2 / (n * n); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) B[i][j] = -0.5 * (D[i][j] * D[i][j] - rm[i] - rm[j] + gm);
  const axes = [];
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: n }, (_, i) => Math.sin((i + 1) * (k + 1.7)) + 0.1), lambda = 0;
    for (let it = 0; it < 200; it++) {
      for (const a of axes) { let dot = 0; for (let i = 0; i < n; i++) dot += v[i] * a.v[i]; for (let i = 0; i < n; i++) v[i] -= dot * a.v[i]; }
      const w = new Array(n).fill(0);
      for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += B[i][j] * v[j]; w[i] = s; }
      let norm = 0; for (const x of w) norm += x * x; norm = Math.sqrt(norm) || 1;
      lambda = norm; v = w.map((x) => x / norm);
    }
    axes.push({ v, lambda });
  }
  let X = Array.from({ length: n }, (_, i) => [axes[0].v[i] * Math.sqrt(Math.max(axes[0].lambda, 0)), axes[1].v[i] * Math.sqrt(Math.max(axes[1].lambda, 0))]);
  // stress majorization: every dot goes where the distances to all the others say it should be
  for (let it = 0; it < iterations; it++) {
    const Y = X.map((p) => [0, 0]);
    for (let i = 0; i < n; i++) {
      let sx = 0, sy = 0, ws = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const w = 1 / Math.max(D[i][j] * D[i][j], 1e-4);
        let dx = X[i][0] - X[j][0], dy = X[i][1] - X[j][1]; const e = Math.hypot(dx, dy) || 1e-6;
        sx += w * (X[j][0] + (D[i][j] * dx) / e); sy += w * (X[j][1] + (D[i][j] * dy) / e); ws += w;
      }
      Y[i] = [sx / ws, sy / ws];
    }
    X = Y;
  }
  return X;
}

/** How well the map keeps the distances: 0 = perfectly, the larger the worse (the share of the distances that is lost). */
export function stress(D, X) {
  let num = 0, den = 0;
  for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) { const e = Math.hypot(X[i][0] - X[j][0], X[i][1] - X[j][1]); num += (e - D[i][j]) ** 2; den += D[i][j] ** 2; }
  return den ? Math.sqrt(num / den) : 0;
}

/** Positions scaled and moved to fit a box of w x h (with a margin), the shape kept the same: the map always fills the window it is drawn in. */
export function fit(X, w, h, margin = 24) {
  if (!X.length) return [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of X) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const bw = x1 - x0 || 1, bh = y1 - y0 || 1, s = Math.min((w - 2 * margin) / bw, (h - 2 * margin) / bh);
  const ox = w / 2 - ((x0 + x1) / 2) * s, oy = h / 2 - ((y0 + y1) / 2) * s;
  return X.map(([x, y]) => [x * s + ox, y * s + oy]);
}

/** The tree that links every clip to its nearest relatives: the minimum spanning tree (Prim). Returns [[i, j, distance], ...], n-1 links. */
export function tree(D) {
  const n = D.length, inTree = new Array(n).fill(false), best = new Array(n).fill(Infinity), from = new Array(n).fill(-1), links = [];
  if (!n) return links;
  best[0] = 0;
  for (let k = 0; k < n; k++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
    inTree[u] = true; if (from[u] >= 0) links.push([from[u], u, D[from[u]][u]]);
    for (let v = 0; v < n; v++) if (!inTree[v] && D[u][v] < best[v]) { best[v] = D[u][v]; from[v] = u; }
  }
  return links;
}

/** The k nearest clips to clip i, nearest first: [[index, distance], ...]. */
export function nearest(D, i, k = 5) {
  return D[i].map((d, j) => [j, d]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).slice(0, k);
}

/** The colour of a clip's dot, from its look (hue, saturation, brightness), as a CSS string. */
export function dotColour(look) {
  const s = Math.round(30 + 60 * clamp(look.sat)), l = Math.round(35 + 35 * clamp(look.val));
  return `hsl(${Math.round(look.hue * 360)} ${s}% ${l}%)`;
}
