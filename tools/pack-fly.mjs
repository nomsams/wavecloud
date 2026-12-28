// Packs a note fly's JSON weights into the 16-bit binary file the page loads (fly/netfile.js).   node tools/pack-fly.mjs fly/notes-big3.json fly/notes-big3.f16
import fs from 'node:fs'; import { packNet, readNet } from '../fly/netfile.js';
const [src, dst] = process.argv.slice(2); if (!src || !dst) { console.error('usage: node tools/pack-fly.mjs IN.json OUT.f16'); process.exit(1); }
const j = JSON.parse(fs.readFileSync(src, 'utf8')), buf = packNet(j); fs.writeFileSync(dst, Buffer.from(buf));
const back = readNet(buf); let worst = 0, n = 0;
for (const k of Object.keys(j.weights)) { const a = j.weights[k].data ?? j.weights[k]; a.forEach((x, i) => { worst = Math.max(worst, Math.abs(back.weights[k][i] - x)); n++; }); }
console.log(`${n} numbers, ${(fs.statSync(src).size / 1e6).toFixed(2)} MB -> ${(buf.byteLength / 1e6).toFixed(2)} MB, largest change ${worst.toExponential(2)}`);
