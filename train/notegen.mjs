// Our own melodies for the note fly, made from nothing: a tune in a random key and tempo, played by a synthesiser, with the exact note list
// (pitch, start, end) as the answer. Then, in steps: other octaves, other waveshapes and instruments, and the damage a real recording brings
// (distortion, bit crushing, filters, noise, echo, drums over it, a bass underneath, out-of-tune playing). Every clip comes from a seed, so a training
// worker and a test run can both make the same clip again. No audio file is read anywhere: nothing here comes from anybody's music.
import { RATE as NARROW } from '../fly/notefront.js';
let RATE = NARROW;                                                // clip() sets it: 22 050 for the C3-B5 fly, 44 100 for the fly that hears 20 Hz to 20 kHz

export function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const between = (r, a, b) => a + (b - a) * r();
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export const SHAPES = ['sine', 'triangle', 'square', 'saw', 'organ', 'pluck', 'fm1', 'fm2', 'flute', 'chorus'];      // what training may use
export const HELD_OUT = ['pulse25', 'supersaw', 'fm3', 'organ2'];                                                  // never trained on: does the fly know "a note" or only these voices?
const SCALES = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 7, 9], [0, 3, 5, 7, 10], [0, 2, 3, 5, 7, 9, 10], [0, 2, 3, 5, 7, 8, 11]];

/** the notes of a tune. cfg: { seconds, lo, hi (MIDI range of the melody), poly (chance of a second voice), repeat (chance a note is struck again on the same pitch) } @returns [{ midi, on, off (seconds), vel }] */
export function tune(r, cfg) {
  const scale = pick(r, SCALES), root = Math.floor(r() * 12), bpm = between(r, 70, 170), sixteenth = 60 / bpm / 4;
    const degrees = [];                                                                       // every scale note in range
  for (let m = cfg.lo; m <= cfg.hi; m++) if (scale.includes((((m - root) % 12) + 12) % 12)) degrees.push(m);
  if (degrees.length < 3) for (let m = cfg.lo; m <= cfg.hi; m++) degrees.push(m);
  const notes = [];
  let at = 0.15 + r() * 0.2, i = Math.floor(r() * degrees.length), prev = -1;
  while (at < cfg.seconds - 0.3) {
    const len = pick(r, [1, 1, 2, 2, 2, 3, 4, 4, 6, 8]) * sixteenth;
    if (r() < 0.14) { at += len; continue; }                                                // a rest
    const jump = r() < 0.18 ? pick(r, [-5, -4, -3, 3, 4, 5]) : pick(r, [-2, -1, -1, 0, 1, 1, 2]);
    if (r() >= cfg.repeat) i = Math.max(0, Math.min(degrees.length - 1, i + jump)); else if (prev >= 0) i = prev;
    prev = i;
    const gate = len * (r() < 0.25 ? between(r, 0.5, 0.75) : between(r, 0.88, 1));       // staccato now and then; mostly joined up
    notes.push({ midi: degrees[i], on: at, off: Math.min(cfg.seconds - 0.05, at + gate), vel: between(r, 0.55, 1) });
    at += len;
  }
  if (r() < cfg.poly) {                                                                     // a second voice: a bass line on the root or fifth, or chord stabs
    const lowest = Math.max(cfg.lo - 12, cfg.minMidi ?? 36), bass = r() < 0.6;
    const beat = sixteenth * pick(r, [4, 8]);
    for (let t = 0.1; t < cfg.seconds - 0.4; t += beat) {
      if (r() < 0.2) continue;
      const base = lowest + ((((root - lowest) % 12) + 12) % 12) + (r() < 0.7 ? 0 : 7);
      const tones = bass ? [base] : [base + 12, base + 12 + (scale.includes(3) ? 3 : 4), base + 19];
      for (const m of tones) if (m >= (cfg.minMidi ?? 36) && m <= (cfg.maxMidi ?? 95)) notes.push({ midi: m, on: t, off: Math.min(cfg.seconds - 0.05, t + beat * between(r, 0.6, 0.95)), vel: between(r, 0.4, 0.8), v: 1 });
    }
  }
  return notes.filter((n) => n.off - n.on >= 0.06 && n.midi >= (cfg.minMidi ?? 36) && n.midi <= (cfg.maxMidi ?? 95));
}

/* ---- the synthesiser ---- */
const blep = (t, dt) => (t < dt ? (t /= dt, t + t - t * t - 1) : t > 1 - dt ? (t = (t - 1) / dt, t * t + t + t + 1) : 0);

