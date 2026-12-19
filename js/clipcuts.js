// The cuts inside a clip. A clip that is made of several shots (a cut every few beats, on the music) is really several small clips: cut at the
// cuts, each part can be played in another order, and the loop feels longer than it is. With k parts there are k! orders (4 parts: 24, 6 parts: 720).
// Pure functions (no page, no files). tools/test-clipcuts.mjs tests them; the lab shows them, the dancer plays them (js/gifdancer.js).
import { hitTimes } from './clipgrid.js';

/** How long a person keeps their eyes on one thing on a screen before switching, on average: 47 seconds (Gloria Mark, UC Irvine, measured 2020; it was 2.5
 *  minutes in 2003). The number used here as the time after which the same footage in the same order may come back: a clip is
 *  rearranged so that, before an order repeats, more than this has passed. (A figure from interviews, not a law: use it as a rule of thumb.) */
export const NOVELTY_SEC = 47;
export const MAX_PARTS = 9;

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/** The hard cuts of a clip: pictures where the picture changes at once (a big jump in the movement that the pictures before and after do not have),
 *  not fast movement. Returns [{t (ms), v (how big the jump is)}]. */
export function findCuts(times, motion, { ratio = 6, floor = 25, iso = 2.5, threshold = null } = {}) {
  const m = med(motion) + 1e-6, out = [];
  for (let i = 1; i < motion.length - 1; i++) {
    const v = motion[i], nb = Math.max(motion[i - 1], motion[i + 1]);
    const big = threshold != null ? v > threshold : v > ratio * m && v > floor;        // with a threshold: the neighbouring pictures differ by more than X (mean grey step, 0..255)
    if (big && v >= motion[i - 1] && v >= motion[i + 1] && (iso <= 1 || v > iso * nb)) out.push({ t: times[i], v });
  }
  return out;
}

/** The parts of a loop: its cuts that fall on the beat grid (within `tol` of a beat), moved exactly onto it, with parts of at least `minBeats` beats
 *  (weaker cuts give way) and at most MAX_PARTS parts. A part is {from, to (ms of the clip), beats}. The first part starts at the first hit.
 *  A rhythm made from taps (anchors) has no even beats, so it is one part. */
export function segmentsOf(cuts, rhythm, { tol = 0.15, minBeats = 2, offset = 0 } = {}) {
  const P = rhythm.grid.period, hits = hitTimes(rhythm);
  const first = hits[0] ?? rhythm.in, out = rhythm.out;
  const whole = () => ({ segments: [{ from: first, to: out, beats: Math.max(1, Math.round((out - first) / P)) }], total: Math.max(1, Math.round((out - first) / P)) });
  if (rhythm.anchors?.length || rhythm.grid.every !== 1 && rhythm.grid.every !== 2 && rhythm.grid.every !== 4 && rhythm.grid.every !== 0.5) return whole();
  const g0 = rhythm.grid.start, idx = (t) => Math.round((t - g0 - offset) / P), at = (k) => g0 + k * P + offset;      // offset: the editors of these clips cut a little AFTER the kick
  const k0 = idx(first), k1 = Math.round((out - g0) / P);
  let cs = [];
  for (const c of cuts || []) {
    if (!(c.t > first && c.t < out)) continue;
    const k = idx(c.t), ph = Math.abs(c.t - at(k));
    if (ph > tol * P || k <= k0 || k >= k1) continue;
    if (cs.length && cs[cs.length - 1].k === k) { if (c.v > cs[cs.length - 1].v) cs[cs.length - 1] = { k, v: c.v }; } else cs.push({ k, v: c.v });
  }
  cs.sort((a, b) => a.k - b.k);
  const bounds = () => [k0, ...cs.map((c) => c.k), k1];
  for (let guard = 0; guard < 200; guard++) {                         // parts that are too short, or too many: the weakest cut next to them goes
    const b = bounds(); let bad = -1;
    for (let i = 0; i + 1 < b.length; i++) if (b[i + 1] - b[i] < minBeats) { bad = i; break; }
    if (bad < 0 && cs.length + 1 > MAX_PARTS) { bad = -2; }
    if (bad === -1) break;
    if (bad === -2) { let w = 0; cs.forEach((c, i) => { if (c.v < cs[w].v) w = i; }); cs.splice(w, 1); continue; }
    const left = bad - 1, right = bad;                               // the cut before the part (index bad-1) and the cut after it (index bad)
    const drop = left < 0 ? right : right >= cs.length ? left : cs[left].v <= cs[right].v ? left : right;
    cs.splice(drop, 1);
  }
  const b = bounds(), segments = [];
  for (let i = 0; i + 1 < b.length; i++) segments.push({ from: i === 0 ? first : at(b[i]), to: i + 2 === b.length ? out : at(b[i + 1]), beats: b[i + 1] - b[i] });
  return { segments, total: segments.reduce((s, x) => s + x.beats, 0) };
}

