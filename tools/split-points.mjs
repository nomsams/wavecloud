#!/usr/bin/env node
// Where could a long video be cut? A stream with several songs has no one tempo: the places are where the sound changes (a new song, a dip
// in loudness between two, a different tempo) and where the picture cuts. Numbers only: no picture is looked at.
//   node tools/split-points.mjs <video> [--out=clips/local/split] [--min=8] [--level=1.4] [--export] [--audio] [--sure] [--reuse] [--review=<file>] [--kinds=cut,song,quiet]   (--sure: only the places that are sure: sound change over 2, or seen two ways, or a picture cut)
// Writes <out>/<name>.split.json: the places (time, kind, strength, tempo before and after) and the parts between them with their tempo.
// With --export the parts of at least --min seconds are cut out as small 480-line files in <out>/<name>/ (for training, the folder is git-ignored;
// the parts are cut where the picture cuts too, so a part has no cut of the picture inside it when --kinds=cut,... includes cut, the default).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './build-clips.mjs';
import { readSource } from './make-trainclips.mjs';
import { spikes } from './check-uncut.mjs';
import { rhythmPass } from '../js/dsp.js';
import { bandFrames, audioChanges, quietSpots, splitPoints, partsOf } from '../js/clipsplit.js';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes('--' + k);
const SR = 11025;

export function decodeAudio(ffmpeg, file) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0 || !r.stdout.length) return null;
  const b = r.stdout, n = Math.floor(b.length / 2), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = b.readInt16LE(i * 2) / 32768;
  return x;
}
export function durationOf(ffmpeg, file) {
  const m = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}
/** the tempo of the stretch of `win` seconds around every `hop` seconds: [{ t, bpm, conf }] */
export function tempoTrack(x, win = 20, hop = 10) {
  const out = [];
  for (let t = 0; t + win <= x.length / SR; t += hop) {
    const r = rhythmPass(x.subarray(Math.floor(t * SR), Math.floor((t + win) * SR)), SR);
    out.push({ t: t + win / 2, bpm: r.bpm || 0, conf: r.bpmConf || 0 });
  }
  return out;
}
export function tempoOf(x, from, to) {
  const mid = (from + to) / 2, len = Math.min(40, to - from), a = Math.max(from, mid - len / 2), r = rhythmPass(x.subarray(Math.floor(a * SR), Math.floor((a + len) * SR)), SR);
  return { bpm: r.bpm ? +r.bpm.toFixed(1) : 0, conf: +(r.bpmConf || 0).toFixed(2) };
}

if (/[\\/]split-points\.mjs$/.test(process.argv[1] || '')) {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) { console.error('usage: node tools/split-points.mjs <video> [--out=dir] [--min=8] [--export]'); process.exit(1); }
  const ffmpeg = findFfmpeg(arg('ffmpeg')), out = path.resolve(arg('out', new URL('../clips/local/split', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))), minLen = Number(arg('min', 8)), level = Number(arg('level', 1.4));
  const name = path.basename(file).replace(/\.[^.]+$/, ''), dur = durationOf(ffmpeg, file), t0 = Date.now(), say = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);
  fs.mkdirSync(out, { recursive: true });
  say(`${name}: ${dur.toFixed(0)} s`);
  const review = arg('review', null), reviewed = review ? JSON.parse(fs.readFileSync(review, 'utf8')) : null;      // --review=<file saved by tools/split-review.html>: no analysis, the places you kept
  const x = decodeAudio(ffmpeg, file); say(x ? `sound decoded (${(x.length / SR).toFixed(0)} s)` : 'no sound in this file');
  let changes = [], quiet = [], tempo = [];
  if (x && !reviewed) {
    const { rows, loud } = bandFrames(x, SR); changes = audioChanges(rows, { level, loud }); quiet = quietSpots(loud); tempo = tempoTrack(x);
    say(`sound: ${changes.length} changes, ${quiet.length} quiet spots, tempo read ${tempo.filter((k) => k.conf > 0.2).length} of ${tempo.length} stretches`);
  }
  let cuts = [], picturesSeen = 0;
  const jsonFile = path.join(out, name + '.split.json'), before = flag('reuse') && fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')) : null;      // --reuse: the picture cuts of the last run (reading the pictures is the slow part)
  if (reviewed) cuts = reviewed.cuts || [];
  else if (before?.cuts) { cuts = before.cuts; say(`picture: ${cuts.length} cuts from the last run`); }
  else if (!flag('nopicture')) {
    const s = readSource(ffmpeg, { name, input: ['-i', file] }, dur + 1), sp = spikes(s.buf, s.frames, 4.5);
    cuts = [...new Set([...s.cutsAt, ...sp.map((c) => c.at)])].sort((a, b) => a - b).map((c) => +(c / 30).toFixed(2)); picturesSeen = s.frames;
    say(`picture: ${cuts.length} cuts in ${picturesSeen} pictures`);
  }
  const points = reviewed ? reviewed.points.filter((p) => p.keep !== false) : splitPoints({ changes, quiet, tempo, cuts, duration: dur });
  const kinds = arg('kinds', 'cut,song,quiet,hand').split(','), parts = partsOf(points, dur, { kinds, minLen, sure: flag('sure') }).map((p) => ({ ...p, ...(x ? tempoOf(x, p.from, p.to) : {}) }));
  fs.writeFileSync(path.join(out, name + (reviewed ? '.final.json' : '.split.json')), JSON.stringify({ file: path.basename(file), duration: +dur.toFixed(1), level, cuts, points, parts, quiet, tempo: tempo.map((k) => ({ t: k.t, bpm: +k.bpm.toFixed(1), conf: +k.conf.toFixed(2) })) }, null, 1));
  say(`${points.length} places, ${parts.length} parts (shortest ${Math.min(...parts.map((p) => p.to - p.from)).toFixed(0)} s, longest ${Math.max(...parts.map((p) => p.to - p.from)).toFixed(0)} s) -> ${path.join(out, name + (reviewed ? ".final.json" : ".split.json"))}`);
  for (const p of points) console.log(`  ${String(Math.floor(p.t / 60)).padStart(2)}:${String(Math.floor(p.t % 60)).padStart(2, '0')}  ${p.kind.padEnd(11)} strength ${String(p.strength).padEnd(5)} tempo ${p.bpmBefore || '?'} -> ${p.bpmAfter || '?'}${p.tempoChange ? '  (tempo change)' : ''}${p.sure ? '' : '  (maybe)'}`);
  if (flag('export')) {
    const dir = path.join(out, name); fs.mkdirSync(dir, { recursive: true });
    parts.filter((p) => p.to - p.from >= minLen).forEach((p, i) => {
      const dst = path.join(dir, `part${String(i + 1).padStart(3, '0')}.mp4`);
      const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-ss', String(p.from), '-to', String(p.to), '-i', file, '-vf', 'scale=-2:480', '-c:v', 'libx264', '-crf', '28', '-preset', 'veryfast', ...(flag('audio') ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), dst]);
      if (r.status !== 0) console.error('part', i + 1, String(r.stderr).slice(0, 200)); else say(`wrote ${path.basename(dst)} (${(p.to - p.from).toFixed(0)} s)`);
    });
  }
}
