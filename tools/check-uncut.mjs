#!/usr/bin/env node
// Is a video one unbroken shot? Read at 30 a second as the small 24 x 24 pictures; for each of the four measures of a picture's change (grey movement, colour change, the biggest change in one
// part of the screen, the grey histogram) a hard cut is a spike far above the level around it. A file is clean when no picture's change is more than SPIKE times the middle value of the
// 31 around it (and over a small floor), in any of the four. Prints the biggest spikes, with their time. Numbers only: no picture is looked at.
//   node tools/check-uncut.mjs <folder> [--maxsec=240] [--spike=4.5]
import fs from 'node:fs';
import path from 'node:path';
import { findFfmpeg } from './build-clips.mjs';
import { readSource } from './make-trainclips.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
export function spikes(buf, frames, spike = 4.5) {
  const N = 24 * 24 * 3, G = (i) => { const g = new Float32Array(576); for (let k = 0; k < 576; k++) g[k] = 0.299 * buf[i * N + k * 3] + 0.587 * buf[i * N + k * 3 + 1] + 0.114 * buf[i * N + k * 3 + 2]; return g; };
  const d = (x, y) => { let s = 0; for (let k = 0; k < 576; k++) s += Math.abs(x[k] - y[k]); return s / 576; };
  const all = Array.from({ length: frames }, (_, i) => G(i)), step = all.map((g, i) => (i ? d(g, all[i - 1]) : 0)), out = [];
  for (let i = 3; i < frames - 4; i++) {
    if (step[i] <= 6) continue;
    const w = []; for (let j = Math.max(1, i - 45); j <= Math.min(frames - 1, i + 45); j++) if (j !== i && step[j] > 0.25) w.push(step[j]);       // the pictures that are repeats (a 24 a second source read at 30) are left out of the level
    w.sort((p, q) => p - q); const med = Math.max(1, w.length ? w[w.length >> 1] : 1), side = Math.max(step[i - 1], step[i + 1], step[i - 2], step[i + 2]);
    const hold = d(all[i - 2], all[i + 3]);                                           // still different 3 pictures later: the picture did not just flash and come back
    if (step[i] > spike * med && step[i] > 2.5 * side && hold > 0.6 * step[i]) out.push({ at: i, measure: 'jump', value: +step[i].toFixed(1), ratio: +(step[i] / med).toFixed(1) });
  }
  return out.sort((a, b) => b.ratio - a.ratio);
}
if (/[\\/]check-uncut\.mjs$/.test(process.argv[1] || '')) {
  const dir = process.argv[2], ffmpeg = findFfmpeg(arg('ffmpeg')), maxsec = Number(arg('maxsec', 240)), spike = Number(arg('spike', 4.5)), report = {};
  for (const f of fs.readdirSync(dir).sort()) {
    if (!/\.(mp4|webm|mkv|mov|avi|m4v|ogg|ogv)$/i.test(f)) continue;
    const s = readSource(ffmpeg, { name: f, input: ['-i', path.join(dir, f)] }, maxsec), sp = spikes(s.buf, s.frames, spike);
    // one cut shows in several measures at the same picture: count each picture once
    const pics = [...new Map([...sp, ...s.cutsAt.map((c) => ({ at: c, measure: 'finder', value: 0, ratio: 0 }))].map((x) => [x.at, x])).values()];       // the cuts the cut finder sees count too: the check is strict
    report[f] = { frames: s.frames, secs: +(s.frames / 30).toFixed(1), ownCuts: s.cutsAt.length, spikes: pics.slice(0, 6).map((x) => `${(x.at / 30).toFixed(2)}s ${x.measure} x${x.ratio}`), clean: pics.length === 0 };
    console.log(`${report[f].clean ? 'CLEAN ' : 'CUTS? '} ${f.slice(0, 60).padEnd(60)} ${report[f].secs}s  finder:${s.cutsAt.length}  spikes:${pics.length} ${report[f].spikes.slice(0, 3).join(' | ')}`);
  }
  fs.writeFileSync(path.join(dir, 'uncut-check.json'), JSON.stringify(report, null, 1));
}
