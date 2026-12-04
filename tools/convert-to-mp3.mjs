#!/usr/bin/env node
// Convert WAV files to 320 kbps MP3 (pure JS, no ffmpeg required).
//
//   node tools/convert-to-mp3.mjs <file-or-folder> [more ...] [--kbps 320] [--delete]
//
//  * folders are searched recursively for .wav files
//  * the MP3 is written next to the WAV (same name, .mp3); an existing MP3 of that name is overwritten
//  * --delete removes each WAV after it was converted successfully
//  * rebuild songs/index.json afterwards:  node tools/build-manifest.mjs
import fs from 'node:fs';
import path from 'node:path';
import { wavToMp3 } from './lib/wav-to-mp3.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const val = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const kbps = Number(val('kbps', 320));
const inputs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--kbps');
if (!inputs.length) { console.error('Usage: node tools/convert-to-mp3.mjs <file-or-folder> [...] [--kbps 320] [--delete]'); process.exit(1); }

function collect(p, out = []) {
  const st = fs.statSync(p);
  if (st.isDirectory()) for (const n of fs.readdirSync(p)) collect(path.join(p, n), out);
  else if (/\.wav$/i.test(p)) out.push(p);
  return out;
}

const files = inputs.flatMap((p) => collect(path.resolve(p)));
let before = 0, after = 0, failed = 0;
for (const [i, f] of files.entries()) {
  const dest = f.replace(/\.wav$/i, '.mp3');
  process.stdout.write(`[${i + 1}/${files.length}] ${path.basename(f)} … `);
  try {
    const t0 = Date.now();
    const r = wavToMp3(f, dest, { kbps });
    const wavSize = fs.statSync(f).size;
    before += wavSize; after += r.bytes;
    console.log(`${(wavSize / 1048576).toFixed(1)} MB → ${(r.bytes / 1048576).toFixed(1)} MB (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    if (flag('delete')) fs.rmSync(f);
  } catch (e) { failed++; console.log('FAILED: ' + e.message); }
}
console.log(`\nConverted ${files.length - failed}/${files.length} files, ${(before / 1048576).toFixed(0)} MB → ${(after / 1048576).toFixed(0)} MB at ${kbps} kbps.`);
