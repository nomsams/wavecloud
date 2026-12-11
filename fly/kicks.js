// Where each kick really starts. The beat brain says which moments are beats; it hears in slices of 20 ms, so its marks can sit a
// hundredth of a second or two beside the kick. This looks at the sound itself around each mark for the transient: the instant the
// loudness, above all of the fast wiggles, jumps up, with low end following. The fly's marks are steadier than any single hit, so a
// stretch of beats is moved together by what its kicks agree on. No beat is added, dropped or renumbered: which beat is the 1 stays
// the fly's own finding.
export const REACH = 0.05;                    // a mark is never moved further than this (s)

const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };

/** the energy of the song in slices of half a millisecond, summed up from the start so any stretch can be read off at once:
 *  all of it, only its fast wiggles (where a transient shows), and only the low end (where a kick lives) */
function energies(pcm, rate) {
  const size = Math.max(1, Math.round(rate * 0.0005)), n = Math.floor(pcm.length / size), dt = size / rate;
  const all = new Float64Array(n + 1), fast = new Float64Array(n + 1), low = new Float64Array(n + 1);
  const k = Math.tan((Math.PI * 160) / rate), norm = 1 / (1 + k * Math.SQRT2 + k * k), b = k * k * norm, a1 = 2 * (k * k - 1) * norm, a2 = (1 - k * Math.SQRT2 + k * k) * norm;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, last = 0;
  for (let j = 0; j < n; j++) {
    let sa = 0, sf = 0, sl = 0;
    for (let i = j * size; i < (j + 1) * size; i++) {
      const v = pcm[i], y = b * (v + 2 * x1 + x2) - a1 * y1 - a2 * y2;
      sa += v * v; sf += (v - last) * (v - last); sl += y * y;
      x2 = x1; x1 = v; y2 = y1; y1 = y; last = v;
    }
    all[j + 1] = all[j] + sa; fast[j + 1] = fast[j] + sf; low[j + 1] = low[j] + sl;
  }
  return { n, dt, all, fast, low };
}
const sum = (c, from, to, n) => c[Math.max(0, Math.min(n, to))] - c[Math.max(0, Math.min(n, from))];

/** how much louder the 10 ms after slice j are than the 10 ms before it (the song's own quiet floor keeps silence from counting) */
function jump(e, j, floor) {
  const W = 20;
  return Math.log((sum(e.fast, j, j + W, e.n) + floor.fast) / (sum(e.fast, j - W, j, e.n) + floor.fast))
    + Math.log((sum(e.all, j, j + W, e.n) + floor.all) / (sum(e.all, j - W, j, e.n) + floor.all));
}

/** the transient nearest the fly's mark `t0`, expected `expect` seconds after it  @returns {at (s), jump, low} or null */
function transientNear(e, floor, t0, expect) {
  let best = -1, score = 0;
  for (let j = Math.ceil((t0 - REACH) / e.dt); j <= (t0 + REACH) / e.dt && j < e.n; j++) {
    if (j < 0) continue;
    const v = jump(e, j, floor) * Math.exp(-0.5 * ((j * e.dt - t0 - expect) / 0.022) ** 2);
    if (v > score) { score = v; best = j; }
  }
  if (best < 0) return null;
  // the very first slice of the hit: where the fast wiggles leave what was there before
  let before = 0, top = 0;
  for (let j = best - 30; j < best - 6; j++) before = Math.max(before, sum(e.fast, j, j + 1, e.n));
  for (let j = best - 6; j < best + 20; j++) top = Math.max(top, sum(e.fast, j, j + 1, e.n));
  const over = Math.max(before * 1.3, before + 0.12 * (top - before));
  let at = best;
  for (let j = best - 8; j <= best + 12; j++) if (sum(e.fast, j, j + 1, e.n) > over) { at = j; break; }
  return { at: at * e.dt, jump: jump(e, best, floor), low: sum(e.low, best, best + 120, e.n) };
}

/**
 * @param pcm mono samples at `rate`; beats: where the fly heard each beat (s), first to last
 * @returns {times: the same beats, moved onto the kicks (s), kick: Uint8Array (1 = a kick was found there), moved: usual shift (s)}
 */
export function findKicks(pcm, rate, beats) {
  const n = beats.length, e = energies(pcm, rate);
  const windows = [];
  for (let j = 0; j + 20 <= e.n; j += 20) windows.push([sum(e.all, j, j + 20, e.n), sum(e.fast, j, j + 20, e.n)]);
  const floor = { all: 0.05 * median(windows.map((w) => w[0])) + 1e-9, fast: 0.05 * median(windows.map((w) => w[1])) + 1e-9 };

  const first = beats.map((t) => transientNear(e, floor, t, 0));
  const big = first.map((o) => o?.low || 0).sort((a, b) => a - b)[Math.floor(n * 0.7)] || 0;
  const clear = (o, t) => !!o && o.jump > 0.9 && o.low > 0.3 * big && Math.abs(o.at - t) <= REACH;
  const usual = median(first.flatMap((o, i) => (clear(o, beats[i]) ? [o.at - beats[i]] : [])));
  const off = beats.map((t, i) => { const o = transientNear(e, floor, t, usual); return clear(o, t) ? o.at - t : null; });

  // a kick belongs to its neighbours: one that sits far from them was something else (a snare, a bass note)
  const around = (list, i, reach) => { const out = []; for (let k = Math.max(0, i - reach); k <= Math.min(n - 1, i + reach); k++) if (list[k] != null) out.push(list[k]); return out; };
  const good = off.map((v, i) => { if (v == null) return null; const a = around(off, i, 16); return a.length >= 4 && Math.abs(v - median(a)) < 0.012 ? v : null; });
  // each stretch moves by what the kicks around it agree on; where there are none (a breakdown), by what the nearest ones did
  const known = good.flatMap((v, i) => (v == null ? [] : [[i, v]]));
  const shift = beats.map((_, i) => {
    const a = around(good, i, 16);
    if (a.length >= 4) return median(a);
    return known.length >= 4 ? median([...known].sort((x, y) => Math.abs(x[0] - i) - Math.abs(y[0] - i)).slice(0, 16).map((x) => x[1])) : 0;
  });
  const kick = new Uint8Array(n), times = beats.map((t, i) => {
    const a = around(shift, i, 4), smooth = a.reduce((s, v) => s + v, 0) / a.length;      // (no steps from one beat to the next)
    kick[i] = good[i] != null ? 1 : 0;
    const v = good[i] != null && Math.abs(good[i] - smooth) < 0.004 ? good[i] : smooth;
    return t + Math.max(-REACH, Math.min(REACH, v));
  });
  return { times, kick, moved: median(times.map((t, i) => t - beats[i])) };
}
