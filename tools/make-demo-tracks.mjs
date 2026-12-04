#!/usr/bin/env node
// Synthesises three small demo tracks (so the app has something to play on first run).
// Delete songs/demo/ whenever you add your own music.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'songs', 'demo');
fs.mkdirSync(OUT, { recursive: true });

const SR = 32000, TAU = Math.PI * 2;
let seed = 1;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function track(seconds, build) {
  const buf = new Float32Array(Math.floor(seconds * SR));
  const add = (t0, dur, fn) => {
    const a = Math.floor(t0 * SR), n = Math.floor(dur * SR);
    for (let i = 0; i < n && a + i < buf.length; i++) buf[a + i] += fn(i / SR, i / n);
  };
  seed = 7;
  build(add, seconds);
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const fade = SR * 0.6;
  for (let i = 0; i < buf.length; i++) {
    let v = Math.tanh((buf[i] / peak) * 1.4) * 0.9;
    if (i < fade) v *= i / fade;
    if (buf.length - i < fade) v *= (buf.length - i) / fade;
    buf[i] = v;
  }
  return buf;
}

// instruments (t = seconds since start, p = 0..1 progress through the note)
const kick = (add, t0, g = 1) => add(t0, 0.35, (t) => Math.sin(TAU * (45 * t + 90 * (1 - Math.exp(-t * 28)) / 28)) * Math.exp(-t * 9) * g);
const snare = (add, t0, g = 0.5) => add(t0, 0.22, (t) => (rnd() * 0.8 + Math.sin(TAU * 190 * t) * 0.4) * Math.exp(-t * 20) * g);
const hat = (add, t0, g = 0.18, d = 0.05) => add(t0, d, (t) => rnd() * Math.exp(-t * (3.5 / d)) * g);
const sub = (add, t0, len, f, g = 0.8) => add(t0, len, (t, p) => (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * 2 * f * t)) * Math.min(1, t * 80) * (1 - p) ** 0.5 * g);
const eight = (add, t0, len, f, g = 1) => add(t0, len, (t) => Math.sin(TAU * f * t * (1 + 0.6 * Math.exp(-t * 6)) ) * Math.exp(-t * 2.2) * g);
const saw = (t, f) => { const x = (t * f) % 1; return x * 2 - 1; };
const arp = (add, t0, len, f, g = 0.12) => add(t0, len, (t) => (saw(t, f) + saw(t, f * 1.005)) * 0.5 * Math.exp(-t * 11) * g);
const pad = (add, t0, len, notes, g = 0.12) => add(t0, len, (t, p) => {
  const env = Math.min(1, p * 6) * Math.min(1, (1 - p) * 4);
  let s = 0;
  for (const n of notes) { const f = mtof(n); s += Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * 1.004 * t) + 0.2 * Math.sin(TAU * f * 2 * t); }
  return (s / notes.length) * env * g;
});
const bell = (add, t0, f, g = 0.15) => add(t0, 1.6, (t) => (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 2.76 * t)) * Math.exp(-t * 3) * g);
const clap = (add, t0, g = 0.45) => add(t0, 0.18, (t) => rnd() * (Math.exp(-t * 28) + 0.6 * Math.exp(-((t - 0.02) ** 2) * 6000)) * g);

function write(name, buf) {
  const data = Buffer.alloc(buf.length * 2);
  for (let i = 0; i < buf.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(buf[i] * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(path.join(OUT, name), Buffer.concat([h, data]));
  console.log('wrote', name, (data.length / 1048576).toFixed(1) + ' MB');
}

// 1) Neon Drive – 110 bpm synthwave
write('WaveCloud Demo - Neon Drive.wav', track(42, (add, secs) => {
  const beat = 60 / 110, roots = [33, 29, 36, 31], chords = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
  for (let b = 0; b * beat * 4 < secs; b++) {
    const t = b * beat * 4, root = roots[b % 4], chord = chords[b % 4];
    if (b >= 1) pad(add, t, beat * 4, chord, b < 3 ? 0.07 : 0.11);
    for (let k = 0; k < 4; k++) {
      const tk = t + k * beat;
      if (b >= 1) kick(add, tk, 1);
      if (b >= 2 && k % 2 === 1) snare(add, tk);
      if (b >= 2) { hat(add, tk + beat / 2, 0.16); }
    }
    if (b >= 1) for (let s = 0; s < 8; s++) sub(add, t + s * beat / 2, beat / 2.2, mtof(root + (s % 4 === 3 ? 12 : 0)), 0.55);
    if (b >= 4) for (let s = 0; s < 16; s++) arp(add, t + s * beat / 4, beat / 4, mtof(chord[s % 3] + 12 + (s % 8 > 4 ? 12 : 0)), 0.1);
  }
}));

// 2) Slow Tide – 70 bpm ambient
write('WaveCloud Demo - Slow Tide.wav', track(44, (add, secs) => {
  const beat = 60 / 70, chords = [[50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64], [45, 52, 57, 61]];
  for (let b = 0; b * beat * 4 < secs; b++) {
    const t = b * beat * 4;
    pad(add, t, beat * 4.2, chords[b % 4], 0.22);
    if (b >= 2) { kick(add, t, 0.5); kick(add, t + beat * 2.5, 0.35); hat(add, t + beat * 3, 0.1, 0.12); }
    if (b >= 1) for (const s of [0.5, 1.75, 2.5, 3.25]) bell(add, t + s * beat, mtof(chords[b % 4][(Math.floor(s * 2)) % 4] + 24), 0.1);
  }
}));

// 3) Low Rider – 88 bpm 808 hip-hop (great for testing Bass Boost)
write('WaveCloud Demo - Low Rider.wav', track(40, (add, secs) => {
  const beat = 60 / 88, notes = [28, 28, 31, 26];
  for (let b = 0; b * beat * 4 < secs; b++) {
    const t = b * beat * 4, n = notes[b % 4];
    eight(add, t, beat * 1.8, mtof(n), 0.9);
    eight(add, t + beat * 2.5, beat * 1.2, mtof(n + (b % 2 ? 3 : 0)), 0.8);
    if (b >= 1) { kick(add, t, 0.5); clap(add, t + beat); clap(add, t + beat * 3); kick(add, t + beat * 2.5, 0.4); }
    if (b >= 2) for (let s = 0; s < 12; s++) hat(add, t + s * beat / 3, s % 3 === 0 ? 0.2 : 0.1);
    if (b >= 3) for (const s of [0, 1.5, 2, 3.25]) add(t + s * beat, 0.3, (tt) => saw(tt, mtof(n + 36 + (s > 1.9 ? 3 : 0))) * Math.exp(-tt * 9) * 0.13);
  }
}));
