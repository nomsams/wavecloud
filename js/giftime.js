// Retiming a GIF to the beat, the way the dancing GIFs under a comment on Instagram do it. The ideas come from three small projects
// (cadon0/gif-to-the-beat: a loop is stretched so a fixed number of beats fit it; Septem151/gifsync: the loop's frame times are
// spread so they add up exactly; p3zo/gifsync: the "hit" frames of the GIF are put on the beats, easing in between), written here
// from scratch for WaveCloud's beat grid.
//
// A GIF can only keep hundredths of a second per frame, a beat is rarely a whole number of them (at 128 BPM it is 46.875 ms x 10), so
// no delays are written at all. The player asks, at every screen refresh, "the music is at beat b: which frame is it?", and the answer
// follows the beat grid exactly, however the tempo wanders.
//
//   marks     the frames that land on a beat (the "hits" of the GIF), as many as the loop has beats
//   cum       where each frame starts in the GIF's own time (ms), so a frame that was held long in the original is held long here too
//   loopBeats how many beats one run through the GIF takes

/** how the GIF moves between two beats: even = as it was drawn, smooth = it lingers on the hits, snap = it flicks through the hit and lingers between */
export const FEELS = {
  even: (u) => u,
  smooth: (u) => u * u * (3 - 2 * u),
  snap: (u) => 0.5 - Math.sin(Math.asin(1 - 2 * u) / 3),     // the inverse of smooth
};
export const LOOP_CHOICES = [0.5, 1, 2, 4, 8, 16];

/** the start of each frame in the GIF's own time, with the whole length as the last entry */
export function cumulative(delays) {
  const cum = new Float64Array(delays.length + 1);
  for (let i = 0; i < delays.length; i++) cum[i + 1] = cum[i] + delays[i];
  return cum;
}

/** how many beats one run of the GIF should take: the power of two (a half to 16) closest to its own length in beats, at this tempo */
export function pickLoopBeats(totalMs, beatSec) {
  if (!(beatSec > 0) || !(totalMs > 0)) return 4;
  const ratio = totalMs / 1000 / beatSec;
  let best = LOOP_CHOICES[0];
  for (const c of LOOP_CHOICES) if (Math.abs(Math.log2(ratio / c)) < Math.abs(Math.log2(ratio / best))) best = c;
  return best;
}

/** how much each frame differs from the one before it (the first from the last): `luma` is one small grey picture per frame */
export function motionOf(luma) {
  const n = luma.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = luma[i], b = luma[(i + n - 1) % n];
    let s = 0;
    for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]);
    out[i] = s / a.length;
  }
  return out;
}

/**
 * Which frames land on the beats. `count` marks go on an even grid round the loop, the whole grid is turned to where it catches the most
 * movement, and each mark may then step a frame or two towards the strongest movement near it (never onto another mark).
 * @param {number} n frames  @param {number} count marks wanted  @param {ArrayLike<number>} [motion] per frame, from motionOf
 * @returns {number[]} sorted, distinct frame numbers (fewer than `count` only when the GIF has fewer frames)
 */
/** Where a movement lands. Davis & Agrawala (Visual Rhythm and Beat, 2018) find the beats of a video at its impacts: the moments the motion
 *  stops short (a drop in speed), not where it is fastest; a dancer's hit is the arrival of the pose, as in the kinematic beats of AIST++.
 *  Part of the weight (1 - weight) stays on plain movement so that a GIF that never stands still still gets sensible marks. @returns 0..1 per frame */
export function impactOf(motion, weight = 0.6) {
  const n = motion.length, imp = new Float32Array(n);
  for (let i = 0; i < n; i++) imp[i] = Math.max(0, motion[i] - motion[(i + 1) % n]);        // speed into frame i, minus speed into the next: the arrival at i
  const top = (a) => Math.max(1e-9, ...a);
  const ti = top(imp), tm = top(motion);
  return Float32Array.from(imp, (v, i) => weight * (v / ti) + (1 - weight) * (motion[i] / tm));
}
export function suggestMarks(n, count, motion) {
  count = Math.max(1, Math.min(Math.round(count), n));
  const grid = (turn) => Array.from({ length: count }, (_, j) => (Math.round((j * n) / count) + turn) % n);
  let marks = grid(0);
  if (motion && motion.length === n) {
    const reach = Math.max(1, Math.ceil(n / count));
    let bestTurn = 0, bestScore = -1;
    for (let turn = 0; turn < reach; turn++) {
      const score = grid(turn).reduce((s, f) => s + motion[f], 0);
      if (score > bestScore + 1e-9) { bestScore = score; bestTurn = turn; }
    }
    marks = grid(bestTurn);
    if (n / count >= 4) {                                                 // room to step aside: look one frame either way
      const taken = new Set(marks);
      marks = marks.map((f) => {
        let pick = f;
        for (const d of [-1, 1]) {
          const g = (f + d + n) % n;
          if (motion[g] > motion[pick] && !taken.has(g)) pick = g;
        }
        taken.delete(f); taken.add(pick);
        return pick;
      });
    }
  }
  return [...new Set(marks)].sort((a, b) => a - b);
}

/** the frame that is on screen at phase `u` (0 to marks.length: the integer part says which beat of the loop) */
export function frameAt(marks, cum, u, feel = FEELS.even) {
  const n = cum.length - 1, total = cum[n], count = marks.length;
  u = ((u % count) + count) % count;
  const k = Math.min(count - 1, Math.floor(u)), x = feel(u - k);
  const t0 = cum[marks[k]];
  let t1 = k + 1 < count ? cum[marks[k + 1]] : cum[marks[0]] + total;      // the last stretch runs round to the first mark
  if (count === 1) t1 = t0 + total;
  let t = t0 + (t1 - t0) * x;
  if (t >= total) t -= total;
  // the last frame that started at or before t
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

/** the phase to give frameAt for the music at `beat` (counted from the grid's first beat): a loop of `loopBeats` beats with `count` marks */
export function phaseAt(beat, loopBeats, count, shiftBeats = 0) {
  return ((beat - shiftBeats) / loopBeats) * count;
}

/**
 * The frame durations as a GIF would have to store them for one fixed tempo, in hundredths of a second, adding up exactly to the loop
 * (the remainder is spread evenly, as Septem151/gifsync does). Not used for playback; it is for exporting and for the tests.
 */
export function centiseconds(n, loopMs) {
  const total = Math.round(loopMs / 10), base = Math.floor(total / n), extra = total - base * n;
  const out = new Array(n).fill(base);
  for (let i = 0; i < extra; i++) out[Math.floor((i * n) / extra) % n]++;
  return out;
}
