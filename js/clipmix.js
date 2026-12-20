// The visual DJ's choices, as plain calculations (no page): how a clip's loop is fitted to the song's beat, which clip comes next
// (a clip that joins the last picture, looks alike, has a pace that suits the part of the song, and fits the tempo), and how it comes in.
import { joinScore, lookDistance } from './clipstyle.js';
import { loopBeats, clipRhythm } from './clipgrid.js';
import { walkScore, intensity } from './clipwalk.js';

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
const STRETCH = 0.04;           // a loop may be stretched or squeezed by this much (4 %) to fit whole beats of the song
function fitLoop1(rhythm, songBeatMs) {
  const beats = loopBeats(rhythm), P = rhythm.grid.period;
  let best = null;
  for (const n of [0.25, 0.5, 1, 2, 4]) {
    const raw = beats / n, songBeats = Math.round(raw * 2) / 2;                                          // the loop has to be whole (or half) beats of the song: rounded, and stretched by that much
    if (songBeats < 0.5 || Math.abs(songBeats / raw - 1) > STRETCH) continue;                            // (a loop of 31.9 beats is played as 32: 0.3 % slower; one of 11.9 as 12. Before, it had to be within 0.025 beats, and a clip of 11.9 beats was played at 10x)
    const speed = (beats * P) / (songBeats * songBeatMs), off = Math.abs(Math.log2(speed));
    if (!best || off < best.off - 1e-9) best = { n, speed, songBeats, off };
  }
  if (!best) { const speed = P / songBeatMs; return { n: 1, speed, songBeats: Math.max(0.5, Math.round(beats * 2) / 2) }; }
  return { n: best.n, speed: best.speed, songBeats: best.songBeats };
}

/** 0..1: how well the clip's speed suits the song (1 = as it was shot, 0 = more than a factor of 2 away) */
export const tempoFit = (rhythm, songBeatMs, slow = false) => 1 - clamp(Math.abs(Math.log2(fitLoop(rhythm, songBeatMs, slow).speed)) * 1.1);

/** the pace the song asks for: a calm part (energy 0) a calm clip, a hard part a fast one */
export const wantedPace = (energy) => 0.15 + 0.75 * clamp(energy);
export const paceFit = (pace, energy) => 1 - clamp(Math.abs(pace - wantedPace(energy)) * 1.6);

const rnd = (s) => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** What part of the song a moment is in: 'drop' (the first 16 bars after the bass crashes back), 'build' (the last 8 bars before a drop), 'break' (a breakdown: no bass), or 'flow'.
 *  From the song's own analysis (mix.drops and mix.breaks, in seconds) when it has one; else from how loud it is and which way that is going (`trend` -1..1).
 *  @param sec where in the song  @param barSec how long a bar is */
export function sectionAt(mix, sec, { barSec = 2, energy = 0.5, trend = 0 } = {}) {
  const drops = mix?.drops || [], breaks = mix?.breaks || [];
  if (drops.length || breaks.length) {
    const lastDrop = [...drops].reverse().find((d) => d <= sec), nextDrop = drops.find((d) => d > sec);
    if (lastDrop != null && sec - lastDrop < 16 * barSec) return { kind: 'drop' };
    if (nextDrop != null && nextDrop - sec <= 8 * barSec) return { kind: 'build', p: clamp(1 - (nextDrop - sec) / (8 * barSec)) };      // p: how far up the ladder (0 at the start of the build-up, 1 at the drop)
    const lastBreak = [...breaks].reverse().find((b) => b <= sec);
    if (lastBreak != null && sec - lastBreak < 24 * barSec && (lastDrop == null || lastDrop < lastBreak)) return { kind: 'break' };
    return { kind: 'flow' };
  }
  if (trend > 0.25 && energy < 0.8) return { kind: 'build', p: clamp(energy) };
  if (energy > 0.72) return { kind: 'drop' };
  if (energy < 0.25) return { kind: 'break' };
  return { kind: 'flow' };
}
/** how well a clip suits that part of the song, 0..1 (what the clip lab found out about it: its pace, how many cuts it has, whether it blacks out and reveals):
 *  a drop wants the fastest, busiest clips, a build-up the ones that reveal and have a medium pace, a breakdown the calm ones */
