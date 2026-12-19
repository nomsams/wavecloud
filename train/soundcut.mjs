#!/usr/bin/env node
// The sound cut maker: the cut fly (fly/eye.js) fed with the SONG instead of the picture, so that it can say where a clip's author would cut for a given piece of music.
// The clips' own sound is the teacher: the cuts you set in the clip lab, the beat grid you set, and what the sound does (tools/audiofeat.mjs). Measured on clips it never saw.
//   node train/soundcut.mjs --cv           5 folds: how well it places the cuts of a clip from the sound and the beat alone, against simple rules (a cut on every beat, on every other beat)
//   node train/soundcut.mjs --final        trains on all the clips and writes fly/soundcut.json
//   options: --epochs=60 --A=16 --W=12 --seed=1 --lr=0.004 --tol=2 (pictures)
import fs from 'node:fs';
import { setFeats, makeEye, pickPeaks, soundFeatures, soundCurve, SOUND_FEATS } from '../fly/eye.js';
import { init } from './snn.mjs';
import { rng, loadClips, train, weightsJson, match, score } from './cutfly.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? Number(a.split('=')[1]) : d; };
const flag = (k) => process.argv.includes('--' + k);
const TOL = arg('tol', 2), EPOCHS = arg('epochs', 60), SEED = arg('seed', 1);
const idxOf = (y) => { const r = []; for (let i = 0; i < y.length; i++) if (y[i]) r.push(i); return r; };
const nearest = (t, ms) => { let b = 0, bd = 1e18; for (let i = 0; i < t.length; i++) { const d = Math.abs(t[i] - ms); if (d < bd) { bd = d; b = i; } } return b; };

export function loadSoundClips() {
  const db = JSON.parse(fs.readFileSync(new URL('../clips/clips.full.json', import.meta.url), 'utf8')).clips;
  const af = JSON.parse(fs.readFileSync(new URL('../clips/local/audiofeat.json', import.meta.url), 'utf8')), out = [];
  for (const c of loadClips()) {
    const g = db[c.id]?.sound?.grid, a = af[c.id]; if (!g?.period || !a || idxOf(c.y).length < 3) continue;
    c.u = soundFeatures(a, c.t, g); c.grid = g; c.tuned = true; out.push(c);
  }
  return out;
}

/** the rule "a cut every `every` beats, `shift` beats after the grid's start", as picture indexes */
function rule(c, every, shift) {
  const out = []; for (let b = Math.ceil((c.t[0] - c.grid.start) / c.grid.period); c.grid.start + b * c.grid.period < c.t[c.n - 1]; b++) if (((b % every) + every) % every === shift) out.push(nearest(c.t, c.grid.start + (b + 0.1) * c.grid.period));
  return out;
}
const add = (a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn });
const show = (name, r) => { const s = score(r); console.log(`  ${name.padEnd(40)} P ${s.p.toFixed(2)}  R ${s.r.toFixed(2)}  F1 ${s.f.toFixed(3)}   (found ${r.tp}, wrong ${r.fp}, missed ${r.fn})`); return s; };
const Z = () => ({ tp: 0, fp: 0, fn: 0 });
const LEVELS = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7];

if (/[\\/]soundcut\.mjs$/.test(process.argv[1] || '')) {
  setFeats(SOUND_FEATS);
  const clips = loadSoundClips(), cuts = clips.reduce((a, c) => a + idxOf(c.y).length, 0);
  console.log(`${clips.length} clips with sound, a beat grid and cuts; ${cuts} cuts; tolerance ${TOL} pictures`);
  const mk = (P) => makeEye(weightsJson(P));
  const bestLevel = (eye, set) => { let bl = 0.3, bf = -1; for (const L of LEVELS) { const f = score(set.reduce((a, c) => add(a, match(pickPeaks(soundCurve(eye, c.u, c.n), L, 3), idxOf(c.y), TOL)), Z())).f; if (f > bf) { bf = f; bl = L; } } return bl; };
  if (flag('cv')) {
    const K = 5, held = [];
    for (let k = 0; k < K; k++) {
      const tr = clips.filter((_, i) => i % K !== k), te = clips.filter((_, i) => i % K === k);
      const P = train(tr, rng(SEED * 100 + k), { epochs: EPOCHS }), eye = mk(P), level = bestLevel(eye, tr);
      for (const c of te) held.push({ c, p: soundCurve(eye, c.u, c.n), level });
      console.log(`  fold ${k + 1}/${K}: trained on ${tr.length}, tested on ${te.length}, level ${level}`);
    }
    console.log('\\nclips it had not seen (a cut counts as found within ' + TOL + ' pictures):');
    show('the sound fly', held.reduce((a, { c, p, level }) => add(a, match(pickPeaks(p, level, 3), idxOf(c.y), TOL)), Z()));
    for (const every of [1, 2, 4]) show(`a cut on every ${every === 1 ? 'beat' : every + 'th beat'}`, clips.reduce((a, c) => add(a, match(rule(c, every, 0), idxOf(c.y), TOL)), Z()));
    for (const every of [2, 4]) show(`on every ${every}th beat, best start per clip`, clips.reduce((a, c) => { let b = null; for (let s = 0; s < every; s++) { const r = match(rule(c, every, s), idxOf(c.y), TOL); if (!b || score(r).f > score(b).f) b = r; } return add(a, b); }, Z()));
    const n = held.reduce((a, { c, p, level }) => a + pickPeaks(p, level, 3).length, 0); console.log(`  the sound fly sets ${n} cuts for ${cuts} real ones`);
  }
  if (flag('final')) {
    const P = train(clips, rng(SEED), { epochs: EPOCHS }), eye = mk(P), level = bestLevel(eye, clips);
    const f = score(clips.reduce((a, c) => add(a, match(pickPeaks(soundCurve(eye, c.u, c.n), level, 3), idxOf(c.y), TOL)), Z())).f;
    fs.writeFileSync(new URL('../fly/soundcut.json', import.meta.url), JSON.stringify(weightsJson(P, { net: 'sound-cut-fly', level, trainedOn: clips.length, epochs: EPOCHS, seed: SEED })) + '\n');
    console.log(`wrote fly/soundcut.json, level ${level}, F1 on its own clips ${f.toFixed(3)} (not a test: it learnt from them)`);
  }
}
