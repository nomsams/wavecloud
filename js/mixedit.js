// Your own mixes and cue points, made in the Mix lab (mixlab.html): the curve model, how an automatic mix is turned into editable curves,
// and where it is all kept. DOM-free. automix.js plays these back, so a mix you drew is exactly what the Auto-DJ does for that pair.
//
//   lane     one knob of one deck over the mix, [{ x, v, c, s }...] with x in bars from the start of the mix (a bar of the outgoing song)
//            and, for the stretch from this point to the next: s = 'c' a line bent by the tension c (-1..1), 's' an S curve, 'h' a step
//   edit     { layout, lanes } of one pair of songs                                                        ('mixes')
//   cues     { intro, out } of one song (the mix-in point and where its outro starts)                     ('cues')
//   grid     { bpm, bar0 } of one song: your tempo and beat 1, used instead of what the analysis found    ('grids')
// Each has its own localStorage entry that is read when it is needed (not the one blob of preferences): the Mix lab and the player are often
// open in two tabs, and what one saves must reach the other and must not be undone by it.
import { Prefs } from './store.js';
import { clamp } from './util.js';

/** the lanes of the editor. deck 'o' = the song that leaves (A), 'n' = the one that comes (B) */
export const LANES = [
  { id: 'tempo', k: 'tempo', deck: '', label: 'Tempo', min: 60, max: 200 },
  ...[['vol', 'Volume', 1.5], ['lo', 'Bass', 1.25], ['mi', 'Mid', 1.25], ['hi', 'High', 1.25], ['hp', 'High-pass', 1], ['lp', 'Low-pass', 1]]
    .flatMap(([k, label, max]) => ['o', 'n'].map((deck) => ({ id: k + (deck === 'o' ? 'A' : 'B'), k, deck, label: label + (deck === 'o' ? ' A' : ' B'), min: 0, max }))),
  { id: 'echoA', k: 'echo', deck: 'o', label: 'Echo A', min: 0, max: 1 },
];

const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** the share of the way from one point to the next at the time t (0..1) */
export function shapeAt(s, c, t) {
  if (s === 'h') return 0;
  if (s === 's') return smooth(t);
  if (!c || Math.abs(c) < 0.02) return t;
  const k = c * 6;
  return (Math.exp(k * t) - 1) / (Math.exp(k) - 1);
}

export function evalPts(pts, x) {
  if (!pts || !pts.length) return 0;
  if (x <= pts[0].x) return pts[0].v;
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i];
    if (x < b.x) { const a = pts[i - 1]; return a.v + (b.v - a.v) * shapeAt(a.s, a.c, (x - a.x) / Math.max(1e-6, b.x - a.x)); }
  }
  return pts[pts.length - 1].v;
}

export const isFlat = (pts) => !pts || pts.every((p) => Math.abs(p.v - pts[0].v) < 1e-4);

// lane value <-> what the audio nodes want: gains for the volume, dB for the EQ, Hz (a logarithmic scale 20 .. 20000) for the filters
export const gainToDb = (v) => (v <= 0.0101 ? -40 : Math.max(-40, 20 * Math.log10(v)));
export const posToHz = (v) => 20 * Math.pow(1000, clamp(v, 0, 1));
export const hzToPos = (hz) => clamp(Math.log(hz / 20) / Math.log(1000), 0, 1);

/** the knob state at x bars, in the shape mixCurves() of automix.js returns */
export function editCurves(edit, x) {
  const L = edit.lanes, deck = (suf, extra) => ({
    cf: 1, vol: evalPts(L['vol' + suf], x), lo: gainToDb(evalPts(L['lo' + suf], x)), mi: gainToDb(evalPts(L['mi' + suf], x)), hi: gainToDb(evalPts(L['hi' + suf], x)),
    hp: posToHz(evalPts(L['hp' + suf], x)), lp: posToHz(evalPts(L['lp' + suf], x)), ...extra,
  });
  return { o: deck('A'), n: deck('B', { trim: edit.layout.trimB ?? 1 }), echo: evalPts(L.echoA, x) > 0.5 };
}