export function sectionFit(c, kind, energy = 0.5) {
  if (!c) return 0.5;
  const cuts = clamp(((c.style?.cuts?.length || 0) / Math.max(1, (c.duration || 10000) / 1000)) / 1.2), reveal = clamp(c.style?.reveal ?? 0);
  if (kind === 'drop') return 0.6 * paceFit(c.pace ?? 0.4, 0.95) + 0.4 * cuts;
  if (kind === 'build') return 0.55 * paceFit(c.pace ?? 0.4, 0.6) + 0.3 * reveal + 0.15 * cuts;
  if (kind === 'break') return 0.7 * paceFit(c.pace ?? 0.4, 0.1) + 0.3 * clamp((c.duration || 10000) / 20000);                  // a breakdown wants calm, and long ones
  return paceFit(c.pace ?? 0.4, energy);
}
/** A calm part of the song: a breakdown, or flow while the song is quiet. There clips are played slower (half speed) and stay on longer. */
export const calmPart = (section, energy = 0.5) => section?.kind === 'break' || (section?.kind === 'flow' && energy < 0.3);
/** Whether a clip plays at half speed here. Off: never; all: always; otherwise the clips marked in the lab, and in a calm part also slow clips (pace under 0.55: 3 in 4 in a breakdown, 2 in 5 in quiet flow) */
export function slowChoice(seed, clip, calm, pref = 'marked', brk = false) {
  if (pref === 'off') return false;
  if (pref === 'all') return true;
  if (clip?.slow === true) return true;
  return !!calm && (clip?.pace ?? 0.4) < 0.55 && rnd(seed + 5.3) < (brk ? 0.75 : 0.4);
}
/** Whether a clip is shown as it is, backwards ('reverse') or mirrored ('mirror'). Mostly as it is: the first clip of a source video never, and over a source video at most half of the
 *  bars so far are fillers like these (about two clips in 7 overall). A reversed clip comes more in build-ups and breakdowns (tension), a mirrored one in drops.
 *  @param seed same for the same place in the song  @param s {first (the first clip of a run of one source video), total (bars played of it so far), fill (bars of them that were fillers), bars (of this clip), kind (the part of the song)} */
export function fillerMode(seed, { first = false, total = 0, fill = 0, bars = 2, kind = 'flow' } = {}) {
  if (first) return 'normal';
  if (fill + bars > 0.5 * (total + bars)) return 'normal';
  if (rnd(seed) > 0.45) return 'normal';
  return rnd(seed + 9.1) < (kind === 'build' || kind === 'break' ? 0.65 : 0.35) ? 'reverse' : 'mirror';
}

/** how good `to` is after `from` right now. Clips are { clip: record, ... } items: record has look, pace, edges/loopEdges, rhythms. */
export function mixScore(from, to, { energy = 0.5, songBeatMs = 500, recent = [], slow = 'marked', section = null } = {}) {
  const a = from?.clip, b = to.clip;
  const join = a && b ? joinScore((a.loopEdges || a.edges)?.last, (b.loopEdges || b.edges)?.first) : 0.5;
  const look = a?.look && b?.look ? 1 - lookDistance(a.look, b.look) : 0.5;
  const sec = section && section.kind !== 'flow' ? section.kind : null, pace = b ? (sec ? sectionFit(b, sec, energy) : paceFit(b.pace, energy)) : 0.5, wp = sec ? 0.4 : 0.25;      // in a build-up, a drop or a breakdown the pace counts for more
  const rhythm = b ? clipRhythm(b) : null, tempo = rhythm ? tempoFit(rhythm, songBeatMs, slow === 'all' || (slow !== 'off' && b.slow === true)) : 0.5;
  const seen = recent.indexOf(to.id), fresh = seen < 0 ? 0 : Math.max(0.1, 0.6 - 0.04 * seen);            // the one that just played is penalised most, and the ones of the last ten or so still
  return (0.55 - wp) * join + 0.25 * look + wp * pace + 0.2 * tempo - fresh;
}

