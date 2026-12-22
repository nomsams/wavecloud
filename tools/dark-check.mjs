#!/usr/bin/env node
// The cut fly and the black fly together, on your clips, against your labels: either alone, and both as an OR (a mark of either one counts; marks of the two that are within 0.15 s are one).
// Reads clips/local/label-review.json (the cut fly's marks as the swarm drew them left out of training, node tools/label-review.mjs) and clips/local/<black>-marks.json (node train/blackfly.mjs).
//   node tools/dark-check.mjs [--black=black]
import fs from 'node:fs';
const dir = new URL('../clips/local/', import.meta.url), arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const review = JSON.parse(fs.readFileSync(new URL('label-review.json', dir), 'utf8')).clips, black = JSON.parse(fs.readFileSync(new URL(arg('black', 'black') + '-marks.json', dir), 'utf8')).clips, TOL = 0.15;
const GATE = new Set(['cb8cbd', 'c2fc5f']);                                   // clips where the black dips are not cuts by your labels (a gate effect)
function match(det, truth) { const used = new Set(); let tp = 0; for (const t of det) { let bi = -1, bd = 1e9; truth.forEach((l, i) => { if (used.has(i)) return; const e = Math.abs(l - t); if (e <= TOL && e < bd) { bd = e; bi = i; } }); if (bi >= 0) { used.add(bi); tp++; } } return { tp, fp: det.length - tp, fn: truth.length - tp }; }
const sum = (rows) => rows.reduce((a, r) => ({ tp: a.tp + r.tp, fp: a.fp + r.fp, fn: a.fn + r.fn }), { tp: 0, fp: 0, fn: 0 });
const line = (name, t) => { const p = t.tp / Math.max(1, t.tp + t.fp), r = t.tp / Math.max(1, t.tp + t.fn); console.log(`  ${name.padEnd(26)} P ${p.toFixed(2)} R ${r.toFixed(2)} F1 ${(2 * p * r / Math.max(1e-9, p + r)).toFixed(3)}  (wrong ${t.fp}, missed ${t.fn})`); };
const rows = review.filter((c) => black[c.id]).map((c) => { const truth = c.timeline.labels.map((l) => l.t), fly = c.timeline.fly.map((f) => f.t), bl = black[c.id].marks, both = [...fly]; for (const t of bl) if (!fly.some((f) => Math.abs(f - t) <= TOL)) both.push(t);
  return { id: c.id.slice(0, 6), cut: match(fly, truth), black: match(bl, truth), or: match(both, truth), blackMarks: bl.length }; });
for (const [title, set] of [['all clips', rows], ['without the gate clips (' + [...GATE].join(', ') + ')', rows.filter((r) => !GATE.has(r.id))], ['gate clips only', rows.filter((r) => GATE.has(r.id))]]) {
  console.log(title + ` (${set.length} clips)`); line('cut fly', sum(set.map((r) => r.cut))); line('black fly', sum(set.map((r) => r.black))); line('cut OR black', sum(set.map((r) => r.or)));
}
console.log('per clip with black marks: id, black marks, on a label, cut fly missed -> missed with both');
for (const r of rows) if (r.blackMarks) console.log(' ', r.id, r.blackMarks, r.black.tp, r.cut.fn, '->', r.or.fn, '  wrong', r.cut.fp, '->', r.or.fp);
