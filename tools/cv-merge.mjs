#!/usr/bin/env node
// node tools/cv-merge.mjs log1 log2 ...   adds up the FOLDRESULT lines that `node train/cutfly.mjs --cv --fold=k` printed (one fold per process, so five folds use five cores) and gives the same F1 as a whole --cv run
import fs from 'node:fs';
const sum = { all: { tp: 0, fp: 0, fn: 0 }, tuned: { tp: 0, fp: 0, fn: 0 } }; let n = 0;
for (const f of process.argv.slice(2)) { const l = fs.readFileSync(f, 'utf8').split('\n').find((x) => x.startsWith('FOLDRESULT ')); if (!l) { console.log(f + ': not finished'); continue; } const j = JSON.parse(l.slice(11)); n++; for (const k of ['all', 'tuned']) for (const q of ['tp', 'fp', 'fn']) sum[k][q] += j[k][q]; }
for (const k of ['all', 'tuned']) { const { tp, fp, fn } = sum[k], p = tp / Math.max(1, tp + fp), r = tp / Math.max(1, tp + fn); console.log(`${k.padEnd(6)} ${n} folds  P ${p.toFixed(2)}  R ${r.toFixed(2)}  F1 ${((2 * p * r) / (p + r || 1)).toFixed(3)}   (found ${tp}, wrong ${fp}, missed ${fn})`); }