/** Which clips come from the same source video (the "mother clip"; these clips are cut from longer videos, and several short ones from one video look and feel alike).
 *  The label set in the lab (mother) says it for sure; clips without one are grouped by a careful guess: the same size and a look that is alike (every member within MOTHER_LOOK
 *  of every other, and a pace that is not far off). @returns Map(item id -> key) */
export const MOTHER_LOOK = 0.06;
export function motherGroups(items) {
  const key = new Map(), groups = [];
  for (const it of [...items].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const c = it.clip, label = String(c?.mother ?? '').trim().toLowerCase();
    if (label) { key.set(it.id, 'm:' + label); continue; }
    if (!c?.look || !c.w) { key.set(it.id, it.id); continue; }
    const g = groups.find((g) => g.w === c.w && g.h === c.h && g.list.every((o) => lookDistance(o.look, c.look) <= MOTHER_LOOK && Math.abs((o.pace ?? 0.4) - (c.pace ?? 0.4)) <= 0.35));
    if (g) { g.list.push(c); key.set(it.id, g.key); } else { const k = 'a:' + groups.length; groups.push({ key: k, w: c.w, h: c.h, list: [c] }); key.set(it.id, k); }
  }
  return key;
}
/** The source videos as a map of neighbours: how alike two of them are (the looks of their clips, 70 %, and their pace, 30 %), 0 = alike, 1 = far apart. */
export function motherGraph(items, groups) {
  const by = new Map();
  for (const it of items) {
    const k = groups.get(it.id) || it.id; let e = by.get(k);
    if (!e) by.set(k, e = { looks: [], pace: 0, n: 0 });
    e.n++; e.pace += it.clip?.pace ?? 0.4; if (it.clip?.look) e.looks.push(it.clip.look);
  }
  for (const e of by.values()) e.pace /= e.n;
  const memo = new Map();
  const dist = (a, b) => {
    const id = a < b ? a + '\u0000' + b : b + '\u0000' + a; if (memo.has(id)) return memo.get(id);
    const A = by.get(a), B = by.get(b); let s = 0, c = 0;
    if (A && B) for (const x of A.looks) for (const y of B.looks) { s += lookDistance(x, y); c++; }
    const d = A && B ? 0.7 * (c ? s / c : 0.5) + 0.3 * Math.abs(A.pace - B.pace) : 1;
    memo.set(id, d); return d;
  };
  return { keys: [...by.keys()], pace: (k) => by.get(k)?.pace ?? 0.4, dist };
}
/** The source video to move to from `key`: one of its nearest neighbours (so the look changes step by step, like moving round the circle of fifths), and which of them
 *  depends on the song: `dir` +1 (the song is building up) towards the faster ones, -1 (it is calming down) towards the calmer ones; the ones seen lately (`hist`, latest first) wait. */
