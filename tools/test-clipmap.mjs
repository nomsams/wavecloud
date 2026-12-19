// Tests of js/clipmap.js: distances, the flat map, the fit to a window, the tree. Run: node tools/test-clipmap.mjs
import { clipDistance, distanceMatrix, layout, stress, fit, tree, nearest, tempoDistance, bpmOf, joinDistance, WEIGHTS } from '../js/clipmap.js';
import { readFileSync, existsSync } from 'node:fs';

let ok = 0;
const check = (name, cond, extra = '') => { if (!cond) { console.error('FAIL', name, extra); process.exitCode = 1; } else { ok++; } };

const edge = (v) => new Array(112).fill(v);
const clip = (hue, pace, bpm, e = 0.5) => ({
  look: { hue, sat: 0.6, val: 0.6, contrast: 0.3, colour: 0.5 }, pace, edges: { first: edge(e), last: edge(e) },
  rhythms: [{ grid: { start: 0, period: 60000 / bpm, every: 1 }, in: 0, out: 5000 }], active: 0,
});

// tempo: a double is the same tempo, a third in between is the furthest
check('bpm', Math.abs(bpmOf(clip(0, 0, 120)) - 120) < 1e-6);
check('tempo double is 0', tempoDistance(clip(0, 0, 60), clip(0, 0, 120)) < 1e-9);
check('tempo equal is 0', tempoDistance(clip(0, 0, 100), clip(0, 0, 100)) < 1e-9);
check('tempo half-octave is 1', Math.abs(tempoDistance(clip(0, 0, 100), clip(0, 0, 100 * Math.SQRT2)) - 1) < 1e-6);
check('tempo unknown is middle', tempoDistance({ rhythms: [] }, clip(0, 0, 100)) === 0.5);

// the same clip is at distance 0 (edges of the same picture), different ones are further, and it is symmetric
const a = clip(0.1, 0.2, 120), b = clip(0.1, 0.2, 120), c = clip(0.6, 0.8, 97, 0.9);
check('same is near 0', clipDistance(a, b) < 0.02, clipDistance(a, b));
check('different is far', clipDistance(a, c) > 0.25, clipDistance(a, c));
check('symmetric', Math.abs(clipDistance(a, c) - clipDistance(c, a)) < 1e-12);
check('in 0..1', clipDistance(a, c) >= 0 && clipDistance(a, c) <= 1);
check('weights count', clipDistance(a, c, { look: 1, pace: 0, tempo: 0, join: 0 }) !== clipDistance(a, c, { look: 0, pace: 1, tempo: 0, join: 0 }));
check('no edges is middle', joinDistance({}, a) === 0.5);

// a map of points that really are flat is found again: distances kept (stress about 0), and the same every time
const P = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5], [2, 0.3], [2.2, 1.4], [-0.8, 0.6], [0.3, -0.9], [1.6, -0.7]];
const D = P.map((p) => P.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
const X = layout(D), X2 = layout(D);
check('flat points: stress ~ 0', stress(D, X) < 0.02, stress(D, X));
check('deterministic', JSON.stringify(X) === JSON.stringify(X2));
check('n points back', X.length === P.length && X.every((p) => p.length === 2 && p.every(Number.isFinite)));
check('layout of 0, 1, 2', layout([]).length === 0 && layout([[0]]).length === 1 && layout([[0, 0.4], [0.4, 0]]).length === 2);

// clips that sit in two groups end up in two groups on the map
const group = (hue, bpm, n) => Array.from({ length: n }, (_, i) => clip(hue + i * 0.01, 0.2 + i * 0.01, bpm));
const clips = [...group(0.05, 120, 6), ...group(0.6, 85, 6)];
const Dc = distanceMatrix(clips), Xc = layout(Dc);
const centre = (idx) => idx.reduce((s, i) => [s[0] + Xc[i][0] / idx.length, s[1] + Xc[i][1] / idx.length], [0, 0]);
const c1 = centre([0, 1, 2, 3, 4, 5]), c2 = centre([6, 7, 8, 9, 10, 11]);
const between = Math.hypot(c1[0] - c2[0], c1[1] - c2[1]);
const within = Math.max(...[0, 1, 2, 3, 4, 5].map((i) => Math.hypot(Xc[i][0] - c1[0], Xc[i][1] - c1[1])));
check('two groups apart', between > 2 * within, `${between} vs ${within}`);

// fit: everything inside the window, margins kept, the shape not squeezed
for (const [w, h] of [[800, 500], [300, 900], [1200, 200]]) {
  const F = fit(X, w, h, 20);
  check(`fit ${w}x${h} inside`, F.every(([x, y]) => x >= 19.99 && x <= w - 19.99 && y >= 19.99 && y <= h - 19.99));
  const k = Math.hypot(F[0][0] - F[1][0], F[0][1] - F[1][1]) / Math.hypot(X[0][0] - X[1][0], X[0][1] - X[1][1]);
  const k2 = Math.hypot(F[2][0] - F[3][0], F[2][1] - F[3][1]) / Math.hypot(X[2][0] - X[3][0], X[2][1] - X[3][1]);
  check(`fit ${w}x${h} same scale both ways`, Math.abs(k - k2) < 1e-6);
}
check('fit of one dot is the middle', fit([[5, 5]], 100, 60)[0].every((v, i) => Math.abs(v - [50, 30][i]) < 1e-9));
check('fit of none', fit([], 100, 100).length === 0);

// tree: n-1 links, joins everything, and picks the short ones
const T = tree(D);
check('tree n-1 links', T.length === P.length - 1);
const seen = new Set([0]); for (let k = 0; k < P.length; k++) for (const [i, j] of T) if (seen.has(i) || seen.has(j)) { seen.add(i); seen.add(j); }
check('tree joins all', seen.size === P.length);
const line = [[0, 0], [1, 0], [2.5, 0], [3, 0]], DL = line.map((p) => line.map((q) => Math.abs(p[0] - q[0])));
check('tree of a line', JSON.stringify(tree(DL).map(([i, j]) => [i, j].sort().join('-')).sort()) === JSON.stringify(['0-1', '1-2', '2-3']));
check('nearest', nearest(DL, 0, 2).map(([j]) => j).join() === '1,2');

// on the real scan (when there is one): finite, in a window, tree of the right size
const file = new URL('../clips/clips.json', import.meta.url);
if (existsSync(file)) {
  const db = JSON.parse(readFileSync(file, 'utf8')), real = Object.values(db.clips);
  const Dr = distanceMatrix(real), Xr = layout(Dr), Fr = fit(Xr, 900, 560);
  check('real: finite', Fr.every((p) => p.every(Number.isFinite)));
  check('real: inside', Fr.every(([x, y]) => x >= 0 && x <= 900 && y >= 0 && y <= 560));
  check('real: tree', tree(Dr).length === real.length - 1);
  console.log(`real clips: ${real.length}, stress ${stress(Dr, Xr).toFixed(2)}`);
}
console.log(`${ok} checks passed`);