/** The parts of a loop when the cuts do NOT follow the beat (a cut grid of its own): every cut is kept where it is, parts of at least `minBeats` beats (the weaker
 *  cut next to a too short part gives way, a cut you set by hand has v = 999 and stays), at most MAX_PARTS. The length of a part in beats is not a whole number then. */
export function segmentsFree(cuts, rhythm, { minBeats = 1 } = {}) {
  const P = rhythm.grid.period, first = hitTimes(rhythm)[0] ?? rhythm.in, out = rhythm.out, min = minBeats * P;
  let cs = (cuts || []).filter((c) => c.t > first + min * 0.99 && c.t < out - min * 0.99).map((c) => ({ t: c.t, v: c.v ?? 0 })).sort((a, b) => a.t - b.t);
  for (let guard = 0; guard < 200; guard++) {
    const b = [first, ...cs.map((c) => c.t), out]; let bad = -1;
    for (let i = 0; i + 1 < b.length; i++) if (b[i + 1] - b[i] < min * 0.99) { bad = i; break; }
    if (bad < 0 && cs.length + 1 > MAX_PARTS) bad = -2;
    if (bad === -1) break;
    if (bad === -2) { let w = 0; cs.forEach((c, i) => { if (c.v < cs[w].v) w = i; }); cs.splice(w, 1); continue; }
    const left = bad - 1, right = bad;
    cs.splice(left < 0 ? right : right >= cs.length ? left : cs[left].v <= cs[right].v ? left : right, 1);
  }
  const b = [first, ...cs.map((c) => c.t), out], segments = [];
  for (let i = 0; i + 1 < b.length; i++) segments.push({ from: b[i], to: b[i + 1], beats: (b[i + 1] - b[i]) / P });
  return { segments, total: (out - first) / P };
}

/** Shots of at least `min` song beats (one bar by default). A part of a loop that is shorter than that is joined to its shorter neighbour (the cut between
 *  them stays in the footage, as the author made it) until every shot is long enough. When the loop is whole bars, the length of every shot is then
 *  rounded to whole bars (the clip speeds up or slows down a little, never beyond 0.6x..1.7x of what it was), so that every cut falls on beat 1.
 *  @param parts {segments, total}  @param L the loop in beats of the song
 *  @returns {segments (beats = song beats), total: L, clipMs} or null when nothing is left to rearrange */
export function phrases(parts, L, { min = 4, bar = 4 } = {}) {
  const segs = parts?.segments;
  if (!segs || segs.length < 2 || !(L > 0) || !(min > 0)) return parts || null;
  const k = L / parts.total;
  const g = segs.map((s) => ({ from: s.from, to: s.to, len: s.beats * k }));
  for (let guard = 0; guard < 100 && g.length > 1; guard++) {
    let i = 0; for (let j = 1; j < g.length; j++) if (g[j].len < g[i].len) i = j;
    if (g[i].len >= min - 1e-6) break;
    const l = i > 0 ? g[i - 1].len : Infinity, r = i + 1 < g.length ? g[i + 1].len : Infinity, j = l <= r ? i - 1 : i;
    g.splice(j, 2, { from: g[j].from, to: g[j + 1].to, len: g[j].len + g[j + 1].len });
  }
  if (g.length < 2) return null;
  let len = g.map((x) => x.len);
  if (min >= bar) {
    for (const unit of [bar, bar / 2]) {                                                   // whole bars if the loop is whole bars, else whole half bars
      if (Math.abs(L / unit - Math.round(L / unit)) > 1e-6) continue;
      const floor = Math.ceil(min / unit - 1e-9) * unit, s = len.map((x) => Math.max(floor, Math.round(x / unit) * unit));
      let diff = Math.round(L / unit) - s.reduce((a, b) => a + b, 0) / unit;              // steps still to give out (or take back)
      for (let guard = 0; diff !== 0 && guard < 100; guard++) {
        const step = diff > 0 ? 1 : -1; let best = -1, bestV = -Infinity;
        s.forEach((v, i) => { if (step < 0 && v - unit < floor) return; const sc = step * (len[i] - v); if (sc > bestV) { bestV = sc; best = i; } });
        if (best < 0) break;
        s[best] += step * unit; diff -= step;
      }
      if (diff === 0 && s.every((v, i) => v / len[i] > 0.6 && v / len[i] < 1.7)) { len = s; break; }
    }
  }
  return { segments: g.map((x, i) => ({ from: x.from, to: x.to, beats: len[i] })), total: L, clipMs: g.reduce((a, x) => a + (x.to - x.from), 0), shots: g.length };
}

