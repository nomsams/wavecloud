// The brain of the Auto-DJ, shared by the player's DJ mode (js/dj.js) and the DJ controller's AUTO (js/ctl-engine.js): the same planner and the
// same knob movements, so both mix alike; only what happens with the numbers differs (the player moves audio nodes, the controller moves its knobs).
//
//   planMix(env, A, B)   one transition as a short list of numbers (see the long comment in dj.js for the maths): type, where it starts, how long,
//                        where the bass swap is, tempo glide, cue of B ...
//     env = { now, dur, rA, mode: 'full' | 'smooth', length: 'short' | 'normal' | 'long', energyOf(track), pg, trimA, quick, loops, slam }
//     (loops: the engine can play a loop of the outgoing song: only then the planner may choose the 'loop' type;
//      slam: it can do an echo-out cut: the 'brake' type with slam = true)
//   mixCurves(pl, x, pr) the wanted state of both songs at x bars into the mix (pr = 0..1 over the whole mix):
//                        { o: {...}, n: {...}, echo } with cf (channel crossfade gain), vol, lo / mi / hi (dB), hp / lp (Hz) for the song that leaves (o) and
//                        the one that comes (n); only the keys that the technique moves are present.
import { Prefs } from './store.js';
import { gridAt, gridShift, steadyAt, lockShift } from './gridmap.js';
import { camelotOf, clamp } from './util.js';
import { wantsJerk, jerkState } from './jerks.js';
import { savedMix, cuedMix, cuesOf, editCurves, evalPts, regrid, read } from './mixedit.js';
import { selfCheck } from './mixcheck.js';
import { shiftOf } from './mixloop.js';
import { myStyle, styleCurves } from './mixlearn.js';

export const KILL = -40;                            // dB: a "killed" band
const db = (x) => Math.pow(10, x / 20);
export const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);   // smootherstep: zero speed AND zero acceleration at both ends
export const ramp = (x, a, b) => ease(clamp((x - a) / (b - a), 0, 1));
export const lerp = (a, b, t) => a + (b - a) * t;
export const logLerp = (a, b, t) => a * Math.pow(b / a, t);
export const MAX_RATE_GAP = 0.1;                    // tempo-matching works up to +-10 % (time-stretching beyond that sounds bad)
/** The shared tempo glide: A is stretched from its own tempo to the tempo of the next song, starting `pre` bars BEFORE the mix and ending `ge` bars into it. */
export const glideG = (pl, x) => (pl.glide ? ease(clamp((x + pl.pre) / Math.max(0.25, pl.pre + pl.ge), 0, 1)) : 0);
/** the shared tempo (BPM, counted like song A) at x bars: the glide, or the tempo lane of a mix you drew yourself */
export const tempoAt = (pl, x) => (pl.edit?.lanes.tempo?.length ? evalPts(pl.edit.lanes.tempo, x) : logLerp(pl.T0, pl.T1, glideG(pl, x)));
/** the grid of a song near its end ('out') or its start ('in'); with warp points, near the time t when given */
/** How far the beat grid of a song can be trusted, 0..1. A song with warp points was followed by the beat tracker, so its grid is good even where ONE straight grid is not. */
export const gridTrust = (m) => (m.wp && m.wp.length >= 3 ? Math.max(m.ok ?? 0, 0.7) : m.ok ?? 0.7);
export const gridOf = (m, role, t) => (t != null && m.wp ? gridAt(m, t, 0)
  : { P: 60 / m.bpm, o: m.bar0 + (role === 'out' ? m.dOut || 0 : m.dIn || 0) + lockShift(m, t ?? (role === 'out' ? m.out : m.intro) ?? 0) });
/**
 * How far the real beats of a song sit from the plan's straight grid g around time t: the kicks drift a few ms through a song, and some songs
 * wander or were edited (warp points). Playback follows it, so the kicks meet where they really are and not only where the mix starts.
 */
