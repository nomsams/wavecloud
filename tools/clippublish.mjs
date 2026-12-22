// What is written when the clip lab saves (and when recut.mjs runs): the whole record with the real file names stays on this computer (clips/local/, not in git); what is
// published (clips/clips.full.json, clips.json, edits.json) has every clip under its id (js/clipid.js), in the order of the ids, and no file name anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { clipId } from '../js/clipid.js';
import { completeRhythm } from '../js/clipgrid.js';

export async function pseudonymize(db) {
  const pairs = []; for (const [name, c] of Object.entries(db.clips)) pairs.push([await clipId(name), c]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const clips = {}; for (const [id, c] of pairs) clips[id] = { ...c, file: id };
  return { version: db.version, clips };
}
export const leanOf = (db) => { const lean = { version: db.version, clips: {} }; for (const [f, c] of Object.entries(db.clips)) { const p = { ...c.picture }; delete p.times; delete p.motion; delete p.impact; delete p.bright; delete p.gap3; delete p.gap6; lean.clips[f] = { ...c, picture: p, sound: { ...c.sound, beats: undefined } }; } return lean; };
export function editsOf(db) {
  const edits = { version: 1, note: 'Set by hand in tools/clip-lab.html (clips by id, see js/clipid.js). Import it in the lab to put it back.', clips: {} };
  for (const [f, c] of Object.entries(db.clips)) {
    const p = c.picture || {};
    if (c.edited || c.checked || c.cutOffset || c.cutMode || c.slow || c.hold || c.mother || (p.cuts || []).some((k) => k.hand)) edits.clips[f] = { checked: c.checked, content: c.content, mother: c.mother, cutMode: c.cutMode, cutOffset: c.cutOffset, slow: c.slow, hold: c.hold, active: c.active, rhythms: c.rhythms, cuts: p.cuts, cutsIgnored: p.cutsIgnored, cutX: p.cutX, cutIso: p.cutIso };
  }
  return edits;
}
export async function publish(root, db) {
  for (const c of Object.values(db.clips)) c.rhythms = (c.rhythms || []).map((r) => completeRhythm(r, c.duration));      // none without a loop
  const dir = path.join(root, 'clips'), NL = String.fromCharCode(10);
  fs.mkdirSync(path.join(dir, 'local'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'local', 'clips.full.json'), JSON.stringify(db) + NL);                       // real names: only here
  const pub = await pseudonymize(db);
  fs.writeFileSync(path.join(dir, 'clips.full.json'), JSON.stringify(pub) + NL);                              // the whole record: what a model would train on
  fs.writeFileSync(path.join(dir, 'clips.json'), JSON.stringify(leanOf(pub)) + NL);                           // the lean one, for the app
  fs.writeFileSync(path.join(dir, 'edits.json'), JSON.stringify(editsOf(pub), null, 1) + NL);                 // only what was set by hand
  return pub;
}