/**
 * Turn samples [x, v] of a curve into as few points as possible: a stretch is kept when one bent line (or an S curve) follows it within
 * `tol`, otherwise it is cut where it misses the most. `keep` are bars that always get a point (the stages of the mix).
 */
export function fitPoints(xs, ys, tol, keep = []) {
  const n = xs.length, cuts = new Set([0, n - 1]);
  for (const k of keep) { let best = 0; for (let i = 1; i < n; i++) if (Math.abs(xs[i] - k) < Math.abs(xs[best] - k)) best = i; cuts.add(best); }
  const out = [];
  const fit = (i0, i1) => {
    const x0 = xs[i0], x1 = xs[i1], y0 = ys[i0], y1 = ys[i1];
    let best = { err: Infinity, at: i0, c: 0, s: 'c' };
    for (const [s, c] of [['c', 0], ['s', 0], ...[-0.2, 0.2, -0.4, 0.4, -0.6, 0.6, -0.8, 0.8, -1, 1].map((c) => ['c', c]), ['h', 0]]) {
      let err = 0, at = i0;
      for (let i = i0 + 1; i < i1; i++) {
        const e = Math.abs(ys[i] - (y0 + (y1 - y0) * shapeAt(s, c, (xs[i] - x0) / (x1 - x0))));
        if (e > err) { err = e; at = i; }
      }
      if (err < best.err - 1e-9) best = { err, at, c, s };
    }
    if (best.err <= tol || i1 - i0 < 2) { out.push({ x: x0, v: y0, c: best.c, s: best.s }); return; }
    fit(i0, best.at); fit(best.at, i1);
  };
  const c = [...cuts].sort((a, b) => a - b);
  for (let i = 0; i + 1 < c.length; i++) fit(c[i], c[i + 1]);
  out.push({ x: xs[n - 1], v: ys[n - 1], c: 0, s: 'c' });
  // points in the middle of a flat or straight run say nothing
  for (let i = out.length - 2; i > 0; i--) {
    const a = out[i - 1], p = out[i], b = out[i + 1];
    if (a.s !== 'c' || p.s !== 'c' || a.c || p.c) { if (Math.abs(a.v - p.v) < 1e-4 && Math.abs(b.v - p.v) < 1e-4) out.splice(i, 1); continue; }
    if (Math.abs(p.v - (a.v + (b.v - a.v) * ((p.x - a.x) / (b.x - a.x)))) < tol / 3) out.splice(i, 1);
  }
  return out.map((p) => ({ x: Math.round(p.x * 1000) / 1000, v: Math.round(p.v * 10000) / 10000, c: p.c, s: p.s }));
}

/**
 * The lanes of an automatic mix. sample(x) gives mixCurves() at x bars, tempo(x) the shared tempo; trimB is the loudness match of B
 * (it stays under the volume lane, so 100 % = as loud as A).
 */
export function lanesFrom({ from = 0, to, pre = 0, sample, tempo, trimB = 1, keep = [] }) {
  const STEP = 1 / 32, xs = [];
  for (let x = from; x < to - 1e-6; x += STEP) xs.push(x);
  xs.push(to);
  const cv = xs.map(sample);
  const amp = (db) => (db == null ? 1 : db <= -40 ? 0 : Math.pow(10, db / 20));
  const value = (lane, c) => {
    if (lane.k === 'echo') return c.echo ? 1 : 0;
    const d = c[lane.deck];
    if (lane.k === 'vol') return (d.cf ?? 1) * (d.vol ?? 1) * (lane.deck === 'n' ? (d.trim ?? trimB) / trimB : 1);
    if (lane.k === 'hp') return hzToPos(d.hp ?? 20);
    if (lane.k === 'lp') return hzToPos(d.lp ?? 20000);
    return amp(d[lane.k]);
  };
  const lanes = {};
  for (const lane of LANES) {
    if (lane.k === 'tempo') continue;
    const ys = cv.map((c) => clamp(value(lane, c), lane.min, lane.max));
    if (lane.k === 'echo') {
      const pts = [{ x: xs[0], v: ys[0], c: 0, s: 'h' }];
      for (let i = 1; i < xs.length; i++) if (ys[i] !== ys[i - 1]) pts.push({ x: xs[i], v: ys[i], c: 0, s: 'h' });
      if (pts[pts.length - 1].x < to) pts.push({ x: to, v: ys[ys.length - 1], c: 0, s: 'h' });
      lanes[lane.id] = pts;
    } else lanes[lane.id] = fitPoints(xs, ys, 0.02 * lane.max, keep);
  }
  const tx = [];
  for (let x = -pre; x < to - 1e-6; x += 0.25) tx.push(x);
  tx.push(to);
  lanes.tempo = fitPoints(tx, tx.map(tempo), 0.08);
  return lanes;
}

