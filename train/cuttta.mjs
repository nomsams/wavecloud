// node train/cuttta.mjs --fold=k --made=60 --made-file=made-free2   one fly per fold (as cutfly.mjs --cv), then its answers on shifted / scaled copies of the clip's movement added as margins (test-time jitter); run the five folds at once and add the TTARESULT lines up
process.argv.push('--native');
const base = new URL('../', import.meta.url).href;
const { loadClips, loadMade, train, eyeOf, prepare, rng, idxOf, match, score, add } = await import(base + 'train/cutfly.mjs');
const { cutCurve, pickPeaks } = await import(base + 'fly/eye.js');
const K = 5, FOLD = Number(process.argv.find((x) => x.startsWith('--fold='))?.split('=')[1] ?? -1), LEVELS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96];
const lg = (p) => Math.log(Math.max(1e-4, Math.min(1 - 1e-4, p)) / (1 - Math.max(1e-4, Math.min(1 - 1e-4, p)))), sig = (z) => 1 / (1 + Math.exp(-z));
const clips = loadClips(); clips.forEach((c) => prepare(c));
const VARS = {
  plain: [{}],
  shift: [{}, { s: 1 }, { s: -1 }],
  scale: [{}, { k: 0.85 }, { k: 1.15 }],
  both5: [{}, { s: 1 }, { s: -1 }, { k: 0.85 }, { k: 1.15 }],
  jit15: [{}, { s: 1 }, { s: -1 }, { s: 2 }, { s: -2 }, { k: 0.85 }, { k: 1.15 }, { k: 0.7 }, { k: 1.3 }, { k: 0.55 }, { k: 1.5 }, { k: 0.85, s: 1 }, { k: 1.15, s: -1 }, { k: 0.7, s: 1 }, { k: 1.3, s: -1 }],
  jit9: [{}, { s: 1 }, { s: -1 }, { s: 2 }, { s: -2 }, { k: 0.85 }, { k: 1.15 }, { k: 0.7 }, { k: 1.3 }],
};
const curve = (eye, c, v) => {
  const n = c.m.length, s = v.s || 0, k = v.k || 1, m2 = new Float64Array(n); for (let i = 0; i < n; i++) m2[i] = c.m[Math.min(n - 1, Math.max(0, i + s))] * k;
  const p2 = cutCurve(eye, m2, c.step), p = new Float64Array(n); for (let i = 0; i < n; i++) p[i] = p2[Math.min(n - 1, Math.max(0, i - s))]; return p;
};
const mix = (ps) => Float64Array.from(ps[0], (_, i) => sig(ps.reduce((a, p) => a + lg(p[i]), 0) / ps.length));
const k = FOLD, tr = clips.filter((_, i) => i % K !== k), te = clips.filter((_, i) => i % K === k);
const eye = eyeOf(train([...tr, ...loadMade()], rng(1 * 100 + k)));
const out = {};
for (const [name, vs] of Object.entries(VARS)) {
  const cur = (set) => set.map((c) => mix(vs.map((v) => curve(eye, c, v))));
  const trc = cur(tr); let bl = 0.5, bf = -1;
  for (const L of LEVELS) { const f = score(tr.reduce((a, c, i) => add(a, match(pickPeaks(trc[i], L), idxOf(c.y))), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } }
  const tec = cur(te), r = { all: { tp: 0, fp: 0, fn: 0 }, tuned: { tp: 0, fp: 0, fn: 0 } };
  te.forEach((c, i) => { const m = match(pickPeaks(tec[i], bl), idxOf(c.y)); r.all = add(r.all, m); if (c.tuned) r.tuned = add(r.tuned, m); });
  out[name] = r;
}
console.log('TTARESULT ' + JSON.stringify(out));