/** how many orders k parts can be played in */
export const orderCount = (k) => { let n = 1; for (let i = 2; i <= k; i++) n *= i; return n; };

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** the step between the orders of two passes in a row: about 0.618 of all of them (so every pass starts with something else) and with no
 *  common factor, so that no order comes back before all the others have been played */
export function strideFor(n) {
  if (n <= 2) return 1;
  const g = Math.round(n * 0.6180339887);
  for (let d = 0; d < n; d++) for (const s of [g + d, g - d]) if (s > 0 && s < n && gcd(s, n) === 1) return s;
  return 1;
}

/** the order (a list of part numbers) with this rank among all k! orders (rank 0 = as shot) */
export function arrangement(k, rank) {
  const pool = Array.from({ length: k }, (_, i) => i), out = [];
  let r = ((rank % orderCount(k)) + orderCount(k)) % orderCount(k);
  for (let i = k; i >= 1; i--) { const f = orderCount(i - 1), d = Math.floor(r / f); r %= f; out.push(pool.splice(d, 1)[0]); }
  return out;
}

/** the rank of the order used on the `pass`-th time through the loop: pass 0 is as shot; then orders that are all different until all k! have been played */
export function rankOfPass(k, pass) {
  const n = orderCount(k), p = ((pass % n) + n) % n;
  return (p * strideFor(n)) % n;
}

/** the time in the clip (ms) at `pos` beats into a loop made of the parts in this order */
export function clipTimeIn(segments, order, pos) {
  let acc = 0;
  for (const i of order) {
    const s = segments[i];
    if (pos < acc + s.beats) return s.from + ((pos - acc) / s.beats) * (s.to - s.from);
    acc += s.beats;
  }
  const s = segments[order[order.length - 1]];
  return s.to;
}

/** How long the loop lasts before an order comes back, in seconds: k! passes of the loop of `loopSec` seconds, and whether that is more than the 47 seconds. */
export function freshFor(k, loopSec) {
  const sec = orderCount(k) * loopSec;
  return { orders: orderCount(k), seconds: sec, enough: sec >= NOVELTY_SEC };
}

/** A loop that ends (or starts) right next to a cut inside the clip shows two jumps in a row: the cut, then the jump back. So an end of the loop
 *  that has a cut within `within` beats of it is moved onto the cut (which sits exactly on the beat grid): the loop ends on the last picture of
 *  the shot, or starts on the first picture of a shot, and the jump back is the only one. Returns the rhythm with the new `in` / `out`
 *  (the same rhythm when there is nothing to do, a rhythm of taps, or a grid that is not every beat). */
export function trimLoop(cuts, rhythm, { within = 2, tol = 0.15, free = false, offset = 0 } = {}) {
  if (!cuts?.length || (!free && (rhythm.anchors?.length || rhythm.grid.every !== 1))) return rhythm;
  const P = rhythm.grid.period, g0 = rhythm.grid.start, hits = hitTimes(rhythm);
  if (hits.length < 6) return rhythm;
  const onGrid = (t) => { if (free) return t; const k = Math.round((t - g0 - offset) / P), s = g0 + k * P + offset; return Math.abs(t - s) <= tol * P ? s : null; };
  const first = hits[0], sorted = [...cuts].sort((a, b) => a.t - b.t);
  let inn = rhythm.in, out = rhythm.out;
  const early = sorted.find((c) => c.t > first && c.t <= first + within * P && onGrid(c.t) != null);        // a cut just after the start: start from it
  if (early) inn = onGrid(early.t);
  const late = sorted.find((c) => c.t >= out - within * P && c.t < out && onGrid(c.t) != null && onGrid(c.t) > (early ? inn : first) + 4 * P);   // a cut just before the end: end at it
  if (late) out = onGrid(late.t);
  return inn === rhythm.in && out === rhythm.out ? rhythm : { ...rhythm, in: inn, out };
}

