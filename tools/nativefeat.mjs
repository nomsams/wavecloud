#!/usr/bin/env node
// Every picture of a clip, not the lab's 24 a second: the motion (the lab's measure, mean grey step at 24 x 24) of EVERY frame of the small copy, with the time of each frame.
// For the cut fly at the clip's own frame rate (node train/cutfly.mjs --cv --native). Reads clips/local/clips.full.json for the file names, writes clips/local/nativefeat.json (by clip id).
//   node tools/nativefeat.mjs [--from=<folder of the small copies>] [--ffmpeg=<path>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findFfmpeg } from './build-clips.mjs';
import { clipId } from '../js/clipid.js';
import { decode, measures } from './picfeat.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
if (/[\\/]nativefeat\.mjs$/.test(process.argv[1] || '')) {
  const ffmpeg = findFfmpeg(arg('ffmpeg')), from = arg('from', path.join(os.homedir(), 'Downloads', 'visualdj', 'small')), N = 24 * 24 * 3;
  const db = JSON.parse(fs.readFileSync(new URL('../clips/local/clips.full.json', import.meta.url), 'utf8')).clips, out = {};
  for (const id of Object.keys(db).sort()) {
    const c = db[id], file = path.join(from, c.file.replace(/\.[^.]+$/, '') + '.mp4'), cid = await clipId(id);
    if (!c.picture || !fs.existsSync(file)) continue;
    const buf = decode(ffmpeg, file), frames = Math.floor(buf.length / N), fms = (c.duration || 0) / frames;
    const m = measures(buf, Array.from({ length: frames }, (_, i) => i));
    out[cid] = { frames, fms: Math.round(fms * 1000) / 1000, motion: Array.from(m.motion, (x) => Math.round(x * 100) / 100) };
    console.log(`  ${cid}: ${frames} frames, ${(1000 / fms).toFixed(2)} a second`);
  }
  fs.writeFileSync(new URL('../clips/local/nativefeat.json', import.meta.url), JSON.stringify(out));
  console.log(`${Object.keys(out).length} clips`);
}
