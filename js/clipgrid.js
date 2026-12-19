// The rhythm of a clip (a GIF or a video), kept in MILLISECONDS of the clip, never in frames: so the same numbers hold for the video,
// for the GIF made from it and for a crop of either (a converted file only has to say how far in the old time it starts).
//
//   rhythm = { in, out,                       the part that is the loop (ms): everything before `in` and after `out` is cut away
//              grid: { start, period, every }  a beat falls at start + k * period; a hit is wanted on every `every`-th one (1, 2, 4 or 0.5…)
//              anchors?: [ms…]                 hits that do not sit on a steady grid (tapped by hand): then these are the hits
//              source: 'audio' | 'visual' | 'tap' | 'hand' }
//
// Everything here is plain calculation (no page, no audio): found from a clip's own sound (beat times), from its picture (the impact
// curve of js/giftime.js) or from taps, edited by shifting the start / changing the tempo / changing the spacing, and turned into the
// marks the retimer dances to.

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** the steady grid that fits beat times (ms). Used for the beats of the sound, and for taps. @returns {start, period, every, error} or null */
export function gridFromBeats(times) {
  const t = [...times].sort((a, b) => a - b);
  if (t.length < 2) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]).filter((g) => g > 30);
  if (!gaps.length) return null;
  const small = median(gaps.filter((g) => g <= 1.4 * Math.min(...gaps)));          // the shortest gaps are single beats; longer ones skip beats
  let start = t[0], period = small;
  for (let round = 0; round < 3; round++) {                                         // least squares of t = start + k * period, k by rounding
    const ks = t.map((x) => Math.round((x - start) / period));
    const n = t.length, sk = ks.reduce((a, b) => a + b, 0), st = t.reduce((a, b) => a + b, 0);
    const skk = ks.reduce((a, k) => a + k * k, 0), skt = ks.reduce((a, k, i) => a + k * t[i], 0), d = n * skk - sk * sk;
    if (!d) break;
    period = (n * skt - sk * st) / d; start = (st - period * sk) / n;
  }
  const error = Math.sqrt(t.reduce((a, x) => { const r = (x - start) / period; return a + ((r - Math.round(r)) * period) ** 2; }, 0) / t.length);
  start += Math.round((t[0] - start) / period) * period;                              // the beat nearest to the first time
  return { start, period, every: 1, error };
}

/** The grid a clip's picture suggests. `hits` is the impact curve: [{t (ms), w}] (the frames and how strongly a move lands on each).
 *  With `loopMs` the clip is a loop: the period then divides its length (a whole number of beats, 1 to 16), as a GIF's does.
 *  @returns {start, period, every, strength 0..1} or null */
