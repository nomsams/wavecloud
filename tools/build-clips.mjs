#!/usr/bin/env node
// Makes the clips of a folder ready for the site: each is re-encoded small (no sound, at most 480 px tall, a steady 30 fps, H.264) into the clips folder of this repo
// (CONFIG.clipsDir, clips/video/ unless you say otherwise), and clips/video/index.json lists them with their credits. The app reads that list and plays them like
// the clips you added yourself; what the clip lab set for each (rhythm, cuts) is found by the id of the file name (js/clipid.js).
//
//   node tools/build-clips.mjs                         from ~/Downloads/visualdj/web  to  clips/video/
//   node tools/build-clips.mjs --from=D:\clips\web     another folder of videos (or set WAVECLOUD_CLIPS_FROM)
//   node tools/build-clips.mjs --to=media/video --set-config    another folder in the repo; --set-config also changes CONFIG.clipsDir in js/config.js to match
//   options: --height=480 --fps=30 --crf=28 --budget=150 (MB, a warning) --force (build again what is already built) --prune (delete built clips that are not in the folder any more)
//            --dry (only say what would happen) --ffmpeg=<path to ffmpeg> --lab=<the lab's clips.full.json, if not the usual one>
//
// A clip is built only if: it has been scanned in the clip lab (rhythm and cuts), it is marked SFW there, and credits.json in the folder of videos gives its licence and source:
//   { "_default": { "licence": "CC0", "author": "Someone" }, "some-clip.mp4": { "source": "https://...", "licence": "CC-BY 4.0", "author": "Someone else" } }
// Nothing is uploaded: commit and push the result yourself (it is plain files).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../js/config.js';
import { clipId } from '../js/clipid.js';
import { safeName, ffmpegArgs, parseProbe, problemsOf, entryOf, creditFor, budget } from './lib/clipbuild.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes('--' + k);

/** ffmpeg: --ffmpeg=, $FFMPEG, the PATH, then where winget / chocolatey put it */
export function findFfmpeg(given) {
  const works = (p) => { try { return spawnSync(p, ['-version'], { encoding: 'utf8' }).status === 0; } catch { return false; } };
  const tries = [given, process.env.FFMPEG, 'ffmpeg'].filter(Boolean);
  const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const d of fs.readdirSync(winget)) {
      if (!/ffmpeg/i.test(d)) continue;
      const root = path.join(winget, d);
      for (const sub of fs.readdirSync(root)) { const exe = path.join(root, sub, 'bin', 'ffmpeg.exe'); if (fs.existsSync(exe)) tries.push(exe); }
    }
  } catch { /* no winget folder */ }
  tries.push('C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe', '/usr/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg');
  return tries.find(works) || null;
}
const probe = (ffmpeg, file) => parseProbe(spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '');