export function liveDrift(m, g, role, t, dur) {
  if (m.tapped || !steadyAt(m, t)) return 0;                               // a grid you set by hand is taken as it is; where the beat tracker jumps, the plan's grid is held
  const d = gridShift(m, t, dur, role) - (g.o - m.bar0);
  return d - Math.round(d / g.P) * g.P;
}
/** what a layout remembers of a song's grid, to notice later that it was corrected */
export const gridSrc = (m) => [m.bpm, m.bar0, m.tapped ? 1 : 0];
/** a saved mix on the grids the songs have now: as it is, moved onto a corrected grid, or null when a tempo changed too much */
export function fitSaved(ed, a, b) {
  const l = ed?.layout;
  if (!l) return null;
  const moved = (m, g) => g && (Math.abs(m.bar0 - g[1]) > 0.0005 || Math.abs(m.bpm - g[0]) > 0.0005 || !!m.tapped !== !!g[2]);
  const off = (limit) => Math.abs(a.bpm / l.bpmA - 1) > limit || Math.abs(b.bpm / l.bpmB - 1) > limit;
  if (!moved(a, l.srcA) && !moved(b, l.srcB)) return off(0.005) ? null : ed;
  if (off(0.03)) return null;
  const out = regrid(ed, gridOf(a, 'out', l.startA), a.bpm, gridOf(b, 'in', 0), b.bpm);
  out.layout.srcA = gridSrc(a); out.layout.srcB = gridSrc(b);
  return out;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const keyName = (i) => NOTE_NAMES[i % 12] + (i >= 12 ? ' minor' : ' major');
let REL24 = null;                                                    // 24 x 24 table of Camelot scores between every pair of keys
const rel24 = () => REL24 || (REL24 = Array.from({ length: 24 }, (_, i) => Array.from({ length: 24 }, (_, j) => camelotRelation(camelotOf(keyName(i)), camelotOf(keyName(j)))?.score ?? 0)));

/**
 * How well two songs go together harmonically, 3.4 (perfect) .. -2.5 (clash), on the same scale as the Camelot wheel but SOFT.
 * A song is not "in G minor", it is 70 % G minor, 20 % Bb major ...: the 24 key scores of the analysis (a correlation with a key profile
 * for each key) become probabilities (softmax), and the answer is the expected Camelot score over both songs' possibilities. A song whose
 * key is unclear therefore lands near the middle instead of being trusted blindly. The second half is the cosine similarity of the two
 * chroma vectors (the notes that are actually played), which also catches songs whose keys differ on paper but share their notes.
 * Needs mix.kvec and mix.chroma (analysis 7); otherwise the plain Camelot score is used.
 */
export function harmonyRel(ma, mb) {
  const ca = ma && ma.keyConf >= 0.5 ? camelotOf(ma.key) : '', cb = mb && mb.keyConf >= 0.5 ? camelotOf(mb.key) : '';
  if (!ca || !cb) return null;
  const rel = { ...camelotRelation(ca, cb), from: ca, to: cb };
  if (ma.kvec?.length === 24 && mb.kvec?.length === 24) {
    const sm = (v) => { const m = Math.max(...v), e = v.map((x) => Math.exp(14 * (x - m))), s = e.reduce((p, q) => p + q, 0); return e.map((x) => x / s); };
    const pa = sm(ma.kvec), pb = sm(mb.kvec), R = rel24();
    let soft = 0;
    for (let i = 0; i < 24; i++) if (pa[i] > 0.002) for (let j = 0; j < 24; j++) soft += pa[i] * pb[j] * R[i][j];
    let score = soft;
    if (ma.chroma?.length === 12 && mb.chroma?.length === 12) {
      let d = 0, na = 0, nb = 0;
      for (let i = 0; i < 12; i++) { d += ma.chroma[i] * mb.chroma[i]; na += ma.chroma[i] ** 2; nb += mb.chroma[i] ** 2; }
      const cos = d / (Math.sqrt(na * nb) || 1);
      score = 0.7 * soft + 0.3 * clamp((cos - 0.6) / 0.35, -1, 1) * 3;
      rel.cos = Math.round(cos * 100) / 100;
    }
    rel.score = Math.round(score * 100) / 100; rel.soft = true;
  }
  return rel;
}

/**
 * The Camelot wheel is the circle of fifths: +1 = a fifth up (clockwise), the letter is minor (A) / major (B).
 * Relation of key b to key a: score > 0 mixes well; up = a step that raises the energy (clockwise) or lowers it (counter-clockwise).
 */
export function camelotRelation(a, b) {
  if (!a || !b) return null;
  const na = parseInt(a, 10), nb = parseInt(b, 10), la = a.slice(-1), lb = b.slice(-1);
  const steps = ((nb - na + 18) % 12) - 6;                     // -6..5, + = clockwise
  if (la === lb) {
    if (steps === 0) return { score: 3, up: 0, steps, label: 'same key' };
    if (steps === 1) return { score: 3.4, up: 1, steps, label: '+1 (a fifth up: energy up)' };
    if (steps === -1) return { score: 2.8, up: -1, steps, label: '−1 (a fifth down: relax)' };
    if (steps === 2) return { score: 1.7, up: 1, steps, label: '+2 (energy boost)' };
    if (steps === -2) return { score: 1.1, up: -1, steps, label: '−2' };
    if (steps === -5) return { score: 1.0, up: 1, steps, label: '+7 (a semitone higher)' };
    return { score: -2.5, up: 0, steps, label: 'clashing keys' };
  }
  if (steps === 0) return { score: 2.8, up: 0, steps, label: 'relative key' };
  if (Math.abs(steps) === 1) return { score: 1.2, up: steps, steps, label: 'diagonal' };
  return { score: -2.5, up: 0, steps, label: 'clashing keys' };
}

/** A number 0..1 that stays the same for a pair of songs (a plan is made again and again before a mix: its random choices must not flip each time). */
const pairRand = (A, B, salt) => { let h = 2166136261; for (const c of salt + '|' + A.id + '|' + B.id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10007) / 10007; };

/** How much of the second around the media time t (s) is sung or spoken in the song m, 0..1 (0 when the analysis has no voice data). */
const vAt = (m, t) => { const s = m.vx, i = Math.floor(t); return !s || i < 0 || i >= s.length ? 0 : (s.charCodeAt(i) - 48) / 9; };
const vMean = (m, t0, t1) => { let n = 0, v = 0; for (let t = t0; t < t1; t += 1) { v += vAt(m, t); n++; } return n ? v / n : 0; };

/**
 * How many seconds of a planned mix two voices are heard at the same time (the louder the less: every voice counts as much as the knobs let it through).
 * A voice over a voice (and above all a low voice over a high one) is what makes a blend sound muddy; the planner tries other lengths and places for it.
 */
export const voiceOverlap = (pl, a, b) => overlapStats(pl, a, b).voice;

/**
 * The staged bass hand-over ("the recipe") of a blend from the outro of A into the intro of B, in bars from the start of the mix. rec = { X, S2, Y, aF }:
 *   stage 1 (X bars)   B comes in a little, with no bass (30 % at most at the end), and gets louder slowly (in dB: a logarithmic rise)
 *   stage 2 (S2 bars)  A steps back a little and its bass goes down to 30 %; B gets a bit louder and its bass goes up to about 55 %
 *   stage 3 (Y bars)   A goes down slowly (in dB), B keeps rising
 *   the swap (x = sw)  B gets its full bass (100 %), A its bass and its level go to 0: the transition is done
 */
const pw = (x, pts) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], t = (x - x0) / Math.max(1e-6, x1 - x0); return lerp(y0, y1, 0.5 * t + 0.5 * ease(t)); }
  return pts[pts.length - 1][1];
};
/** The bar of the mix at which the old song has left: in the example mixes about a bar after the bass swap (a soft crossfade takes all of it). */
const goneAt = (pl) => (pl.type === 'loop' ? pl.sw + 0.6 : pl.type === 'smooth' ? pl.L : Math.min(pl.L, pl.sw + 1.25));
/** The fader of A in a plain blend, as drawn in an example mix: a little down first, 64 % a bar and a quarter before the swap, then quickly to 20 %. */
const fadeA = (x, sw) => pw(x, [[0, 1], [0.6 * sw, 0.89], [Math.max(0.7 * sw, sw - 1.25), 0.64], [sw, 0.2]]);
function recGains(pl, x) {                                           // amplitude of A and B (the fader of each song)
  const { X, S2 } = pl.rec, t1 = X, t2 = X + S2, t3 = pl.sw;
  const gA = pw(x, [[0, 0], [t1, -0.6], [t2, -2.5], [t3, -9]]), gB = pw(x, [[0, -15], [t1, -11], [t2, -6.5], [t3, -2.5], [t3 + 0.35, 0]]);
  return { a: db(gA) * (1 - ramp(x, t3, t3 + clamp(pl.L - pl.sw, 0.5, 1.25))), b: db(gB) };      // after the swap A is gone within a bar or so
}
function recCurves(pl, x, set) {
  const { X, S2, aF } = pl.rec, t1 = X, t2 = X + S2, t3 = pl.sw, L = pl.L, g = recGains(pl, x), cv = pl.carve || 0, cvH = pl.carveH || 0;
  set('o', 'cf', 1); set('n', 'cf', 1); set('o', 'vol', g.a); set('n', 'vol', g.b);
  // The percentages of the recipe are what you HEAR of each bass: the bass knob makes up for what the song's fader takes away (up to +2 dB),
  // otherwise fader and knob stack and the two songs together have far less bass than either had alone.
  const heard = (want, fader) => Math.min(2, want - 20 * Math.log10(Math.max(fader, 0.05)));
  set('n', 'lo', x < 0.5 * t1 ? KILL : x < t1 ? pw(x, [[0.5 * t1, KILL], [t1, heard(-10.5, db(-11))]])            // B: no bass, 30 %, 55 %, then everything
    : x < t3 + 0.35 ? heard(pw(x, [[t1, -10.5], [t2, -5.5], [t3, -3], [t3 + 0.12, 0]]), g.b) : 0);
  set('o', 'lo', x < t3 ? heard(pw(x, [[0, 0], [t1, 0], [t2, aF]]), g.a) : pw(x, [[t3, heard(aF, db(-9))], [t3 + 0.12, -18]]));   // A: full, steps back to aF, then (almost) none while it fades out
  set('n', 'hp', logLerp(pl.melodic ? 260 : 1000, 20, ramp(x, 0.15 * t1, t2)));                                       // B opens from the highs downwards
  set('n', 'mi', lerp((pl.melodic ? -3 : -9) - 4 * cv, 0, ramp(x, 0, t3)));
  set('o', 'mi', -4 * cv * ramp(x, 0.15 * t3, 0.8 * t3) - 2 * ramp(x, t3, L));
  set('o', 'lp', logLerp(20000, 4000, ramp(x, t3, L)));
  set('o', 'hi', -6 * ramp(x, t3, L) - 3 * cvH * ramp(x, 0.3 * t3, t3));
  if (cvH) set('n', 'hi', -3 * cvH * (1 - ramp(x, 0, 0.8 * t3)));
}