export function gridFromImpacts(hits, { loopMs = 0, minPeriod = 280, maxPeriod = 2000 } = {}) {
  // the places where a move lands: the peaks of the curve (a lone big cut must not drown the rest, so the weights are square roots)
  const peaks = hits.filter((h, i) => h.w > 0 && h.w >= (hits[i - 1]?.w ?? 0) && h.w >= (hits[i + 1]?.w ?? 0));
  const top = Math.max(0, ...peaks.map((h) => h.w)), strong = [...peaks].sort((x, y) => y.w - x.w);
  const pts = peaks.filter((h) => h.w >= 0.2 * top || strong.indexOf(h) < 8).map((h) => ({ t: h.t, w: Math.sqrt(h.w) }));
  if (pts.length < 2) return null;
  const BINS = 24, total = pts.reduce((a, h) => a + h.w, 0);
  const score = (P) => {                                                            // how much of the impact piles onto one place of the beat
    const bins = new Float64Array(BINS);
    for (const h of pts) { const x = (((h.t % P) + P) % P / P) * BINS, i = Math.floor(x), u = x - i; bins[i % BINS] += h.w * (1 - u); bins[(i + 1) % BINS] += h.w * u; }
    let sq = 0, best = 0, at = 0;
    for (let b = 0; b < BINS; b++) { const v = bins[b] + 0.5 * (bins[(b + 1) % BINS] + bins[(b + BINS - 1) % BINS]); sq += bins[b] * bins[b]; if (v > best) { best = v; at = b; } }
    return { H: sq / (total * total), at };
  };
  let best = null;
  const candidates = [];
  if (loopMs > 0) { for (let L = 1; L <= 16; L++) if (loopMs / L >= minPeriod * 0.8 && loopMs / L <= maxPeriod * 1.25) candidates.push(loopMs / L); }
  else for (let P = minPeriod; P <= maxPeriod; P *= 1.004) candidates.push(P);
  for (const P of candidates) {
    const { H, at } = score(P), L = loopMs > 0 ? Math.round(loopMs / P) : 0;
    const bonus = L && (L & (L - 1)) === 0 ? 1.08 : 1;                              // a loop of 1, 2, 4, 8 beats is likelier than one of 3 or 5
    const v = H * bonus;
    if (!best || v > best.v) best = { v, P, at, H };
  }
  if (!best) return null;
  if (!loopMs) for (let P = best.P * 0.994; P <= best.P * 1.006; P += best.P * 0.0002) {      // the coarse steps can be a little off: look finely around the best
    const { H, at } = score(P);
    if (H > best.H) best = { v: H, P, at, H };
  }
  // a weak run of hits in between (the off-beat of an eighth-note pattern) must not halve the beat: twice the period wins while the strong hits still pile up on it
  for (let again = 0; again < 1; again++) {
    const P2 = best.P * 2, L2 = loopMs > 0 ? Math.round(loopMs / P2) : 1;
    if (P2 > maxPeriod * 1.25 || (loopMs > 0 && (Math.abs(loopMs / L2 - P2) > 1e-6 || L2 < 1))) break;
    const s2 = score(P2);
    if (s2.H >= 0.58 * best.H) best = { v: s2.H, P: P2, at: s2.at, H: s2.H }; else break;
  }
  // the phase: the weighted middle of the impacts that fall near the best place
  const centre = ((best.at + 0.5) / BINS) * best.P;
  let sx = 0, sy = 0;
  for (const h of pts) { const d = ((((h.t - centre) % best.P) + best.P * 1.5) % best.P) - best.P / 2; if (Math.abs(d) < best.P / 6) { const a = (2 * Math.PI * (h.t % best.P)) / best.P; sx += h.w * Math.cos(a); sy += h.w * Math.sin(a); } }
  const phase = sx || sy ? ((Math.atan2(sy, sx) / (2 * Math.PI)) * best.P + best.P) % best.P : centre;
  return { start: phase, period: best.P, every: 1, strength: Math.min(1, best.H * BINS / 4) };
}

// ---- editing the grid (what the sliders and taps do)
export const shiftStart = (g, ms) => ({ ...g, start: g.start + ms });
/** tempo change keeping the first beat in place: factor 2 = twice as slow (period doubles) */
export const stretch = (g, factor) => ({ ...g, period: g.period * factor });
/** which beats get a hit: 1 every beat, 2 every second, 0.5 also between the beats */
export const spacing = (g, every) => ({ ...g, every });
/** a tap lands on the grid if it is near enough; the grid is then refitted with it. Far from the grid it is kept as a free hit. */
export function addTap(rhythm, ms, tolerance = 0.2) {
  const g = rhythm.grid, hits = [...(rhythm.anchors || [])];
  const near = g && Math.abs(((((ms - g.start) / g.period) % 1) + 1.5) % 1 - 0.5) < tolerance;
  return { ...rhythm, anchors: [...hits, ms].sort((a, b) => a - b), tapNear: !!near };
}
/** the grid of the taps, once there are enough of them */
export function refitFromTaps(rhythm) { const g = gridFromBeats(rhythm.anchors || []); return g ? { ...rhythm, grid: { start: g.start, period: g.period, every: 1 }, source: 'tap' } : rhythm; }

// ---- the loop
/** The loop of a clip made from a grid: the whole clip, from the first beat on the grid to the last whole beat, nothing cropped. (It used to pick a window of 1, 2, 4 ... 32 beats
 *  where the clip was most on the grid and throw the rest away; the loop is now only where the person puts its ends.) @returns {in, out, beats} */
