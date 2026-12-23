// Makes a pool of training clips for the GPU trainer (train/torch/notetorch.py): the same clips, channels, answers and weights as train/notefly.mjs
// (channelsOf), written as plain binary shards that Python reads without any conversion.
//   node train/torch/noteexport.mjs --wide=1 --out=DIR --stage=poly --count=3000 [--seedbase=1] [--workers=2] [--per=25]
// A shard holds `per` clips: shard-00000.bin = for every channel in turn  u (n*NF float32) | y (n*2 uint8) | wt (n*2 uint8),  shard-00000.json = { n, NF, O, channels, seeds }.
// The .json is written last (atomic rename), so a trainer that reads while this runs only ever sees whole shards. Re-running skips shards that exist.
process.env.NOTEFLY_LIB = '1';
import fs from 'node:fs'; import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const lib = await import('./../notefly.mjs'), { NF } = await import('../../fly/notefront.js');
const O = 2;

function makeShard({ out, index, stage, per, seedbase }) {
  const base = path.join(out, `shard-${String(index).padStart(5, '0')}`);
  if (fs.existsSync(base + '.json')) return { index, skipped: true };
  const parts = [], seeds = []; let channels = 0, n = 0;
  for (let i = 0; i < per; i++) {
    const seed = 1000 * seedbase + index * per + i;                // the same seed numbering as the trainer, so a pool never repeats the trainer's own clips when seedbase differs
    const ch = lib.channelsOf(seed, stage, O); if (!ch) continue;
    n = ch.n; seeds.push(seed);
    for (const c of ch.channels) {
      parts.push(Buffer.from(c.u.buffer, c.u.byteOffset, c.u.byteLength), Buffer.from(Uint8Array.from(c.y)), Buffer.from(Uint8Array.from(c.wt)));
      channels++;
    }
  }
  fs.writeFileSync(base + '.bin', Buffer.concat(parts));
  fs.writeFileSync(base + '.json.tmp', JSON.stringify({ n, NF, O, channels, seeds })); fs.renameSync(base + '.json.tmp', base + '.json');
  return { index, channels };
}

if (!isMainThread) {
  parentPort.on('message', (m) => parentPort.postMessage(makeShard(m)));
} else {
  const out = arg('out', 'pool'), stage = arg('stage', 'poly'), count = +arg('count', 3000), per = +arg('per', 25), seedbase = +arg('seedbase', 1), W = +arg('workers', 2);
  fs.mkdirSync(out, { recursive: true });
  const shards = Math.ceil(count / per); let next = 0, done = 0; const t0 = Date.now();
  const here = fileURLToPath(import.meta.url), ws = Array.from({ length: W }, () => new Worker(here, { argv: process.argv.slice(2) }));
  const feed = (w) => { if (next >= shards) { w.terminate(); return; } w.postMessage({ out, index: next++, stage, per, seedbase }); };
  await new Promise((resolve) => {
    ws.forEach((w) => { w.on('message', (r) => { done++; console.log(`shard ${r.index} ${r.skipped ? 'exists' : r.channels + ' channels'}   ${done}/${shards}   ${((Date.now() - t0) / 60000).toFixed(1)} min`); if (done === shards) resolve(); feed(w); }); w.on('error', (e) => { console.error(e); process.exit(1); }); feed(w); });
  });
  process.exit(0);
}
