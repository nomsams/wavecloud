// Whole made-up arrangements for the note fly: a lead or sung line, a second voice, chords (held, stabs, broken), bass, a drum kit, room, pumping and mastering, with the exact notes of every part.
// Every voice is a random one (a random row of overtones, formants, a glide into the note, vibrato, unison), so the fly has to learn what a note is, not ten fixed sounds. All from a seed; no recording is read.
import { rng } from '../notegen.mjs';
const SR = 44100, mtof = (m) => 440 * 2 ** ((m - 69) / 12), pick = (r, a) => a[Math.floor(r() * a.length)], bt = (r, a, b) => a + (b - a) * r();
const TAB = 2048, SIN = Float32Array.from({ length: TAB + 1 }, (_, i) => Math.sin((2 * Math.PI * i) / TAB));
/** a random voice. held: the kinds kept for testing */
function timbre(r, role, held) {
  const kind = r(), H = 48, amp = new Float64Array(H + 1), slope = role === 'bass' ? bt(r, 0.7, 2.2) : bt(r, 0.5, 2.6), odd = r() < 0.18, forms = r() < (role === 'lead' ? 0.6 : 0.2) ? [bt(r, 300, 900), bt(r, 900, 2400), bt(r, 2400, 3800)] : null, wild = r() < 0.5 ? bt(r, 0.2, 1) : 0;
  for (let h = 1; h <= H; h++) amp[h] = h ** -slope * (odd && h % 2 === 0 ? 0.05 : 1) * (wild ? Math.exp((r() * 2 - 1) * wild * 1.6) : 1);
  if (r() < 0.12) amp[1] *= bt(r, 0.05, 0.5);                                                          // a weak fundamental
  if (held) { const g = pick(r, [0, 1, 2]); if (g === 0) for (let h = 1; h <= H; h++) amp[h] = Math.abs(Math.sin(Math.PI * h * 0.23)) / h; if (g === 1) for (let h = 1; h <= H; h++) amp[h] = [1, 2, 3, 4, 6, 8].includes(h) ? 0.3 + r() : 0; if (g === 2) for (let h = 1; h <= H; h++) amp[h] = 1 / (1 + ((h - 5) / 2) ** 2) + (h === 1 ? 0.8 : 0); }
  return { amp, forms, uni: kind < 0.35 ? 2 + Math.floor(r() * 4) : 1, spread: bt(r, 4, 24), fm: kind > 0.86 ? { ratio: pick(r, [0.5, 1, 1, 2, 2, 3, 4]), idx: bt(r, 0.5, 3.5) } : null, dark: r() < 0.5 ? bt(r, 2, 14) : 0, sharp: r() < 0.12 ? bt(r, 0.0001, 0.0012) : 0,
    a: role === 'pad' ? bt(r, 0.01, 0.12) : bt(r, 0.001, 0.05), d: bt(r, 0.05, 0.5), s: r() < 0.35 ? 0 : bt(r, 0.35, 1), rel: bt(r, 0.01, role === 'pad' ? 0.5 : 0.2), glide: role === 'lead' && r() < 0.4 ? bt(r, 0.02, 0.09) : 0, vib: r() < 0.45 ? bt(r, 4, 45) : 0, rate: bt(r, 4, 7.5), breath: r() < 0.25 ? bt(r, 0.02, 0.2) : 0, tabs: new Map() };
}
function table(v, f0, bright) {                                                                         // one turn of the wave with every overtone that fits, per third of an octave
  const key = Math.round(Math.log2(f0) * 3) * 2 + (bright ? 1 : 0); let t = v.tabs.get(key); if (t) return t;
  t = new Float32Array(TAB + 1); let e = 0; for (let h = 1; h < v.amp.length && h * f0 < 19000; h++) { let a = v.amp[h]; if (!bright) a *= Math.exp(-0.35 * (h - 1)); if (v.forms) { const f = h * f0; let q = 0.12; for (const c of v.forms) q += Math.exp(-(((f - c) / (120 + c * 0.12)) ** 2)); a *= q; } if (a < 1e-4) continue; e += a * a; const p0 = ((h * h * 211) % TAB) | 0; for (let i = 0; i < TAB; i++) t[i] += a * SIN[(i * h + p0) & (TAB - 1)]; }
  const k = 1 / Math.sqrt(e / 2 + 1e-9); for (let i = 0; i < TAB; i++) t[i] *= k; t[TAB] = t[0]; v.tabs.set(key, t); return t;
}
/** plays one note; returns when it can no longer be heard (a plucked note ends before its key does) */
function play(out, v, r, n) {
  const f0 = mtof(n.midi + (n.cents || 0) / 100), start = Math.floor(n.on * SR), gate = Math.floor((n.off - n.on) * SR), total = Math.min(out.length - start, gate + Math.floor(v.rel * SR)), T1 = table(v, f0, true), T0 = v.dark ? table(v, f0, false) : T1, g = n.vel * 0.3;
  const U = v.uni, ph = Float64Array.from({ length: U }, () => r() * TAB), inc = Float64Array.from({ length: U }, (_, u) => (f0 / SR) * TAB * 2 ** (U > 1 ? (((u / (U - 1)) * 2 - 1) * v.spread) / 1200 : 0)), from = v.glide && n.from != null ? Math.max(-3, Math.min(3, n.from - n.midi)) : 0; let pm = r() * TAB, br = 0, bend = 1, env = 0, last = gate; const vph = r() * 6.28;
  for (let i = 0; i < total; i++) {
    const t = i / SR; if ((i & 15) === 0) { const vb = v.vib && t > 0.12 ? v.vib * Math.min(1, (t - 0.12) * 4) * Math.sin(vph + 6.2832 * v.rate * t) : 0; bend = 2 ** ((vb + (from ? from * 100 * Math.exp(-t / v.glide) : 0)) / 1200); }
    env = t < v.a ? t / v.a : v.s ? v.s + (1 - v.s) * Math.exp(-(t - v.a) / v.d) : Math.exp(-(t - v.a) / (v.d * 1.4)); if (i >= gate) env *= 1 - (i - gate) / (total - gate + 1); if (!v.s && env < 0.05 && last === gate && i < gate && t > v.a) last = i;
    let x = 0;
    if (v.fm) { pm += inc[0] * v.fm.ratio * bend; ph[0] += inc[0] * bend; x = 1.3 * SIN[((ph[0] + (TAB / 6.2832) * v.fm.idx * (0.3 + 0.7 * env) * SIN[pm & (TAB - 1)]) & (TAB - 1))]; }
    else for (let u = 0; u < U; u++) { const p = ph[u], k = p | 0, f = p - k, j = k & (TAB - 1); let y = T1[j] + (T1[j + 1] - T1[j]) * f; if (v.dark) { const m = Math.exp(-t * v.dark), z = T0[j] + (T0[j + 1] - T0[j]) * f; y = y * m + z * (1 - m); } x += y; ph[u] = p + inc[u] * bend; if (ph[u] > 1e6) ph[u] -= TAB * Math.floor(ph[u] / TAB); }
    if (U > 1) x /= Math.sqrt(U); if (v.breath) { br = 0.7 * br + 0.3 * (r() * 2 - 1); x += br * v.breath * 3; } out[start + i] += x * env * g;
  }
  return Math.min(n.off, n.on + last / SR);
}
const SCALES = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 9, 10], [0, 2, 4, 5, 7, 9, 10], [0, 1, 4, 5, 7, 8, 10]];
const rms = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length) + 1e-9; };
function kit(r, out, six, half, hard = 0) {
  const add = (at, dur, f) => { const s = Math.floor(at * SR), e = Math.min(out.length, s + Math.floor(dur * SR)); for (let i = Math.max(0, s); i < e; i++) out[i] += f((i - s) / SR); }, kd = bt(r, 5, 22), kf = bt(r, 42, 62), kp = bt(r, 60, 260), hd = bt(r, 25, 110), sd = bt(r, 9, 26), st = bt(r, 150, 260), clap = r() < 0.4, dist = bt(r, 1, 6), four = r() < 0.6, busy = r(), hg = bt(r, 0.15, 0.6), sg = bt(r, 0.4, 1);
  for (let k = 0; k * six < out.length / SR; k++) {
    const at = k * six, b = k % 16;
    if (four ? k % 4 === 0 : [0, 6, 10].includes(b) || (b === 13 && busy > 0.5)) { let ph = 0; add(at, hard ? Math.min(0.6, six * 3.6) : 0.45, (t) => { if (hard) { ph += (6.2832 * (hard + kp * 1.5 * Math.exp(-t * 38))) / SR; return Math.tanh(dist * 3 * Math.sin(ph) * Math.min(1, 1.4 * Math.exp(-t * 3))) * 0.8; } ph += (6.2832 * (kf + kp * Math.exp(-t * 32))) / SR; return Math.tanh(dist * Math.sin(ph) * Math.exp(-t * kd)) * 0.9; }); }
    if (b % (half ? 16 : 8) === (half ? 8 : 4)) { let hp = 0; add(at, 0.35, (t) => { const w = r() * 2 - 1; hp += 0.25 * (w - hp); return sg * ((w - hp) * Math.exp(-t * sd) * (clap && t < 0.03 ? Math.abs(Math.sin(t * 300)) : 1) * 0.7 + (clap ? 0 : 0.4 * Math.sin(6.2832 * st * t) * Math.exp(-t * 25))); }); }
    if (busy > 0.7 || k % 2 === 0 || (busy > 0.4 && r() < 0.3)) { let lp = 0; const o = k % 4 === 2 ? 0.4 : 1, v = hg * bt(r, 0.5, 1); add(at, 0.15, (t) => { const w = r() * 2 - 1; lp += 0.6 * (w - lp); return v * (w - lp) * Math.exp(-t * hd * o); }); }
  }
}
function room(r, x, wet, long) {                                                                       // a small Schroeder room
  const o = new Float32Array(x.length); for (const base of [1557, 1617, 1491, 1422, 1277]) { const d = Math.floor(base * bt(r, 0.8, 1.8)), g = long, b = new Float32Array(d); let p = 0, lp = 0; for (let i = 0; i < x.length; i++) { const y = b[p]; lp = 0.75 * y + 0.25 * lp; b[p] = x[i] + lp * g; o[i] += y * 0.2; p = p + 1 === d ? 0 : p + 1; } }
  for (const d of [225, 556]) { const b = new Float32Array(d); let p = 0; for (let i = 0; i < o.length; i++) { const y = b[p], v = o[i] + 0.5 * y; b[p] = v; o[i] = y - 0.5 * v; p = p + 1 === d ? 0 : p + 1; } } for (let i = 0; i < x.length; i++) x[i] += wet * o[i];
}
/** one arrangement of 6 seconds. opts: { held (test voices), only: 'lead' (just one line, to lay over a recording) } @returns { pcm, notes: [{ midi, on, off, part, db }] } */
export function song(seed, { held = false, only = null, seconds = 6 } = {}) {
  const r = rng(seed * 104729 + 71), N = Math.floor(seconds * SR), scale = pick(r, SCALES), root = Math.floor(r() * 12), bpm = bt(r, 76, 178), six = 15 / bpm, half = bpm > 130 && r() < 0.4, shift = -r() * six * 16, steps = Math.ceil((seconds - shift) / six), tune = bt(r, -18, 18), deg = (d, lo) => { const o = Math.floor(d / 7), m = root + scale[((d % 7) + 7) % 7] + 12 * o; return m + 12 * Math.ceil((lo - m) / 12); };
  const per = pick(r, [8, 16, 16, 16, 32]), prog = Array.from({ length: 1 + Math.ceil(steps / per) }, () => pick(r, [0, 0, 3, 4, 5, 5, 2, 6, 1])), chordAt = (k) => prog[Math.floor(k / per)], hum = r() < 0.4 ? 0.012 : 0.002, parts = [], add = (name, notes, db, role) => { if (notes.length) parts.push({ name, notes, db, v: timbre(r, role || name, held) }); };
  const note = (k, len, midi, vel, gate = bt(r, 0.8, 1)) => ({ midi, on: shift + k * six + hum * (r() - 0.5), off: shift + (k + len * gate) * six, vel, cents: tune + (r() - 0.5) * 8 });
  const line = (lo, hi, dense, rest) => { const o = [], all = []; for (let m = lo; m <= hi; m++) if (scale.includes((((m - root) % 12) + 12) % 12)) all.push(m); let i = Math.floor(bt(r, 0.2, 0.8) * all.length), k = Math.floor(r() * 4), prev = null; const motif = Array.from({ length: 8 }, () => [pick(r, dense), pick(r, [-3, -2, -1, -1, 0, 0, 1, 1, 2, 3, 5, -5])]); let q = 0;
    while (k < steps) { const [len, st] = r() < 0.7 ? motif[q++ % 8] : [pick(r, dense), pick(r, [-2, -1, 1, 2])]; if (r() < rest) { k += len; prev = null; continue; } i = Math.max(0, Math.min(all.length - 1, i + st)); let m = all[i]; if (r() < 0.04) m += pick(r, [-1, 1]); const n = note(k, len, m, bt(r, 0.6, 1), r() < 0.2 ? bt(r, 0.4, 0.7) : bt(r, 0.85, 1)); if (prev != null) n.from = prev; prev = m; o.push(n); k += len; } return o; };
  const base = pick(r, [52, 55, 60, 60, 64, 67, 72]), lead = line(base, base + pick(r, [12, 15, 19, 24]), pick(r, [[1, 2, 2, 3, 4], [2, 2, 4, 4, 6], [1, 1, 2], [4, 6, 8, 12]]), bt(r, 0.05, 0.3));
  if (only) add('lead', lead, 0);
  else {
    if (r() < 0.88) add('lead', lead, bt(r, -3, 6)); if (r() < 0.25) { const iv = pick(r, [2, 4, 5, 7, -3]); const all = scale; add('second', lead.filter(() => r() < 0.8).map((n) => { let m = n.midi, left = Math.abs(iv); while (left > 0) { m += Math.sign(iv); if (all.includes((((m - root) % 12) + 12) % 12)) left--; } return { ...n, midi: m, vel: n.vel * 0.9 }; }), bt(r, -6, 1), 'lead'); }
    if (r() < 0.8) { const style = pick(r, ['held', 'held', 'stab', 'arp']), low = pick(r, [48, 50, 55, 60]), size = pick(r, [3, 3, 4]), o = [], pat = Array.from({ length: 16 }, () => r() < 0.35), up = pick(r, [1, 2]);
      for (let k = 0; k < steps; k += style === 'held' ? per : style === 'arp' ? up : 1) { const d = chordAt(k), tones = [0, 2, 4, 6].slice(0, size).map((x) => { const m = deg(d + x, low); return m; }); if (style === 'held') for (const m of tones) o.push(note(k, per, m, bt(r, 0.6, 0.9), 0.97)); else if (style === 'stab') { if (pat[k % 16]) for (const m of tones) o.push(note(k, pick(r, [1, 2]), m, bt(r, 0.6, 1), 0.85)); } else { const all = [...tones, ...tones.map((m) => m + 12)].sort((a, b) => a - b); o.push(note(k, up, all[(k / up) % all.length | 0], bt(r, 0.6, 1), 0.9)); } } add('chords', o, bt(r, -9, 2), style === 'held' ? 'pad' : 'stab'); }
    if (r() < 0.8) { const o = [], style = pick(r, ['root', 'off', 'roll', 'walk']), low = pick(r, [26, 28, 31, 33, 36]); let pat = Array.from({ length: 16 }, () => r() < 0.45); pat[0] = true; for (let k = 0; k < steps; k++) { const m = deg(chordAt(k), low); if (style === 'root' && k % 8 === 0) o.push(note(k, 8, m, 0.9, 0.93)); if (style === 'off' && k % 4 === 2) o.push(note(k, 2, m, 0.9, 0.85)); if (style === 'roll' && k % 4) o.push(note(k, 1, m, 0.85, 0.85)); if (style === 'walk' && pat[k % 16]) o.push(note(k, 2, m + pick(r, [0, 0, 0, 12, 7]), 0.9, 0.85)); } add('bass', o, bt(r, -4, 6)); }
    if (!parts.length) add('lead', lead, 0);
  }
  const extra = rng(seed * 7 + 3), hard = extra() < 0.3; if (!only) for (const p of parts) if (extra() < 0.25) { const a = extra() * seconds * 0.6, from = extra() < 0.5; p.notes = p.notes.filter((n) => (from ? n.on >= a : n.on < a + 1.5)); }      // a part that comes in late or stops
  for (const p of parts) if (p.name === 'bass' && extra() < 0.35) p.dirt = { drive: 2 + 8 * extra(), lfo: extra() < 0.6 ? 1 / (six * pick(extra, [1, 2, 2, 4, 8])) : 0, lo: 150 + 300 * extra(), hi: 800 + 4000 * extra() };      // a growling, moving bass
  const mix = new Float32Array(N), notes = [], pump = !only && r() < 0.35 ? bt(r, 0.3, 0.9) : 0;
  for (const p of parts) {
    const b = new Float32Array(N), own = []; for (const n of p.notes) { const on = Math.max(0, n.on); if (n.off - on < 0.05 || on > seconds - 0.1) continue; if (n.on < 0) { if (n.off < 0.12) continue; } const m = { ...n, on, off: Math.min(seconds, n.off) }, end = play(b, p.v, r, m); if (end - on >= 0.05) own.push({ midi: n.midi, on, off: end, part: p.name, db: p.db }); }
    for (let i = own.length - 1; i > 0; i--) { }                                                       // (one line: overlaps on the same pitch are merged below)
    if (p.dirt) { const { drive, lfo, lo, hi } = p.dirt; let pk = 1e-9; for (const x of b) pk = Math.max(pk, Math.abs(x)); let y1 = 0, y2 = 0; for (let i = 0; i < N; i++) { const x = Math.tanh((drive * b[i]) / pk), f = lfo ? lo + (hi - lo) * (0.5 - 0.5 * Math.cos((6.2832 * lfo * i) / SR)) : hi, c = Math.min(0.9, (6.2832 * f) / SR); y1 += c * (x - y1); y2 += c * (y1 - y2); b[i] = y2; } }
    if (r() < 0.6) room(r, b, bt(r, 0.05, p.v.a > 0.03 ? 0.7 : 0.45), bt(r, 0.5, 0.86)); if (r() < 0.2) { const d = Math.floor(six * pick(r, [2, 3, 4]) * SR), g = bt(r, 0.1, 0.35); for (let i = d; i < N; i++) b[i] += g * b[i - d]; }
    if (pump && p.name !== 'lead' && p.name !== 'second') for (let i = 0; i < N; i++) { const t = (((i / SR - shift) % (six * 4)) + six * 4) % (six * 4); b[i] *= 1 - pump * Math.exp(-t * 9); }
    const g = 10 ** (p.db / 20) / rms(b) * 0.1; for (let i = 0; i < N; i++) mix[i] += b[i] * g; notes.push(...own);
  }
  if (!only) {
    if (r() < 0.78) { const d = new Float32Array(N), whole = new Float32Array(N + Math.ceil(-shift * SR)); kit(r, whole, six, half, hard ? mtof(24 + ((root + 12) % 12) + (r() < 0.5 ? 12 : 0)) : 0); d.set(whole.subarray(whole.length - N)); const g = 10 ** (bt(r, -6, 8) / 20) / rms(d) * 0.1; for (let i = 0; i < N; i++) mix[i] += d[i] * g; }
    if (r() < 0.3) { let a = 0; const g = 0.1 * 10 ** (bt(r, -26, -8) / 20), c = bt(r, 0.02, 0.9), up = r() < 0.4; for (let i = 0; i < N; i++) { a += c * (r() * 2 - 1 - a); mix[i] += a * g * (up ? (2 * i) / N : 1) / Math.sqrt(c / (2 - c) / 3); } }
    if (r() < 0.4) { const c = bt(r, 0.02, 0.5), k = bt(r, -0.6, 1.2); let y = 0; for (let i = 0; i < N; i++) { y += c * (mix[i] - y); mix[i] += k * (mix[i] - y); } }
    let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(mix[i])); const drive = r() < 0.75 ? bt(r, 1, 5) : 0.3; for (let i = 0; i < N; i++) mix[i] = Math.tanh((drive * mix[i]) / pk);
  }
  notes.sort((a, b) => a.on - b.on); const kept = []; for (const n of notes) { const same = kept.find((m) => m.midi === n.midi && Math.abs(m.on - n.on) < 0.06); if (same) { same.off = Math.max(same.off, n.off); continue; } kept.push(n); }
  return { pcm: mix, notes: kept, bpm };
}