/** A rhythm always has a loop (in, out): one that was made without it (a grid from taps on a clip with no rhythm yet) gets the whole clip. */
export function completeRhythm(r, durationMs) {
  if (!r || !r.grid || (Number.isFinite(r.in) && Number.isFinite(r.out))) return r;
  const l = wholeLoop(r.grid, durationMs);
  return { ...r, in: Number.isFinite(r.in) ? r.in : l.in, out: Number.isFinite(r.out) ? r.out : l.out };
}
/** The rhythm a clip is played with: the one chosen in the lab; or, for a clip that has none (the rhythm was deleted, or it was never set), the beat the scan heard in its
 *  sound (else the one it saw in its pictures, else 120 BPM), over the whole clip. So a clip always plays. */
/** Is this file the clip the lab scanned? The same size, or (a smaller copy made by tools/convert-clips.mjs has another size) the same length to within 50 ms, less than two pictures: the copy keeps every picture and its time. */
export const sameClip = (c, size, durationMs) => !!c && (c.size === size || (durationMs > 0 && c.duration > 0 && Math.abs(c.duration - durationMs) <= 50));
export function clipRhythm(c) {
  const r = c?.rhythms?.[c.active || 0] || c?.rhythms?.find((x) => x?.grid?.period > 0);
  if (r?.grid?.period > 0) return completeRhythm(r, c.duration);
  const g = (c?.sound?.has && c.sound.grid?.period > 0 ? c.sound.grid : null) || (c?.picture?.grid?.period > 0 ? c.picture.grid : null) || { start: 0, period: 500 };
  return completeRhythm({ grid: { start: g.start || 0, period: g.period, every: 1 }, source: 'auto', label: 'auto' }, c?.duration || 10000);
}
export function wholeLoop(grid, durationMs) {
  const P = grid.period, first = ((grid.start % P) + P) % P, n = Math.floor((durationMs - first) / P + 0.02);
  if (n < 1) return { in: 0, out: durationMs, beats: 1 };
  return { in: first, out: first + n * P, beats: n };
}

/** a BPM that is as round as it can be (a whole number, else a half, else a tenth) without the grid drifting more than `maxMs` away from the real beats over `spanMs` of the clip */
export function niceBpm(bpm, spanMs, maxMs = 25) {
  for (const step of [1, 0.5, 0.1]) { const nb = Math.round(bpm / step) * step; if (nb > 0 && Math.abs(60000 / nb - 60000 / bpm) * (spanMs / (60000 / bpm)) <= maxMs) return Math.round(nb * 10) / 10; }
  return Math.round(bpm * 100) / 100;
}
/** a ready rhythm: the grid, and the whole clip as its loop */
export function makeRhythm(grid, durationMs, impacts, source) {
  const loop = wholeLoop(grid, durationMs);
  return { in: loop.in, out: loop.out, grid: { start: loop.in, period: grid.period, every: 1 }, source };
}

// ---- what the retimer dances to
/** the hit times (ms of the clip) inside the loop */
export function hitTimes(r) {
  if (r.anchors?.length) return r.anchors.filter((t) => t >= r.in - 1e-6 && t < r.out - 1e-6);
  const step = r.grid.period * r.grid.every, out = [];
  for (let t = r.grid.start + Math.ceil((r.in - r.grid.start) / step - 1e-9) * step; t < r.out - 1e-6; t += step) out.push(t);
  return out;
}
/** beats in the loop */
export const loopBeats = (r) => Math.max(0.5, (r.out - r.in) / r.grid.period);
/** the frame (index) showing at a time of the clip; `cum` is the start of each frame with the length last */
export function frameAtMs(cum, ms) {
  let lo = 0, hi = cum.length - 2;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= ms) lo = mid; else hi = mid - 1; }
  return lo;
}
/** the same as marks for js/giftime.js (frame indexes), so the GIF retimer can use a rhythm as it is */
export const marksOf = (r, cum) => [...new Set(hitTimes(r).map((t) => frameAtMs(cum, t)))];
/** time of the clip for a place in the loop (u: 0 at `in`, 1 at `out`), through the hits when they are not steady */
export function clipTimeAt(r, u) {
  const hits = hitTimes(r);
  if (!r.anchors?.length || hits.length < 2) return r.in + u * (r.out - r.in);
  const pts = [...hits, hits[0] + (r.out - r.in)], x = (((u % 1) + 1) % 1) * hits.length, i = Math.min(hits.length - 1, Math.floor(x));
  return pts[i] + (x - i) * (pts[i + 1] - pts[i]);
}