export function pickMother(key, graph, { dir = 0, hist = [], near = 4, count = null } = {}) {
  let keys = graph.keys.filter((k) => k !== key);
  if (count) { const low = Math.min(...keys.map(count)); keys = keys.filter((k) => count(k) <= low); }       // every source video is played once before any is played twice
  const cands = keys.sort((a, b) => graph.dist(key, a) - graph.dist(key, b) || (a < b ? -1 : 1)).slice(0, Math.max(1, near));
  let best = null;
  for (const k of cands) {
    const idx = hist.indexOf(k), stale = idx < 0 ? 0 : 0.4 * (1 - idx / (hist.length || 1));
    const s = -graph.dist(key, k) + 1 * dir * (graph.pace(k) - graph.pace(key)) - stale;
    if (!best || s > best.s) best = { k, s };
  }
  return best?.k ?? null;
}
/** how many more clips of the same source follow the first one (2 to 4; none for a clip that is alone) */
export const stayFor = (size, slot = 0) => (size < 2 ? 0 : Math.min(size * 2 - 1, 2 + (Math.abs(slot) % 3)));
/** the state after picking a clip of group `key`: still the same group (one fewer to go), or a new one (a new run starts) */
export function stepMother(prev, key, size, slot = 0) {
  if (prev && prev.key === key) return { ...prev, left: Math.max(0, prev.left - 1) };
  const hist = [key, ...(prev?.hist || []).filter((k) => k !== key)].slice(0, 8);               // the source videos played lately, the latest first
  return { key, left: stayFor(size, slot), hist };
}

/** the best next clip (never the same one), with a little variety that stays the same for the same slot of the song.
 *  ctx.mother = { key, left, groups }: while `left` clips are still due from the source video `key`, only its other clips are asked (if it has any); then it moves on to another one. */
export function pickNext(from, items, ctx, slot = 0) {
  let best = null, pool = items.filter((it) => it !== from), leaving = false;
  const m = ctx?.mother;
  if (m?.groups) {
    const keyOf = (it) => m.groups.get(it.id) || it.id, same = pool.filter((it) => keyOf(it) === m.key);
    const fn = ctx.walk?.nodes?.get(from?.id), pull = fn ? Math.abs(ctx.walk.target - intensity(fn)) : 0;          // the song wants a very different intensity than this source video has: leave it before its run is over
    if (m.left > 0 && same.length && pull < 0.22) pool = same;
    else {
      const other = pool.filter((it) => keyOf(it) !== m.key);
      if (other.length) {
        pool = other; leaving = true;
        const target = m.graph ? pickMother(m.key, m.graph, { dir: m.dir || 0, hist: m.hist || [], count: ctx.plays ? (k) => other.reduce((n, it) => n + (keyOf(it) === k ? ctx.plays.get(it.id) || 0 : 0), 0) / Math.max(1, other.filter((it) => keyOf(it) === k).length) : null }) : null, only = target ? other.filter((it) => keyOf(it) === target) : [];
        if (only.length && !ctx.walk) pool = only;                                       // to a neighbouring source video, the way the song is going (with the walk, the nodes decide: every other clip is a candidate and the closest ones win)
      }
    }
  }
  const plays = ctx?.plays, fewest = plays ? Math.min(...pool.map((it) => plays.get(it.id) || 0)) : 0;
  for (const it of pool) {
    if (it === from) continue;
    const hash = (Math.sin((slot + 1) * 12.9898 + it.id.length * 78.233 + [...it.id].reduce((s, c) => s + c.charCodeAt(0), 0)) * 43758.5453) % 1;
    const idx = leaving ? (m.hist || []).indexOf(m.groups.get(it.id) || it.id) : -1, stale = idx < 0 ? 0 : 0.3 * (1 - idx / ((m.hist || []).length || 1));      // moving on: the source heard longest ago first
    const tired = plays ? 0.3 * Math.min(3, (plays.get(it.id) || 0) - fewest) : 0;                                   // one that has played more than the least played in this song waits
    const s = mixScore(from, it, ctx) + 0.04 * Math.abs(hash) - stale - tired + (ctx?.walk ? walkScore(from, it, ctx.walk) : 0);
    if (!best || s > best.s) best = { it, s };
  }
  return best?.it || null;
}

/** how the next clip comes in: a fast clip is cut in on the beat, a calm one is faded in over about half a second */
export function transitionFor(item, energy = 0.5) {
  const pace = item?.clip?.pace ?? 0.4;
  return pace + 0.25 * energy >= 0.7 ? { kind: 'cut', ms: 90 } : { kind: 'fade', ms: 520 };
}
