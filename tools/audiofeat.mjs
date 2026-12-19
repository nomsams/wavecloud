#!/usr/bin/env node
// What the sound of a clip does, the way the sound cut fly needs it: 50 times a second, how much new sound starts in four bands (low, low-mid, high-mid, high: spectral flux of the
// beat fly's own analysis, fly/features.js) and how loud it is. Decoded from the ORIGINAL clips (the small copies have no sound), read as numbers only.
// Reads clips/local/clips.full.json for the file names, writes clips/local/audiofeat.json (by clip id, no names; stays in the ignored folder).
//   node tools/audiofeat.mjs [--from=<folder of the originals>] [--ffmpeg=<path>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './build-clips.mjs';
import { clipId } from '../js/clipid.js';
import { RATE, FPS, BANDS, makeAnalyser, allFrames } from '../fly/features.js';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const GROUPS = [[0, 4], [4, 12], [12, 22], [22, 32]];

export function decodeAudio(ffmpeg, file) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0 || !r.stdout.length) return null;
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length - (r.stdout.length % 4)));
}

/** @returns { fps, flux: [4][frames] (new sound per band group: rise of the log spectrum, summed), level: [frames] } */
export function onsets(analyse, pcm) {
  const fr = allFrames(analyse, pcm), n = fr.length / BANDS, flux = GROUPS.map(() => new Float32Array(n)), level = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    GROUPS.forEach(([a, b], g) => { let s = 0; for (let j = a; j < b; j++) { const d = fr[k * BANDS + j] - (k ? fr[(k - 1) * BANDS + j] : 0); if (d > 0) s += d; } flux[g][k] = s; });
    let e = 0; for (let j = 0; j < BANDS; j++) e += fr[k * BANDS + j]; level[k] = e / BANDS;
  }
  return { fps: FPS, flux, level };
}

/** the sound around every picture, as extra inputs for the cut fly: the most new sound in each band (and the biggest rise of the loudness) from 60 ms before the picture to 100 ms after it
 *  (cuts sit at new sound a little before to a little after the picture where the clip's author put them). @param a onsets() or what audiofeat.json holds, @param times the pictures' times in ms */
export function soundAt(a, times) {
  const lv = a.level, rise = Float64Array.from(lv, (v, i) => Math.max(0, v - (i ? lv[i - 1] : v))), series = [...a.flux, rise];
  return series.map((s) => Float64Array.from(times, (t) => {
    const from = Math.max(0, Math.round(((t - 60) / 1000) * a.fps)), to = Math.min(s.length - 1, Math.round(((t + 100) / 1000) * a.fps)); let m = 0;
    for (let k = from; k <= to; k++) if (s[k] > m) m = s[k]; return m * 10;
  }));
}

if (/[\\/]audiofeat\.mjs$/.test(process.argv[1] || '')) {
  const ffmpeg = findFfmpeg(arg('ffmpeg')), from = arg('from', path.join(os.homedir(), 'Downloads', 'visualdj', 'downloads'));
  const analyse = makeAnalyser(JSON.parse(fs.readFileSync(new URL('../fly/mel.json', import.meta.url), 'utf8')));
  const db = JSON.parse(fs.readFileSync(new URL('../clips/local/clips.full.json', import.meta.url), 'utf8')).clips, out = {};
  const r3 = (a) => Array.from(a, (x) => Math.round(x * 1000) / 1000);
  for (const id of Object.keys(db).sort()) {
    const c = db[id], cid = await clipId(id), file = path.join(from, c.file);
    if (!fs.existsSync(file)) { console.log(`  ${cid}: no file`); continue; }
    const pcm = decodeAudio(ffmpeg, file); if (!pcm) { console.log(`  ${cid}: no sound`); continue; }
    const o = onsets(analyse, pcm); out[cid] = { fps: o.fps, flux: o.flux.map(r3), level: r3(o.level) };
    console.log(`  ${cid}: ${(pcm.length / RATE).toFixed(1)} s of sound, ${o.level.length} frames`);
  }
  fs.writeFileSync(new URL('../clips/local/audiofeat.json', import.meta.url), JSON.stringify(out));
  console.log(`${Object.keys(out).length} clips with sound`);
}
