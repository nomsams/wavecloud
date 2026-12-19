// node tools/try-grids.mjs   - what js/clipgrid.js finds in each GIF of gifs/ by looking at the picture alone
import { readFileSync } from 'node:fs';
import { decodeGif } from '../js/gifdecode.js';
import { cumulative, motionOf, impactOf } from '../js/giftime.js';
import { gridFromImpacts, makeRhythm, loopBeats } from '../js/clipgrid.js';

const dir = new URL('../gifs/', import.meta.url), list = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')).gifs;
function tiny(rgba, w, h) {
  const out = new Uint8Array(576);
  for (let ty = 0; ty < 24; ty++) for (let tx = 0; tx < 24; tx++) {
    const x0 = Math.floor((tx * w) / 24), x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * w) / 24)), y0 = Math.floor((ty * h) / 24), y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * h) / 24));
    let s = 0, c = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * w + x) * 4, a = rgba[o + 3] / 255; s += (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) * a + 128 * (1 - a); c++; }
    out[ty * 24 + tx] = s / c;
  }
  return out;
}
for (const g of list) {
  const luma = [], delays = [];
  await decodeGif(new Uint8Array(readFileSync(new URL(g.file, dir))), (rgba, i, ms, w, h) => { luma.push(tiny(rgba, w, h)); delays.push(ms); });
  const cum = cumulative(delays), total = cum[delays.length], imp = impactOf(motionOf(luma));
  const hits = Array.from(imp, (w, i) => ({ t: cum[i], w }));
  const grid = gridFromImpacts(hits, { loopMs: total });
  if (!grid) { console.log(g.name.padEnd(36), 'nothing found'); continue; }
  const r = makeRhythm(grid, total, hits, 'visual');
  console.log(g.name.slice(0, 36).padEnd(37), `${(total / 1000).toFixed(2)} s`.padStart(8), `${Math.round(60000 / grid.period)} BPM`.padStart(9), `${Math.round(loopBeats(r))} beats`.padStart(9), `strength ${grid.strength.toFixed(2)}`);
}
