#!/usr/bin/env node
// Gives the clips that were scanned before the dissolve eyes the colour change of every picture (picture.gap3 and picture.gap6, what a scan records now): how much the colour picture differs between 3 and
// between 6 pictures before and after it. From the 6 x 6 colour grids of node tools/eyefeat.mjs (clips/local/eye/<id>.bin, numbers only) taken at the times of the lab's pictures (the same pictures the
// clip's motion has). Then saves the way the lab's Save does. A copy of what it replaces: clips/local/clips.full.before-gaps.json.
//   node tools/backfill-gaps.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { clipId } from '../js/clipid.js';
import { longOf } from '../fly/eye.js';
import { publish } from './clippublish.mjs';
const ROOT = new URL('..', import.meta.url), local = new URL('clips/local/clips.full.json', ROOT), db = JSON.parse(fs.readFileSync(local, 'utf8'));
const nf = JSON.parse(fs.readFileSync(new URL('clips/local/nativefeat.json', ROOT), 'utf8')); let done = 0, skipped = 0;
for (const [name, c] of Object.entries(db.clips)) {
  const id = await clipId(name), f = new URL(`clips/local/eye/${id}.bin`, ROOT), p = c.picture; if (!p?.times?.length || !nf[id] || !fs.existsSync(f)) { skipped++; continue; }
  const E = fs.readFileSync(f), n = E.length / 108, fms = nf[id].fms, G = new Uint8Array(p.times.length * 108);
  p.times.forEach((t, i) => { const k = Math.max(0, Math.min(n - 1, Math.round(t / fms))); G.set(E.subarray(k * 108, k * 108 + 108), i * 108); });
  const [g3, g6] = longOf(G); p.gap3 = Array.from(g3, (x) => Math.round(x * 100) / 100); p.gap6 = Array.from(g6, (x) => Math.round(x * 100) / 100); done++;
}
console.log(`${done} clips got the colour change, ${skipped} skipped`);
fs.copyFileSync(local, new URL('clips/local/clips.full.before-gaps.json', ROOT)); await publish(fileURLToPath(ROOT), db); console.log('published');