/**
 * The stages of the bass hand-over for a swap at bar sw: X bars of B without bass, S2 bars in which A steps back, then the hand-over itself.
 * B's bar 0 is at beat nB0 of its grid gB. null when the swap comes too early for it.
 */
export function recipeFor(b, sw, { gB, nB0, U, f2 }) {
  const S2 = sw >= 12 ? 4 : 2, Y = clamp(Math.round((sw * 0.3) / 2) * 2, 2, 12), X = sw - S2 - Y;
  if (X < 2) return null;
  // how much bass B really has to give while the hand-over runs: A only steps back by that much (nothing when B's intro has no bass)
  let sum = 0, n = 0;
  for (let i = X; i < sw; i++, n++) sum += b.bl ? bandAt(b, 'bl', gB.o + (nB0 + ((i + 0.5) * U) / f2) * gB.P) : 1;
  const give = clamp((sum / n - 0.25) / 0.5, 0, 1);
  return { X, S2, Y, aF: Math.round((b.ik === 'm' ? -4.5 : -10.5) * give * 10) / 10, give: Math.round(give * 100) / 100 };
}

/**
 * Where the last loud part of a song ends (s): the end of its last bar that still hits. In the example mixes made in the Mix lab the bass
 * changes hands there (2 bars off in the median), not at the marked outro, which was 15 bars early. null when the song has no band strings,
 * or when that is no later than the marked outro.
 */
export function loudEnd(m, dur) {
  if (!m?.bpm || !m.bl || !m.bm || !m.bh) return null;
  const bar = ((m.mt || 4) * 60) / m.bpm, n = Math.min(m.bl.length, m.bm.length, m.bh.length);
  let last = n - 1;
  while (last >= 0 && (m.bl.charCodeAt(last) + m.bm.charCodeAt(last) + m.bh.charCodeAt(last) - 144) / 3 < 4.5 && m.bl.charCodeAt(last) - 48 < 6) last--;
  const end = Math.min(dur, m.bar0 + (last + 1) * bar);
  return last >= 0 && end > 0.5 * dur && end > (m.out ?? 0) + 1.5 * bar ? end : null;
}

/** One digit of a per-bar band string (bl / bm / bh of the mix info) at the media time t, 0..~1.3 (1 = as loud as the loud parts of that song). */
const bandAt = (m, key, t) => { const s = m[key], i = Math.floor((t - m.bar0) / ((m.mt || 4) * (60 / m.bpm))); return !s || i < 0 || i >= s.length ? 0 : (s.charCodeAt(i) - 48) / 7; };

/**
 * How much two songs of a planned mix fight for the same room: seconds of voice over voice, and the average level of what the mids and the highs of
 * both songs have in common while they are both heard (0..1.3). The knobs of the mix use the last two to carve the mids and highs out of the song that
 * is already playing as the new one comes in (more when both are dense there, nothing when one of them is thin).
 */
export function overlapStats(pl, a, b) {
  const out = { voice: 0, mid: 0, high: 0 };
  if (!pl.gA || !pl.gB || pl.type === 'loop' || !a || !b) return out;
  const hasV = !!(a.vx && b.vx), hasB = !!(a.bm && b.bm && a.bh && b.bh);
  if (!hasV && !hasB) return out;
  const { gA, gB, nA0, nB0, f2, L, sw, U = 4 } = pl, barA = U * gA.P, t0A = gA.o + nA0 * gA.P, total = Math.min(L * barA, 150);
  let ov = 0, mid = 0, hi = 0, n = 0;
  for (let t = 0; t < total; t += 0.5) {
    const x = t / barA, pr = clamp(x / L, 0, 1);
    let wA, wB;
    if (pl.type === 'smooth') { const u = ease(pr); wA = Math.cos(u * Math.PI / 2); wB = Math.sin(u * Math.PI / 2); }
    else if (pl.type === 'cut') { wA = x < sw ? 1 : Math.cos(ramp(x, sw, sw + 0.7) * Math.PI / 2); wB = x < sw ? 0.3 : 1; }
    else if (pl.rec) { const g = recGains(pl, x); wA = g.a; wB = g.b; }
    else if (pl.tpl) { const c = styleCurves(pl.tpl, x, sw, L); wA = c.o.vol; wB = c.n.vol; }
    else { wA = x < sw ? fadeA(x, sw) : 0.2 * (1 - ramp(x, sw, goneAt(pl))); wB = x < sw ? Math.max(0.2, ramp(x, 0, sw)) : 1; }
    const tA = t0A + t, tB = gB.o + (nB0 + (x * U) / f2) * gB.P;
    if (hasV) ov += 0.5 * Math.min(wA * vAt(a, tA), wB * vAt(b, tB));
    if (hasB) { mid += Math.min(wA * bandAt(a, 'bm', tA), wB * bandAt(b, 'bm', tB)); hi += Math.min(wA * bandAt(a, 'bh', tA), wB * bandAt(b, 'bh', tB)); n++; }
  }
  out.voice = ov;
  if (n) { out.mid = mid / n; out.high = hi / n; }
  return out;
}

/**
 * @returns a plan. Times of song A are media times of the outgoing deck, beats are counted on each song's own grid (see the top).
   *   x = 0 at the start of the mix (a bar line of A); the bass / drop swap is at x = sw; the mix is over at x = L (bars).
   */
export function planMix(env, A, B) {
  let pl = planBase(env, A, B);
  if (env.quick || pl.edit) return pl;                                          // (a mix you drew stays as you drew it)
  if (env.detA && env.detB && pl.synced) {                                      // with both waveforms at hand the plan is looked over (mixcheck.js)
    const a = cuedMix(A), b = cuedMix(B), make = { env, b, durB: B.duration || 1e9, recipeFor };
    pl = selfCheck(pl, env, { a, b, curvesOf: mixCurves, make, key: A.id + '|' + B.id });
  }
  const bars = env.shift ?? read('habit')?.shift ?? 0;
  return bars ? nudged(pl, bars, env) : pl;
}

/** the plan moved by whole bars of A, as far towards the wish as the song allows */
function nudged(pl, bars, env) {
  if (pl.type === 'loop') return pl;                                            // a loop sits on a particular piece of A
  const m = cuedMix(pl.A), bar = pl.synced ? pl.barA : ((m?.mt || 4) * 60) / (m?.bpm || 120), len = pl.synced ? (pl.L - 0.5) * bar : pl.D;
  for (let k = Math.round(bars); k; k -= Math.sign(k)) {
    const startA = pl.startA + k * bar;
    if (startA < env.now + 3.5 || startA + len > env.dur - 0.3) continue;
    const out = { ...pl, startA };
    if (pl.synced) {
      out.nA0 = pl.nA0 + k * (pl.U || m.mt || 4);
      out.pre = Math.min(pl.pre || 0, Math.max(0, (startA - env.now - 1) / bar));
      if (out.pre < (pl.pre || 0)) out.ge = Math.max(pl.ge, 4 - out.pre);
      delete out.vo;                                                            // (what was said about voices was about the planned spot)
    }
    out.why = { ...pl.why, habit: k };
    return out;
  }
  return pl;
}

