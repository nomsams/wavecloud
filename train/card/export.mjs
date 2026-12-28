// ears of clips as 16-bit numbers for the graphics card.  node export.mjs train 5000 | val 60 | test
import fs from 'node:fs'; import os from 'node:os'; import { spawnSync } from 'node:child_process'; import { Worker, isMainThread, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url';
import { song } from './songgen.mjs'; import { whole } from './features.mjs';
const WC = new URL('../../', import.meta.url).href, FE = await import(WC + 'fly/notewide.js'), { clip, rng, SHAPES } = await import(WC + 'train/notegen.mjs'), OUT = new URL('./pool/', import.meta.url), n = 301, ROW = 124;
const R = { rate: FE.RATE, minMidi: FE.NOTE_LO, maxMidi: FE.NOTE_HI, seconds: 6 };
const SONGS = fs.readdirSync(new URL(WC + 'songs/')).filter((x) => x.endsWith('.mp3')).filter((f, k) => k % 2 === 0 && !/Neon Night|Matrix Neo|Neuro ?Wave/.test(f));       // never a song (or another cut of one) that the test uses
function trainClip(i) {
  const seed = (process.env.SEED0 ? +process.env.SEED0 : 2e7) + i, r = rng(seed), x = r();
  if (x < 0.66) return { ...song(seed), kind: 0 };
  if (x < 0.9) { const w = [12, 24, 36, 60][Math.floor(r() * 4)], lo = 16 + Math.floor(r() * (120 - w + 1)), c = clip(seed, { ...R, shapes: SHAPES, lo, hi: lo + w - 1, poly: r() < 0.6 ? 1 : 0, damage: r() < 0.15 ? null : r(), detune: 20, jitter: 6 }); return { ...c, kind: 0 }; }
  const f = SONGS[Math.floor(r() * SONGS.length)], at = 15 + 100 * r(), o = spawnSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(2), '-t', '6', '-i', decodeURIComponent(new URL(WC + 'songs/').pathname.slice(1)) + f, '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], { maxBuffer: 1e8 }).stdout, bg = new Float32Array(o.buffer.slice(o.byteOffset, o.byteOffset + o.length));
  const c = song(seed, { only: 'lead' }), rms = (a) => { let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length) + 1e-9; }, k = (rms(bg) * 10 ** ((-10 + 11 * r()) / 20)) / rms(c.pcm); return { pcm: c.pcm.map((v, j) => v * k + (bg[j] || 0)), notes: c.notes, kind: 1 };
}
async function testClip(ci, i) { const { conditions } = await import('./clips.mjs'), { layers, inject, SETS } = await import('./clips.mjs'), cs = conditions(), s = SETS[ci]; return !s ? clip(cs[ci].seed0 + i, cs[ci].cfg) : s.kind === 'layers' ? layers(s.seed0 + i) : inject(s.seed0 + i, i, s.part); }
if (!isMainThread) parentPort.on('message', async (j) => {
  const c = j.set === 'test' ? await testClip(j.ci, j.i) : j.set === 'val' ? song(9e7 + j.at, { held: true }) : trainClip(j.at); if (c.pcm.length !== 264600) throw new Error('length ' + c.pcm.length); const bad = !c.pcm.every(Number.isFinite); if (bad) c.pcm.fill(0), (c.notes = []);
  const r = rng(77 + j.at * 13), pcm = c.pcm; const ear = FE.listen(pcm); if (j.set === 'train' && r() < 0.6) { const h = 1 + 2.5 * r() ** 2, g = 200, k = Math.log(1 + g), un = (v) => Math.log(1 + (Math.exp(v * k) - 1) / h) / k; for (let q = 0; q < ear.L.length; q++) { ear.L[q] = un(ear.L[q]); ear.S[q] = Math.min(1, un(ear.S[q])); } }   // a quiet stretch of a song that has louder ones
  const w = whole(ear), o = new Uint16Array(n * ROW * 2), q = (v) => Math.round(Math.min(1, v) * 65535); for (let t = 0; t < n; t++) { for (let b = 0; b < 122; b++) { o[(t * ROW + b) * 2] = q(ear.L[t * 122 + b]); o[(t * ROW + b) * 2 + 1] = q(ear.S[t * 122 + b]); } o[(t * ROW + 122) * 2] = q(w[2 * t]); o[(t * ROW + 122) * 2 + 1] = q(w[2 * t + 1]); }
  parentPort.postMessage({ at: j.at, bad, o, meta: { kind: c.kind || 0, ci: j.ci, i: j.i, notes: c.notes.map((x) => [x.midi, +x.on.toFixed(4), +x.off.toFixed(4)]) } }, [o.buffer]);
}); else {
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); fs.mkdirSync(OUT, { recursive: true }); const set = process.argv[2], jobs = [];
  if (set === 'test') { const { conditions } = await import('./clips.mjs'), T = conditions().length - 2; for (let ci = 0; ci < T + 2; ci++) for (let i = 0; i < (ci < T ? 12 : 24); i++) jobs.push({ ci, i }); for (const ci of [200, 201, 202, 203]) for (let i = 0; i < 24; i++) jobs.push({ ci, i }); } else for (let i = 0; i < +process.argv[3]; i++) jobs.push({});
  const fd = fs.openSync(new URL(set + (process.env.TAG || '') + '.bin', OUT), 'w'), metas = [], size = n * ROW * 4; let next = 0, done = 0, bad = 0; const t0 = Date.now();
  await new Promise((ok) => { for (let w = 0; w < 7; w++) { const k = new Worker(fileURLToPath(import.meta.url)), feed = () => { if (next < jobs.length) { k.postMessage({ ...jobs[next], set, at: next }); next++; } else k.terminate(); }; k.on('message', (m) => { fs.writeSync(fd, new Uint8Array(m.o.buffer), 0, size, m.at * size); metas[m.at] = m.meta; bad += m.bad; if (++done % 500 === 0) console.log(done, '/', jobs.length, ((Date.now() - t0) / 1000).toFixed(0) + ' s'); if (done === jobs.length) ok(); feed(); }); k.on('error', (e) => { console.error(e); process.exit(1); }); feed(); } });
  fs.closeSync(fd); fs.writeFileSync(new URL(set + (process.env.TAG || '') + '.json', OUT), JSON.stringify({ n, row: ROW, clips: metas })); console.log(set, jobs.length, 'clips,', bad, 'bad,', ((Date.now() - t0) / 1000).toFixed(0), 's, notes', metas.reduce((s, m) => s + m.notes.length, 0)); process.exit(0);
}
