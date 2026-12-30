// Night tunnel, a Disco mode look: a drive through a neon tunnel in a Tokyo of the future. The road is a real one in three dimensions (walk): it turns left and right, climbs, dives
// and sometimes rolls over, one move every eight beats, and you always look along it, a little into the bend. Two rings of light a beat, so each reaches you as it is heard. The
// tunnel is as wide as the music asks (feelMelody): long, held notes open it, quick busy ones draw it tight and give it corners, and it swells on every beat. Particles hang in the
// air of the whole tunnel and are passed at the speed of the walls: snow when it is calm, rain when it gets busy, long warp lines at the drop (eng.drop, 0..1).
// The picture is made by the graphics chip (js/tunnelgl.js); without WebGL2 it is a plain wireframe of the same road.
import { shadeControls, hsl } from './lightfall.js';
import { makeTunnel } from './tunnelgl.js';

export const RINGS = 22;                   // how far you see, in rings
export const MOVE = 16;                    // rings a move lasts: eight beats
const PER_BEAT = 2;                        // rings a beat
const PER = 2, BACK = 1.5;                 // slices of the tunnel a ring, and how far behind you it still goes on
const STEP = 1.25;                         // from ring to ring, in tunnel radii
export const FLAKES = 340;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** where the song is in rings (two a beat); without a beat grid, at the tempo heard */
export function ringAt(eng, t) {
  if (eng.grid && eng.songTime != null) return ((eng.songTime - eng.grid.offset) * eng.grid.bpm * PER_BEAT) / 60;
  return (t * (eng.bpm || 120) * PER_BEAT) / 60;
}