function planBase(env, A, B) {
  const quick = !!env.quick;
    const a = cuedMix(A), b = cuedMix(B), { now, dur, rA } = env;                    // (your cue points from the Mix lab on top)
    const full = env.mode === 'full';
    const why = {};                                                // notes on the decisions, for the Mix lab (js/mixstory.js)
    const base = { A, B, at: performance.now(), quick, synced: false, type: 'fade', harm: null, L: 0, sw: 0, why };
    const trimB = () => { const la = (a?.loud ?? null) + 20 * Math.log10(env.trimA || 1), lb = b?.loud ?? null; return a?.loud != null && lb != null ? clamp(db(la - lb), 0.5, 2) : 1; };

    const plain = (note, allowBrake = false) => {                  // no beat grid to rely on: an equal-power fade with a gentle filter
      const D = quick ? 3.5 : clamp(full ? 20 : 15, 3, Math.max(3, dur - now - 1.5));
      const startA = quick ? now + 0.2 : Math.max(now + 1.5, dur - D - 0.8);
      const pl = { ...base, type: 'fade', note, D, startA, cueB: 0, rB: 1, lead: 0.2, trimB: trimB() };
      // songs that cannot be beat-matched now and then end like a record being stopped: a tape stop at the END of the song, then the next one hits
      const style = Prefs.get('autoStyle') || 'varied';
      if (!quick && allowBrake && env.brake !== false && style !== 'smooth' && Math.random() < (style === 'jerk' ? 0.4 : 0.15)) {
        const sA = Math.max(now + 2, dur - 9);
        if (dur - sA > 3.2) return { ...pl, type: 'brake', brakeT: 1.5, startA: sA, D: 2.2, note: 'tape stop', lead: 0.3 };
      }
      return pl;
    };
    if (!a || !b || !a.bpm || !b.bpm) return plain('no beat data');
    // a mix you made yourself for this pair (Mix lab) goes before everything the planner would work out
    if (!quick && !env.noSaved) { const mine = fromSaved(savedMix(A, B)); if (mine) return mine; }
    const pg = env.pg || null;       // the tempo glide before the mix has started: keep its start tempo
    const tempoA = pg ? pg.T0 : a.bpm * rA, k = Math.round(Math.log2(tempoA / b.bpm)), f2 = Math.pow(2, k), be = b.bpm * f2, ratio = tempoA / be;
    const gA = gridOf(a, 'out', env.now), gB = gridOf(b, 'in', 0);
    why.ratio = ratio - 1;
    if (Math.abs(ratio - 1) > MAX_RATE_GAP) {
      // Tempos too far apart to match: two beats overlapping for 15 s sound like a mistake. A DJ throws A out in an echo on a phrase line and lets B hit on its first bar.
      const sp = full && !quick && env.slam && pairRand(A, B, 'slam') < 0.7 ? slamPlan() : null;
      return sp || plain('tempos too far apart', true);
    }
    // beats per bar of each song (4/4 unless the analysis found 3/4). Different meters cannot be phrase-aligned: they get a soft beat-synced crossfade.
    const U = a.mt || 4, UB = b.mt || 4, mism = U !== UB, barA = U * gA.P;
    const harm = harmonyRel(a, b);
    const clash = !!harm && harm.score < 0;
    const pos = (g, t) => (t - g.o) / g.P;                         // beats since the grid anchor
    // A is left where its last loud part ends, which is often well after the marked outro (an outro you cued yourself always counts)
    const late = full && cuesOf(A)?.out == null ? loudEnd(a, dur) : null;
    let nLate = late == null ? 0 : Math.round(pos(gA, late) / U) * U;
    if (late != null) while (gA.o + (nLate + U) * gA.P > dur - 0.3) nLate -= U;          // a bar of A has to be left after the swap
    const aOut = late == null ? a.out : gA.o + nLate * gA.P;
    // the tempo has arrived before the new song is heard (it then plays at its own speed all through the mix), when there is time for it
    const geFor = (pre, sw) => (pre >= 4 ? -Math.min(2, pre - 4) : Math.min(0.5 * sw, 4 - pre));
    const common = { synced: true, k, f2, harm, glide: Math.abs(ratio - 1) > 0.004, T0: tempoA, T1: be, gA, gB, trimB: trimB(), note: harm ? harm.label : '', rB: tempoA / be, barA };
    const firstB = Math.ceil(pos(gB, 0) / (4 * UB) - 1e-6) * 4 * UB;   // B's first PHRASE line (4 bars) at or after its start (in B's own beats)
    const trust = Math.min(gridTrust(a), gridTrust(b));
    why.trust = trust;
    if (trust < 0.35) return plain('no reliable beat grid: long fade');

    if (quick) {                                                   // "Next": a short beat-synced blend that starts on the next beat
      const n0 = Math.ceil(pos(gA, now + 0.4)), startA = gA.o + n0 * gA.P, phase = ((n0 % U) + U) % U;
      const nB0 = firstB + phase / f2;                                                  // B's first bar line, plus the same place in the bar
      const cueB = gB.o + nB0 * gB.P;
      return { ...base, ...common, type: 'quick', pre: 0, ge: 1.5, L: 2, sw: 1, startA, nA0: n0, nB0, cueB, lead: clamp(cueB, 0, 0.8), D: (2 * barA) / rA };
    }

    // ---- the structure of both songs decides the technique
    const aTail = a.tk || 'o', bIk = b.ik || 'd', melt = aTail === 'm' && bIk === 'm';
    const preFor = (startA, n) => (pg ? pg.pre : Math.max(0, Math.min(n, (startA - now) / barA - 0.5)));
    // WHEN does the tempo change? A change of speed is hardly noticed under singing or a melody, and clearly heard on bare drums. So A is searched,
    // from up to 24 bars before the mix to its start, for a stretch that sings or plays melody. It is over when B comes in, so the beats are steady.
    const tempoWindow = (startA, sw) => {
      if (pg) return { pre: pg.pre, ge: pg.ge };
      const pre = preFor(startA, 8), plain = { pre, ge: geFor(pre, sw) };
      if (!a.secs || Math.abs(ratio - 1) <= 0.004) return plain;
      const kindAt = (t) => { let kd = 'i'; for (const [ts, v] of a.secs) if (ts <= t) kd = v; return kd; };
      const tune = (i) => {                                       // how much bar i (counted from the start of the mix) sings or plays a tune, 0..1
        const t = startA + i * barA, kd = kindAt(t + 0.5 * barA);
        return Math.max(kd === 'm' || kd === 'b' || ((kd === 'o' || kd === 'i') && (a.tk === 'm' || kd === 'i')) ? 1 : 0, a.vx ? Math.min(1, 2.5 * vMean(a, t, t + barA)) : 0);
      };
      const mean = (from, to) => { let s = 0, n = 0; for (let i = Math.floor(from); i < Math.ceil(to); i++, n++) s += tune(i); return n ? s / n : 0; };
      const n = Math.round(clamp(150 * Math.abs(ratio - 1), 4, 8)), room = Math.max(0, Math.floor((startA - now) / barA - 0.5));
      let best = null;
      for (let ge = 0; ge - n >= -Math.min(24, room); ge--) {
        const s = mean(ge - n, ge), score = s + 0.012 * ge;                  // (as near the mix as it can be)
        if (!best || score > best.score) best = { score, s, pre: n - ge, ge };
      }
      if (!best || best.s < 0.5 || best.s < mean(-plain.pre, Math.max(plain.ge, 1 - plain.pre)) + 0.2) return plain;
      return { pre: best.pre, ge: best.ge, tune: Math.round(best.s * 100) / 100 };
    };
    const withTempo = (pl) => { const w = tempoWindow(pl.startA, pl.sw); if (w.tune) pl.why = { ...pl.why, tempo: { from: -w.pre, to: w.ge } }; return Object.assign(pl, { pre: w.pre, ge: w.ge }); };
    // two songs in clashing keys must not play their melodies / bass lines on top of each other: a clean cut on the phrase line, B's build-up filtered
    const hardClash = !!harm && harm.score <= -1.5 && Math.min(a.keyConf ?? 0, b.keyConf ?? 0) >= 0.6 && !mism && env.mode === 'full';
    const tryCut = () => {                                         // the last drop ends in a melodic part (or the song just ends): there are no bars to blend into -> CUT
      const dropB = (b.drops || []).find((d) => d > 12 * ((UB * 60) / be) && pos(gB, d) - firstB <= 32 * UB), dropOk = dropB != null && env.energyOf(B) >= env.energyOf(A) - 0.2;
      const swc = dropOk ? 2 : 1, nSw = dropOk ? Math.round(pos(gB, dropB) / UB) * UB : firstB + U / f2;       // B's drop (or its first bar) lands on the cut
      let sN = Math.round(pos(gA, aOut) / U) * U - swc * U;
      while (gA.o + sN * gA.P < now + 3.5) sN += U;
      if (sN + swc * U + U <= (dur - (late == null ? 1.0 : 0.3) - gA.o) / gA.P) {
        const nB0c = Math.max(nSw - (swc * U) / f2, firstB), cueBc = gB.o + nB0c * gB.P, sA = gA.o + sN * gA.P;
        return withTempo({ ...base, ...common, type: 'cut', atEnd: late != null, note: hardClash && aTail === 'o' ? 'clean cut (' + common.note + ')' : common.note, L: swc + 1, sw: swc, startA: sA, nA0: sN, nB0: nB0c, cueB: cueBc, lead: clamp(cueBc / (tempoA / be), 0, 1.5), D: (swc + 1) * barA, echo: (Prefs.get('autoStyle') || 'varied') === 'smooth' ? 0 : 'cut' });
      }
      return null;
    };
    Object.assign(why, { melt, mism });
    if ((aTail !== 'o' || hardClash) && !melt) { const c = tryCut(); if (c) { why.cut = hardClash ? 'clash' : 'tail'; return c; } }

    // ---- where does the mix start? The swap lands where A's outro starts; B's intro (or its drop) ends at the same moment.
    // How long is the mix? In SECONDS first (a bar lasts 1.4 s at 170 BPM and 2.7 s at 90 BPM, so "8 bars" is a very different thing), then in bars.
    // A DJ blends over 16-32 bars: B comes in quietly and filtered under the end of A, the bass changes hands in the middle of it, and A's
    // last bars wash out under B. The first part of the blend is almost inaudible for B (the curve starts with zero speed), so A's main
    // part is not touched by a blend that starts a few bars before its outro.
    const wallBar = barA / rA;
    const LF = { short: 0.7, normal: 1, long: 1.6 }[env.length] || 1;                    // the length setting scales the target and the caps below
    const r4 = (v) => Math.max(4, Math.round(v / 4) * 4);
    const target = 40 * LF * (full ? 1 : 0.8);
    let TB = clamp(Math.round(target / wallBar / 4) * 4, 8, 64);
    if (clash) TB = Math.min(TB, 12); else if (harm && harm.score < 2.5) TB = Math.min(TB, 24);
    TB = Math.max(8, Math.min(TB, Math.floor(110 / wallBar / 4) * 4));                   // never longer than about 110 s
    let type = full ? 'blend' : 'smooth', sw = Math.max(4, Math.round((TB * (full ? 0.55 : 0.5)) / 4) * 4), Rmax = Math.max(4, TB - sw);
    // in the examples the new song rises for 8 bars at most before it takes over
    const swCap = LF > 1.3 ? 16 : LF < 1 ? 4 : 8;
    if (type === 'blend') sw = Math.min(sw, swCap);
    let nSwapB = Math.round(pos(gB, b.intro ?? gB.o) / UB) * UB, lateBass = 0;
    // and it comes from its beginning: a mix-in point deep in the song is brought back to its 16th bar
    if (full && !b.cued && nSwapB - firstB > 24 * UB) nSwapB = firstB + 16 * UB;
    // an outro meeting a real intro (8 bars or more) is what the staged hand-over below is for: it goes before the drop swap
    const introFirst = (a.tk || 'o') === 'o' && Math.floor(((nSwapB - firstB) * f2) / (4 * U)) * 4 >= 8;
    if (full && !clash && !mism && !introFirst) {
      const dropAt = (b.drops || []).find((d) => d > 12 * ((UB * 60) / be) && pos(gB, d) - firstB <= 32 * UB);
      if (dropAt != null && env.energyOf(B) >= env.energyOf(A) - 0.15) {              // switch drops: the drop of B lands on the swap
        const nDrop = Math.round(pos(gB, dropAt) / UB) * UB;
        for (const s of [16, 8, 4]) if (s <= swCap && nDrop - (s * U) / f2 >= firstB) { type = 'drop'; sw = s; nSwapB = nDrop; Rmax = clamp(TB - s, 8, r4(12 * LF)); break; }
      }
    }
    if (melt || mism) { type = 'smooth'; sw = Math.min(sw, mism ? 12 : 8); Rmax = Math.min(Rmax, 8); }   // melody into melody / different meters: a soft crossfade
    else if (type === 'blend') {
      if (bIk === 'd') { sw = Math.min(sw, r4(16 * LF)); if (sw >= 12) sw = Math.floor(sw / 8) * 8; }   // B's bars count from its first bar: swap on its phrase line (8 bars)                                           // drums from the first bar: they are filtered in, the bass swap decides
      else { const mx = Math.floor(((nSwapB - firstB) * f2) / (4 * U)) * 4; if (mx >= 4) sw = Math.min(sw, mx); }   // B starts with a melody: it plays over A's outro, up to where its intro ends
      Rmax = Math.min(Math.max(4, TB - sw), r4(12 * LF));
    }
    // THE RECIPE, outro of A into intro of B. B's MIX-IN POINT is the end of its intro (or a later full part when that one is free of voice); the mix
    // starts Z bars before it on B, and Z bars before the start of A's outro on A, so that the final switch of the recipe is exactly the outro of A
    // meeting the mix-in point of B. Z is what B has as intro (bars before its mix-in point): a long intro makes a slow mix, a short one a quick mix.
    const recWanted = full && type === 'blend' && !clash && !mism && (a.tk || 'o') === 'o';
    const style = full && !clash && !mism && !env.noStyle ? myStyle() : null;   // your example from the Mix lab: its shape and its lengths
    if (recWanted) {
      if (b.vx && b.secs && !b.cued) {                                             // (a mix-in point you set is taken as it is)
        const win = (n) => vMean(b, gB.o + (n - 2 * UB) * gB.P, gB.o + (n + 4 * UB) * gB.P);
        let bestN = nSwapB, bestS = win(nSwapB);
        for (const [ts, kd] of b.secs.slice(0, 8)) {
          if (kd !== 'd' || ts <= (b.intro ?? 0) + 0.5 || ts > (b.intro ?? 0) + 45 || pos(gB, ts) - firstB > 24 * UB) continue;
          const n = Math.round(pos(gB, ts) / UB) * UB, sc = win(n) + 0.05 * ((n - nSwapB) / UB);
          if (sc < bestS - 0.25) { bestN = n; bestS = sc; }
        }
        why.voiceLater = bestN !== nSwapB;
        nSwapB = bestN;
      }
      const introBars = Math.floor(((nSwapB - firstB) * f2) / (4 * U)) * 4;
      const zMax = Math.max(8, Math.floor(Math.min(110, 60 * LF) / wallBar / 4) * 4);
      if (introBars >= 8) sw = Math.min(introBars, style ? Math.floor(110 / wallBar / 4) * 4 : Math.min(zMax, swCap), style ? r4(style.pre) : Infinity);
      why.introBars = introBars;
      Rmax = style ? clamp(r4(style.post), 4, 32) : clamp(TB - sw, 4, r4(8 * LF));
    }
    // The swap belongs where B's bass really comes in. The detected mix-in point is rounded to the phrase grid and can sit a bar or two early.
    if (b.bl && !b.cued && type !== 'cut') {
      const bassAt = (n) => bandAt(b, 'bl', gB.o + (n + UB / 2) * gB.P);
      if (bassAt(nSwapB) < 0.45) for (const k of [1, 2]) if (bassAt(nSwapB + k * UB) >= 0.7 && bassAt(nSwapB + (k + 1) * UB) >= 0.7) { nSwapB += k * UB; lateBass = k; break; }
    }
    const nOut = Math.round(pos(gA, aOut) / U) * U;                                     // where A is left (its outro start, or its end), on A's own grid (beats)
    const tmin = now + 3.5, endT = dur - 1.0;                                           // time to line the next song up; A must still play when the mix ends
    const nEnd = Math.floor((endT - gA.o) / gA.P / U) * U;                              // the last bar line before the song ends
    // When A's outro has no bass (a drum / pad outro), the bass swap belongs exactly where the outro starts: A's bass leaves there anyway, and B's
    // bass must be there at that moment, otherwise nobody plays the bass for a few bars. So the blend starts sw bars before the outro (B comes in
    // quietly and filtered under the end of A's main part, which is untouched) and A's outro plays out under B.
    const swapAtOut = type === 'blend' && ((a.ob ?? 1) < 0.5 || recWanted) && (a.tk || 'o') === 'o';
    Object.assign(why, { recWanted, swapAtOut, lateBass, late });
    // One layout of the mix: where it starts (a phrase line of A), where the bass swaps, how long A's outro plays out under B. shift moves the start by whole phrases.
    const solve = (swI, RmaxI, shift = 0) => {
      let sw = swI, startN, R;
      const Rmax = RmaxI;
      let atEnd = false;
      if (type !== 'smooth') {
        // the swap sits where A is left (the end of its last loud part, or its outro); A is gone about a bar later
        const at = (n) => gA.o + n * gA.P;
        let s = swI, nSw = nOut + shift * U;
        while (at(nSw + U) > dur - 0.3) nSw -= U;
        while (s > 4 && at(nSw - s * U) < tmin) s -= 4;
        while (at(nSw - s * U) < tmin) nSw += U;                                          // too late for the ideal start: a later swap
        if (at(nSw + U) > dur - 0.3) return null;
        sw = s; startN = nSw - s * U; R = clamp(Math.floor((dur - 0.3 - at(nSw)) / barA), 1, 2); atEnd = true;
      }
      while (!atEnd) {
        // WHERE the mix starts depends on what kind of mix it is:
        //   drop   B's drop must land exactly on the end of A's last main part: the build-up of B overlaps that part, so the mix starts sw bars before it
        //   blend / smooth   the mix ends with the song (A plays its outro to the end), but it may start only a few bars before the outro, and always
        //                    on a phrase line of A (a multiple of 4 bars from where the outro starts)
        {
          const lead = Math.min(r4(12 * LF), Math.round(sw / 2 / 4) * 4);
          startN = Math.max(nOut - lead * U, nEnd - (sw + Rmax) * U);
          startN = nOut + Math.round((startN - nOut) / (4 * U)) * 4 * U + shift * U;
        }
        while (gA.o + startN * gA.P < tmin) startN += 4 * U;                              // too late for the ideal start: swap a bit later in the outro
        R = Math.min(Rmax, Math.floor((endT - (gA.o + (startN + sw * U) * gA.P)) / barA / 4) * 4);
        if (R >= 4 || sw <= 4) break;
        sw -= 4;
      }
      if (R < 4 && type !== 'drop' && !atEnd) {                                                     // a very short outro: the mix may begin a little earlier, so that it still ends with the song
        const sN = nEnd - (sw + 4) * U;
        if (gA.o + sN * gA.P >= tmin) { startN = sN; R = 4; }
      }
      if (R < 4 && !atEnd) return null;
      if (type === 'smooth') R = Math.min(R, melt ? 4 : 12);
      const L = sw + R, startA = gA.o + startN * gA.P;
      const nB0 = Math.max(nSwapB - (sw * U) / f2, firstB);                               // B is cued so that its intro / pre-drop ends at the swap
      const cueB = gB.o + nB0 * gB.P;
      // the recipe: outro of A into intro of B as a staged bass hand-over (see recCurves)
      const tpl = style && (type === 'blend' || type === 'drop') ? style : null;
      const rec = !tpl && type === 'blend' && full && !clash && !mism && sw >= 8 ? recipeFor(b, sw, { gB, nB0, U, f2 }) : null;
      const secTrim = Number.isFinite(a.lvo) && Number.isFinite(b.lvi) ? Math.round(clamp(0.5 * (a.lvo - b.lvi), -3, 4) * 10) / 10 : 0;
      const made = { ...base, ...common, type, atEnd: atEnd && late != null, L, sw, startA, nA0: startN, nB0, cueB, lead: clamp(cueB / (tempoA / be), 0, 1.5), D: L * barA, U, melodic: bIk === 'm' && type === 'blend',
        rec, secTrim, jerk: !rec && U === 4 && !mism && wantsJerk(Prefs.get('autoStyle') || 'varied', type, sw, clash || bIk === 'm', env.energyOf(B) - env.energyOf(A)), pat: Math.floor(Math.random() * 3), echo: type === 'blend' && (Prefs.get('autoStyle') || 'varied') !== 'smooth' && Math.random() < 0.4 ? 'end' : 0 };
      // your style decides every knob, the echo too; the planner still decides where the mix starts and where the swap falls
      return withTempo(tpl ? { ...made, tpl, secTrim: 0, jerk: false, melodic: false, echo: tpl.lanes.echoA.some((p) => p.v > 0.5) ? 'edit' : 0 } : made);
    };
    let pl = solve(sw, Rmax);
    if (!pl) return plain('song too short to mix');

    // ---- voices. A voice over a voice is muddy, a low (male) voice over a high (female) one is worse. The planner looks for a layout of the mix in which the
    // voices do not meet: a shorter tail of A, another phrase for the start, a shorter mix, a clean cut, and, where the player can do it, a loop of A.
    if (full && !mism && a.vx && b.vx) {
      const sexes = a.vc && b.vc && a.vc !== '?' && b.vc !== '?' && a.vc !== b.vc;
      const thr = sexes ? 1.2 : 2.5;
      const gapOf = (c) => (c.type === 'blend' || c.type === 'drop') && c.gA ? 3 * vMean(a, c.gA.o + (c.nA0 + c.sw * (c.U || 4) - (c.U || 4)) * c.gA.P, c.gA.o + (c.nA0 + c.sw * (c.U || 4) + 0.5 * (c.U || 4)) * c.gA.P) : 0;   // do not cut A in the middle of a phrase that is sung
      const score = (c) => voiceOverlap(c, a, b) + gapOf(c);
      let best = pl, bestOv = score(pl);
      if (bestOv > thr) {
        const sh = Math.max(4, Math.floor(sw / 2 / 4) * 4), tries = [];
        for (const sw2 of new Set([sw, sh])) for (const shift of [0, -4, 4, -8]) tries.push([sw2, Math.min(Rmax, 8), shift]);
        for (const [sw2, R2, shift] of tries) {
          const c = solve(sw2, R2, shift);
          if (!c) continue;
          const o = score(c);
          if (o < bestOv - 0.2) { best = c; bestOv = o; if (o <= thr) break; }
        }
        if (bestOv > thr && (aTail === 'o' || melt)) {                                    // a clean cut on the phrase line keeps the voices apart
          const c = tryCut();
          if (c) { const o = score(c); if (o < bestOv - 0.5) { best = c; bestOv = o; why.cut = 'voices'; } }
        }
      }
      why.voiceMoved = best !== pl && best.type !== 'cut';
      pl = best;
      pl.vo = Math.round(bestOv * 10) / 10; if (sexes) pl.sexes = true;
      const style = Prefs.get('autoStyle') || 'varied';
      const wantLoop = bestOv > thr || (style !== 'smooth' && pairRand(A, B, 'loop') < (style === 'jerk' ? 0.3 : 0.15));
      if (env.loops && wantLoop && !clash) { const lp = loopPlan(); if (lp) { lp.vo = 0; pl = lp; } }
    } else if (env.loops && full && !mism && !clash && a.vx && pairRand(A, B, 'loop') < 0.15 && (Prefs.get('autoStyle') || 'varied') !== 'smooth') {
      const lp = loopPlan(); if (lp) pl = lp;
    }
    if (a.bm && b.bm && a.bh && b.bh && pl.type !== 'loop') {
      const st = overlapStats(pl, a, b);
      pl.carve = Math.round(clamp((st.mid - 0.18) / 0.3, 0, 1) * 100) / 100;           // both dense in the mids: more of the old song's mids make room
      pl.carveH = Math.round(clamp((st.high - 0.18) / 0.3, 0, 1) * 100) / 100;
    }
    return pl;

    /** the plan of a saved mix, or null when it no longer fits (a song was re-analysed, A is already past its start, the tempos are too far apart) */
    function fromSaved(ed) {
      ed = fitSaved(ed, a, b);
      const l = ed?.layout;
      if (!l) return null;
      if ((l.loopA || l.loopB) && !env.savedLoops) return null;                          // (only the Auto-DJs that can loop take such a mix)
      const T0 = a.bpm * rA, barA = l.U * l.gA.P, endA = dur + shiftOf(l.loopA);
      // (A may run out while its fader is still on the way down, as long as it lasts to the swap: after that only B is needed)
      if (Math.abs(T0 / l.T1 - 1) > MAX_RATE_GAP || l.startA < now + 1.5 || l.startA + Math.min(l.L - 0.5, l.sw + 0.25) * barA > endA) return null;
      const tempo = ed.lanes.tempo || [], pre = tempo.length ? Math.max(0, -tempo[0].x) : 0;
      return { ...base, synced: true, type: l.type || 'blend', edit: ed, L: l.L, sw: l.sw, startA: l.startA, nA0: l.nA0, nB0: l.nB0, cueB: l.cueB, U: l.U, f2: l.f2, k: l.k, gA: l.gA, gB: l.gB,
        T0, T1: l.T1, rB: T0 / l.T1, glide: true, pre, ge: 0, barA, D: l.L * barA, myA: l.loopA || null, myB: l.loopB || null, lead: clamp(l.cueB / (T0 / l.T1), 0, 1.5), trimB: l.trimB, echo: 'edit', harm: harmonyRel(a, b), note: 'your mix' };
    }

    /**
     * Slam: A plays on to the phrase line where its outro would start, its last bar goes out in an echo with the filter closing, and on the line
     * B hits at its own tempo with its bass (from its intro, or its first bar). No tempo matching, no overlap of two different beats.
     * It is the 'brake' type of the player without the tape stop. null if a grid cannot be trusted or A does not last long enough.
     */
    function slamPlan() {
      if (Math.min(gridTrust(a), gridTrust(b)) < 0.6 || !a.out) return null;
      const hm = harmonyRel(a, b);
      const Ua = a.mt || 4, Ub = b.mt || 4, P = gA.P, barW = (Ua * P) / rA, lastBar = clamp(barW, 1.2, 3.2);
      const quiet = full && cuesOf(A)?.out == null ? loudEnd(a, dur) : null;           // (cut where the last loud part ends)
      let nCut = Math.round(((quiet ?? a.out) - gA.o) / P / Ua) * Ua;
      const cutAt = (n) => gA.o + n * P;
      while (cutAt(nCut) - lastBar * rA < now + 3.5) nCut += 4 * Ua;
      if (quiet != null && cutAt(nCut) > dur - 1.2) nCut -= Ua;
      if (cutAt(nCut) > dur - 1.2) return null;
      const nIn = Math.round(((b.intro ?? gB.o) - gB.o) / gB.P / Ub) * Ub, cueB = Math.max(0, gB.o + Math.max(0, nIn) * gB.P);
      return { ...base, type: 'brake', slam: true, synced: false, brakeT: lastBar, startA: cutAt(nCut) - lastBar * rA, D: lastBar + 0.6, cueB, rB: 1, lead: 0.3, trimB: trimB(), harm: hm, note: 'slam out' + (hm ? ' · ' + hm.label : '') };
    }

    /**
     * A loop transition: A is looped on a steady, voice-free piece (2-4 bars of its main part, kick and bass playing), B is mixed in over the loop with the
     * usual filtered build-up, and on the bass swap the loop is dropped for good: B alone, A leaves in an echo. The loop does not need A's outro at all, so it
     * also solves the case where both songs sing at the end of A and the start of B. null if A has no suitable piece or B has no room for the build-up.
     */
    function loopPlan() {
      if (Math.abs(ratio - 1) > 0.05 || (a.dur || dur) > 600 || !a.secs) return null;
      const lb = wallBar * 4 <= 5.7 ? 4 : 2;                                              // loop of 4 bars (2 on slow songs): 4-11 s
      let swL = clamp(Math.round(20 / wallBar / 4) * 4, 8, 16);
      const nSw = Math.round(pos(gB, (b.drops || []).find((d) => d > 12 * ((UB * 60) / be)) ?? b.intro ?? gB.o) / UB) * UB;
      swL = Math.min(swL, Math.floor(((nSw - firstB) * f2) / (4 * U)) * 4);
      if (swL < 8) return null;
      let sN = nOut - swL * U - (late == null ? 0 : 2 * U);                              // the bass swap lands where A is left (or just before A ends)
      while (gA.o + sN * gA.P < tmin) sN += 4 * U;
      if (gA.o + (sN + swL * U + 2 * U) * gA.P > endT) return null;
      const kindAt = (t) => { let k = 'i'; for (const [ts, kd] of a.secs) if (ts <= t + 0.01) k = kd; return k; };
      let ls = null;                                                                     // the loop: the nearest steady, voice-free piece before the start
      for (let m = lb; m <= lb + 24; m += 4) {
        const n0 = sN - m * U, t0 = gA.o + n0 * gA.P, t1 = t0 + lb * U * gA.P;
        if (t0 < (a.intro ?? 0) || t1 > (aOut ?? dur)) break;
        if (kindAt(t0) !== 'd' || kindAt(t1 - 0.05) !== 'd') continue;
        if (vMean(a, t0, t1) > 0.12) continue;
        ls = { n: n0, bars: lb, t0, len: t1 - t0 }; break;
      }
      if (!ls) return null;
      const nB0 = nSw - (swL * U) / f2, cueB = gB.o + nB0 * gB.P, startA = gA.o + sN * gA.P, L = swL + 2;
      return withTempo({ ...base, ...common, type: 'loop', loop: ls, L, sw: swL, startA, nA0: sN, nB0, cueB, lead: clamp(cueB / (tempoA / be), 0, 1.5), D: L * barA, U, melodic: false, jerk: false, pat: 0, echo: (Prefs.get('autoStyle') || 'varied') === 'smooth' ? 0 : 'cut', note: 'loop' + (common.note ? ' · ' + common.note : '') });
    }
}

  /** The knob movements of a transition. x = bars since the start, pr = 0..1 over the whole mix. */
