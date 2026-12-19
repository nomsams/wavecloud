// Finds the cuts of the clips already scanned from the movement saved in clips/clips.full.json (no rescan, no video needed) and writes them as
// picture.cuts into clips.full.json and the lean clips.json. Cuts marked by hand (hand: true) are kept.  Run: node tools/recut.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { findCuts, segmentsOf } from '../js/clipcuts.js';

const dir = new URL('../clips/', import.meta.url);
const full = JSON.parse(readFileSync(new URL('clips.full.json', dir), 'utf8'));
let parts = 0, multi = 0;
for (const c of Object.values(full.clips)) {
  const hand = (c.picture.cuts || []).filter((k) => k.hand), ign = c.picture.cutsIgnored || [], found = findCuts(c.picture.times, c.picture.motion, c.picture.cutX != null ? { threshold: c.picture.cutX, iso: c.picture.cutIso === false ? 1 : 2.5 } : undefined).filter((k) => !ign.some((t) => Math.abs(t - k.t) < 60)).map((k) => ({ t: Math.round(k.t), v: Math.round(k.v * 100) / 100 }));
  c.picture.cuts = [...found.filter((k) => !hand.some((h) => Math.abs(h.t - k.t) < 120)), ...hand].sort((a, b) => a.t - b.t);
  const r = c.rhythms[c.active], seg = r ? segmentsOf(c.picture.cuts, r) : null;
  if (seg && seg.segments.length > 1) { multi++; parts += seg.segments.length; }
}
const lean = { version: full.version, clips: {} };
for (const [f, c] of Object.entries(full.clips)) { const p = { ...c.picture }; delete p.times; delete p.motion; delete p.impact; lean.clips[f] = { ...c, picture: p, sound: { ...c.sound, beats: undefined } }; }
writeFileSync(new URL('clips.full.json', dir), JSON.stringify(full) + '\n');
writeFileSync(new URL('clips.json', dir), JSON.stringify(lean) + '\n');
console.log(`${Object.keys(full.clips).length} clips, ${multi} of them are made of several parts (${parts} parts)`);
