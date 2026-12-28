// The fixed test clips of the note flies: the scorer's own simple conditions (same seeds as train/notefly.mjs --wide=1 --eval), and harder ones: "layers" = lead + chords + bass + drums (exact answers),
// "inject" = a made-up melody mixed into a real song of songs/ (only the melody's notes are known, so only how many are found counts). Needs ffmpeg for the last one.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const WC = new URL('../../', import.meta.url).href, FE = await import(WC + 'fly/notewide.js'), { clip, rng, SHAPES, HELD_OUT } = await import(WC + 'train/notegen.mjs');
const LO = FE.NOTE_LO, HI = FE.NOTE_HI, R = { rate: FE.RATE, minMidi: LO, maxMidi: HI, seconds: 6 }, ALL = [...SHAPES, ...HELD_OUT];
export function conditions() {
  const sine = { ...R, seconds: 6, shapes: ['sine'], lo: 60, hi: 71 }, wide = { ...R, seconds: 6, lo: 24, hi: 108 };
  const fx = (o) => ({ ...sine, fx: { drive: 0, crush: 0, decimate: 1, lp: 0, hp: 0, noise: 99, echo: 0, drums: 0, gain: 0.3, ...o } });
  const mix = { ...wide, shapes: [...SHAPES, ...HELD_OUT], damage: 0.7, detune: 20, jitter: 6 };
  const list = [
    ...Array.from({ length: 10 }, (_, b) => [`sine octave ${b}`, { ...sine, lo: 16 + 12 * b, hi: Math.min(HI, 27 + 12 * b) }]),
    ['clean sine, whole range', { ...wide, shapes: ['sine'], lo: LO, hi: HI }],
    ...[...SHAPES, ...HELD_OUT].map((s) => [`voice ${s}${HELD_OUT.includes(s) ? ' (held out)' : ''}`, { ...wide, shapes: [s] }]),
    ['fx drive', fx({ drive: 8 })], ['fx bitcrush 6 bit', fx({ crush: 6 })], ['fx decimate 4', fx({ decimate: 4 })], ['fx noise 10 dB', fx({ noise: 10 })], ['fx lowpass 1500', fx({ lp: 1500 })], ['fx highpass 400', fx({ hp: 400 })],
    ['fx echo', fx({ echo: 0.45 })], ['fx drums', fx({ drums: 1 })], ['out of tune 40 cents', { ...wide, shapes: ['saw'], detune: 40 }],
    ['melody + bass/chords', { ...wide, shapes: SHAPES, poly: 1 }], ['hard mix, with bass/chords', { ...mix, poly: 0.5 }], ['hard mix, one voice (val)', { ...mix, poly: 0 }],
  ];
  return [...list.map(([name, cfg], i) => ({ name, cfg, seed0: 1e6 + i * 1000 })), { name: 'tune mix1', cfg: { ...mix, poly: 0 }, seed0: 3e6 }, { name: 'tune mix2', cfg: { ...mix, poly: 0.5 }, seed0: 3.1e6 }];
}
const rms = (a) => { let s = 0; for (const x of a) s += x * x; return Math.sqrt(s / a.length) + 1e-9; }, norm = (a) => { let m = 1e-9; for (const x of a) m = Math.max(m, Math.abs(x)); return a.map((x) => x / m); };
export const SETS = { 200: { kind: 'layers', seed0: 4e6, name: 'layers (tuning)' }, 201: { kind: 'layers', seed0: 4.1e6, name: 'song-like layers' }, 202: { kind: 'inject', seed0: 5e6, part: 0, name: 'inject (tuning)' }, 203: { kind: 'inject', seed0: 5.1e6, part: 1, name: 'melody in real songs' } };
export function layers(seed) {
  const r = rng(seed), lead = clip(seed, { ...R, shapes: ALL, lo: 60, hi: 90, poly: 0, detune: 10, jitter: 4 }), pcs = new Set(lead.notes.map((n) => n.midi % 12));
  const fit = (base, cfg) => { let best = null, bf = -1; for (let i = 0; i < 8; i++) { const c = clip(base + i * 1e5, cfg), f = c.notes.filter((n) => pcs.has(n.midi % 12)).length / (c.notes.length || 1); if (f > bf) { bf = f; best = c; } } return best; };   // the other parts in (about) the same key
  const mid = fit(seed + 1e7, { ...R, shapes: ['saw', 'supersaw', 'organ', 'pluck', 'chorus', 'square'], lo: 50, hi: 70, poly: 1 }), bass = fit(seed + 2e7, { ...R, shapes: ['saw', 'square', 'sine', 'fm1', 'triangle'], lo: 28, hi: 43, poly: 0, fx: { drive: 0, crush: 0, decimate: 1, lp: 0, hp: 0, noise: 99, echo: 0, drums: 1, gain: 1 } });
  const g = [[lead, 1], [mid, 0.4 + 0.5 * r()], [bass, 0.7 + 0.7 * r()]], pcm = new Float32Array(lead.pcm.length); for (const [c, k] of g) { const q = k / rms(c.pcm); for (let i = 0; i < pcm.length; i++) pcm[i] += c.pcm[i] * q; }
  const d = 1 + 2 * r(), out = norm(pcm).map((x) => Math.tanh(d * x));
  const notes = []; for (const n of [...lead.notes, ...mid.notes, ...bass.notes].sort((a, b) => a.on - b.on)) if (!notes.some((m) => m.midi === n.midi && Math.abs(m.on - n.on) < 0.06)) notes.push(n);
  return { pcm: out, notes };
}
export function inject(seed, i, part) {
  const dir = new URL(WC + 'songs/'), songs = fs.readdirSync(dir).filter((x) => x.endsWith('.mp3')).filter((_, k) => k % 2 === part), r = rng(seed), f = songs[i % songs.length], at = 30 + 60 * r();
  const o = spawnSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(2), '-t', '6', '-i', decodeURIComponent(dir.pathname.slice(1)) + f, '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], { maxBuffer: 1e8 }).stdout, song = new Float32Array(o.buffer.slice(o.byteOffset, o.byteOffset + o.length));
  const c = clip(seed, { ...R, shapes: ALL, lo: 48, hi: 88, poly: 0, detune: 10, jitter: 4 }), db = -9 + 9 * r(), k = (rms(song) * 10 ** (db / 20)) / rms(c.pcm);
  return { pcm: norm(c.pcm.map((x, j) => x * k + (song[j] || 0))), notes: c.notes, db };
}