export function mixCurves(pl, x, pr) {
  if (pl.edit) return editCurves(pl.edit, x);                                           // drawn by hand in the Mix lab
  if (pl.tpl) return styleCurves(pl.tpl, x, pl.sw, pl.L, pl.trimB);                     // shaped like your example
  const o = 'o', n = 'n', out = { o: {}, n: {}, echo: false };
  const set = (d, k, v) => { out[d][k] = v; };
    if (!pl.synced || pl.type === 'smooth') {                                           // equal-power crossfade, mild filter movement
      const u = ease(pr);
      set(o, 'cf', Math.cos(u * Math.PI / 2)); set(n, 'cf', Math.sin(u * Math.PI / 2));
      if (!pl.synced) {
        set(o, 'lp', logLerp(20000, 3500, ramp(pr, 0.35, 1))); set(o, 'hp', logLerp(20, 260, ramp(pr, 0.5, 1)));
        set(n, 'hp', logLerp(700, 20, ramp(pr, 0, 0.55))); set(n, 'lp', logLerp(5000, 20000, ramp(pr, 0, 0.7)));
        set(o, 'lo', lerp(0, -16, ramp(pr, 0.3, 0.7))); set(n, 'lo', lerp(-16, 0, ramp(pr, 0.35, 0.8)));            // the bass changes hands, never two at once
      }
      else {
        set(n, 'lo', lerp(-14, 0, ramp(x, pl.L * 0.35, pl.L * 0.6))); set(o, 'lo', lerp(0, -14, ramp(x, pl.L * 0.4, pl.L * 0.65)));    // bass handed over in the middle
      if (pl.carve) set(o, 'mi', -3 * pl.carve * ramp(pr, 0.15, 0.55) * (1 - ramp(pr, 0.75, 1)));
        set(n, 'hp', logLerp(250, 20, ramp(pr, 0, 0.4)));
      }
    } else if (pl.type === 'cut') {                                                     // drop -> melodic part: B builds up filtered, then a clean cut on the bar line
      const sw = pl.sw, h = 0.12, cut = ramp(x, sw - h / 2, sw + h / 2);
      set(n, 'cf', lerp(0.8 * ramp(x, 0, sw), 1, cut)); set(o, 'cf', Math.cos(ramp(x, sw, sw + 0.7) * Math.PI / 2));
      set(n, 'hp', logLerp(1500, 20, cut)); set(n, 'lo', lerp(KILL, 0, cut)); set(o, 'lo', lerp(0, KILL, cut));
      set(o, 'lp', logLerp(20000, 1500, ramp(x, sw, sw + 0.6)));
    } else if (pl.type === 'quick') {
      const u = ramp(x, 0, 1.7);
      set(o, 'cf', Math.cos(u * Math.PI / 2)); set(n, 'cf', Math.sin(u * Math.PI / 2));
      const s = ramp(x, 0.3, 0.9);
      set(n, 'lo', lerp(-24, 0, s)); set(o, 'lo', lerp(0, -24, s));
      set(n, 'hp', logLerp(400, 20, ramp(x, 0, 0.9)));
    } else if (pl.rec) {
      recCurves(pl, x, set);
    } else {
      const L = pl.L, sw = pl.sw, e = 0.14;
      // crossfader: B comes up until the swap (full at the half way point of the fader), then A is faded out
      let u = x < sw ? 0.5 * ramp(x, 0, sw) : 0.5 + 0.5 * ramp(x, sw, goneAt(pl));   // (a loop is dropped right at the swap)
      const jk = pl.jerk ? jerkState(x * 4, sw * 4, L * 4, pl.pat) : null;                // bass swap with jerks (js/jerks.js)
      if (jk) u = clamp(u + (jk.stab ? 0.12 : 0) - (jk.back ? 0.1 : 0), 0, 1);
      // B is heard from the first bar (a fifth of its level, without bass); A steps down early: a little, then faster, nearly gone at the swap
      set(o, 'cf', jk ? Math.min(1, 2 * (1 - u)) : 1 - ramp(x, sw, goneAt(pl)));
      set(n, 'cf', Math.max(Math.min(1, 2 * u), 0.2 * ramp(x, 0, 0.25)));
      set(o, 'vol', jk ? 1 - 0.18 * ramp(x, 0, sw) : fadeA(x, sw));    // (with jerks A stays up: it takes the bass back)
      const s = jk ? ramp(x, sw - 0.02, sw + 0.02) : ramp(x, sw - e, sw + e);            // the bass swap (sudden when it comes with jerks)
      let loN = lerp(KILL, 0, s), loO = lerp(0, KILL, s);
      if (jk && jk.stab) { loN = 1; loO = -30; }                                         // B grabs the bass for a moment
      if (jk && jk.back) { loO = 0; loN = -30; }                                         // A takes it back after the drop
      set(n, 'lo', loN); set(o, 'lo', loO);
      if (jk) set(o, 'hp', x < sw ? logLerp(20, 500, ramp(x, sw - 2, sw - 0.05)) : 20);                  // riser: A thins out in the last 2 bars before the swap (the filter resonance sings), then it is open again
      const cv = pl.carve || 0, cvH = pl.carveH || 0;                                      // spectral carving: the denser both songs are, the more the old one steps back
      set(n, 'mi', lerp((pl.melodic ? -3 : -9) - 4 * cv, 0, ramp(x, 0, sw)));
      set(o, 'mi', (pl.melodic ? lerp(0, -4, ramp(x, 0, sw * 0.5)) - 2 * ramp(x, sw, L) : lerp(0, -5, ramp(x, sw, L))) - 4 * cv * ramp(x, 0.15 * sw, 0.8 * sw));        // B's melody gets room over A's outro
      set(n, 'hp', jk && (jk.stab || x >= sw) ? 20 : logLerp(pl.melodic ? 260 : 1000, 20, ramp(x, sw * 0.25, sw)));   // B comes in on the highs and opens downwards (fully open on a jerk)
      set(o, 'lp', logLerp(20000, 4000, ramp(x, sw, L)));                                // A washes out
      set(o, 'hi', lerp(0, -6, ramp(x, sw, L)) - 3 * cvH * ramp(x, 0.3 * sw, sw));
      if (cvH) set(n, 'hi', -3 * cvH * (1 - ramp(x, 0, 0.8 * sw)));
    }
    if (pl.secTrim && pl.synced && (pl.type === 'blend' || pl.type === 'drop')) set(n, 'trim', pl.trimB * db(pl.secTrim * (1 - ramp(x, 0.5 * pl.sw, pl.sw))));   // the level of the intro next to the outro it plays over
    if (pl.echo && pl.synced) out.echo = pl.echo === 'cut' ? x >= pl.sw - 0.03 && x < pl.sw + 0.3 : x >= pl.L - 0.5 && x < pl.L - 0.02;     // echo-out window
    return out;
}
