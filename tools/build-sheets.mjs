#!/usr/bin/env node
// Makes clips/local/sheets.pack: the small pictures of every clip, ready, in ONE file. Upload that one file to your own Dropbox, make a link for it and give the link to
// tools/dropbox-list.mjs (--sheets=<link>); the app then installs the pictures of each clip from it instead of playing every video through (4 to 14 seconds of decoding per
// clip, on a phone, every time a clip comes in). It is made from the same clips (the small copies) and the same rhythms (clips/clips.json) the app uses, in the same way as
// js/clipvideo.js (light mode: 240 px, at most 100 pictures at most 20 a second, between the rhythm's in and out), so the app can use it as it is.
//   node tools/build-sheets.mjs [--from=<folder of the small copies>] [--out=clips/local/sheets.pack] [--only=<part of a name>]
// The pack holds pictures of your clips: keep it out of the repo (clips/local/ is ignored by git) and upload it to your own Dropbox only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findFfmpeg } from './build-clips.mjs';
import { parseProbe } from './lib/clipbuild.mjs';
import { clipId } from '../js/clipid.js';
import { clipRhythm } from '../js/clipgrid.js';
import { cumulative, motionOf, impactOf } from '../js/giftime.js';
import { makePack } from '../js/framedb.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
export const LIGHT = { maxSide: 240, maxFrames: 100, maxFps: 20 };

/** which pictures: from, how many, how far apart (the same arithmetic as readVideoLoop) */
export function planOf(rhythm, durationMs, W, H, { maxSide, maxFrames, maxFps } = LIGHT) {
  const from = Math.max(0, rhythm.in), to = Math.min(durationMs, rhythm.out), len = Math.max(100, to - from);
  const fps = Math.min(maxFps, (maxFrames * 1000) / len), step = 1000 / fps, count = Math.max(2, Math.floor(len / step));
  const scale = Math.min(1, maxSide / Math.max(W, H));
  return { from, len, fps, step, count, w: Math.max(1, Math.round(W * scale)), h: Math.max(1, Math.round(H * scale)) };
}

function run(ffmpeg, args, maxBuffer = 1 << 28) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer });
  if (r.status !== 0) throw new Error((r.stderr || '').toString().slice(0, 300) || 'ffmpeg failed');
  return r.stdout;
}

async function main() {
  const ffmpeg = findFfmpeg(arg('ffmpeg'));
  if (!ffmpeg) { console.error('ffmpeg was not found (winget install Gyan.FFmpeg).'); process.exit(1); }
  const vdj = path.join(os.homedir(), 'Downloads', 'visualdj'), from = path.resolve(arg('from', fs.existsSync(path.join(vdj, 'small')) ? path.join(vdj, 'small') : path.join(vdj, 'downloads')));
  const out = path.resolve(ROOT, arg('out', 'clips/local/sheets.pack')), only = (arg('only') || '').toLowerCase();
  const side = JSON.parse(fs.readFileSync(path.join(ROOT, 'clips', 'clips.json'), 'utf8')).clips;
  const files = fs.readdirSync(from).filter((f) => /\.(mp4|webm|mov|m4v)$/i.test(f) && f.toLowerCase().includes(only)).sort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-sheets-')), heads = [], images = [];
  let skipped = 0;
  for (const f of files) {
    const file = path.join(from, f), c = side[await clipId(f)];
    if (!c) { console.log(`${f}: not in clips/clips.json, skipped`); skipped++; continue; }
    const t0 = Date.now(), info = parseProbe(spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '');
    const W = info.w || c.w, H = info.h || c.h, dur = info.durationMs || c.duration;
    const r = clipRhythm(c), p = planOf(r, dur, W, H);
    const src = ['-ss', (p.from / 1000).toFixed(3), '-t', ((p.count * p.step) / 1000 + 0.001).toFixed(3), '-i', file];
    // the 24 x 24 pictures the motion is made from (the same grey as the page's: 0.299 R + 0.587 G + 0.114 B)
    const raw = run(ffmpeg, [...src, '-vf', `fps=${p.fps},scale=24:24:flags=area,format=rgb24`, '-f', 'rawvideo', '-']);
    const n = Math.min(p.count, Math.floor(raw.length / 1728));
    if (n < 2) { console.log(`${f}: only ${n} pictures, skipped`); skipped++; continue; }
    const luma = Array.from({ length: n }, (_, i) => { const o = new Uint8Array(576); for (let k = 0; k < 576; k++) { const q = i * 1728 + k * 3; o[k] = 0.299 * raw[q] + 0.587 * raw[q + 1] + 0.114 * raw[q + 2]; } return o; });
    const cols = Math.min(n, 10), rows = Math.ceil(n / cols), img = path.join(tmp, 'sheet.webp');
    run(ffmpeg, [...src, '-vf', `fps=${p.fps},scale=${p.w}:${p.h}:flags=lanczos,tile=${cols}x${rows}`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', '-y', img]);
    const bytes = new Uint8Array(fs.readFileSync(img));
    heads.push({ id: await clipId(f), in: r.in, out: r.out, size: fs.statSync(file).size, n, cols, w: p.w, h: p.h, cum: Array.from(cumulative(new Array(n).fill(p.step)), (v) => +v.toFixed(3)),
      motion: Array.from(impactOf(motionOf(luma)), (v) => +v.toFixed(4)), totalMs: +(n * p.step).toFixed(3), t0: p.from, type: 'image/webp' });
    images.push(bytes);
    console.log(`${f.slice(0, 22).padEnd(22)} ${n} pictures ${p.w}x${p.h} from ${(p.from / 1000).toFixed(1)} s, ${(bytes.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  if (!heads.length) { console.error('Nothing made.'); process.exit(1); }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const pack = makePack(heads, images); fs.writeFileSync(out, pack);
  console.log(`\n${heads.length} sheets${skipped ? `, ${skipped} skipped` : ''}, ${(pack.length / 1048576).toFixed(1)} MB -> ${out}`);
}
if (/[\\/]build-sheets\.mjs$/.test(process.argv[1] || '')) main();
