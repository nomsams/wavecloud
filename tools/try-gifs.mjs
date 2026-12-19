// Decodes every GIF in a folder with js/gifdecode.js and prints what it found (a check for the beat retimer: node tools/try-gifs.mjs <folder>)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeGif } from '../js/gifdecode.js';
import { pickLoopBeats, cumulative, motionOf, suggestMarks } from '../js/giftime.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/try-gifs.mjs <folder with gifs>'); process.exit(1); }
for (const name of readdirSync(dir).filter((f) => /\.gif$/i.test(f))) {
  const t0 = performance.now();
  const luma = [];
  try {
    const info = await decodeGif(new Uint8Array(readFileSync(join(dir, name))), (rgba, i, ms, w, h) => {
      { const g = new Uint8Array(256); for (let k = 0; k < 256; k++) { const x = ((k % 16) * w / 16) | 0, y = (((k / 16) | 0) * h / 16) | 0, o = (y * w + x) * 4; g[k] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]; } luma.push(g); }
    });
    const motion = motionOf(luma), cum = cumulative(info.delays);
    const loop = pickLoopBeats(info.totalMs, 60 / 120);
    const marks = suggestMarks(info.count, Math.max(1, loop), motion);
    console.log(`${name.slice(0, 38).padEnd(38)} ${info.width}x${info.height} ${String(info.count).padStart(4)} frames ${(info.totalMs / 1000).toFixed(2).padStart(6)} s  @120 BPM: ${loop} beats, marks ${marks.join(',')}  (${Math.round(performance.now() - t0)} ms)`);
  } catch (e) { console.log(`${name}: FAILED ${e.message}`); }
}