async function main() {
  const from = path.resolve(arg('from', process.env.WAVECLOUD_CLIPS_FROM || path.join(os.homedir(), 'Downloads', 'visualdj', 'web')));
  const toRel = arg('to', CONFIG.clipsDir).replace(/\\/g, '/').replace(/\/?$/, '/'), to = path.resolve(ROOT, toRel);
  const rel = path.relative(ROOT, to);
  if (rel.startsWith('..') || path.isAbsolute(rel)) { console.error(`--to has to be a folder inside the repo (it is served with the site): ${to}`); process.exit(1); }
  const opts = { height: Number(arg('height', 480)), fps: Number(arg('fps', 30)), crf: Number(arg('crf', 28)) }, dry = flag('dry');
  if (!fs.existsSync(from)) { console.error(`No folder of videos at ${from}\nPut the clips there (or use --from=<folder>), with a credits.json.`); process.exit(1); }
  const ffmpeg = dry ? null : findFfmpeg(arg('ffmpeg'));
  if (!dry && !ffmpeg) { console.error('ffmpeg was not found. Install it (winget install Gyan.FFmpeg), or give --ffmpeg=<path>.'); process.exit(1); }

  // the lab's record of each clip: the one with the real names (this computer), else the published one (by id)
  const labFile = arg('lab') ? path.resolve(arg('lab')) : ['clips/local/clips.full.json', 'clips/clips.full.json'].map((f) => path.join(ROOT, f)).find((f) => fs.existsSync(f));
  const lab = labFile ? JSON.parse(fs.readFileSync(labFile, 'utf8')).clips : {};
  const recordFor = async (file) => {
    const base = file.replace(/\.[^.]+$/, '').toLowerCase();
    return lab[file] || lab[await clipId(file)] || Object.entries(lab).find(([name]) => name.replace(/\.[^.]+$/, '').toLowerCase() === base)?.[1] || null;
  };
  let credits = {};
  const creditsFile = path.join(from, 'credits.json');
  if (fs.existsSync(creditsFile)) { try { credits = JSON.parse(fs.readFileSync(creditsFile, 'utf8')); } catch (e) { console.error('credits.json is not valid JSON: ' + e.message); process.exit(1); } }

  const files = fs.readdirSync(from).filter((f) => /\.(mp4|webm|mov|m4v|gif)$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en'));
  if (!files.length) { console.log(`No videos in ${from}.`); return; }
  if (!dry) fs.mkdirSync(to, { recursive: true });
  const entries = [], skipped = [];
  for (const file of files) {
    const record = await recordFor(file), problems = problemsOf(file, record, creditFor(credits, file));
    if (problems.length) { skipped.push([file, problems]); continue; }
    const out = safeName(file) + '.mp4', dst = path.join(to, out), src = path.join(from, file);
    if (dry) { console.log(`  would build ${file} -> ${toRel}${out}`); continue; }
    if (flag('force') || !fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs) {
      const r = spawnSync(ffmpeg, ffmpegArgs(src, dst, opts), { encoding: 'utf8' });
      if (r.status !== 0) { skipped.push([file, ['ffmpeg failed: ' + (r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' ')]]); try { fs.unlinkSync(dst); } catch { /* none */ } continue; }
    }
    const made = probe(ffmpeg, dst), bytes = fs.statSync(dst).size, drift = record.duration && made.durationMs ? Math.abs(made.durationMs - record.duration) : 0;
    if (drift > 80) console.warn(`  ! ${file}: the copy is ${made.durationMs} ms long, the scanned clip ${Math.round(record.duration)} ms: the cuts and rhythm from the lab may be off`);
    entries.push(entryOf({ file: out, key: await clipId(file), bytes, durationMs: made.durationMs, w: made.w, h: made.h, credit: creditFor(credits, file) }));
    console.log(`  ${file} -> ${toRel}${out}  ${(bytes / 1048576).toFixed(2)} MB  ${made.w}x${made.h}  ${((made.durationMs || 0) / 1000).toFixed(1)} s`);
  }
  for (const [file, problems] of skipped) console.log(`  skipped ${file}:\n    - ${problems.join('\n    - ')}`);
  if (dry) { console.log(`${files.length - skipped.length} clips would be built, ${skipped.length} skipped. Nothing was written.`); return; }
  entries.sort((a, b) => a.file.localeCompare(b.file, 'en'));
  if (flag('prune')) for (const f of fs.readdirSync(to)) if (/\.mp4$/i.test(f) && !entries.some((e) => e.file === f)) { fs.unlinkSync(path.join(to, f)); console.log(`  removed ${f}`); }
  fs.writeFileSync(path.join(to, 'index.json'), JSON.stringify({ version: 1, videos: entries }, null, 1) + '\n');
  const total = entries.reduce((a, e) => a + e.bytes, 0), b = budget(total, Number(arg('budget', 150)));
  console.log(`\n${entries.length} clips in ${toRel} (${b.text}), ${skipped.length} skipped.`);
  if (toRel !== CONFIG.clipsDir) {
    if (flag('set-config')) {
      const f = path.join(ROOT, 'js', 'config.js'), s = fs.readFileSync(f, 'utf8'), n = s.replace(/clipsDir: '[^']*'/, `clipsDir: '${toRel}'`);
      if (n === s) console.log('js/config.js has no clipsDir line to change.'); else { fs.writeFileSync(f, n); console.log(`js/config.js: clipsDir is now '${toRel}'.`); }
    } else console.log(`The app reads CONFIG.clipsDir = '${CONFIG.clipsDir}': run again with --set-config, or change it in js/config.js.`);
  }
  console.log('Next: git add clips && git commit && git push (and bump VERSION in sw.js if the site is already installed somewhere).');
}
if (/[\\/]build-clips\.mjs$/.test(process.argv[1] || '')) main();