/**
 * A mix begins at bar 0: when the lanes were moved, bar 0 moves with them to the bar where the first knob lane starts (earlier or later,
 * the same moments in both songs). L is the last point of any knob lane, the swap stays inside it. Returns a new edit.
 */
export function normalizeEdit(edit) {
  const lanes = {}, l = { ...edit.layout };
  let min = Infinity, max = -Infinity;
  for (const lane of LANES) {
    const pts = edit.lanes[lane.id];
    if (!pts || lane.k === 'tempo' || isFlat(pts)) continue;
    min = Math.min(min, pts[0].x); max = Math.max(max, pts[pts.length - 1].x);
  }
  if (min === Infinity) { min = 0; max = 1; }
  const k = -Math.floor(min + 1e-6);                                 // whole bars, so that bar lines stay bar lines
  for (const lane of LANES) lanes[lane.id] = (edit.lanes[lane.id] || []).map((p) => ({ ...p, x: Math.round((p.x + k) * 1000) / 1000 }));
  if (k) {
    l.nA0 -= k * l.U; l.nB0 -= (k * l.U) / l.f2;
    l.startA -= k * l.U * l.gA.P; l.cueB -= ((k * l.U) / l.f2) * l.gB.P;
    l.sw += k;
  }
  l.L = Math.ceil(max + k - 1e-6);
  l.sw = clamp(l.sw, 0, Math.max(0, l.L - 1));
  return { ...edit, layout: l, lanes };
}

// ---------------------------------------------------------------- storage
const cache = new Map();
const keyOf = (name) => 'wavecloud.' + name;
export const GRID_KEY = keyOf('grids');
export function read(name) {
  let raw = null;
  try { raw = localStorage.getItem(keyOf(name)); } catch { /* storage is off */ }
  const c = cache.get(name);
  if (c && c.raw === raw) return c.val;
  let val = null;
  try { val = raw ? JSON.parse(raw) : null; } catch { /* damaged: start over */ }
  cache.set(name, { raw, val });
  return val;
}
export function write(name, val) {
  const raw = JSON.stringify(val);
  try { localStorage.setItem(keyOf(name), raw); } catch { /* quota: kept until the page is closed */ }
  let stored = null;
  try { stored = localStorage.getItem(keyOf(name)); } catch { /* storage is off */ }
  cache.set(name, { raw: stored, val });
}

export const pairKey = (A, B) => A.id + '|' + B.id;
export const savedMix = (A, B) => (read('mixes') || {})[pairKey(A, B)] || null;
/** the earliest moment of song A at which one of your saved mixes out of it starts (Infinity without one) */
export const savedStart = (A) => Math.min(Infinity, ...Object.entries(read('mixes') || {}).filter(([k]) => k.startsWith(A.id + '|')).map(([, e]) => e.layout.startA));
export function saveMix(A, B, edit) {
  const all = { ...(read('mixes') || {}) };
  if (edit) all[pairKey(A, B)] = edit; else delete all[pairKey(A, B)];
  write('mixes', all);
}
export const cuesOf = (t) => (read('cues') || {})[t.id] || null;
export function setCue(t, key, value) {
  const all = { ...(read('cues') || {}) }, c = { ...(all[t.id] || {}) };
  if (value == null) delete c[key]; else c[key] = Math.round(value * 1000) / 1000;
  if (Object.keys(c).length) all[t.id] = c; else delete all[t.id];
  write('cues', all);
}

