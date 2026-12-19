// node tools/score-gifs.mjs [gifs/hits.json]
// Scores the ways js/giftime.js has of choosing the hit frames of a GIF against the frames YOU marked (tools/label-gifs.html).
// For every GIF the number of hits you marked is the number asked for; a method is good when its marks land where yours are.
// Error = time from each of your hits to the nearest hit the method chose, going round the loop (ms). "within 60 ms" is about one frame.
import { readFileSync, existsSync } from 'node:fs';
import { decodeGif } from '../js/gifdecode.js';
import { cumulative, motionOf, impactOf, suggestMarks } from '../js/giftime.js';

const file = process.argv[2] || new URL('../gifs/hits.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
if (!existsSync(file)) { console.error('No marks yet: run  node tools/serve.mjs 8089  and mark the GIFs at http://localhost:8089/tools/label-gifs.html'); process.exit(1); }
const hits = JSON.parse(readFileSync(file, 'utf8')).gifs;
const dir = new URL('../gifs/', import.meta.url);

/** the grey 24 x 24 picture of a frame, as the app makes it (see-through parts count as mid grey) */
function tiny(rgba, w, h) {
  const out = new Uint8Array(576);
  for (let ty = 0; ty < 24; ty++) for (let tx = 0; tx < 24; tx++) {
    const x0 = Math.floor((tx * w) / 24), x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * w) / 24)), y0 = Math.floor((ty * h) / 24), y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * h) / 24));
    let s = 0, c = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * w + x) * 4, a = rgba[o + 3] / 255, l = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
      s += l * a + 128 * (1 - a); c++;
    }
    out[ty * 24 + tx] = s / c;
  }
  return out;
}
/** at most 160 frames, as the app keeps them (every other frame dropped, its time given to the one before) */
function thin(luma, delays) {
  let kept = luma.map((l, i) => ({ l, ms: delays[i] }));
  while (kept.length > 160) { const t = []; for (let k = 0; k < kept.length; k += 2) t.push({ l: kept[k].l, ms: kept[k].ms + (kept[k + 1]?.ms || 0) }); kept = t; }
  return kept;
}

const METHODS = {
  'even grid (no picture)': () => null,
  'old: fastest frame': (m) => m,
  'impact 0.3': (m) => impactOf(m, 0.3),
  'impact 0.6 (now)': (m) => impactOf(m, 0.6),
  'impact 0.8': (m) => impactOf(m, 0.8),
  'impact only': (m) => impactOf(m, 1),
};
const rows = Object.fromEntries(Object.keys(METHODS).map((k) => [k, { err: [], in60: 0, in100: 0, n: 0 }]));
const per = [];

for (const [name, h] of Object.entries(hits)) {
  if (!h.hitMs?.length || !existsSync(new URL(name, dir))) continue;
  const luma = [], delays = [];
  await decodeGif(new Uint8Array(readFileSync(new URL(name, dir))), (rgba, i, ms, w, hh) => { luma.push(tiny(rgba, w, hh)); delays.push(ms); });
  const kept = thin(luma, delays), cum = cumulative(kept.map((k) => k.ms)), total = cum[kept.length];
  const motion = motionOf(kept.map((k) => k.l)), line = { name };
  for (const [label, make] of Object.entries(METHODS)) {
    const marks = suggestMarks(kept.length, h.hitMs.length, make(motion)).map((f) => cum[f]);
    const errs = h.hitMs.map((t) => Math.min(...marks.map((m) => { const d = Math.abs(m - t); return Math.min(d, total - d); })));
    const r = rows[label];
    r.err.push(...errs); r.n += errs.length; r.in60 += errs.filter((e) => e <= 60).length; r.in100 += errs.filter((e) => e <= 100).length;
    line[label] = Math.round(errs.reduce((a, b) => a + b, 0) / errs.length);
  }
  per.push(line);
}
if (!per.length) { console.error('There are marks for no GIF yet (a GIF with no hits is skipped).'); process.exit(1); }
const pad = (s, n) => String(s).padEnd(n), num = (s, n) => String(s).padStart(n);
console.log(`\n${per.length} GIFs, ${rows['even grid (no picture)'].n} hits marked\n`);
console.log(pad('method', 26) + num('mean error', 12) + num('median', 9) + num('≤ 60 ms', 9) + num('≤ 100 ms', 10));
for (const [label, r] of Object.entries(rows)) {
  const sorted = [...r.err].sort((a, b) => a - b);
  console.log(pad(label, 26) + num(Math.round(r.err.reduce((a, b) => a + b, 0) / r.n) + ' ms', 12) + num(Math.round(sorted[Math.floor(sorted.length / 2)]) + ' ms', 9) + num(Math.round((100 * r.in60) / r.n) + ' %', 9) + num(Math.round((100 * r.in100) / r.n) + ' %', 10));
}
console.log('\nmean error per GIF (ms):');
for (const l of per) console.log(pad(l.name.slice(0, 34), 36) + Object.keys(METHODS).map((k) => num(l[k], 6)).join(''));
console.log('columns: ' + Object.keys(METHODS).join(' | '));
