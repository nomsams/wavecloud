// node tools/clip-compat.mjs [clips/clips.json] [--top=5]
// Which clip can follow which: the LAST picture of one against the FIRST picture of every other (small signatures that tools/clip-lab.html
// saved in clips/clips.json; the videos are not needed). Two readings are made:
//   file edges  the very first and last picture of the file
//   loop edges  the first and last picture of the loop set in the lab (what is shown when the clip is mixed in and out)
// Writes clips/compat.json (for the mixer) and prints, for each clip, the clips that join it best, and how well each loops on itself.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { joinScore } from '../js/clipstyle.js';
import { distanceMatrix, layout, tree, nearest } from '../js/clipmap.js';

const args = process.argv.slice(2), top = Number((args.find((a) => a.startsWith('--top=')) || '--top=4').slice(6));
const file = args.find((a) => !a.startsWith('--')) || new URL('../clips/clips.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
if (!existsSync(file)) { console.error('No clips/clips.json yet: run  node tools/serve.mjs 8089  and press "Scan all" at http://localhost:8089/tools/clip-lab.html'); process.exit(1); }
const clips = Object.values(JSON.parse(readFileSync(file, 'utf8')).clips).sort((a, b) => a.file.localeCompare(b.file));
const name = (c) => c.file.replace(/\.\w+$/, '');
const out = { version: 1, files: clips.map((c) => c.file), file: {}, loop: {}, loops: {} };

for (const [kind, pick] of [['file', (c) => c.edges], ['loop', (c) => c.loopEdges || c.edges]]) {
  clips.forEach((a) => { out[kind][a.file] = {}; clips.forEach((b) => { if (a !== b) out[kind][a.file][b.file] = Math.round(joinScore(pick(a).last, pick(b).first) * 1000) / 1000; }); });
}
clips.forEach((c) => { out.loops[c.file] = { file: Math.round(joinScore(c.edges.last, c.edges.first) * 1000) / 1000, loop: Math.round(joinScore((c.loopEdges || c.edges).last, (c.loopEdges || c.edges).first) * 1000) / 1000 }; });
// where the clips lie in relation to each other (look, pace, tempo, joins): distances, flat positions (about -1..1), the tree of nearest links
const D = distanceMatrix(clips), X = layout(D);
out.map = { weights: 'look .35, pace .2, tempo .15, join .3', pos: Object.fromEntries(clips.map((c, i) => [c.file, X[i].map((v) => Math.round(v * 1000) / 1000)])), tree: tree(D).map(([i, j, d]) => [clips[i].file, clips[j].file, Math.round(d * 1000) / 1000]), nearest: Object.fromEntries(clips.map((c, i) => [c.file, nearest(D, i, 5).map(([j, d]) => [clips[j].file, Math.round((1 - d) * 1000) / 1000])])) };
writeFileSync(new URL('../clips/compat.json', import.meta.url), JSON.stringify(out) + '\n');

console.log(`${clips.length} clips. For each: how well it loops on itself, and which clips follow it best (loop edges, % alike where the last picture meets the next first one)\n`);
for (const a of clips) {
  const best = Object.entries(out.loop[a.file]).sort((x, y) => y[1] - x[1]).slice(0, top);
  console.log(`${name(a).slice(0, 34).padEnd(36)} loops ${String(Math.round(out.loops[a.file].loop * 100)).padStart(3)} %  →  ${best.map(([f, s]) => `${f.replace(/\.\w+$/, '').slice(0, 16)} ${Math.round(s * 100)}`).join(' · ')}`);
}
const all = clips.flatMap((a) => Object.values(out.loop[a.file]));
if (all.length) console.log(`\nmean join ${Math.round((100 * all.reduce((x, y) => x + y, 0)) / all.length)} %, best ${Math.round(100 * Math.max(...all))} %, worst ${Math.round(100 * Math.min(...all))} %  (wrote clips/compat.json)`);