// ---------------------------------------------------------------- your tempo and beat grid
// (grids tapped in the DJ controller before 3.11 were kept in the preferences under 'ctlGrids': they are taken over)
const grids = () => read('grids') || Prefs.get('ctlGrids') || {};
export const myGrid = (id) => grids()[id] || null;
export function saveGrid(id, g) {
  const all = { ...grids() };
  if (g) all[id] = { bpm: Math.round(g.bpm * 1000) / 1000, bar0: Math.round(g.bar0 * 1000) / 1000 }; else delete all[id];
  write('grids', all);
}
/** the mix info of a song on your grid. The strings with one value per bar (bass, mids, highs) are counted again on the new bars. */
export function gridMix(base, { bpm, bar0 }) {
  const m = base || {}, out = { ...m, bpm, bar0, dIn: 0, dOut: 0, wp: undefined, kl: undefined, ok: 1, tapped: true };
  if (!m.bpm) return out;
  const was = ((m.mt || 4) * 60) / m.bpm, bar = ((m.mt || 4) * 60) / bpm;
  for (const k of ['bl', 'bm', 'bh']) {
    if (!m[k]) continue;
    const end = m.bar0 + m[k].length * was;
    let s = '';
    for (let t = bar0 + bar / 2; t < end && s.length < 4000; t += bar) { const i = Math.floor((t - m.bar0) / was); s += i >= 0 ? m[k][i] : '0'; }
    out[k] = s;
  }
  return out;
}
/** what the analysis found for a song, whether or not your grid lies on top of it */
export const analysedMix = (t) => (t?.mix?.tapped ? t.analysed : t?.mix) || null;
/** put your grid on a song of the library (or take it off again): everything that reads t.mix then follows it */
export function applyMyGrid(t) {
  const base = analysedMix(t), ov = t && myGrid(t.id);
  if (!base) return t;
  if (ov) { t.analysed = base; t.mix = gridMix(base, ov); } else { t.mix = base; delete t.analysed; }
  return t;
}
/**
 * Tempo and beat position from taps: ts = when (ms), ps = where in the song (s), rate = playback speed, base = what the analysis found,
 * mix = the grid in use (beat 1 stays on the bar line nearest to it). null until the taps are steady enough.
 */
