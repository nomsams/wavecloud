// Drawing a curve with a finger or the mouse: the path becomes the knob's line over the bars it covers, as a few points that can still be
// edited one by one. What lies outside those bars stays as it was. DOM-free.
import { evalPts, fitPoints, shapeAt } from './mixedit.js';
import { clamp } from './util.js';

const round = (v) => Math.round(v * 1000) / 1000;
const EDGE = 1 / 16;                                                  // bars over which the old line runs into the drawn one

/** a new stroke. res = the width of one sample in bars */
export const stroke = (res) => ({ res, bins: new Map(), last: null, x0: Infinity, x1: -Infinity });

/** the pointer is at bar x with value v: everything between here and where it was before is filled in */
export function extend(s, x, v) {
  const i = Math.round(x / s.res), from = s.last || { i, v };
  const step = i >= from.i ? 1 : -1, n = Math.abs(i - from.i);
  for (let k = 0; k <= n; k++) s.bins.set(from.i + k * step, n ? from.v + ((v - from.v) * k) / n : v);
  s.last = { i, v };
  s.x0 = Math.min(s.x0, i * s.res); s.x1 = Math.max(s.x1, i * s.res);
}

/** the drawn values on an even grid, with the shake of a finger taken out */
function samples(s) {
  const i0 = Math.round(s.x0 / s.res), i1 = Math.round(s.x1 / s.res), raw = [];
  for (let i = i0; i <= i1; i++) raw.push(s.bins.get(i));
  const ys = raw.map((v, k) => (k && k < raw.length - 1 ? (raw[k - 1] + 2 * v + raw[k + 1]) / 4 : v));
  return { xs: raw.map((_, k) => (i0 + k) * s.res), ys };
}

/** the stretch from `from` to `to` of the old line between the points p and q, as points (without one at `to`) */
function part(p, q, from, to) {
  const at = (x) => p.v + (q.v - p.v) * shapeAt(p.s, p.c, (x - p.x) / Math.max(1e-6, q.x - p.x));
  if (p.s === 'h' || (p.s === 'c' && !p.c)) return [{ x: from, v: at(from), c: 0, s: p.s }];     // a step or a straight line stays one
  const n = Math.max(3, Math.ceil((to - from) * 16) + 1), xs = [], ys = [];
  for (let k = 0; k < n; k++) { const x = from + ((to - from) * k) / (n - 1); xs.push(x); ys.push(at(x)); }
  return fitPoints(xs, ys, 0.012).slice(0, -1);
}

/**
 * The lane after the stroke. lane: { k, max }. opts: { snap: bars (0 = off), edges: [bars the ends catch on], tol }.
 * Returns { pts, from, to } or null when the stroke is too short to mean anything.
 */
export function drawn(pts, s, lane, { snap = 0, edges = [], tol = 0.035 } = {}) {
  if (s.x1 - s.x0 < Math.max(2 * s.res, 0.1)) return null;
  const { xs, ys } = samples(s);
  // the ends of a stroke catch on the start, the swap and the end of the mix, else on the beat or bar grid
  // (a short stroke is a detail: it stays where it was drawn)
  const long = xs[xs.length - 1] - xs[0] >= 1.5;
  const catchOn = (x) => {
    const e = long ? edges.find((q) => Math.abs(q - x) < 0.4) : null;
    return e != null ? e : snap && long ? Math.round(x / snap) * snap : x;
  };
  const a = catchOn(xs[0]), b = catchOn(xs[xs.length - 1]);
  const span = xs[xs.length - 1] - xs[0];
  const X = xs.map((x) => a + ((x - xs[0]) / span) * (b - a));
  // values catch on silence, on "as in the song" and on the top
  const settle = (v) => [0, 1, lane.max].find((q) => Math.abs(q - v) < 0.035 * lane.max) ?? clamp(v, 0, lane.max);
  const Y = ys.map(settle);

  let mid;
  if (lane.k === 'echo') {
    mid = [{ x: X[0], v: Y[0] > 0.5 ? 1 : 0, c: 0, s: 'h' }];
    for (let i = 1; i < X.length; i++) { const v = Y[i] > 0.5 ? 1 : 0; if (v !== mid[mid.length - 1].v) mid.push({ x: X[i], v, c: 0, s: 'h' }); }
    if (mid[mid.length - 1].x < b) mid.push({ x: b, v: mid[mid.length - 1].v, c: 0, s: 'h' });
  } else mid = fitPoints(X, Y, tol * lane.max);

  const first = pts[0], last = pts[pts.length - 1];
  const head = [], tail = [];
  const point = (x, v) => ({ x, v, c: 0, s: lane.k === 'echo' ? 'h' : 'c' });
  const left = a - EDGE, right = b + EDGE;
  if (a > first.x + EDGE) {                                           // what was before stays, and runs into the drawing
    let i = 0;
    while (i + 1 < pts.length && pts[i + 1].x < left - 1e-6) i++;
    head.push(...pts.slice(0, i));
    const p = pts[i], q = pts[i + 1];
    if (q && left > p.x + 1e-3) head.push(...part(p, q, p.x, left), point(left, p.s === 'h' ? p.v : evalPts(pts, left)));
    else { head.push(p); if (left > p.x + 1e-3) head.push(point(left, p.v)); }
  }
  if (b < last.x - EDGE) {                                            // and what was after
    const j = pts.findIndex((p) => p.x > right + 1e-6);
    if (j === 0) tail.push(point(right, first.v), ...pts);
    else if (j > 0) tail.push(...part(pts[j - 1], pts[j], right, pts[j].x), ...pts.slice(j));
    else tail.push(point(right, evalPts(pts, right)), last);
  }
  const out = [...head, ...mid, ...tail].map((p) => ({ x: round(p.x), v: Math.round(p.v * 10000) / 10000, c: p.c || 0, s: p.s || 'c' }));
  return { pts: out, from: a, to: b };
}
