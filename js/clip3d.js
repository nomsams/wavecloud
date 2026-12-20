// The clips as points in 3D (the view of js/clipwalk.js in the clip lab's Map): the flat plane is the likeness of the clips' looks, the height is their pace, energy or both (intensity),
// the links join each clip to its closest ones in the whole space (look, pace and energy), and a walk through a made-up song (calm, build-up, drop) is drawn as a path. Plain calculations.
import { pickNext, motherGroups, motherGraph, stepMother } from './clipmix.js';
import { nodeDistance, intensity, targetFor, heading } from './clipwalk.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** the position of every node in a cube from -1 to 1: x and z are the likeness plane, y (up) is the height `by` ('pace', 'energy' or 'intensity'). @param ids the node ids in the order wanted */
export function points3d(nodes, ids, by = 'intensity') {
  return ids.map((id) => { const n = nodes.get(id); if (!n) return { x: 0, y: 0, z: 0 }; const h = by === 'pace' ? n.pace : by === 'energy' ? n.energy : intensity(n); return { x: n.x * 2 - 1, y: h * 2 - 1, z: n.y * 2 - 1 }; });
}

/** Perspective projection with the cube turned by `yaw` (round the vertical axis) and tipped by `pitch`, `zoom` 1 = the cube fills about 70 % of the smaller side.
 *  @returns { x, y (pixels), depth (bigger = further away), s (the size of a thing at this depth, 1 at the middle) } */
export function project(p, { yaw = 0.6, pitch = 0.45, zoom = 1, w = 800, h = 600 } = {}) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = p.x * cy + p.z * sy, z1 = -p.x * sy + p.z * cy, y2 = p.y * cp - z1 * sp, z2 = p.y * sp + z1 * cp, D = 4, f = (Math.min(w, h) * 0.5 * zoom * (D - 1.2)) / 1.45, s = D / (D + z2);
  return { x: w / 2 + x1 * f * s / (D - 1.2) * 1.0, y: h / 2 - y2 * f * s / (D - 1.2), depth: z2, s };
}

/** the links: each node to its `k` closest ones in the whole space, once per pair. @returns [[i, j, distance]] by index into `ids` */
export function links3d(nodes, ids, k = 3) {
  const seen = new Set(), out = [];
  ids.forEach((a, i) => {
    const d = ids.map((b, j) => [j, i === j ? 9 : nodeDistance(nodes.get(a), nodes.get(b))]).sort((p, q) => p[1] - q[1]).slice(0, k);
    for (const [j, dist] of d) { const key = i < j ? i + ',' + j : j + ',' + i; if (!seen.has(key)) { seen.add(key); out.push([i, j, dist]); } }
  });
  return out;
}

/** A walk through a made-up song of `steps` clips (2 bars each): 8 bars calm, 8 bars build-up, 8 bars drop, again and again, picked the way `segAt` of the visual DJ picks them.
 *  @param items [{ id, clip }]  @returns [{ id, section, i (intensity 0..1) }] */
export function songWalk(items, nodes, steps = 24, startId = null) {
  const kinds = ['break', 'build', 'drop'], part = (bar) => { const k = Math.floor(bar / 8) % 3; return k === 1 ? { kind: 'build', p: ((bar % 8) + 1) / 8 } : { kind: kinds[k] }; };
  const groups = motherGroups(items), graph = motherGraph(items, groups), size = (k) => [...groups.values()].filter((v) => v === k).length;
  const first = items.find((it) => it.id === startId) || items[0], segs = [{ item: first, bar: 0, section: 'break', mom: stepMother(null, groups.get(first.id), size(groups.get(first.id)), 0), heading: null }];
  for (let g = 0; g < steps; g++) {
    const last = segs.at(-1), recent = [], plays = new Map();
    for (let i = segs.length - 1; i >= 0; i--) { const id = segs[i].item.id; plays.set(id, (plays.get(id) || 0) + 1); if (!recent.includes(id) && recent.length < 10) recent.push(id); }
    const section = part(last.bar + 2), from = nodes.get(last.item.id), w = { nodes, target: targetFor(section, 0.5, intensity(from)), heading: last.heading };
    const next = pickNext(last.item, items, { energy: 0.5, songBeatMs: 500, recent, plays, slow: 'marked', mother: { ...last.mom, groups, graph, dir: clamp((w.target - intensity(from)) * 3, -1, 1) }, section, walk: w }, segs.length), nk = groups.get(next.id);
    segs.push({ item: next, bar: last.bar + 2, section: section.kind, mom: stepMother(last.mom, nk, size(nk), segs.length), heading: heading(from, nodes.get(next.id)) ?? last.heading });
  }
  return segs.slice(1).map((s) => ({ id: s.item.id, section: s.section, i: intensity(nodes.get(s.item.id)) }));
}
