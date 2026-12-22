// Several notes at once, the FFT way: hear the notes, take their frequencies (the pitch and every overtone) out of the sound, go back to the time domain,
// listen again to what is left (fly/notesplit.js), and add what the second listening finds. Measured on melodies with bass or chords under them.
//   node tools/note-second-pass.mjs [--fly=fly/notes-wide.json] [--clips=12] [--poly=1]
import fs from 'node:fs';
import { makeNoteNet, hearNotes } from '../fly/notes.js';
import { listen, NOTE_LO, NOTE_HI } from '../fly/notewide.js';
import { splitNotes } from '../fly/notesplit.js';
import { clip, SHAPES } from '../train/notegen.mjs';
import { matchNotes, add, prf } from '../train/notescore.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const j = JSON.parse(fs.readFileSync(arg('fly', 'fly/notes-wide.json'), 'utf8')), net = makeNoteNet(j), lv = j.info.level, R = 44100;
const OVER = [12, 19, 24, 28, 31];
const dup = (a, b) => a.some((x) => x.midi === b.midi && Math.abs(x.on - b.on) < 0.1);
const overtoneOf = (a, b) => a.some((x) => OVER.some((o) => x.midi + o === b.midi) && b.on < x.off && b.off > x.on);
const variants = { 'first listening': null, 'plus second listening': { f: false }, 'second listening, overtones of found notes left out': { f: true }, 'second listening, only if it is clearly there (level 0.7)': { f: true, on: 0.7, start: 0.7 } };
const sums = Object.fromEntries(Object.keys(variants).map((k) => [k, {}])), N = +arg('clips', 12);
for (let s = 0; s < N; s++) {
  const c = clip(9.7e6 + s, { seconds: 6, rate: R, minMidi: 16, maxMidi: 135, lo: 36, hi: 96, shapes: SHAPES.filter((x) => x !== 'pluck'), poly: +arg('poly', 1), damage: 0.3, detune: 15 });
  const n1 = hearNotes(net, c.pcm, lv, listen), { rest } = splitNotes(c.pcm, R, n1);
  const second = { default: hearNotes(net, rest, lv, listen), strict: hearNotes(net, rest, { ...lv, on: 0.7, start: 0.7 }, listen) };
  for (const [name, v] of Object.entries(variants)) {
    let est = n1;
    if (v) { const extra = (v.on ? second.strict : second.default).filter((b) => !dup(n1, b) && !(v.f && overtoneOf(n1, b))); est = [...n1, ...extra]; }
    add(sums[name], matchNotes(c.notes, est, 0.05, NOTE_LO, NOTE_HI));
  }
}
console.log(`melody with a second voice (bass or chords), ${N} clips of 6 s, notes found within 50 ms:`);
for (const [name, c] of Object.entries(sums)) { const a = prf(c); console.log(`  ${name.padEnd(62)} precision ${(100 * a.p).toFixed(0).padStart(3)}  recall ${(100 * a.r).toFixed(0).padStart(3)}  F1 ${(100 * a.f).toFixed(0).padStart(3)}   (${c.est} notes heard, ${c.ref} real)`); }
