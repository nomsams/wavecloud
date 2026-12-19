#!/usr/bin/env node
// Lists the GIFs in ./gifs and writes gifs/index.json, which js/gifdancer.js reads to offer them without anyone adding them by hand.
// Run it after adding or removing a GIF:  node tools/build-gifs.mjs [folder]
// Use plain letters, digits and dashes in file names (the name shown is the file name with the dashes turned into spaces).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeGif } from '../js/gifdecode.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(ROOT, process.argv[2] || 'gifs');
const files = fs.readdirSync(dir).filter((f) => /\.gif$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en'));
const gifs = [];
for (const file of files) {
  if (!/^[A-Za-z0-9._-]+$/.test(file)) { console.error(`skipped ${file}: use letters, digits, dots and dashes only`); continue; }
  const bytes = fs.readFileSync(path.join(dir, file));
  try {
    const info = await decodeGif(new Uint8Array(bytes), () => {});
    const title = file.replace(/\.gif$/i, '').replace(/[-_]+/g, ' ').trim();
    gifs.push({ file, name: title.charAt(0).toUpperCase() + title.slice(1), bytes: bytes.length, w: info.width, h: info.height, frames: info.count, ms: info.totalMs });
    console.log(`  ${file.padEnd(44)} ${String(info.width).padStart(3)}x${String(info.height).padEnd(3)} ${String(info.count).padStart(4)} frames ${(bytes.length / 1048576).toFixed(1).padStart(5)} MB`);
  } catch (e) { console.error(`skipped ${file}: ${e.message}`); }
}
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ version: 1, gifs }, null, 1) + '\n');
console.log(`Wrote ${path.relative(ROOT, path.join(dir, 'index.json'))} (${gifs.length} GIFs, ${(gifs.reduce((a, g) => a + g.bytes, 0) / 1048576).toFixed(1)} MB)`);
