#!/usr/bin/env node
// The walk through the clips as points (js/clipwalk.js): with your clips and a made-up song of calm parts, build-ups and drops (as gifdancer.segAt walks it), the calm parts get the
// low-intensity clips and the drops the high ones, a build-up climbs, the steps stay close by, the path turns (a spiral) and every clip still plays.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickNext, motherGroups, motherGraph, stepMother, fillerMode } from '../js/clipmix.js';
import { buildNodes, targetFor, intensity, nodeDistance, heading, walkScore, energyOf } from '../js/clipwalk.js';

const db = JSON.parse(fs.readFileSync(new URL('../clips/clips.json', import.meta.url), 'utf8')).clips;
const items = Object.entries(db).map(([id, clip]) => ({ id, clip })).filter((i) => i.clip.look);
const nodes = buildNodes(items), I = (it) => intensity(nodes.get(it.id));
assert.equal(nodes.size, items.length);
assert.ok([...nodes.values()].every((n) => n.i >= 0 && n.i <= 1 && n.energy >= 0 && n.energy <= 1 && n.x >= 0 && n.x <= 1), 'nodes are in range');
const all = items.map(I); assert.ok(Math.min(...all) < 0.05 && Math.max(...all) > 0.95, 'intensity is stretched over the set');
assert.ok(targetFor({ kind: 'break' }) < 0.3 && targetFor({ kind: 'drop' }) > 0.8, 'targets of the parts');
assert.ok(targetFor({ kind: 'build', p: 0.1 }, 0.5, 0.2) > 0.3 && targetFor({ kind: 'build', p: 0.1 }, 0.5, 0.5) >= 0.5 + 0.15, 'a build-up is a ladder: a rung above the clip before');

// a song of 8 bar parts: calm, build-up, drop, calm, build-up, drop, ... (every clip held 2 bars)
const part = (bar) => { const k = Math.floor(bar / 8) % 3; return k === 0 ? { kind: 'break' } : k === 1 ? { kind: 'build', p: ((bar % 8) + 1) / 8 } : { kind: 'drop' }; };
const groups = motherGroups(items), graph = motherGraph(items, groups), size = (k) => [...groups.values()].filter((v) => v === k).length;
function walk(spin, steps = 90) {
  const segs = [{ item: items[0], bar: 0, mom: stepMother(null, groups.get(items[0].id), size(groups.get(items[0].id)), 0), heading: null }];
  for (let g = 0; g < steps; g++) {
    const last = segs.at(-1), recent = [], plays = new Map();
    for (let i = segs.length - 1; i >= 0; i--) { const id = segs[i].item.id; plays.set(id, (plays.get(id) || 0) + 1); if (!recent.includes(id) && recent.length < 10) recent.push(id); }
    const section = part(last.bar + 2), from = nodes.get(last.item.id);
    const w = spin ? { nodes, target: targetFor(section, 0.5, intensity(from)), heading: last.heading } : null;
    const next = pickNext(last.item, items, { energy: 0.5, songBeatMs: 500, recent, plays, slow: 'marked', mother: { ...last.mom, groups, graph, dir: w ? Math.max(-1, Math.min(1, (w.target - intensity(from)) * 3)) : 0 }, section, walk: w }, segs.length), nk = groups.get(next.id);
    segs.push({ item: next, bar: last.bar + 2, section: section.kind, mom: stepMother(last.mom, nk, size(nk), segs.length), heading: heading(from, nodes.get(next.id)) ?? last.heading, dist: nodeDistance(from, nodes.get(next.id)) });
  }
  return segs.slice(1);
}
const avg = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), by = (segs, k) => segs.filter((s) => s.section === k);
const on = walk(true), off = walk(false);
if (process.env.SHOW) { let line = ''; let lastK = ''; for (const s of on) { if (s.section !== lastK) { line += '\n' + s.section.padEnd(6); lastK = s.section; } line += ' ' + I(s.item).toFixed(2); } console.log(line); }
const calm = avg(by(on, 'break').map((s) => I(s.item))), drop = avg(by(on, 'drop').map((s) => I(s.item))), calmOff = avg(by(off, 'break').map((s) => I(s.item))), dropOff = avg(by(off, 'drop').map((s) => I(s.item)));
console.log(`intensity of the clips played: calm ${calm.toFixed(2)}, drop ${drop.toFixed(2)} (without the walk ${calmOff.toFixed(2)} and ${dropOff.toFixed(2)})`);
assert.ok(drop - calm > 0.2, 'drops get the more intense clips than the calm parts: ' + (drop - calm).toFixed(2));
assert.ok(drop - calm > dropOff - calmOff + 0.1, 'more than without the walk');
// a build-up climbs: the clips of a build-up rise from its first to its last (mean over all build-ups)
let up = 0, nb = 0; for (let b = 0; b < on.length; b++) { if (on[b].section === 'build' && on[b - 1]?.section === 'build') { up += I(on[b].item) - I(on[b - 1].item); nb++; } }
console.log(`a build-up climbs by ${(up / Math.max(1, nb)).toFixed(2)} a clip on average (${nb} steps)`);
assert.ok(up / Math.max(1, nb) > 0.05, 'a build-up rises');
const buildFirst = avg(on.filter((s, i) => s.section === 'build' && on[i - 1]?.section === 'break').map((s) => I(s.item))), buildLast = avg(on.filter((s, i) => s.section === 'build' && on[i + 1]?.section === 'drop').map((s) => I(s.item)));
assert.ok(buildLast > buildFirst, 'the build-up ends higher than it starts: ' + buildFirst.toFixed(2) + ' to ' + buildLast.toFixed(2));
// close by, and turning
const step = avg(on.map((s) => s.dist)); const all2 = []; for (const a of items) for (const b of items) if (a !== b) all2.push(nodeDistance(nodes.get(a.id), nodes.get(b.id)));
console.log(`a step is ${step.toFixed(2)} apart on average, any two clips ${avg(all2).toFixed(2)}`);
assert.ok(step < avg(all2) * 0.9, 'the steps stay close by');
const turns = []; for (let i = 2; i < on.length; i++) turns.push(Math.cos(on[i].heading - on[i - 1].heading));
assert.ok(avg(turns) < 0.85, 'the path turns, it does not run straight back and forth in a line: ' + avg(turns).toFixed(2));
assert.equal(new Set(on.map((s) => s.item.id)).size >= items.length * 0.6, true, 'the walk still covers most clips in 90 stretches: ' + new Set(on.map((s) => s.item.id)).size);
assert.equal(walkScore(items[0], items[1], null), 0, 'no walk, no change');
assert.ok(energyOf({ pace: 0.3 }) === 0.3, 'a clip with no tempo or sound: as energetic as it is fast');
// the fillers (mirrored and backwards): about 2 clips in 7
let f = 0, n = 0; for (let s = 0; s < 3000; s++) { const m = fillerMode(s, { first: false, total: 8, fill: 0, bars: 2, kind: 'flow' }); n++; if (m !== 'normal') f++; }
assert.ok(f / n > 0.35 && f / n < 0.55, 'a clip with room for a filler is one in ~45 %: ' + (f / n).toFixed(2));
console.log('clip walk: ok');
