#!/usr/bin/env node
// Makes clips/local/clips-list.json, the list the app reads to fetch your clips from your own Dropbox: for each clip its name, its size and the Dropbox link of that file.
//   1. In Dropbox, make a link for every clip (a link of the file, not of the folder: it looks like https://www.dropbox.com/scl/fi/…/name.mp4?rlkey=…) and put them in a text
//      file, one per line (any order, other text around them is ignored): links.txt
//   2. node tools/dropbox-list.mjs --links=links.txt [--from=<folder of the clips>]      (the folder defaults to the small copies in ~/Downloads/visualdj/small, made by
//      tools/convert-clips.mjs; upload THOSE to the Dropbox, the sizes in the list are theirs)
//   3. Upload clips/local/clips-list.json to your Dropbox too, make a link for that file, and paste it in the app (GIF settings -> Clips from Dropbox...).
// The file name is read from each link and matched with the clips in the folder (capitals do not matter); the size comes from the folder. clips/local/ is not tracked by git.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIST_NAME, parseFileLink, nameInLink } from '../js/dropbox.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const vdj = path.join(os.homedir(), 'Downloads', 'visualdj');
const from = path.resolve(arg('from', fs.existsSync(path.join(vdj, 'small')) ? path.join(vdj, 'small') : path.join(vdj, 'downloads')));      // the small copies (tools/convert-clips.mjs) if they are made
const linksFile = arg('links');
if (!linksFile || !fs.existsSync(linksFile)) { console.error('Give the text file with the links: --links=links.txt'); process.exit(1); }
if (!fs.existsSync(from)) { console.error('No folder ' + from + ' (use --from=<folder>)'); process.exit(1); }

const links = new Map();                                                               // lower-case name -> link
for (const m of fs.readFileSync(linksFile, 'utf8').matchAll(/https:\/\/[^\s"'<>]+/g)) {
  const url = parseFileLink(m[0]); if (url) links.set(nameInLink(url).toLowerCase(), url);
}
const clips = fs.readdirSync(from).filter((f) => /\.(mp4|webm|mov|m4v)$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en'));
const files = [], missing = [];
for (const file of clips) {
  const url = links.get(file.toLowerCase());
  if (url) files.push({ file, size: fs.statSync(path.join(from, file)).size, link: url }); else missing.push(file);
}
const unused = [...links.keys()].filter((n) => !clips.some((c) => c.toLowerCase() === n) && n !== LIST_NAME);
console.log(`${links.size} links read, ${clips.length} clips in the folder.`);
if (missing.length) console.log(`No link for ${missing.length}: ${missing.join(', ')}`);
if (unused.length) console.log(`Links with no clip of that name (ignored): ${unused.join(', ')}`);
if (!files.length) { console.error('Nothing to write.'); process.exit(1); }
const out = path.join(ROOT, 'clips', 'local', LIST_NAME);
fs.mkdirSync(path.dirname(out), { recursive: true });
const sheets = arg('sheets') ? parseFileLink(arg('sheets')) : null;                       // the link of sheets.pack (tools/build-sheets.mjs), uploaded to the Dropbox like the clips
if (arg('sheets') && !sheets) { console.error('--sheets= has to be the Dropbox link of the file sheets.pack (…dropbox.com/scl/fi/…).'); process.exit(1); }
fs.writeFileSync(out, JSON.stringify({ version: 1, ...(sheets ? { sheets } : {}), files }, null, 1) + '\n');
console.log(`${files.length} clips, ${(files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(0)} MB -> ${out}\nUpload it to the Dropbox, make a link for it and paste that link in the app. It holds your links: keep it out of the repo (clips/local/ is ignored).`);
