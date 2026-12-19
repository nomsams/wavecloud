#!/usr/bin/env node
// Extra picture inputs for the cut fly, measured the way the lab sees a clip: every sampled picture of a clip as 24 x 24 colour (the lab's SIDE), then per picture
//   motion (mean grey step, as the lab stores it), chroma (mean colour step with the grey taken out), block (the biggest change of any 4 x 4 block of the picture, so a cut
//   that changes one part of the screen still shows), hist (how much the grey histogram moved)
// Reads the small copies (tools/convert-clips.mjs) of the clips in clips/local/clips.full.json by file name and the picture times the lab stored. Writes clips/local/picfeat.json
// (by clip id, no names; it stays in the ignored folder). Prints how well its motion agrees with the lab's, so a wrong pairing of times shows up.
//   node tools/picfeat.mjs [--from=<folder of the small copies>] [--ffmpeg=<path>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './build-clips.mjs';
import { clipId } from '../js/clipid.js';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const SIDE = 24, N = SIDE * SIDE;

export function decode(ffmpeg, file) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-vf', `scale=${SIDE}:${SIDE}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error('ffmpeg: ' + String(r.stderr).slice(0, 200));
  return r.stdout;
}
const grey = (buf, off) => { const g = new Float32Array(N); for (let i = 0; i < N; i++) g[i] = 0.299 * buf[off + i * 3] + 0.587 * buf[off + i * 3 + 1] + 0.114 * buf[off + i * 3 + 2]; return g; };

/** the four measures of every picture against the one before it (the first against the last, as the lab does it) */
export function measures(buf, picks) {
  const n = picks.length, out = { motion: new Float32Array(n), chroma: new Float32Array(n), block: new Float32Array(n), hist: new Float32Array(n) };
  const G = picks.map((p) => grey(buf, p * N * 3)), H = G.map((g) => { const h = new Float32Array(16); for (const v of g) h[Math.min(15, v >> 4)]++; return h.map((x) => x / N); });
  for (let i = 0; i < n; i++) {
    const j = i ? i - 1 : n - 1, a = G[i], b = G[j], pa = picks[i] * N * 3, pb = picks[j] * N * 3;
    let m = 0, c = 0; const blocks = new Float32Array(36);
    for (let k = 0; k < N; k++) {
      const d = Math.abs(a[k] - b[k]); m += d; blocks[(Math.floor(k / SIDE / 4)) * 6 + Math.floor((k % SIDE) / 4)] += d / 16;
      for (let ch = 0; ch < 3; ch++) c += Math.abs((buf[pa + k * 3 + ch] - a[k]) - (buf[pb + k * 3 + ch] - b[k]));
    }
    let hd = 0; for (let q = 0; q < 16; q++) hd += Math.abs(H[i][q] - H[j][q]);
    out.motion[i] = m / N; out.chroma[i] = c / (N * 3); out.block[i] = Math.max(...blocks); out.hist[i] = hd * 50;
  }
  return out;
}
const corr = (x, y) => { const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sx * sy || 1); };

if (/[\\/]picfeat\.mjs$/.test(process.argv[1] || '')) {
  const ffmpeg = findFfmpeg(arg('ffmpeg')), from = arg('from', path.join(os.homedir(), 'Downloads', 'visualdj', 'small'));
  const db = JSON.parse(fs.readFileSync(new URL('../clips/local/clips.full.json', import.meta.url), 'utf8')).clips, out = {};
  for (const id of Object.keys(db).sort()) {
    const c = db[id], p = c.picture; if (!p?.times) continue; const cid = await clipId(id);
    const file = path.join(from, c.file.replace(/\.[^.]+$/, '') + '.mp4');
    if (!fs.existsSync(file)) { console.log(`  ${cid}: no copy`); continue; }
    const buf = decode(ffmpeg, file), frames = Math.floor(buf.length / (N * 3)), fms = (c.duration || 0) / frames;
    let best = null;
    for (const mode of ['floor', 'round']) {
      const picks = p.times.map((t) => Math.max(0, Math.min(frames - 1, mode === 'floor' ? Math.floor((t + 1) / fms) : Math.round(t / fms))));
      const m = measures(buf, picks), r = corr(m.motion, p.motion);
      if (!best || r > best.r) best = { mode, r, m, picks };
    }
    out[cid] = { mode: best.mode, r: Math.round(best.r * 1000) / 1000, step: p.step, chroma: Array.from(best.m.chroma, (x) => Math.round(x * 100) / 100), block: Array.from(best.m.block, (x) => Math.round(x * 100) / 100), hist: Array.from(best.m.hist, (x) => Math.round(x * 100) / 100), motion: Array.from(best.m.motion, (x) => Math.round(x * 100) / 100) };
    console.log(`  ${cid}: ${p.times.length} pictures of ${frames} frames, ${best.mode}, agrees with the lab's motion r=${best.r.toFixed(3)}`);
  }
  fs.writeFileSync(new URL('../clips/local/picfeat.json', import.meta.url), JSON.stringify(out));
  const rs = Object.values(out).map((o) => o.r); console.log(`${rs.length} clips, motion agreement: min ${Math.min(...rs).toFixed(3)}, median ${rs.sort((a, b) => a - b)[rs.length >> 1].toFixed(3)}`);
}