function voice(shape, r, note, detune, out) {
  const f0 = mtof(note.midi) * Math.pow(2, detune / 1200), a = between(r, 0.002, shape === 'pluck' ? 0.004 : 0.06), d = between(r, 0.05, 0.4), s = between(r, 0.4, 1), rel = between(r, 0.01, 0.12);
  const start = Math.floor(note.on * RATE), gate = Math.floor((note.off - note.on) * RATE), total = gate + Math.floor(rel * RATE);
  const vibRate = between(r, 4, 7), vibDepth = r() < 0.4 ? between(r, 3, 25) : 0, vibDelay = between(r, 0.05, 0.3);
  const dr = between(r, 0.04, 0.08);
  let ph = r(), ph2 = r(), ph3 = 0, lp = 0, breath = 0, h1 = 0, h2 = 0;
  const bars = Array.from({ length: 6 }, () => r()), parts = shape === 'supersaw' ? [-22, -11, 0, 9, 21].map((c) => ({ c, p: r() })) : null;
  const fmIdx = between(r, 0.8, 3), kind = shape === 'fm1' ? 1 : shape === 'fm2' ? 2 : 3;
  for (let i = 0; i < total && start + i < out.length; i++) {
    const t = i / RATE;
    let env = i < a * RATE ? i / (a * RATE) : i < (a + d) * RATE ? 1 - (1 - s) * ((i / RATE - a) / d) : s;
    if (shape === 'pluck') env = Math.exp(-t * 6 / Math.max(0.08, 0.3 + 0.7 * (1 - f0 / 2000)));       // the higher the pitch the quicker it dies; never a division by zero
    if (i >= gate) env *= Math.max(0, 1 - (i - gate) / (rel * RATE));
    const vib = vibDepth && t > vibDelay ? Math.pow(2, (vibDepth * Math.sin(2 * Math.PI * vibRate * t)) / 1200) : 1;
    const dt = Math.min(0.45, (f0 * vib) / RATE);
    ph += dt; ph -= Math.floor(ph);
    let x;
    switch (shape) {
      case 'sine': x = Math.sin(2 * Math.PI * ph); break;
      case 'triangle': x = 4 * Math.abs(ph - 0.5) - 1; break;
      case 'square': x = (ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.5) % 1, dt); x *= 0.7; break;
      case 'pulse25': x = (ph < 0.25 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.75) % 1, dt); x *= 0.7; break;
      case 'saw': x = (2 * ph - 1 - blep(ph, dt)) * 0.7; break;
      case 'chorus': { ph2 += dt * 1.0045; ph2 -= Math.floor(ph2); const p2 = ph2; x = 0.5 * ((2 * ph - 1 - blep(ph, dt)) + (2 * p2 - 1 - blep(p2, dt * 1.0045))) * 0.7; break; }
      case 'supersaw': { x = 0; for (const q of parts) { q.p += dt * Math.pow(2, q.c / 1200); q.p -= Math.floor(q.p); x += (2 * q.p - 1 - blep(q.p, dt)) / parts.length; } x *= 0.9; break; }
      case 'organ': x = (bars[0] * Math.sin(2 * Math.PI * ph) + bars[1] * Math.sin(4 * Math.PI * ph) + bars[2] * 0.7 * Math.sin(6 * Math.PI * ph) + bars[3] * 0.5 * Math.sin(8 * Math.PI * ph) + bars[4] * 0.3 * Math.sin(12 * Math.PI * ph)) / 2.2; break;
      case 'organ2': x = (Math.sin(2 * Math.PI * ph) * 0.6 + 0.8 * Math.sin(6 * Math.PI * ph) + 0.5 * Math.sin(10 * Math.PI * ph) + 0.4 * Math.sin(14 * Math.PI * ph) + 0.3 * Math.sin(2 * Math.PI * ph * 0.5 * 2)) / 2.3; break;
      case 'pluck': { const raw = 2 * ph - 1 - blep(ph, dt), cut = 0.04 + 0.5 * Math.exp(-t * 14); lp += cut * (raw - lp); x = lp * 1.6; break; }
      case 'fm1': case 'fm2': case 'fm3': { const ratio = kind; ph3 += (dt * ratio); ph3 -= Math.floor(ph3); x = Math.sin(2 * Math.PI * ph + fmIdx * (shape === 'fm3' ? 1.4 : 1) * env * Math.sin(2 * Math.PI * ph3)); break; }
      case 'flute': { breath = 0.92 * breath + 0.08 * (r() * 2 - 1); x = 0.8 * Math.sin(2 * Math.PI * ph) + 0.2 * Math.sin(4 * Math.PI * ph) + 0.08 * Math.sin(6 * Math.PI * ph) + dr * 5 * breath; break; }
      default: x = Math.sin(2 * Math.PI * ph);
    }
    out[start + i] += x * env * note.vel * 0.35;
  }
}

/* ---- the damage ---- */
function pinkNoise(r, n) { const o = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < n; i++) { const w = r() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; o[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25; } return o; }
const rms = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / (a.length || 1)) + 1e-9; };
function drums(r, out, bpm) {                                                                  // kick on the beat, hat between: they are loud, short and not notes
  const beat = (60 / bpm) * RATE, gain = between(r, 0.2, 0.7) * rms(out) * 3;
  for (let b = 0; b * beat < out.length; b++) {
    const s = Math.floor(b * beat);
    if (b % 2 === 0) { let ph = 0; for (let i = 0; i < 0.18 * RATE && s + i < out.length; i++) { const t = i / RATE; ph += 2 * Math.PI * (45 + 120 * Math.exp(-t * 30)) / RATE; out[s + i] += gain * Math.sin(ph) * Math.exp(-t * 18); } }
    const h = s + Math.floor(beat / 2); for (let i = 0; i < 0.05 * RATE && h + i < out.length; i++) out[h + i] += gain * 0.35 * (r() * 2 - 1) * Math.exp(-i / RATE * 90);
  }
}
const onePole = (x, a, high) => { let y = 0; for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = high ? x[i] - y : y; } };

