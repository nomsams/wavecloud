// The visual DJ's choices, as plain calculations (no page): how a clip's loop is fitted to the song's beat, which clip comes next
// (a clip that joins the last picture, looks alike, has a pace that suits the part of the song, and fits the tempo), and how it comes in.
import { joinScore, lookDistance } from './clipstyle.js';
import { loopBeats, clipRhythm } from './clipgrid.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** One beat of the song is `n` beats of the clip, n from a quarter to four, so that the clip plays as close to its own speed as it can.
 *  @param rhythm the clip's rhythm  @param songBeatMs the song's beat (ms)
 *  @returns {n, speed, songBeats}  speed: 1 = the clip's own speed (2 = twice as fast); songBeats: how long the loop is in beats of the song */
export function fitLoop(rhythm, songBeatMs, slow = false) {
  const f = fitLoop1(rhythm, songBeatMs);
  if (!slow) return f;
  const half = slowOk(f);                                                                  // half speed: the same loop over twice the beats of the song
  return half ? { n: f.n / 2, speed: f.speed / 2, songBeats: f.songBeats * 2, slow: true } : f;
}
/** half speed only where it makes sense: the loop (twice as long) stays within 64 beats, and the clip does not end up crawling (under 0.3x of its own speed) */
export const slowOk = (f) => f.songBeats * 2 <= 64 && f.speed / 2 >= 0.3;
/** can this clip be played at half speed at this tempo, and at what speed would it play */
export function canSlow(rhythm, songBeatMs) { const f = fitLoop1(rhythm, songBeatMs); return { ok: slowOk(f), speed: f.speed / 2, songBeats: f.songBeats * 2, now: f }; }
function fitLoop1(rhythm, songBeatMs) {
  const beats = loopBeats(rhythm), P = rhythm.grid.period;
  let best = null;
  for (const n of [0.25, 0.5, 1, 2, 4]) {
    const songBeats = beats / n;
    if (songBeats < 0.5 || Math.abs(songBeats * 2 - Math.round(songBeats * 2)) > 0.05) continue;       // the loop has to be whole (or half) beats of the song
    const speed = (n * P) / songBeatMs, off = Math.abs(Math.log2(speed));
    if (!best || off < best.off - 1e-9) best = { n, speed, songBeats: Math.round(songBeats * 2) / 2, off };
  }
  if (!best) { const speed = P / songBeatMs; return { n: 1, speed, songBeats: Math.max(0.5, Math.round(beats * 2) / 2) }; }
  return { n: best.n, speed: best.speed, songBeats: best.songBeats };
}

/** 0..1: how well the clip's speed suits the song (1 = as it was shot, 0 = more than a factor of 2 away) */
export const tempoFit = (rhythm, songBeatMs, slow = false) => 1 - clamp(Math.abs(Math.log2(fitLoop(rhythm, songBeatMs, slow).speed)) * 1.1);

/** the pace the song asks for: a calm part (energy 0) a calm clip, a hard part a fast one */
export const wantedPace = (energy) => 0.15 + 0.75 * clamp(energy);
export const paceFit = (pace, energy) => 1 - clamp(Math.abs(pace - wantedPace(energy)) * 1.6);

/** how good `to` is after `from` right now. Clips are { clip: record, ... } items: record has look, pace, edges/loopEdges, rhythms. */
export function mixScore(from, to, { energy = 0.5, songBeatMs = 500, recent = [], slow = 'marked' } = {}) {
  const a = from?.clip, b = to.clip;
  const join = a && b ? joinScore((a.loopEdges || a.edges)?.last, (b.loopEdges || b.edges)?.first) : 0.5;
  const look = a?.look && b?.look ? 1 - lookDistance(a.look, b.look) : 0.5;
  const pace = b ? paceFit(b.pace, energy) : 0.5;
  const rhythm = b ? clipRhythm(b) : null, tempo = rhythm ? tempoFit(rhythm, songBeatMs, slow === 'all' || (slow !== 'off' && b.slow === true)) : 0.5;
  const seen = recent.indexOf(to.id), fresh = seen < 0 ? 0 : 0.6 - 0.1 * seen;                           // the one that just played is penalised most
  return 0.3 * join + 0.25 * look + 0.25 * pace + 0.2 * tempo - fresh;
}

/** the best next clip (never the same one), with a little variety that stays the same for the same slot of the song */
export function pickNext(from, items, ctx, slot = 0) {
  let best = null;
  for (const it of items) {
    if (it === from) continue;
    const hash = (Math.sin((slot + 1) * 12.9898 + it.id.length * 78.233 + [...it.id].reduce((s, c) => s + c.charCodeAt(0), 0)) * 43758.5453) % 1;
    const s = mixScore(from, it, ctx) + 0.04 * Math.abs(hash);
    if (!best || s > best.s) best = { it, s };
  }
  return best?.it || null;
}

/** how the next clip comes in: a fast clip is cut in on the beat, a calm one is faded in over about half a second */
export function transitionFor(item, energy = 0.5) {
  const pace = item?.clip?.pace ?? 0.4;
  return pace + 0.25 * energy >= 0.7 ? { kind: 'cut', ms: 90 } : { kind: 'fade', ms: 520 };
}
