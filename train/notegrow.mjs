// Widens a trained note fly: the same net with more neurons, and exactly the same answers to begin with. The old neurons keep every weight; the new ones get random
// incoming weights and ZERO outgoing weights, so they listen but do not yet speak, and learning (which does reach zero weights) gives them a job.
//   node train/notegrow.mjs in.json out.json --A=128 --W=128 [--seed=1]
// (The growing is also what a bigger fly needs to be affordable: it starts from what the small one learned instead of from nothing.)
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { rng } from './notegen.mjs';
import * as snn from './notesnn.mjs';

/** @returns the wider net json. j: { info, weights } of train/notefly.mjs */
export function grow(j, A1, W1, seed = 1) {
  const old = j.info, { A: A0, W: W0, F, O, delays } = old, D = delays.length, net = { A: A1, W: W1, F, O, delays };
  if (A1 < A0 || W1 < W0) throw new Error('only wider');
  const P = snn.init(net, rng(seed)), src = (k) => Float64Array.from(j.weights[k].data);
  const WA = src('WA'), bA = src('bA'), aA = src('aA'), WU = src('WU'), bW = src('bW'), aW = src('aW'), loop = src('loop'), oW = src('oW'), oA = src('oA'), bo = src('bo');
  P.WU.forEach((_, i) => { P.WU[i] *= 0.3; }); P.loop.forEach((_, i) => { P.loop[i] *= 0.5; });
  for (const k of ['oW', 'oA']) P[k].fill(0);
  for (let a = 0; a < A0; a++) { for (let f = 0; f < F; f++) P.WA[a * F + f] = WA[a * F + f]; P.bA[a] = bA[a]; P.aA[a] = aA[a]; }
  for (let k = 0; k < W0; k++) { P.bW[k] = bW[k]; P.aW[k] = aW[k]; }
  for (let d = 0; d < D; d++) for (let k = 0; k < W1; k++) for (let a = 0; a < A1; a++) if (k < W0 && a < A0) P.WU[(d * W1 + k) * A1 + a] = WU[(d * W0 + k) * A0 + a]; else if (k < W0) P.WU[(d * W1 + k) * A1 + a] = 0;
  for (let k = 0; k < W1; k++) for (let m = 0; m < W1; m++) if (k < W0 && m < W0) P.loop[k * W1 + m] = loop[k * W0 + m]; else if (k < W0) P.loop[k * W1 + m] = 0;
  for (let o = 0; o < O; o++) { for (let k = 0; k < W0; k++) P.oW[o * W1 + k] = oW[o * W0 + k]; for (let a = 0; a < A0; a++) P.oA[o * A1 + a] = oA[o * A0 + a]; P.bo[o] = bo[o]; }
  const weights = {}; for (const k of Object.keys(P)) weights[k] = { shape: [P[k].length], data: Array.from(P[k]) };
  return { info: { ...old, A: A1, W: W1, grownFrom: `${A0}+${W0}` }, weights };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.slice(k.length + 3) : d; };
  const [inFile, outFile] = process.argv.slice(2).filter((x) => !x.startsWith('--')), j = JSON.parse(fs.readFileSync(inFile, 'utf8'));
  fs.writeFileSync(outFile, JSON.stringify(grow(j, arg('A', j.info.A * 4), arg('W', j.info.W * 4), arg('seed', 1)), (k, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v)));
  console.log('grown', `${j.info.A}+${j.info.W}`, '->', `${arg('A', j.info.A * 4)}+${arg('W', j.info.W * 4)}`, 'in', outFile);
}
