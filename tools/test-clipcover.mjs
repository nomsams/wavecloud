#!/usr/bin/env node
// A whole song should use the whole set of clips: with the clips you set, 61 stretches of a song (about 4 minutes) must play every clip, none of them more than 3 times,
// with the source videos kept together and without (the picker used to remember only the last 6 clips and cycled between 8 to 11 of 38).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickNext, motherGroups, motherGraph, stepMother } from '../js/clipmix.js';

const db = JSON.parse(fs.readFileSync(new URL('../clips/clips.json', import.meta.url), 'utf8')).clips;
const items = Object.entries(db).map(([id, clip]) => ({ id, clip })).filter((i) => i.clip.look);
assert.ok(items.length > 10, 'clips to test with');
for (const same of [true, false]) for (const P of [400, 500]) for (const energy of [0.3, 0.8]) {
  const groups = motherGroups(items), graph = motherGraph(items, groups), size = (k) => [...groups.values()].filter((v) => v === k).length;
  const segs = [{ item: items[0], bar: 0, bars: 2, mom: stepMother(null, groups.get(items[0].id), size(groups.get(items[0].id)), 0) }];
  for (let g = 0; g < 61; g++) {
    const last = segs.at(-1), recent = [], plays = new Map();
    for (let i = segs.length - 1; i >= 0; i--) { const id = segs[i].item.id; plays.set(id, (plays.get(id) || 0) + 1); if (!recent.includes(id) && recent.length < Math.min(10, Math.max(6, items.length - 2))) recent.push(id); }
    const mother = same ? { ...last.mom, groups, graph, dir: 0 } : null;
    const next = pickNext(last.item, items, { energy, songBeatMs: P, recent, plays, slow: 'marked', mother, section: null }, segs.length), nk = groups.get(next.id);
    segs.push({ item: next, bar: last.bar + last.bars, bars: 2 + (g % 3) * 2, mom: same ? stepMother(last.mom, nk, size(nk), segs.length) : null });
  }
  const cnt = new Map(); for (const s of segs) cnt.set(s.item.id, (cnt.get(s.item.id) || 0) + 1);
  assert.equal(cnt.size, items.length, `every clip plays (same source ${same}, ${P} ms, energy ${energy}): ${cnt.size} of ${items.length}`);
  assert.ok(Math.max(...cnt.values()) <= 3, 'none plays more than 3 times: ' + Math.max(...cnt.values()));
}
console.log('clip coverage: every clip plays in a song, none more than 3 times');
