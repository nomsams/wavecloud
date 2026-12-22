#!/usr/bin/env node
// The clips with the labels and the fly's marks on one timeline (node tools/label-review.mjs makes it for tools/label-review.html), and a list of the places where the cut fly and your labels disagree, to go through in tools/label-review.html (the fly's marks where you have no label; your labels where the fly
// found nothing), per clip, the clips with most disagreements first. Reads the curves node train/cutswarm.mjs --mode=div --fold=k wrote (clips/local/swarm-div-a-k.json: every clip as the
// swarm saw it when it was left out of its training). Writes clips/local/label-review.json (real file names: stays on this computer, not in git).
//   node tools/label-review.mjs
import fs from 'node:fs';
import { clipId } from '../js/clipid.js';
process.argv.push('--native');
const { loadClips, match, score, add } = await import('../train/cutfly.mjs');
const { pickPeaks } = await import('../fly/eye.js');
const dir = new URL('../clips/local/', import.meta.url), clips = loadClips(), byId = Object.fromEntries(clips.map((c) => [c.id, c]));
const pub = JSON.parse(fs.readFileSync(new URL('../clips/clips.full.json', import.meta.url), 'utf8')).clips;
const names = JSON.parse(fs.readFileSync(new URL('clips.full.json', dir), 'utf8')).clips, fileOf = {};
for (const f of Object.keys(names)) fileOf[await clipId(f)] = f;
const LEVELS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96];
const lg = (p) => Math.log(Math.max(1e-4, Math.min(1 - 1e-4, p)) / (1 - Math.max(1e-4, Math.min(1 - 1e-4, p)))), sig = (z) => 1 / (1 + Math.exp(-z));
const mix = (c, K) => Float64Array.from(c.curves[0], (_, i) => sig(c.curves.slice(0, K).reduce((s, q) => s + lg(q[i]), 0) / K));
const med = (a) => { const s = Float64Array.from(a).sort(); return s[s.length >> 1] || 0; };
const out = [];
for (let k = 0; k < 5; k++) {
  const fd = JSON.parse(fs.readFileSync(new URL(`swarm-div-a-${k}.json`, dir), 'utf8')), tr = fd.clips.filter((c) => c.train);
  let bl = 0.5, bf = -1; for (const L of LEVELS) { const f = score(tr.reduce((a, c) => add(a, match(pickPeaks(mix(c, 5), L), c.y)), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } }
  for (const c of fd.clips.filter((c) => !c.train).map((c0) => ({ ...c0, y: Array.from(byId[c0.id].y, (q, i) => (q ? i : -1)).filter((i) => i >= 0) }))) {      // the labels as they are now (after a review), the curves as the swarm drew them
    const r = byId[c.id], m = r.m, found = pickPeaks(mix(c, 5), bl), cuts = pub[c.id].picture.cuts, TOL = Math.max(2, Math.round(150 / r.step)), near = (a, b) => a.some((x) => Math.abs(x - b) <= TOL);
    const ratio = (i) => +(m[i] / (med(m.slice(Math.max(0, i - 12), i + 13)) + 0.5)).toFixed(1), items = [];
    for (const d of found) if (!near(c.y, d)) items.push({ kind: 'extra', t: +(d * r.step / 1000).toFixed(3), jump: ratio(d) });
    for (const l of c.y) if (!near(found, l)) {
      let best = null; for (const q of cuts) if (!best || Math.abs(q.t - l * r.step) < Math.abs(best.t - l * r.step)) best = q;
      items.push({ kind: 'missed', t: +(l * r.step / 1000).toFixed(3), cutT: best.t, hand: !!best.hand, jump: ratio(l) });
    }
    items.sort((a, b) => a.t - b.t);
    const near1 = (xs, i) => xs.some((x) => Math.abs(x - i) <= TOL), lab = [];                                                                // for the timeline: every label and every mark, with whether the other side has one there
    for (const l of c.y) { let best = null; for (const q of cuts) if (!best || Math.abs(q.t - l * r.step) < Math.abs(best.t - l * r.step)) best = q; lab.push({ t: +(best.t / 1000).toFixed(3), cutT: best.t, hand: !!best.hand, ok: near1(found, l) }); }
    out.push({ timeline: { labels: lab, fly: found.map((d) => ({ t: +(d * r.step / 1000).toFixed(3), ok: near1(c.y, d) })), jump: Array.from(m, (_, i) => ratio(i)) }, id: c.id, file: fileOf[c.id], fms: +r.step.toFixed(3), secs: +(r.m.length * r.step / 1000).toFixed(1), labels: c.y.length, extra: items.filter((i) => i.kind === 'extra').length, missed: items.filter((i) => i.kind === 'missed').length, items });
  }
}
out.sort((a, b) => b.items.length - a.items.length);
fs.writeFileSync(new URL('label-review.json', dir), JSON.stringify({ made: new Date().toISOString().slice(0, 10), clips: out }));
console.log(`${out.length} clips, ${out.reduce((s, c) => s + c.extra, 0)} marks without a label, ${out.reduce((s, c) => s + c.missed, 0)} labels the fly missed -> clips/local/label-review.json`);
for (const c of out) console.log(' ', c.id.slice(0, 6), c.file ? '' : '(file name unknown)', `${c.extra} extra, ${c.missed} missed, of ${c.labels} labels`);
