#!/usr/bin/env node
// Makes smaller copies of YOUR clips (the ones you scanned in the clip lab) to keep in your own Dropbox / on your devices: no sound, the short side at most 720 px, H.264.
// Every picture keeps its time (no resampling), because the rhythm and cuts from the lab are times in the original; each copy is CHECKED against its original (same number of pictures,
// same start and length, the same picture at some of the cuts) and a copy that fails is deleted. The names stay the same, so the lab's data finds each clip (by the id of the name,
// and a length within 50 ms; see sameClip in js/clipgrid.js).
//   node tools/convert-clips.mjs                  ~/Downloads/visualdj/downloads  ->  ~/Downloads/visualdj/small
//   options: --from=<folder> --to=<folder> --height=720 --crf=26 --preset=medium --jobs=2 --force --lab=<clips.full.json>
// The output folder must NOT be inside this repo: these clips are never committed or uploaded to GitHub. Next: node tools/dropbox-list.mjs (it reads the small folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFfmpeg } from './build-clips.mjs';
import { convertOne, probe } from './lib/clipconvert.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const home = path.join(os.homedir(), 'Downloads', 'visualdj');
const from = path.resolve(arg('from', path.join(home, 'downloads'))), to = path.resolve(arg('to', path.join(home, 'small')));
const rel = path.relative(ROOT, to);
if (!rel.startsWith('..') && !path.isAbsolute(rel)) { console.error(`--to is inside the repo (${to}): these clips must stay out of it. Pick a folder elsewhere.`); process.exit(1); }
if (!fs.existsSync(from)) { console.error('No folder ' + from + ' (use --from=<folder>)'); process.exit(1); }
const ffmpeg = findFfmpeg(arg('ffmpeg'));
if (!ffmpeg) { console.error('ffmpeg was not found (winget install Gyan.FFmpeg).'); process.exit(1); }
const opts = { height: Number(arg('height', 720)), crf: Number(arg('crf', 26)), preset: arg('preset', 'medium') }, jobs = Math.max(1, Number(arg('jobs', 2)));
const labFile = arg('lab') ? path.resolve(arg('lab')) : path.join(ROOT, 'clips', 'local', 'clips.full.json');
const lab = fs.existsSync(labFile) ? JSON.parse(fs.readFileSync(labFile, 'utf8')).clips || {} : {};
const cutsOf = (file) => (lab[file]?.picture?.cuts || []).map((c) => c.t);

fs.mkdirSync(to, { recursive: true });
const files = fs.readdirSync(from).filter((f) => /\.(mp4|webm|mov|m4v)$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en'));
let before = 0, after = 0, done = 0, failed = 0, next = 0, checked = 0;
async function worker() {
  while (next < files.length) {
    const file = files[next++], src = path.join(from, file), dst = path.join(to, file.replace(/\.[^.]+$/, '') + '.mp4');
    before += fs.statSync(src).size;
    const mark = path.join(to, '.checked', path.basename(dst) + '.ok');                    // kept apart, so the folder to upload holds only the clips
    const fresh = fs.existsSync(dst) && fs.statSync(dst).mtimeMs >= fs.statSync(src).mtimeMs && !process.argv.includes('--force') && fs.existsSync(mark);
    if (!fresh) {
      try { fs.unlinkSync(mark); } catch { /* none */ }
      const r = await convertOne(ffmpeg, src, dst, opts, cutsOf(file));
      if (!r.ok) { failed++; console.log(`  REFUSED ${file}: ${r.problems.join('; ')} (no copy kept)`); continue; }
      fs.mkdirSync(path.dirname(mark), { recursive: true });
      fs.writeFileSync(mark, JSON.stringify({ frames: r.dstFrames, halve: r.halve, check: r.check }));        // a copy is trusted only with this mark (made after it passed)
      checked += r.check ? r.check.ok : 0;
    }
    const a = probe(ffmpeg, src), b = probe(ffmpeg, dst), size = fs.statSync(dst).size;
    after += size; done++;
    console.log(`  ${String(done).padStart(2)}/${files.length} ${file}  ${(fs.statSync(src).size / 1048576).toFixed(1)} -> ${(size / 1048576).toFixed(1)} MB  ${a.w}x${a.h} -> ${b.w}x${b.h}  ${a.fps}${a.fps > 34 ? ' (every 2nd picture)' : ''} fps  ${(b.durationMs / 1000).toFixed(2)} s`);
  }
}
await Promise.all(Array.from({ length: jobs }, worker));
console.log(`\n${done} clips: ${(before / 1048576).toFixed(0)} MB -> ${(after / 1048576).toFixed(0)} MB in ${to}${failed ? `, ${failed} REFUSED (see above)` : ''}. Pictures matched at cuts and spread points: ${checked}.`);
if (failed) process.exitCode = 1;
