#!/usr/bin/env node
// Puts what you decided in tools/label-review.html (label-verdicts.json) into the labels: "yes" on a mark the fly made adds a cut label at that place (a hand label, like the lab's
// "Cut here"); "no" on one of your labels takes it away (an automatic one stays removed in the lab's list of ignored cuts, like when you remove it there). Everything else stays.
// Works on the record with the real names (clips/local/clips.full.json) and publishes the way the lab's Save does; a copy of what it replaces goes to clips/local/clips.full.before-apply.json.
// Reload the lab afterwards (a lab page that was open keeps its old labels and would save them back).
//   node tools/label-apply.mjs <label-verdicts.json> [--dry]
//   node tools/label-apply.mjs --repair      puts the record with the names back from the published one, when it is out of date (the copy it replaces: clips.full.before-repair.json)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { clipId } from '../js/clipid.js';
import { publish } from './clippublish.mjs';

const ROOT = new URL('..', import.meta.url), local = new URL('clips/local/clips.full.json', ROOT);
const file = process.argv[2], repair = process.argv.includes('--repair'), dry = process.argv.includes('--dry');
if (repair) await repairNames(); else if (!file || file.startsWith('--')) { console.log('usage: node tools/label-apply.mjs <label-verdicts.json> [--dry]  |  --repair'); process.exit(1); }
const verdicts = JSON.parse(fs.readFileSync(file, 'utf8')).verdicts, db = JSON.parse(fs.readFileSync(local, 'utf8')), byId = {};
for (const f of Object.keys(db.clips)) byId[await clipId(f)] = db.clips[f];
const handOf = (d) => Object.values(d.clips).reduce((s, c) => s + (c.picture?.cuts || []).filter((k) => k.hand).length, 0);
const pub = JSON.parse(fs.readFileSync(new URL('clips/clips.full.json', ROOT), 'utf8'));
if (handOf(db) < handOf(pub)) { console.log(`The record with the names (${handOf(db)} hand labels) has fewer than the published one (${handOf(pub)}): it is out of date. Run node tools/label-apply.mjs --repair first.`); process.exit(1); }
let added = 0, removed = 0, kept = 0;
for (const v of verdicts) {
  const c = byId[v.id]; if (!c) continue; const p = c.picture; p.cuts ||= [];
  if (v.kind === 'extra' && v.verdict === 'y') { const ms = Math.round(v.t * 1000); if (!p.cuts.some((k) => Math.abs(k.t - ms) < 40)) { p.cuts.push({ t: ms, v: 999, hand: true }); c.edited = true; added++; } }
  else if (v.kind === 'missed' && v.verdict === 'n') {
    const i = p.cuts.findIndex((k) => k.t === v.cutT); if (i < 0) continue; const k = p.cuts.splice(i, 1)[0]; if (!k.hand) (p.cutsIgnored ||= []).push(Math.round(k.t)); c.edited = true; removed++;
  } else if (v.verdict !== 's') kept++;
  p.cuts.sort((a, b) => a.t - b.t);
}
console.log(`${added} labels added, ${removed} labels taken away, ${kept} decisions that change nothing${dry ? ' (dry run, nothing written)' : ''}`);
if (!dry) { fs.copyFileSync(local, new URL('clips/local/clips.full.before-apply.json', ROOT)); await publish(fileURLToPath(ROOT), db); console.log('published'); }

async function repairNames() {
  const names = JSON.parse(fs.readFileSync(new URL('clips/local/clips.full.json', ROOT), 'utf8')), pub = JSON.parse(fs.readFileSync(new URL('clips/clips.full.json', ROOT), 'utf8')), out = { version: pub.version, clips: {} };
  for (const f of Object.keys(names.clips)) { const id = await clipId(f); if (pub.clips[id]) out.clips[f] = { ...pub.clips[id], file: f }; else out.clips[f] = names.clips[f]; }
  fs.copyFileSync(new URL('clips/local/clips.full.json', ROOT), new URL('clips/local/clips.full.before-repair.json', ROOT));
  fs.writeFileSync(new URL('clips/local/clips.full.json', ROOT), JSON.stringify(out) + String.fromCharCode(10));
  console.log('repaired: ' + Object.keys(out.clips).length + ' clips, ' + Object.values(out.clips).reduce((s, c) => s + (c.picture?.cuts || []).filter((k) => k.hand).length, 0) + ' hand labels'); process.exit(0);
}
