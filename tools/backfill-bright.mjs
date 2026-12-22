#!/usr/bin/env node
// Gives the clips that were scanned before the black fly the brightness of every picture (picture.bright, what a scan records now), from the colour grids of node tools/eyefeat.mjs
// (clips/local/eye/<id>.bin, numbers only) at the times of the lab's pictures. Then saves the way the lab's Save does. A copy of what it replaces: clips/local/clips.full.before-bright.json.
//   node tools/backfill-bright.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { clipId } from '../js/clipid.js';
import { publish } from './clippublish.mjs';
const ROOT = new URL('..', import.meta.url), local = new URL('clips/local/clips.full.json', ROOT), db = JSON.parse(fs.readFileSync(local, 'utf8'));
const nf = JSON.parse(fs.readFileSync(new URL('clips/local/nativefeat.json', ROOT), 'utf8')); let done = 0, skipped = 0;
for (const [name, c] of Object.entries(db.clips)) {
  const id = await clipId(name), f = new URL(`clips/local/eye/${id}.bin`, ROOT), p = c.picture; if (!p?.times?.length || !nf[id] || !fs.existsSync(f)) { skipped++; continue; }
  const E = fs.readFileSync(f), n = E.length / 108, fms = nf[id].fms, bright = [];
  for (const t of p.times) { const k = Math.max(0, Math.min(n - 1, Math.round(t / fms))); let s = 0; for (let j = 0; j < 108; j++) s += E[k * 108 + j]; bright.push(Math.round(s / 108 * 10) / 10); }
  p.bright = bright; done++;
}
console.log(`${done} clips got a brightness record, ${skipped} skipped`);
fs.copyFileSync(local, new URL('clips/local/clips.full.before-bright.json', ROOT)); await publish(fileURLToPath(ROOT), db); console.log('published');
