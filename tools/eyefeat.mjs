#!/usr/bin/env node
// What two eyes see, for the cut fly: every picture of a clip as 6 x 6 colour (108 numbers, the 24 x 24 picture averaged in 4 x 4 blocks), at the clip's own frame rate. The fly's two eyes are then
// picture i - 1 and picture i, and it decides from them whether a cut lies between (train/cuteyes.mjs). Reads the small copies like tools/nativefeat.mjs and writes clips/local/eye/<id>.bin (frames x 108 bytes,
// by clip id, no names; ignored folder). Numbers only: no picture is ever shown or kept in a viewable form.
//   node tools/eyefeat.mjs [--from=<folder of the small copies>] [--ffmpeg=<path>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findFfmpeg } from './build-clips.mjs';
import { clipId } from '../js/clipid.js';
import { decode } from './picfeat.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
/** frames of 24 x 24 rgb -> Uint8Array(frames * 108): 6 x 6 cells of 4 x 4 pixels, rgb */
export function eyesOf(buf, frames) {
  const N = 24 * 24 * 3, out = new Uint8Array(frames * 108);
  for (let f = 0; f < frames; f++) for (let cy = 0; cy < 6; cy++) for (let cx = 0; cx < 6; cx++) for (let c = 0; c < 3; c++) {
    let s = 0; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) s += buf[f * N + ((cy * 4 + y) * 24 + cx * 4 + x) * 3 + c];
    out[f * 108 + (cy * 6 + cx) * 3 + c] = Math.round(s / 16);
  }
  return out;
}
if (/[\\/]eyefeat\.mjs$/.test(process.argv[1] || '')) {
  const ffmpeg = findFfmpeg(arg('ffmpeg')), from = arg('from', path.join(os.homedir(), 'Downloads', 'visualdj', 'small')), N = 24 * 24 * 3, dir = new URL('../clips/local/eye/', import.meta.url);
  fs.mkdirSync(dir, { recursive: true });
  const db = JSON.parse(fs.readFileSync(new URL('../clips/local/clips.full.json', import.meta.url), 'utf8')).clips, nf = JSON.parse(fs.readFileSync(new URL('../clips/local/nativefeat.json', import.meta.url), 'utf8')); let n = 0, bad = 0;
  for (const id of Object.keys(db).sort()) {
    const c = db[id], file = path.join(from, c.file.replace(/\.[^.]+$/, '') + '.mp4'), cid = await clipId(id);
    if (!c.picture || !fs.existsSync(file)) continue;
    const buf = decode(ffmpeg, file), frames = Math.floor(buf.length / N), ok = nf[cid] && nf[cid].frames === frames; if (!ok) bad++;
    fs.writeFileSync(new URL(`${cid}.bin`, dir), eyesOf(buf, frames)); n++; console.log(`  ${cid}: ${frames} frames${ok ? '' : '  (does not match nativefeat!)'}`);
  }
  console.log(`${n} clips, ${bad} that do not match nativefeat`);
}
