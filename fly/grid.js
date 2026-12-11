// The calculating half of the DJ fly: from what an ear said ("a beat is here", "a bar starts here", 50 times a second) to a beat grid,
// and from what two ears hear at the same moment to how far apart the two songs are. Nothing here is learned.
import { FPS } from './features.js';

/** the steady grid that fits the frames from..to best. @returns {period, offset, one, strength} in frames; `one` is a bar start */
export function fitGrid(beat, bar, from = 0, to = beat.length) {
  from = Math.max(0, Math.floor(from)); to = Math.min(beat.length, Math.floor(to));
  // roughly: which delay (100 to 200 BPM) makes the signal repeat
  let rough = 0, top = -1;
  for (let bpm = 100; bpm <= 200; bpm += 0.5) {
    const lag = (60 * FPS) / bpm;
    let s = 0;
    for (let i = from + Math.ceil(4 * lag); i < to; i++) {
      const at = (d) => { const j = i - d, k = Math.floor(j), u = j - k; return beat[k] * (1 - u) + beat[k + 1] * u; };
      s += beat[i] * (at(lag) + 0.6 * at(2 * lag) + 0.4 * at(4 * lag));
    }
    if (s > top) { top = s; rough = lag; }
  }
  // finely: lay all frames on one beat and take the period that stacks them highest
  const BINS = 100, hist = new Float64Array(BINS);
  let period = rough, phase = 0, strength = -1;
  for (let P = rough * 0.985; P <= rough * 1.015; P += rough * 0.0001) {
    hist.fill(0);
    let total = 1e-9;
    for (let i = from; i < to; i++) {
      const v = beat[i] * beat[i], x = ((i / P) % 1) * BINS, k = Math.floor(x), u = x - k;
      hist[k % BINS] += v * (1 - u); hist[(k + 1) % BINS] += v * u; total += v;
    }
    for (let k = 0; k < BINS; k++) {
      const left = hist[(k + BINS - 2) % BINS], a = hist[(k + BINS - 1) % BINS], b = hist[k], c = hist[(k + 1) % BINS], right = hist[(k + 2) % BINS];
      const s = (0.4 * left + 0.8 * a + b + 0.8 * c + 0.4 * right) / total;
      if (s > strength) { strength = s; period = P; phase = (k + (c - a) / Math.max(1e-9, a + b + c)) / BINS; }
    }
  }
  let offset = phase * period;
  offset += period * Math.ceil((from - offset) / period);
  const votes = [0, 0, 0, 0];
  for (let n = 0, t = offset; t < to - 3; n++, t += period) {
    let v = 0;
    for (let d = -3; d <= 3; d++) v = Math.max(v, bar[Math.round(t) + d] || 0);
    votes[n % 4] += v;
  }
  return { period, offset, one: offset + votes.indexOf(Math.max(...votes)) * period, strength };
}

/** where in a cycle of `period` seconds an ear has been hearing beats lately. heard: [{t, p}]  @returns {at: 0..1, sure: 0..1} */
export function phaseOf(heard, period) {
  let x = 0, y = 0, w = 1e-9;
  for (const { t, p } of heard) { const v = p * p * p, a = (2 * Math.PI * t) / period; x += v * Math.cos(a); y += v * Math.sin(a); w += v; }
  return { at: ((Math.atan2(y, x) / (2 * Math.PI)) + 1) % 1, sure: Math.hypot(x, y) / w };
}

/** seconds by which B's beats come after A's (negative: before), or null. The new song (B) must be heard. When the old one has no clear
 *  beat (a beatless outro), `knownA` — a time one of its beats falls, from its grid — stands in for the ear. */
export function apart(heardA, heardB, period, knownA = null) {
  const a = phaseOf(heardA, period), b = phaseOf(heardB, period);
  if (b.sure < 0.35 || (a.sure < 0.35 && knownA === null)) return null;
  let d = b.at - (a.sure >= 0.35 ? a.at : (((knownA / period) % 1) + 1) % 1);
  d -= Math.round(d);
  return d * period;
}

/** B's speed for the beat now running, so that it lasts exactly as long as A's does: asked again on every beat, so two records that
 *  drift stay together. a, b: perBeat of each deck; ia, ib: the beat of each that is running; rateA: A's speed */
export function rideRate(a, b, ia, ib, rateA = 1) {
  return matchRate(a.secOf(ia + 1) - a.secOf(ia), b.secOf(ib + 1) - b.secOf(ib), rateA);
}

/** what to do about the ears being `late` seconds apart: a short push of the speed, or nothing. A reading of more than 0.3 of a beat is
 *  an ear on the off-beat (a bump is about a quarter of a beat), and acting on it would drag a good blend out of time. */
export function push(late, period) {
  if (late === null || Math.abs(late) < 0.018 || Math.abs(late) > 0.3 * period) return null;
  const by = Math.max(-0.03, Math.min(0.03, late / (4 * period)));
  return { by, seconds: late / by };
}

/** B's playing speed that makes its beat as long as A's (a song at half or double the tempo counts as the same beat) */
export function matchRate(periodA, periodB, rateA = 1) {
  let r = (periodB / periodA) * rateA;
  while (r > 1.41) r /= 2;
  while (r < 0.71) r *= 2;
  return r;
}