/** The loop and its parts for a clip, the way the player and the lab both make them: `mode` 'beat' (cuts that sit on the beat grid are used, moved onto it)
 *  or 'own' (the clip's own cut grid: every cut where it is, beat or not). @returns { rhythm (with the loop trimmed to the cuts at its ends), parts } */
export function partsFor(cuts, rhythm, mode, offset = 0) {
  const free = cutModeOf(cuts, rhythm, mode, offset) === 'own', r = trimLoop(cuts, rhythm, { free, offset });
  return { rhythm: r, parts: free ? segmentsFree(cuts, r) : segmentsOf(cuts, r, { offset }) };
}

/** Which cut grid a clip is played with: what was set ('beat' or 'own'), else automatic. Automatic: the beat grid, unless the cuts do not follow it (the editors of such clips
 *  cut to the melody, not to the beat): with at least 4 cuts and fewer than 60 % of them on the beat, every cut is kept where it is ('own'). */
export function cutModeOf(cuts, rhythm, mode, offset = 0) {
  if (mode === 'beat' || mode === 'own') return mode;
  const n = (cuts || []).length;
  return n >= 4 && onBeatCount(cuts, rhythm, undefined, offset) < 0.6 * n ? 'own' : 'beat';
}

/** The rhythm the cuts have of their own, melody or not: the period (ms) at which they repeat best, and how well (0..1, 1 = every cut at the same place of the period).
 *  Needs 5 cuts. @returns {period, fit, phase} or null */
export function cutRhythm(cuts) {
  const t = (cuts || []).map((c) => c.t).sort((a, b) => a - b); if (t.length < 5) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b), mid = gaps[gaps.length >> 1];     // a period of half the usual gap would fit just as well: look around the usual gap
  const min = Math.max(250, Math.round(mid * 0.75)), max = Math.min(4000, Math.round(mid * 1.6));
  const R = (p) => { let x = 0, y = 0; for (const v of t) { const a = (2 * Math.PI * v) / p; x += Math.cos(a); y += Math.sin(a); } return { r: Math.hypot(x, y) / t.length, a: Math.atan2(y, x) }; };
  let best = null; for (let p = min; p <= max; p += 2) { const q = R(p); if (!best || q.r > best.r + 1e-9) best = { period: p, ...q }; }
  // the shortest period that is nearly as good (a period of 800 is also one of 1600: the cuts are every 800)
  for (let p = min; p < best.period - 4; p += 2) { const q = R(p); if (q.r >= best.r - 0.012) { best = { period: p, ...q }; break; } }
  return { period: best.period, fit: Math.round(best.r * 100) / 100, phase: Math.round(((((best.a / (2 * Math.PI)) % 1) + 1) % 1) * best.period) };
}

/** how many of the cuts sit on the beat grid (within a sixth of a beat) */
export function onBeatCount(cuts, rhythm, tol = 0.17, offset = 0) {
  const P = rhythm.grid.period, g0 = rhythm.grid.start + offset; let n = 0;
  for (const c of cuts || []) { const k = Math.round((c.t - g0) / P); if (Math.abs(c.t - (g0 + k * P)) <= tol * P) n++; }
  return n;
}

/** How far after the beat the cuts of a clip sit (the editors of these clips cut a little after the kick, not on it): the middle of where the cuts fall in a beat,
 *  in ms (negative: before the beat), and how much they scatter around it (the middle of the distances from that middle). */
export function cutPhase(cuts, rhythm) {
  const P = rhythm.grid.period, g0 = rhythm.grid.start, ph = [];
  for (const c of cuts || []) { let x = ((c.t - g0) / P) % 1; if (x < 0) x += 1; if (x > 0.5) x -= 1; ph.push(x * P); }
  if (!ph.length) return { offset: 0, spread: 0, n: 0 };
  const s = [...ph].sort((a, b) => a - b), offset = s[s.length >> 1], d = ph.map((v) => Math.abs(v - offset)).sort((a, b) => a - b);
  return { offset: Math.round(offset), spread: Math.round(d[d.length >> 1]), n: ph.length };
}