/** apply a recipe of damage. fx: { drive, crush, decimate, lp (Hz), hp (Hz), noise (dB below the music, 99 = none), echo (0..0.5), drums (0..1), gain } */
export function damage(r, pcm, fx, bpm = 110) {
  if (fx.drums && r() < fx.drums) drums(r, pcm, bpm);
  if (fx.echo) { const d = Math.floor(between(r, 0.08, 0.3) * RATE), g = fx.echo; for (let i = d; i < pcm.length; i++) pcm[i] += g * pcm[i - d]; if (r() < 0.5) { const d2 = Math.floor(d * 1.7); for (let i = d2; i < pcm.length; i++) pcm[i] += g * 0.6 * pcm[i - d2]; } }
  if (fx.lp) onePole(pcm, Math.min(1, 2 * Math.PI * fx.lp / RATE), false);
  if (fx.hp) onePole(pcm, Math.min(1, 2 * Math.PI * fx.hp / RATE), true);
  let peak = 1e-9; for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  for (let i = 0; i < pcm.length; i++) pcm[i] /= peak;
  if (fx.drive) { const g = fx.drive; for (let i = 0; i < pcm.length; i++) pcm[i] = Math.tanh(g * pcm[i]) / Math.tanh(g); }
  if (fx.decimate > 1) { for (let i = 0; i < pcm.length; i++) if (i % fx.decimate) pcm[i] = pcm[i - (i % fx.decimate)]; }
  if (fx.crush) { const q = Math.pow(2, fx.crush - 1); for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(pcm[i] * q) / q; }
  if (fx.noise != null && fx.noise < 90) { const nz = r() < 0.5 ? pinkNoise(r, pcm.length) : Float32Array.from({ length: pcm.length }, () => r() * 2 - 1), k = rms(pcm) * Math.pow(10, -fx.noise / 20) / rms(nz); for (let i = 0; i < pcm.length; i++) pcm[i] += nz[i] * k; }
  const g = fx.gain || 1; for (let i = 0; i < pcm.length; i++) pcm[i] *= g;
}

export const CLEAN = { drive: 0, crush: 0, decimate: 1, lp: 0, hp: 0, noise: 99, echo: 0, drums: 0, gain: 1 };
/** a random recipe of damage; amount 0 (none) to 1 (a bad recording) */
export function randomDamage(r, amount) {
  const on = (p) => r() < p * (0.3 + 0.7 * amount);
  return {
    drive: on(0.5) ? between(r, 1.5, 3 + 12 * amount) : 0, crush: on(0.2) ? Math.round(between(r, 12 - 7 * amount, 12)) : 0, decimate: on(0.15) ? Math.round(between(r, 2, 2 + 4 * amount)) : 1,
    lp: on(0.3) ? between(r, 6000 - 4500 * amount, 7000) : 0, hp: on(0.3) ? between(r, 60, 60 + 300 * amount) : 0, noise: on(0.6) ? between(r, 32 - 26 * amount, 34) : 99,
    echo: on(0.35) ? between(r, 0.1, 0.1 + 0.4 * amount) : 0, drums: on(0.5) ? 1 : 0, gain: Math.pow(10, between(r, -24, -2) / 20),
  };
}

/** one clip. cfg: { seconds, lo, hi, shapes, poly, repeat, damage (0..1 or null), detune (cents, max), fx (a fixed recipe, instead of random) }
 *  @returns { pcm: Float32Array at 22 050 Hz, notes: [{ midi, on, off, vel }], desc } */
export function clip(seed, cfg) {
  RATE = cfg.rate || NARROW;
  const r = rng(seed * 7919 + 13), seconds = cfg.seconds || 6;
  const c = { seconds, lo: cfg.lo ?? 60, hi: cfg.hi ?? 71, poly: cfg.poly || 0, repeat: cfg.repeat ?? 0.12, minMidi: cfg.minMidi, maxMidi: cfg.maxMidi };
  const notes = tune(r, c), pcm = new Float32Array(Math.floor(seconds * RATE));
  const shape = pick(r, cfg.shapes || ['sine']), second = pick(r, cfg.shapes || ['sine']), detune = cfg.detune ? between(r, -cfg.detune, cfg.detune) : 0;
  for (const n of notes) voice(n.v ? second : shape, r, n, detune + (cfg.jitter ? between(r, -cfg.jitter, cfg.jitter) : 0), pcm);
  const fx = cfg.fx || (cfg.damage != null ? randomDamage(r, cfg.damage) : CLEAN);
  damage(r, pcm, fx);
  return { pcm, notes: notes.map((n) => ({ midi: n.midi, on: n.on, off: n.off, vel: n.vel })).sort((a, b) => a.on - b.on), desc: { shape, second, fx, detune } };
}