const FOUR = [[-1, 0], [0, 1], [1, 0], [0, -1]];                          // left, up, right, down
/** move number i of the drive: { yaw, pitch, roll }, how hard it turns to the right, climbs and rolls. Every four moves hold one of each direction, in another order each time */
export function move(i) {
  const four = Math.floor(i / 4), order = [0, 1, 2, 3];
  for (let k = 3; k > 0; k--) { const j = Math.floor(hash(four * 7 + k) * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
  const [x, y] = FOUR[order[i - four * 4]], side = (hash(i + 900) - 0.5) * 1.1;
  return { yaw: x + (x ? 0 : side), pitch: y * 0.92 + (y ? 0 : side * 0.7), roll: hash(i + 400) < 0.3 ? (hash(i + 500) < 0.5 ? -1 : 1) : 0 };
}
/** how much the road turns at ring s: [yaw, pitch, roll] in radians a ring. A move starts and ends softly; the road belongs to the ring numbers, so it comes towards you */
export function bend(s, drop = 0) {
  const i = Math.floor(s / MOVE), m = move(i), at = s / MOVE - i, edge = clamp(Math.min(at, 1 - at) / 0.3), f = edge * edge * (3 - 2 * edge), k = 0.145 * (1 + 0.25 * drop);
  return [m.yaw * k * f + 0.018 * Math.sin(s * 0.31), m.pitch * k * f + 0.014 * Math.sin(s * 0.23 + 2), m.roll * 0.24 * f + 0.05 * drop];
}

const turn = (a, b, by) => { const c = Math.cos(by), s = Math.sin(by); return [a.map((v, i) => v * c + b[i] * s), b.map((v, i) => v * c - a[i] * s)]; };
/** the tunnel as seen from ring position `pos`: slices [{ s (ring position), c (its middle), r, u (its right and up) }] from just behind you to the far end, x right, y up, z ahead,
 *  you at 0, 0, 0 and looking along the road */
export function walk(pos, drop = 0, ahead = RINGS, back = BACK) {
  const go = (to, dir) => {
    const out = []; let s = pos, c = [0, 0, 0], r = [1, 0, 0], u = [0, 1, 0], f = [0, 0, 1];
    for (let k = dir > 0 ? Math.floor(pos * PER) + 1 : Math.floor(pos * PER); dir > 0 ? k <= to * PER : k >= to * PER; k += dir) {
      const next = k / PER, d = next - s, [yaw, pitch, roll] = bend((s + next) / 2, drop), half = d / 2;
      [f, r] = turn(f, r, yaw * half); [f, u] = turn(f, u, pitch * half);                          // half the turn, the way, the other half
      c = c.map((v, i) => v + f[i] * d * STEP);
      [f, r] = turn(f, r, yaw * half); [f, u] = turn(f, u, pitch * half); [r, u] = turn(r, u, roll * d);
      out.push({ s: next, c, r, u }); s = next;
    }
    return out;
  };
  return [...go(pos - back, -1).reverse(), ...go(pos + ahead, 1)];
}

/** The kind of melody that is playing, from the live bands above the bass: { busy, high } from -1 (long held notes; low) over 0 (as this song usually is) to 1 (many quick new notes; high), and
 *  `there` 0..1, whether there is any. Songs differ more from each other than their parts do, so each part is measured against the song's own last quarter of a minute or so */
export const newMelody = () => ({ level: 0, rise: 0.6, pitch: 0.48, usual: { rise: 0.6, pitch: 0.48 }, spread: { rise: 0.15, pitch: 0.02 }, age: 0, busy: 0, high: 0, there: 0 });
export function feelMelody(m, eng, dt) {
  const N = eng.bands.length, from = Math.floor(N * 0.3), to = Math.floor(N * 0.85), n = to - from; let level = 0, at = 0, rise = 0;
  for (let i = from; i < to; i++) { const v = eng.bands[i]; level += v; at += v * ((i - from) / n); if (eng.prev) rise += Math.max(0, v - eng.prev[i]); }
  const soon = 1 - Math.exp(-dt / 0.7); m.level += (level / n - m.level) * soon; m.there = clamp(m.level * 5);
  if (level / n > 0.03) {                                                  // a silence says nothing about the melody
    m.rise += (rise / n / Math.max(dt, 0.004) - m.rise) * soon; m.pitch += (at / level - m.pitch) * soon; m.age += dt;
    const slow = 1 - Math.exp(-dt / clamp(m.age, 3, 16));
    for (const k of ['rise', 'pitch']) { const off = m[k] - m.usual[k]; m.usual[k] += off * slow; m.spread[k] += (Math.abs(off) - m.spread[k]) * slow; }
  }
  const how = (k, least) => Math.tanh((m[k] - m.usual[k]) / (1.6 * Math.max(least, m.spread[k])));
  m.busy = how('rise', 0.06) * m.there; m.high = how('pitch', 0.008) * m.there;
  return m;
}
/** how wide the tunnel is for that melody, 1 = as ever: wide for held and low, tight for busy and high */
export const widthFor = (m) => clamp(1 - 0.17 * m.busy - 0.11 * m.high, 0.76, 1.26);
/** the width at ring s: it swells at the rings of the beat, a little more on the first of a bar, and a kick opens it all from where you are */
export const swell = (s, pos, kick = 0) => 1 + 0.035 * Math.cos(s * Math.PI) + 0.05 * Math.max(0, Math.cos((s * Math.PI) / 4)) ** 24 + 0.085 * kick * Math.exp(-Math.abs(s - pos) * 0.1);

/** the particles: { a, b (from and to, in the picture's space), i, near 0..1 } that hang along the road. They pass at the speed of the walls or a little faster; `long` is their length in rings */
export function flakes(slices, pos, t, width, long, count = FLAKES) {
  const out = [], first = slices[0].s, last = slices.length - 1, L = 13;
  const point = (s, x, y) => {
    const q = clamp((s - first) * PER, 0, last - 1e-6), k = Math.floor(q), f = q - k, A = slices[k], B = slices[k + 1];
    return [0, 1, 2].map((i) => A.c[i] + A.r[i] * x + A.u[i] * y + f * (B.c[i] + B.r[i] * x + B.u[i] * y - A.c[i] - A.r[i] * x - A.u[i] * y));
  };
  for (let i = 0; i < count; i++) {
    const speed = 1 + 0.3 * hash(i + 11), q = hash(i) * L - pos * speed, ahead = q - Math.floor(q / L) * L, a = hash(i + 5000) * Math.PI * 2, r = (0.3 + 0.62 * Math.sqrt(hash(i + 9000))) * width;
    const calm = clamp(1 - long * 1.5), x = Math.cos(a) * r + 0.05 * calm * Math.sin(t * (0.7 + hash(i + 40)) + i), y = Math.max(-0.52 * width, Math.sin(a) * r + 0.04 * calm * Math.sin(t * 0.9 + i * 2)), s = pos + ahead;
    if (ahead < 0.12) continue;
    out.push({ i, a: point(s, x, y), b: point(Math.min(pos + L, s + long * (0.6 + 0.8 * hash(i + 70))), x, y), near: (1 - ahead / L) ** (1.3 + Math.min(1.7, long * 0.8)) * clamp((ahead - 0.1) * 2) });
  }
  return out;
}

const CYAN = [20, 225, 255], PINK = [255, 40, 150], VIOLET = [130, 75, 255], AMBER = [255, 170, 50], HOT = [255, 70, 60];
const mixRGB = (a, b, u) => a.map((c, i) => c + (b[i] - c) * u);
/** the four lights of the city: two that take turns, one for the depths, one for the few warm spots */
export function palette(colours, accent, pos, drop) {
  if (colours === 'theme') return [accent, mixRGB(accent, [255, 255, 255], 0.45), accent.map((c) => c * 0.6), mixRGB(accent, [255, 255, 255], 0.2)];
  if (colours === 'mixed') return [0, 130, 230, 310].map((d) => hsl((pos * 2.5 + d + drop * 60) % 360 + (pos < 0 ? 360 : 0), 1, 0.58));
  return [mixRGB(CYAN, [70, 120, 255], drop * 0.45), mixRGB(PINK, HOT, drop * 0.5), mixRGB(VIOLET, PINK, drop * 0.6), AMBER];
}

/** the lens: how many pixels something as big as the tunnel's radius takes one radius away */
export const lens = (w, h) => 0.42 * Math.min(w, h) + 0.22 * Math.max(w, h);

/** how you look: a little into the bend and leaning into it. Rows of the turning matrix */
export function viewOf(slices, pos) {
  const q = clamp((pos + 4.5 - slices[0].s) * PER, 0, slices.length - 1.001), k = Math.floor(q), [x, y, z] = slices[k].c.map((v, i) => v + (q - k) * (slices[k + 1].c[i] - v));      // the middle of the road four and a half rings ahead, between two slices: anything else would shake
  const yaw = clamp(0.42 * Math.atan2(x, z), -0.5, 0.5), pitch = clamp(0.42 * Math.atan2(y, z), -0.45, 0.45), lean = clamp(yaw * 0.9, -0.3, 0.3);
  const f = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], r0 = [Math.cos(yaw), 0, -Math.sin(yaw)], u0 = [f[1] * r0[2] - f[2] * r0[1], f[2] * r0[0] - f[0] * r0[2], f[0] * r0[1] - f[1] * r0[0]];
  const [r, u] = turn(r0, u0, -lean);
  return [r, u, f];
}

const states = new WeakMap();

/** draws it all on a clear canvas of w x h device pixels; see drawLightFall for the arguments. Gives back what it drew (for tools/tunnel-lab.html) */
export function drawNightTunnel(g, eng, { w, h, dpr, t, accent, colours = 'synth', shade = null }) {
  let st = states.get(eng);
  if (!st) states.set(eng, st = { gl: null, last: t, melody: newMelody(), width: 1, pace: 1 / 60, detail: 1, wait: 1.5 });
  const dt = clamp(t - st.last, 0, 0.1), drop = eng.drop || 0, kick = eng.kickSharp || 0, pos = ringAt(eng, t); st.last = t;
  feelMelody(st.melody, eng, dt);
  // a device that cannot keep up gets a coarser picture, step by step
  if (dt > 0) { st.pace += (dt - st.pace) * 0.05; st.wait -= dt; if (st.pace > 1 / 40 && st.wait < 0 && st.detail > 0.4) { st.detail = Math.max(0.4, st.detail * 0.75); st.wait = 1; } }
  st.width += (widthFor(st.melody) * (1 + 0.08 * drop) - st.width) * (1 - Math.exp(-dt * 3));
  const slices = walk(pos, drop), view = viewOf(slices, pos), pal = palette(colours, accent, pos, drop), busy = clamp(0.35 + 0.65 * st.melody.busy) * st.melody.there;
  const long = 0.05 + 0.45 * busy + 1.5 * drop * drop, snow = flakes(slices, pos, t, st.width, long);
  const scene = { w, h, dpr, t, pos, drop, kick, flash: eng.melodyFlash || 0, busy, width: st.width, slices, radius: slices.map((q) => st.width * swell(q.s, pos, kick)), view, pal, snow, long, bands: eng.bands, lens: lens(w, h), detail: st.detail, middle: shade == null ? 0.47 : 0.42 };
  if (st.gl && st.gl.gl.isContextLost()) st.gl = null;
  if (st.gl === null) st.gl = typeof document === 'undefined' ? undefined : makeTunnel(hash) || undefined;
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  if (st.gl) g.drawImage(st.gl.draw(scene), 0, 0, w, h); else wire(g, scene);
  shadeControls(g, w, h, shade);
  return scene;
}

/** without WebGL2: rings, a few lines along the walls and the particles, on the same road */
function wire(g, q) {
  const { w, h, dpr, view, slices, radius, pal, snow, pos } = q;
  g.fillStyle = 'rgb(7,4,18)'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  const at = (p) => { const [x, y, z] = view.map((m) => m[0] * p[0] + m[1] * p[1] + m[2] * p[2]); return z < 0.12 ? null : [w / 2 + (x / z) * q.lens, h * q.middle - (y / z) * q.lens]; };
  const line = (a, b, rgb, alpha, wide) => { if (!a || !b) return; g.strokeStyle = `rgba(${rgb.map(Math.round)},${alpha.toFixed(3)})`; g.lineWidth = wide; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); };
  const S = 12, rim = slices.map((c, k) => Array.from({ length: S }, (_, i) => { const a = ((i + 0.5) / S) * Math.PI * 2, x = Math.sin(a) * 1.12 * radius[k], y = Math.max(-0.62, -Math.cos(a)) * radius[k]; return at(c.c.map((v, j) => v + c.r[j] * x + c.u[j] * y)); }));
  slices.forEach((c, k) => {
    const fade = clamp(1 - (c.s - pos) / 11), ring = Number.isInteger(c.s), rgb = pal[c.s % 4 === 0 || c.s % 4 === -0 ? 0 : 1];
    for (let i = 0; i < S; i++) { if (ring) line(rim[k][i], rim[k][(i + 1) % S], rgb, fade * (c.s % 2 ? 0.45 : 0.9), dpr * (1 + 2 * fade)); if (k && i % 2) line(rim[k - 1][i], rim[k][i], pal[2], fade * 0.6, dpr); }
  });
  for (const f of snow) line(at(f.a), at(f.b), [220, 235, 255], 0.7 * f.near, dpr * 1.3);
  g.globalCompositeOperation = 'source-over'; g.lineCap = 'butt';
}
