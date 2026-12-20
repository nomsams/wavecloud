// The clips as points in a space, and a walk through it. Each clip is a node with three things to say about it: how it looks (likeness, from the same distances as the map in the clip lab,
// laid out flat so that alike clips sit close), its pace (cuts, hits and movement) and its energy (how hard it hits: its tempo and loudness). The distance between two nodes is
// all three together, so "close by" means a clip that looks alike and has a pace and energy near. The song decides which way the walk goes: a calm part (melody) wants the
// low-energy nodes and a drop the high ones, and a build-up climbs a ladder, one rung of intensity per clip, from where it is. The path keeps turning the same way, so it spirals
// through the neighbourhood and does not bounce between two nodes. Plain calculations, no page.
import { lookDistance } from './clipstyle.js';
import { bpmOf, layout, distanceMatrix } from './clipmap.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const SPACE = { look: 1, pace: 0.8, energy: 0.8 };                    // how much each of the three counts in the distance
export const NEAR = 0.3;                                                     // a next clip within this distance counts as close by
export const SPIN = 0.7;                                                     // radians the path turns at every step (a spiral)
export const RUNG = 0.16;                                                    // what one clip of a build-up adds to the intensity

/** How hard a clip hits, 0..1: its tempo (70 to 190 a minute, a half or double tempo folded in) and the loudness of its sound; a clip with neither is as energetic as it is fast. */
export function energyOf(c) {
  const parts = [];
  let b = bpmOf(c); if (b > 0) { while (b < 70) b *= 2; while (b > 190) b /= 2; parts.push(clamp((b - 70) / 120)); }
  if (c.sound?.has && c.sound.rms > 0) parts.push(clamp(c.sound.rms / 0.4));
  return parts.length ? parts.reduce((a, x) => a + x, 0) / parts.length : clamp(c.pace ?? 0.4);
}
/** how intense a node is, 0..1 (pace and energy alike, stretched over the clips of the set so that the calmest is 0 and the busiest 1) */
export const intensity = (n) => n.i ?? 0.5 * n.pace + 0.5 * n.energy;

/** The nodes of a set of clips: Map(item id -> { x, y (the likeness plane, 0..1), pace, energy, look }). @param items [{ id, clip }] */
export function buildNodes(items) {
  const list = items.filter((it) => it.clip), nodes = new Map();
  if (!list.length) return nodes;
  const clips = list.map((it) => it.clip), XY = layout(distanceMatrix(clips, { look: 1 }));
  const xs = XY.map((p) => p[0]), ys = XY.map((p) => p[1]), lo = [Math.min(...xs), Math.min(...ys)], span = [Math.max(1e-6, Math.max(...xs) - lo[0]), Math.max(1e-6, Math.max(...ys) - lo[1])];
  list.forEach((it, i) => nodes.set(it.id, { id: it.id, x: (XY[i][0] - lo[0]) / span[0], y: (XY[i][1] - lo[1]) / span[1], pace: clamp(it.clip.pace ?? 0.4), energy: energyOf(it.clip), look: it.clip.look }));
  const raw = [...nodes.values()].map((n) => 0.5 * n.pace + 0.5 * n.energy), lo2 = Math.min(...raw), hi2 = Math.max(...raw);
  for (const n of nodes.values()) n.i = hi2 - lo2 > 0.05 ? clamp((0.5 * n.pace + 0.5 * n.energy - lo2) / (hi2 - lo2)) : 0.5;
  return nodes;
}

/** the distance between two nodes, 0..1: look (the real look distance, not the flat one), pace and energy */
export function nodeDistance(a, b) {
  const L = a.look && b.look ? lookDistance(a.look, b.look) : 0.5, P = Math.abs(a.pace - b.pace), E = Math.abs(a.energy - b.energy), W = SPACE.look + SPACE.pace + SPACE.energy;
  return Math.sqrt((SPACE.look * L * L + SPACE.pace * P * P + SPACE.energy * E * E) / W) * 1.7;
}

/** The intensity the song wants now. A breakdown or quiet flow wants the low nodes (0.2), a drop the high ones (0.88), loud flow follows the song; a build-up is the ladder: one rung above
 *  the clip before, and never less than where the build-up's progress says (0.25 to 0.85). @param section {kind, p (how far into the build-up, 0..1)}  @param fromI the intensity of the clip before */
export function targetFor(section, energy = 0.5, fromI = 0.4) {
  switch (section?.kind) {
    case 'break': return 0.2;
    case 'drop': return 0.88;
    case 'build': return clamp(Math.max(fromI + RUNG, 0.25 + 0.6 * (section.p ?? 0.5)), 0.25, 0.9);
    default: return clamp(0.2 + 0.6 * energy, 0.2, 0.8);
  }
}

/** the direction (radians) of a step in the likeness plane; null when the two sit on the same spot */
export function heading(a, b) { const dx = b.x - a.x, dy = b.y - a.y; return dx * dx + dy * dy < 1e-6 ? null : Math.atan2(dy, dx); }

/** How well `to` suits as the next stop from `from`: close by (a penalty the further away it is than NEAR), the intensity of the song's moment, and a turn of SPIN from the way the path was going.
 *  @param w {nodes, target, heading}  @returns a number to add to the pick's score (about -1..+1.4) */
export function walkScore(from, to, w) {
  const nodes = w?.nodes, a = nodes?.get(from?.id), b = nodes?.get(to.id);
  if (!a || !b) return 0;
  const near = -0.9 * Math.max(0, nodeDistance(a, b) - NEAR), fit = (w.target > 0.55 ? 2.2 : 1.3) * (1 - clamp(Math.abs(intensity(b) - w.target) / 0.45));            // going up counts more: the loud clips are the ones that were just used
  let turn = 0; const h = heading(a, b);
  if (h != null && w.heading != null) turn = 0.14 * Math.cos(h - (w.heading + SPIN));
  return near + fit + turn;
}