export function tapGrid(ts, ps, rate, base, mix) {
  const n = ts.length;
  if (n < 4) return null;
  // robust line through (beat number, time): the median of all pairwise slopes (one sloppy or missed tap does not matter), then the taps have to sit on it
  const gaps = []; for (let k = 1; k < n; k++) gaps.push(ts[k] - ts[k - 1]);
  gaps.sort((x, y) => x - y);
  const guess = gaps[gaps.length >> 1], idx = ts.map((x) => Math.round((x - ts[0]) / guess));           // beat number of every tap (a missed tap leaves a gap)
  const sl = [];
  for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) if (idx[q] > idx[p]) sl.push((ts[q] - ts[p]) / (idx[q] - idx[p]));
  if (!sl.length) return null;
  sl.sort((x, y) => x - y);
  const slope = sl[sl.length >> 1];
  const res = ts.map((x, k) => x - idx[k] * slope).sort((x, y) => x - y), mid = res[res.length >> 1];
  const dev = res.map((x) => Math.abs(x - mid)).sort((x, y) => x - y)[res.length >> 1];
  if (dev > 0.1 * slope) return null;                                                          // not steady enough yet: keep tapping
  if (!(slope > 250 && slope < 1100)) return null;                                             // not a plausible beat (55-240 BPM)
  let song = 60000 / slope / (rate || 1);                                                      // tempo of the song itself, not of the sped-up playback
  const cur = base?.bpm, trusted = !!cur && (base.ok ?? base.gridOk ?? 0) >= 0.7;
  if (trusted) { const r = song / cur; if (Math.abs(r - 2) < 0.24) song /= 2; else if (Math.abs(r - 0.5) < 0.06) song *= 2; }   // count like the analysis does (not half or double time)
  let bpm = Math.round(song);
  if (trusted && Math.abs(song / cur - 1) < 0.04) bpm = Math.abs(cur - Math.round(cur)) < 0.15 ? Math.round(cur) : Math.round(cur * 10) / 10;   // the taps agree with the analysis (taps are rough, a few %): keep its tempo
  else if (Math.abs(song - bpm) > Math.max(0.6, bpm * 0.005)) bpm = Math.round(song * 10) / 10;                                // not near a round number
  const P = 60 / bpm;
  let cs = 0, sn = 0;                                                                          // the beat position comes from the taps too (circular mean of where they fall in the beat),
  for (let k = 0; k < n; k++) { const a = ((ps[k] - idx[k] * P) / P) * Math.PI * 2; cs += Math.cos(a); sn += Math.sin(a); }    // so the grid moves onto the kick you tapped
  const ph = ((Math.atan2(sn, cs) / (Math.PI * 2)) * P + P) % P, old = mix ? mix.bar0 : 0, U = mix?.mt || 4;
  return { bpm, bar0: ph + Math.round((old - ph) / (U * P)) * U * P };                         // the nearest bar line to the old one (keeps the downbeat)
}

/**
 * Keep a drawn mix on its songs after their grids were corrected: both starting points move to the nearest bar line of the new grid
 * (keeping where in the bar they were), and the tempo lane follows the new tempos. gA / gB = the grids now in use {P, o}.
 */
export function regrid(edit, gA, bpmA, gB, bpmB) {
  const l = { ...edit.layout }, U = l.U, UB = U / l.f2;
  const place = (n, t, g, bar) => { const r = ((n % bar) + bar) % bar; return r + Math.round(((t - g.o) / g.P - r) / bar) * bar; };
  const T0 = l.T0, T1 = l.T1, d0 = bpmA - l.bpmA, d1 = T1 * (bpmB / l.bpmB) - T1;
  const tempo = (edit.lanes.tempo || []).map((p) => {
    const w = Math.abs(T1 - T0) > 0.05 ? clamp((p.v - T0) / (T1 - T0), 0, 1) : clamp(p.x / (l.L || 1), 0, 1);
    return { ...p, v: Math.round((p.v + d0 * (1 - w) + d1 * w) * 10000) / 10000 };
  });
  l.nA0 = place(l.nA0, l.startA, gA, U); l.nB0 = place(l.nB0, l.cueB, gB, UB);
  l.gA = { P: gA.P, o: gA.o }; l.gB = { P: gB.P, o: gB.o };
  for (const [k, g] of [['loopA', gA], ['loopB', gB]]) if (l[k]) l[k] = { ...l[k], from: g.o + Math.round((l[k].from - g.o) / g.P) * g.P, len: l[k].beats * g.P };   // loops stay on beats
  l.startA = gA.o + l.nA0 * gA.P; l.cueB = gB.o + l.nB0 * gB.P;
  l.T0 = T0 + d0; l.T1 = T1 + d1; l.bpmA = bpmA; l.bpmB = bpmB;
  return { ...edit, layout: l, lanes: { ...edit.lanes, tempo } };
}
/** the mix info of a song with your cue points on top: where its outro starts (out) and where it should come in with everything (intro) */
export function cuedMix(t) {
  const m = t?.mix, c = m && cuesOf(t);
  if (!c) return m;
  return { ...m, ...(c.out != null ? { out: c.out, tk: 'o' } : {}), ...(c.intro != null ? { intro: c.intro, cued: true } : {}) };
}
