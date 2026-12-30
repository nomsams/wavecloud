// Night tunnel, a Disco mode look: a drive through a neon tunnel in a Tokyo of the future. The road is a real one in three dimensions (walk): it turns left and right, climbs, dives
// and sometimes rolls over, one move every eight beats, and you always look along it, a little into the bend. Two rings of light a beat, so each reaches you as it is heard. The
// tunnel is as wide as the music asks (feelMelody): long, held notes open it, quick busy ones draw it tight and give it corners, and it swells on every beat. Particles hang in the
// air of the whole tunnel and are passed at the speed of the walls: snow when it is calm, rain when it gets busy, long warp lines at the drop (eng.drop, 0..1).
// It is not only Tokyo: every 64 beats another ride begins (rideAt): cherry trees in flower, the sea by Atlantis, a gorge under the northern lights, space, a fractal; or the one the listener picked.
// The picture is made by the graphics chip (js/tunnelgl.js); without WebGL2 it is a plain wireframe of the same road.
import { shadeControls, hsl } from './lightfall.js';
import { makeTunnel } from './tunnelgl.js';
import { PALM, CHERRY, PINE, COLUMN, RUIN, KELP, CORAL, JELLY, FISH, WHALE, TORII, ARCH, LANTERN, CRYSTAL, BALLOON, CHIMNEY, HOUSES, CACTUS, GIANT, LEAVES, PARROT, GLOWPLANT, ISLAND, WILLOW, BIRCH, CABIN, BERG, BEAR, IGLOO, SKYLANTERN, PYRAMID, CAMEL, ACACIA, ELEPHANT, GIRAFFE, PAGODA, REINDEER, ROCKARCH, TREASURY, MACHU, STONEHOUSE, LLAMA, TAJ, CYPRESS, WATCHTOWER, MAPLE, COLOSSEUM, UMBRELLA, STEPS, MOAI, EIFFEL, SANTORINI, VOLCANO, OCTOPUS, ANGLER, HUMPBACK, MANTA, SHARK, VIPER, WRECK, MEDUSA, LIGHT } from './drivepics.js';

export const RINGS = 22;                   // how far you see, in rings
export const MOVE = 16;                    // rings a move lasts: eight beats
const PER_BEAT = 2;                        // rings a beat
const PER = 2, BACK = 1.5;                 // slices of the tunnel a ring, and how far behind you it still goes on
const STEP = 1.25;                         // from ring to ring, in tunnel radii
const RUSH = 0.55;                         // how much further apart they are at the drop: still two a beat, but the road goes by that much faster
export const FLAKES = 340;
export const RIDES = ['tokyo', 'sakura', 'sea', 'peak', 'warp', 'balloons', 'rio', 'canyon', 'amazon', 'floating', 'siberia', 'pole', 'lanterns', 'egypt', 'safari', 'fractal', 'petra', 'machu', 'taj', 'wall', 'rome', 'maya', 'easter', 'paris', 'santorini', 'volcano', 'abyss'], RIDE = 128;      // the rides in their order, and how many rings one lasts: 64 beats
const orders = new Map();
/** the order of the rides in a song: Tokyo first, the others mixed by the song's own number (0: as in RIDES) */
const orderOf = (seed) => { let o = orders.get(seed); if (!o) { o = RIDES.map((_, i) => i); if (seed) for (let i = o.length - 1; i > 1; i--) { const j = 1 + Math.floor(hash(seed * 0.37 + i * 17) * i); [o[i], o[j]] = [o[j], o[i]]; } if (orders.size > 50) orders.clear(); orders.set(seed, o); } return o; };
/** which ride ring s belongs to (its number in RIDES); choice: one of them for the whole song, or 'all' */
export const rideAt = (s, choice = 'all', seed = 0) => { const own = RIDES.indexOf(choice), n = RIDES.length; return own >= 0 ? own : orderOf(seed)[((Math.floor(s / RIDE) % n) + n) % n]; };
/** the haze at the end of each ride */
const HAZE = [[0.030, 0.012, 0.062], [0.150, 0.042, 0.110], [0.008, 0.080, 0.125], [0.022, 0.060, 0.105], [0.022, 0.012, 0.062], [0.360, 0.170, 0.140], [0.230, 0.080, 0.150], [0.330, 0.125, 0.075], [0.040, 0.120, 0.070], [0.022, 0.075, 0.170], [0.230, 0.205, 0.265], [0.020, 0.060, 0.150], [0.110, 0.045, 0.060], [0.100, 0.070, 0.120], [0.390, 0.140, 0.040], [0.026, 0.008, 0.070],
  [0.150, 0.060, 0.062], [0.230, 0.300, 0.300], [0.370, 0.205, 0.285], [0.350, 0.190, 0.130], [0.200, 0.110, 0.170], [0.045, 0.110, 0.095], [0.270, 0.105, 0.200], [0.100, 0.068, 0.165], [0.400, 0.210, 0.235], [0.170, 0.034, 0.018], [0.004, 0.030, 0.058]];

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** where the song is in rings (two a beat); without a beat grid, at the tempo heard */
export function ringAt(eng, t) {
  if (eng.grid && eng.songTime != null) return ((eng.songTime - eng.grid.offset) * eng.grid.bpm * PER_BEAT) / 60;
  return (t * (eng.bpm || 120) * PER_BEAT) / 60;
}

const FOUR = [[-1, 0], [0, 1], [1, 0], [0, -1]];                          // left, up, right, down
/** move number i of the drive: { yaw, pitch, roll }, how hard it turns to the right, climbs and rolls. Every four moves hold one of each direction, in another order each time */
export function move(i) { let m = moves.get(i); if (!m) { if (moves.size > 60) moves.clear(); moves.set(i, m = moveOf(i)); } return m; }
const moves = new Map();
function moveOf(i) {
  const four = Math.floor(i / 4), order = [0, 1, 2, 3];
  for (let k = 3; k > 0; k--) { const j = Math.floor(hash(four * 7 + k) * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
  const [x, y] = FOUR[order[i - four * 4]], side = (hash(i + 900) - 0.5) * 1.1;
  return { yaw: x + (x ? 0 : side), pitch: y * 1.05 + (y ? 0 : side * 0.7), roll: hash(i + 400) < 0.3 ? (hash(i + 500) < 0.5 ? -1 : 1) : 0 };
}
/** how much the road turns at ring s: [yaw, pitch, roll] in radians a ring. A move starts and ends softly; the road belongs to the ring numbers, so it comes towards you */
export function bend(s, drop = 0) {
  const i = Math.floor(s / MOVE), m = move(i), at = s / MOVE - i, edge = clamp(Math.min(at, 1 - at) / 0.3), f = edge * edge * (3 - 2 * edge), k = 0.172 * (1 + 0.25 * drop);
  return [m.yaw * k * f + 0.018 * Math.sin(s * 0.31), m.pitch * k * f + 0.014 * Math.sin(s * 0.23 + 2), m.roll * 0.24 * f + 0.05 * drop];
}

const turn = (a, b, by) => { const c = Math.cos(by), s = Math.sin(by); return [[a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s], [b[0] * c - a[0] * s, b[1] * c - a[1] * s, b[2] * c - a[2] * s]]; };
/** the tunnel as seen from ring position `pos`: slices [{ s (ring position), c (its middle), r, u (its right and up) }] from just behind you to the far end, x right, y up, z ahead,
 *  you at 0, 0, 0 and looking along the road */
export function walk(pos, drop = 0, ahead = RINGS, back = BACK) {
  const step = STEP * (1 + RUSH * drop), go = (to, dir) => {
    const out = []; let s = pos, c = [0, 0, 0], r = [1, 0, 0], u = [0, 1, 0], f = [0, 0, 1];
    for (let k = dir > 0 ? Math.floor(pos * PER) + 1 : Math.floor(pos * PER); dir > 0 ? k <= to * PER : k >= to * PER; k += dir) {
      const next = k / PER, d = next - s, [yaw, pitch, roll] = bend((s + next) / 2, drop), half = d / 2;
      [f, r] = turn(f, r, yaw * half); [f, u] = turn(f, u, pitch * half);                          // half the turn, the way, the other half
      c = [c[0] + f[0] * d * step, c[1] + f[1] * d * step, c[2] + f[2] * d * step];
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

/** what stays the same about each particle: hash(i + 11), hash(i), its direction, how far out, and four more */
const OWN = Array.from({ length: FLAKES }, (_, i) => { const a = hash(i + 5000) * Math.PI * 2; return { fast: 1 + 0.3 * hash(i + 11), at: hash(i), cos: Math.cos(a), sin: Math.sin(a), out: 0.3 + 0.62 * Math.sqrt(hash(i + 9000)), sway: 0.7 + hash(i + 40), long: 0.6 + 0.8 * hash(i + 70) }; });
/** the particles: { a, b (from and to, in the picture's space), i, near 0..1 } that hang along the road. They pass at the speed of the walls or a little faster; `long` is their length in rings */
export function flakes(slices, pos, t, width, long, count = FLAKES) {
  const out = [], first = slices[0].s, last = slices.length - 1, L = 13;
  const point = (s, x, y) => {
    const q = clamp((s - first) * PER, 0, last - 1e-6), k = Math.floor(q), f = q - k, A = slices[k], B = slices[k + 1];
    const one = (i) => A.c[i] + A.r[i] * x + A.u[i] * y + f * (B.c[i] + B.r[i] * x + B.u[i] * y - A.c[i] - A.r[i] * x - A.u[i] * y); return [one(0), one(1), one(2)];
  };
  const calm = clamp(1 - long * 1.5);
  for (let i = 0; i < count; i++) {
    const own = OWN[i], q = own.at * L - pos * own.fast, ahead = q - Math.floor(q / L) * L, r = own.out * width;
    if (ahead < 0.12) continue;
    const x = own.cos * r + 0.05 * calm * Math.sin(t * own.sway + i), y = Math.max(-0.52 * width, own.sin * r + 0.04 * calm * Math.sin(t * 0.9 + i * 2)), s = pos + ahead;
    out.push({ i, a: point(s, x, y), b: point(Math.min(pos + L, s + long * own.long), x, y), near: (1 - ahead / L) ** (1.3 + Math.min(1.7, long * 0.8)) * clamp((ahead - 0.1) * 2) });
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

/** what stands along the open rides (blossom, sea, mountains), the far ones first: [{ j (which slice), x, y (its middle), w, h (half its size), kind (js/drivepics.js; LIGHT + 1: a hoop of light), tint }] */
export function things(slices, pos, choice, t = 0, kick = 0, seed = 0) {
  const out = [], G = -0.62;
  for (let j = slices.length - 1; j >= 0; j--) {
    // what swims or flies goes outwards, the way it looks: you pass it so fast that it would seem to go tail first otherwise. come: 0 far away, 1 here
    const s = slices[j].s, come = 1 - (s - pos) / RINGS, id = rideAt(s - 1e-6, choice, seed), n = Math.round(s * PER); if (s < pos + 0.1 || id === 0 || id === 4 || id === 15) continue;
    const put = (kind, x, w, h, tint = [1, 1, 1], y = G + h * 0.97) => out.push({ j, x, y, w, h, kind, tint }), whole = n % PER === 0, r = Math.round(s), lamp = 0.8 + 0.35 * kick, hoop = (tint, power) => { if (whole && r % 2 === 0) put(LIGHT + 1, 0, 1.42, 1.42, tint.map((v) => v * power * lamp * (r % 8 === 0 ? 1.5 : 1)), 0.12); };
    if (id === 1) {
      for (const sd of [-1, 1]) { const a = hash(n * 2 + sd), big = 1.10 + 0.40 * a, v = 0.86 + 0.18 * hash(n + sd * 5); if (hash(n * 3 + sd * 11) < 0.4) put(CHERRY + (hash(n + sd) < 0.5 ? 0 : 1), sd * (3.0 + 0.6 * a), 1.2, 1.25, [0.62, 0.50, 0.66]); if ((n + (sd > 0 ? 1 : 0)) % 2 === 0) put(CHERRY + (a < 0.5 ? 0 : 1), sd * (1.95 + 0.25 * hash(n * 7 + sd)), (n % 4 < 2 ? 1 : -1) * big, big, [1.0 * v, 0.84 * v, 0.94 * v]); if (whole && r % 2 === 0) { put(LANTERN, sd * 1.06, 0.20, 0.20); put(LIGHT, sd * 1.06, 0.42, 0.42, [1.0 * lamp, 0.48 * lamp, 0.16 * lamp], G + 0.24); } }
      if (whole && r % 8 === 0) put(TORII, 0, 1.36, 1.02);
    } else if (id === 2) {
      for (const sd of [-1, 1]) { const a = hash(n * 2 + sd); if (hash(n * 3 + sd) < 0.8) put(a < 0.72 ? KELP : CORAL, sd * (1.7 + 1.5 * hash(n * 5 + sd)), a < 0.72 ? 0.55 : 0.36, a < 0.72 ? 0.5 + 0.5 * hash(n + sd) : 0.36); if (whole && (r + (sd > 0 ? 1 : 0)) % 2 === 0) put(a < 0.65 ? COLUMN : RUIN, sd * 1.28, 0.80 + 0.2 * a, 0.80 + 0.2 * a);
        if (hash(n * 11 + sd) < 0.30) { const big = 0.26 + 0.24 * hash(n + 9), y = 0.45 + 0.9 * hash(n * 13 + sd) + 0.08 * Math.sin(t * 1.1 + n), x = sd * (0.75 + 1.3 * hash(n * 17 + sd)); put(LIGHT, x, big * 2, big * 2, n % 2 ? [0.10, 0.32, 0.45] : [0.32, 0.14, 0.45], y + big * 0.3); put(JELLY, x, big * (1 + 0.10 * kick), big * (1 - 0.06 * kick), [1, 1, 1], y); } }
      if (hash(n * 19) < 0.55) for (let i = 0; i < 5; i++) { const way = hash(n * 23) < 0.5 ? -1 : 1, x = way * (0.75 + 1.2 * hash(n) + 1.6 * come + (hash(n * 7 + i) - 0.5) * 0.9); put(FISH, x, way * 0.095 * (0.94 + 0.06 * Math.sin(t * 14 + i * 2)), 0.065, [1, 1, 1], 0.55 + 1.3 * hash(n * 29) + (hash(n * 9 + i) - 0.5) * 0.4); }
      if (whole && r % 32 === 20) put(WHALE, 3.2 - ((r - pos) / RINGS) * 5.4, 1.35, 1.35, [0.9, 0.9, 0.9], 2.15 + 0.06 * Math.sin(t * 0.8));
      if (whole && r % 8 === 0) put(ARCH, 0, 1.12, 1.10); else hoop([0.25, 0.75, 0.80], 0.26);
    } else if (id === 3) {
      for (const sd of [-1, 1]) { const big = 0.55 + 0.50 * hash(n * 2 + sd); if (hash(n * 3 + sd) < 0.5) put(PINE + (n & 1), sd * (1.55 + 0.45 * hash(n * 5 + sd)), big * 0.8, big, [0.85, 0.9, 1]); if (hash(n * 7 + sd) < 0.55) put(PINE + (hash(n) < 0.5 ? 1 : 0), sd * (2.2 + 1.1 * hash(n * 11 + sd)), big * 1.0, big * 1.25, [0.8, 0.85, 0.95]); if (hash(n * 13 + sd) < 0.22) { put(LIGHT, sd * 1.12, 0.55, 0.55, n % 2 ? [0.10, 0.45, 0.55] : [0.32, 0.16, 0.55], G + 0.2); put(CRYSTAL, sd * 1.12, 0.25, 0.25 + 0.1 * hash(n)); } }
      hoop([0.20, 1.0, 0.62], 0.42);
    } else {
      const h = (k) => hash(n * k + id * 7), c = (v, a = 1, b = 1, d = 1) => [v * a, v * b, v * d];
      for (const sd of [-1, 1]) {
        const a = hash(n * 2 + sd), b = hash(n * 3 + sd * 5), e = hash(n * 5 + sd * 3), flip = hash(n + sd * 9) < 0.5 ? 1 : -1, far = 2.3 + 1.1 * e, post = whole && r % 2 === 0;
        if (id === 5) { if (b < 0.42) { const big = 0.45 + 0.45 * a; put(CHIMNEY, sd * (1.45 + 0.7 * e), flip * big, big, c(0.85, 1, 0.94, 0.98)); } if (e < 0.5) put(CHIMNEY, sd * (2.4 + 0.9 * b), 0.8, 0.8, c(0.7, 1, 0.88, 0.95)); if (hash(n * 7 + sd) < 0.62) { const big = 0.30 + 0.34 * hash(n * 11 + sd), x = sd * (0.85 + 1.9 * hash(n * 13 + sd)) + 0.05 * Math.sin(t * 0.4 + n), y = 0.15 + 1.75 * hash(n * 17 + sd) + 0.05 * Math.sin(t * 0.6 + n); put(BALLOON + Math.floor(hash(n * 19 + sd) * 3), x, big, big, c(0.98)); put(LIGHT, x, big * 0.6, big * 0.6, c((0.25 + 0.8 * kick), 1, 0.6, 0.2), y - big * 0.68); out[out.length - 2].y = y; } }
        else if (id === 6) { const big = 0.85 + 0.35 * a; if (sd > 0 || n % 2) put(HOUSES + (flip > 0 ? 1 : 0), sd * (1.85 + 0.25 * e), flip * big, big, c(0.80)); if (n % 2) put(HOUSES + (flip > 0 ? 0 : 1), sd * 2.85, flip * 1.35, 1.45, c(0.55, 1, 0.9, 1.05)); if (post && r % 4 === 0) put(PALM + (r % 8 ? 1 : 0), sd * 1.10, flip * 0.85, 0.95, c(1.0)); }
        else if (id === 7) { const big = 0.32 + 0.25 * a; if (b < 0.4) put(CACTUS, sd * (1.10 + 0.8 * e), flip * big, big, c(0.95, 1, 0.9, 0.85)); }
        else if (id === 8) { const big = 1.0 + 0.4 * a; if (b < 0.5) put(GIANT, sd * (1.75 + 0.35 * e), flip * big * 1.05, big, c(0.95)); if (e < 0.5) put(GIANT, sd * far * 1.1, 1.6, 1.6, c(0.6, 0.85, 1, 0.95)); put(LEAVES, sd * (1.18 + 0.35 * b), flip * 0.30, 0.22 + 0.14 * e, c(1.0)); if (hash(n * 7 + sd) < 0.4) put(LIGHT, sd * (0.4 + 1.2 * a), 0.10, 0.10, c(0.5 + 0.5 * Math.sin(t * 1.4 + n * 3), 0.9, 1, 0.3), -0.3 + 1.1 * e); }
        else if (id === 9) { const v = 0.85 + 0.35 * kick; put(GLOWPLANT, sd * (1.22 + 0.45 * b), flip * 0.36, 0.26 + 0.18 * a, c(v)); if (b < 0.32) { const big = 0.8 + 0.3 * a; put(WILLOW, sd * (1.85 + 0.4 * e), flip * big, big, c(0.95)); } if (hash(n * 7 + sd) < 0.30) { const big = 0.45 + 0.45 * hash(n * 11 + sd); put(ISLAND, sd * (1.3 + 1.6 * hash(n * 13 + sd)), flip * big * 1.1, big, c(1.05), 1.05 + 0.9 * e + 0.05 * Math.sin(t * 0.5 + n)); } if (hash(n * 9 + sd) < 0.6) put(LIGHT, sd * (0.2 + 1.6 * a), 0.09, 0.09, n % 2 ? [0.3, 0.95, 1.0] : [0.85, 0.4, 1.0], -0.35 + 1.4 * e + 0.05 * Math.sin(t + n)); }
        else if (id === 10) { const big = 0.75 + 0.4 * a; if (b < 0.55) put(BIRCH, sd * (1.45 + 0.4 * e), flip * big * 0.9, big, c(0.88, 0.95, 0.96, 1.05)); if (e < 0.6) put(b < 0.5 ? PINE : BIRCH, sd * far, 1.0, 1.25, c(0.75, 0.95, 0.97, 1.1)); if (whole && r % 8 === (sd > 0 ? 2 : 6)) { put(CABIN, sd * 1.75, flip * 0.62, 0.62, c(0.95)); put(LIGHT, sd * 1.75, 0.8, 0.8, [0.42, 0.22, 0.07], -0.25); } if (whole && r % 8 === (sd > 0 ? 5 : 1)) put(REINDEER, sd * 1.28, flip * 0.28, 0.30, c(0.95)); }
        else if (id === 11) { const big = 0.45 + 0.6 * a; if (b < 0.42) put(BERG, sd * (1.35 + 0.5 * big + 0.5 * e), flip * big, big, c(0.92, 0.95, 0.98, 1.05)); if (e < 0.4) put(BERG, sd * 3.0, flip * 1.3, 1.2, c(0.65, 0.85, 0.95, 1.15)); if (whole && r % 8 === (sd > 0 ? 3 : 7)) put(BEAR, sd * 1.30, flip * 0.32, 0.30, c(0.95)); if (whole && r % 16 === (sd > 0 ? 6 : 13)) { put(IGLOO, sd * 1.55, -sd * 0.45, 0.42, c(0.95)); put(LIGHT, sd * 1.40, 0.4, 0.4, [0.55, 0.28, 0.09], -0.45); } }
        else if (id === 12) { if (whole && r % 4 === (sd > 0 ? 0 : 2)) put(PAGODA, sd * (1.85 + 0.3 * a), sd * (0.85 + 0.3 * b), 0.95 + 0.25 * b, c(0.95)); put(LIGHT, sd * (1.02 + 0.9 * b * b), 0.12, 0.12, c(0.75 + 0.25 * Math.sin(t * 5 + n * 2 + sd), 1, 0.52, 0.18), G + 0.05); for (let i = 0; i < 4; i++) { const H = 2.6, y = (((hash(n * 7 + i * 3 + sd) * H + t * (0.10 + 0.10 * hash(n + i))) % H) + H) % H, x = sd * (0.15 + 2.6 * hash(n * 11 + i * 5 + sd)), v = clamp(y * 3) * clamp((H - y) * 2); if (v < 0.05 || (y < 0.5 && Math.abs(x) < 0.9)) continue; const big = (0.075 + 0.06 * hash(n + i * 7)) * v; put(SKYLANTERN, x, big, big * 1.15, c(1), G + 0.12 + y); } }
        else if (id === 13) { if (whole && r % 8 === (sd > 0 ? 2 : 6)) { put(PYRAMID, sd * 2.75, -sd * 1.35, 1.10, c(0.95, 1, 0.9, 0.92)); put(PYRAMID, sd * 1.75, -sd * 0.55, 0.45, c(0.95, 1, 0.9, 0.92)); } if (b < 0.25) put(PALM + (n & 1), sd * (1.35 + 0.5 * e), flip * 0.75, 0.85, c(1.05)); if (whole && r % 8 === (sd > 0 ? 5 : 1)) for (let i = 0; i < 3; i++) put(CAMEL, sd * (1.32 + 0.52 * i), flip * 0.32, 0.33, c(0.95)); if (post) put(LIGHT, sd * 1.04, 0.28, 0.28, c(0.75 + 0.15 * Math.sin(t * 9 + n), 1, 0.52, 0.16), -0.36); }
        else if (id === 16) { if (whole && r % 6 === (sd > 0 ? 1 : 4)) put(TREASURY, sd * 2.15, 1.10, 1.22, c(0.95)); if (whole && r % 8 === (sd > 0 ? 6 : 2)) for (let i = 0; i < 2; i++) put(CAMEL, sd * (1.30 + 0.5 * i), flip * 0.32, 0.33, c(0.75, 1, 0.88, 0.88)); put(LIGHT, sd * (1.02 + 0.22 * a), 0.19, 0.19, c(0.85 + 0.2 * Math.sin(t * 6 + n * 2 + sd), 1, 0.52, 0.18), G + 0.06); }
        else if (id === 17) { if (whole && r % 16 === (sd > 0 ? 4 : 12)) put(MACHU, sd * 3.0, 1.85, 1.85, c(0.95)); if (b < 0.34) { const big = 0.38 + 0.18 * a; put(STONEHOUSE, sd * (1.62 + 0.7 * e), sd * big * 1.05, big, c(0.85)); } if (whole && r % 6 === (sd > 0 ? 2 : 5)) for (let i = 0; i < 2; i++) put(LLAMA, sd * (1.22 + 0.36 * i), flip * (0.27 - 0.05 * i), 0.28 - 0.05 * i, c(0.72)); if (e < 0.5) put(LEAVES, sd * (1.18 + 0.35 * a), flip * 0.24, 0.17, c(0.9)); if (hash(n * 9 + sd) < 0.35) put(LIGHT, sd * (1.4 + 1.6 * a), 1.0, 0.45, c(0.20, 0.9, 1, 1), 0.1 + 0.8 * e); }
        else if (id === 18) { if (whole && r % 16 === (sd > 0 ? 4 : 12)) put(TAJ, sd * 3.0, 1.75, 1.75, c(0.80)); if (whole) put(CYPRESS, sd * 1.42, 0.55, 0.74, c(0.95)); if (post && r % 4 === 0) put(UMBRELLA, sd * 2.5, flip * 0.95, 1.0, c(0.75)); if (whole && r % 16 === (sd > 0 ? 13 : 5)) put(ELEPHANT, sd * 1.95, -sd * 0.46, 0.46, c(0.95, 1, 0.92, 0.96)); put(LIGHT, sd * (1.03 + 0.2 * a), 0.13, 0.13, n % 2 ? [0.9, 0.48, 0.62] : [0.9, 0.62, 0.30], G + 0.05); }
        else if (id === 19) { if (whole && r % 8 === (sd > 0 ? 2 : 6)) { put(WATCHTOWER, sd * 1.95, 1.05, 1.15, c(0.90)); put(LIGHT, sd * 1.95, 0.7, 0.7, [0.40, 0.20, 0.07], -0.2); } if (b < 0.62) { const big = 0.62 + 0.42 * a; put(MAPLE, sd * (1.60 + 0.9 * e), flip * big, big, c(0.80 + 0.2 * b)); } if (e < 0.22) put(PINE + (n & 1), sd * (2.3 + a), 0.8, 1.05, c(0.75)); if (post) put(LANTERN, sd * 1.05, 0.16, 0.17); }
        else if (id === 20) { if (whole && r % 16 === (sd > 0 ? 4 : 12)) put(COLOSSEUM, sd * 3.05, 1.85, 1.35, c(0.90)); if (whole && r % 3 === (sd > 0 ? 0 : 1)) { const big = 0.95 + 0.3 * a; put(UMBRELLA, sd * (1.85 + 0.45 * e), flip * big, big, c(0.85)); } else if (whole && b < 0.5) put(CYPRESS, sd * 1.72, 0.55, 0.85, c(0.85)); if (post) { put(r % 8 < 5 ? COLUMN : RUIN, sd * 1.26, 0.62, 0.66, c(1, 1.25, 0.95, 0.72)); put(LIGHT, sd * 1.04, 0.28, 0.28, c(0.75 + 0.15 * Math.sin(t * 9 + n), 1, 0.52, 0.16), -0.36); } }
        else if (id === 21) { if (whole && r % 8 === (sd > 0 ? 2 : 6)) { put(STEPS, sd * 2.75, 1.45, 1.35, c(0.85)); put(LIGHT, sd * 2.75, 0.5, 0.5, c(0.35 + 0.5 * kick, 1, 0.55, 0.16), 1.30); } if (b < 0.34) { const big = 0.95 + 0.4 * a; put(GIANT, sd * (1.85 + 0.45 * e), flip * big, big, c(0.8)); } put(LEAVES, sd * (1.20 + 0.35 * b), flip * 0.28, 0.20 + 0.12 * e, c(0.9)); if (post) put(LIGHT, sd * 1.03, 0.30, 0.30, c(0.6 + 0.5 * kick, 1, 0.52, 0.16), -0.40); }
        else if (id === 22) { if (whole && r % 8 < 5) { const big = 0.58 + 0.24 * a; put(MOAI, sd * 1.62, flip * big * 0.86, big, c(0.92, 1, 0.92, 0.98)); if (r % 2) put(LIGHT, sd * 1.14, 0.24, 0.24, c(0.8, 1, 0.45, 0.16), G + 0.08); } else if (whole && r % 8 === 6) put(PALM + (r % 16 > 8 ? 1 : 0), sd * 1.5, flip * 0.8, 0.95, c(0.95)); if (e < 0.10) put(MOAI, sd * 2.9, flip * 1.05, 1.25, c(0.65)); }
        else if (id === 23) { if (whole && r % 16 === (sd > 0 ? 4 : 12)) { put(EIFFEL, sd * 2.35, 1.35, 1.75, c(1)); for (let i = 0; i < 9; i++) { const u = hash(i + r), on = Math.max(0, Math.sin(t * 7 + i * 2.4)) ** 6; put(LIGHT, sd * 2.35 + (hash(i + 50) - 0.5) * 0.7 * (1 - u) ** 2, 0.10, 0.10, c(on * (0.7 + 0.8 * kick), 1, 0.95, 0.8), G + 0.3 + 2.7 * u); } } if (whole && r % 2 && r % 16 !== (sd > 0 ? 3 : 11) && r % 16 !== (sd > 0 ? 5 : 13)) put(UMBRELLA, sd * (1.55 + 0.1 * a), flip * 0.62, 0.66, c(0.78)); if (whole && r % 2 === 0) { put(LIGHT, sd * 1.06, 0.34, 0.34, c(0.9 + 0.3 * kick, 1, 0.68, 0.32), 0.12); put(LIGHT, sd * 1.06, 0.025, 0.80, c(0.35, 1, 0.75, 0.4), -0.22); } }
        else if (id === 24) { if (sd > 0 && whole) { const big = 0.82 + 0.25 * a; put(SANTORINI, 1.95, flip * big, big, c(0.62, 1, 0.92, 1)); if (r % 2) put(SANTORINI, 3.0, -flip * 1.3, 1.45, c(0.50, 1, 0.92, 1.08)); } if (whole && r % 3 === 0) put(CHERRY + (r & 1), sd * 1.20, flip * 0.30, 0.30, c(0.95, 1, 0.40, 0.75)); if (post) put(LIGHT, sd * 1.03, 0.26, 0.26, c(0.8, 1, 0.70, 0.36), -0.45); if (sd < 0 && b < 0.3) put(LIGHT, -(1.6 + 1.6 * a), 0.12, 0.12, c(0.8, 1, 0.8, 0.5), G + 0.25 + 0.03 * Math.sin(t + n)); }
        else if (id === 25) { if (whole && r % 16 === (sd > 0 ? 4 : 12)) { put(VOLCANO, sd * 2.9, 1.75, 1.70, c(1)); put(LIGHT, sd * 2.9, 1.0, 1.0, c(0.3 + 0.8 * kick, 1, 0.36, 0.08), 1.25); } if (e < 0.55) { const big = 0.35 + 0.45 * a; put(BERG, sd * (1.30 + 0.45 * big + 0.6 * b), flip * big * 0.8, big, c(0.15, 1, 0.62, 0.60)); } if (b < 0.3) put(LIGHT, sd * (1.2 + 0.9 * e), 0.5, 0.35, c(0.45 + 0.4 * kick, 1, 0.28, 0.05), G + 0.06); for (let i = 0; i < 3; i++) { const H = 2.6, y = (((hash(n * 7 + i * 3 + sd) * H + t * (0.35 + 0.4 * hash(n + i))) % H) + H) % H, x = sd * (0.15 + 2.4 * hash(n * 11 + i * 5 + sd)) + 0.08 * Math.sin(t * 2 + n + i); put(LIGHT, x, 0.055, 0.055, i ? [1.0, 0.36, 0.08] : [1.0, 0.75, 0.28], G + 0.05 + y); } }
        else if (id === 26) { const v = 0.65 + 0.35 * kick;
          if (whole && r % 16 === (sd > 0 ? 4 : 12)) { const big = 1.30, p = 1 + 0.05 * kick + 0.03 * Math.sin(t * 1.1 + r); put(OCTOPUS, sd * 2.0, big * p, big * (2 - p), c(0.95, 1, 0.92, 1)); for (const q of [-1, 1]) put(LIGHT, sd * 2.0 + q * big * 0.258, 0.26, 0.26, c(0.35 + 0.75 * kick, 1, 0.8, 0.2), G + big * 1.09); }
          if (whole && r % 32 === (sd > 0 ? 9 : 25)) { put(WRECK, sd * 2.75, -sd * 1.7, 1.45, c(0.9)); put(LIGHT, sd * 2.75, 1.5, 1.2, c(0.16, 0.2, 1, 0.65), 0.1); }
          if (b < 0.55) put(e < 0.5 ? GLOWPLANT : CORAL, sd * (1.18 + 0.7 * e), flip * 0.30, 0.20 + 0.14 * a, c(v)); if (b > 0.7) put(KELP, sd * (1.6 + 1.3 * e), 0.5, 0.5 + 0.5 * a, c(0.4, 0.8, 1, 1.2)); if (hash(n * 9 + sd) < 0.6) put(LIGHT, sd * (0.15 + 2.0 * a), 0.06, 0.06, n % 3 ? [0.3, 0.95, 1.0] : [0.8, 0.45, 1.0], -0.3 + 1.9 * e + 0.05 * Math.sin(t + n));
          if (hash(n * 11 + sd) < 0.26) { const big = 0.28 + 0.38 * hash(n + 9), y = 0.55 + 1.2 * hash(n * 13 + sd) + 0.08 * Math.sin(t * 1.1 + n), x = sd * (0.95 + 1.5 * hash(n * 17 + sd)), rose = hash(n * 21 + sd) < 0.65; put(LIGHT, x, big * 1.9, big * 1.9, rose ? [0.42, 0.14, 0.28] : [0.10, 0.32, 0.45], y + big * 0.3); put(rose ? MEDUSA : JELLY, x, big * (1 + 0.10 * kick), big * (1 - 0.06 * kick), [1, 1, 1], y); }
          if (whole && r % 6 === (sd > 0 ? 1 : 4)) { const big = 0.40 + 0.18 * a, x = sd * (1.05 + 0.5 * e + 0.9 * come), y = 0.30 + 0.5 * b + 0.05 * Math.sin(t * 1.2 + r); put(ANGLER, x, sd * big, big, c(1), y); put(LIGHT, x + sd * big * 0.78, 0.30, 0.30, c(0.6 + 0.4 * Math.sin(t * 2 + r) ** 2, 0.35, 1, 0.85), y + big * 0.56); }
          if (whole && r % 8 === (sd > 0 ? 7 : 3)) put(e < 0.55 ? SHARK : VIPER, sd * (0.95 + 0.5 * a + 1.5 * come), sd * (e < 0.55 ? 0.80 : 0.48), e < 0.55 ? 0.80 : 0.48, c(0.9), 0.85 + 0.6 * b + 0.05 * Math.sin(t * 0.9 + r)); }
        else { if (b < 0.30) { const big = 0.75 + 0.3 * a; put(ACACIA, sd * (1.75 + 0.4 * e), flip * big * 1.1, big, c(1)); } if (e < 0.35) put(ACACIA, sd * 2.9, 1.2, 1.05, c(0.8)); if (whole && r % 8 === (sd > 0 ? 3 : 7)) { const big = r % 16 < 8 ? 0.42 : 0.62; for (let i = 0; i < 2; i++) put(r % 16 < 8 ? ELEPHANT : GIRAFFE, sd * (1.45 + 0.62 * i), flip * big * (1 - 0.25 * i), big * (1 - 0.25 * i), c(0.9)); } }
      }
      if (id === 7 && whole && r % 16 === 0) put(ROCKARCH, 0, 1.75, 1.15, c(0.92, 1, 0.9, 0.9));
      if ((id === 8 || id === 21) && h(19) < 0.35) for (let i = 0; i < 2; i++) { const way = h(23) < 0.5 ? -1 : 1, x = way * (0.3 + 0.9 * h(1) + 2.2 * come + i * 0.3), flap = Math.sin(t * 9 + i * 2 + n); put(PARROT, x, way * 0.15, 0.13 * (0.72 + 0.28 * flap), c(1.05), 0.5 + 0.8 * h(29) + 0.14 * i); }
      hoop([null, null, null, null, null, [1.0, 0.55, 0.20], [1.0, 0.75, 0.15], [1.0, 0.40, 0.15], [0.40, 1.0, 0.35], [0.45, 0.50, 1.0], [0.60, 0.70, 1.0], [0.90, 0.25, 0.35], [1.0, 0.50, 0.15], [1.0, 0.70, 0.25], [1.0, 0.50, 0.12], null, [1.0, 0.45, 0.22], [0.55, 1.0, 0.50], [1.0, 0.62, 0.72], [1.0, 0.42, 0.14], [1.0, 0.62, 0.30], [0.35, 1.0, 0.60], [0.85, 0.50, 1.0], [1.0, 0.74, 0.34], [0.40, 0.72, 1.0], [1.0, 0.28, 0.06], [0.15, 0.65, 0.85]][id], id === 6 || id === 12 ? 0.34 : 0.22);
      if (id === 26 && whole && r % 12 === 5) { const way = r % 24 === 5 ? 1 : -1, x = way * (-0.9 + 3.6 * come), y = 2.25 + 0.06 * Math.sin(t * 0.7 + r); put(HUMPBACK, x, way * 1.75, 1.75, c(0.85), y); put(HUMPBACK, x - way * 1.15, way * 0.72, 0.72, c(0.85), y - 0.62); }      // whales right over the road, one with its calf
      if (id === 26 && whole && r % 16 === 0) { const flap = Math.sin(t * 1.6 + r); put(MANTA, 1.2 * (h(31) - 0.5), 0.75, 0.75 * (0.8 + 0.3 * flap), c(0.9), 1.25 + 0.06 * flap); }
      if (id === 6 && whole && r % 2) for (let i = 0; i < 9; i++) { const u = i / 8, q = [[1, 0.25, 0.25], [1, 0.8, 0.2], [0.25, 1, 0.45], [0.3, 0.65, 1], [1, 0.4, 0.85]][(i + r) % 5]; put(LIGHT, -1.0 + 2 * u, 0.10, 0.10, q.map((v) => v * (0.65 + 0.4 * kick)), 0.62 - 0.22 * Math.sin(u * Math.PI)); }
    }
  }
  return out;
}

/** the lights of the other rides */
const LIGHTS = [null, [[255, 130, 185], [255, 70, 50], [255, 200, 220], [255, 175, 90]], [[45, 235, 225], [255, 190, 80], [80, 120, 255], [255, 130, 190]], [[50, 255, 165], [130, 210, 255], [150, 95, 255], [255, 180, 100]], [[80, 150, 255], [205, 80, 255], [130, 70, 255], [225, 235, 255]],
  [[255, 150, 60], [255, 215, 130], [80, 190, 255], [255, 200, 110]], [[60, 255, 140], [255, 210, 40], [80, 160, 255], [255, 90, 190]], [[255, 105, 45], [255, 190, 90], [40, 215, 235], [255, 160, 70]], [[70, 255, 110], [200, 255, 80], [40, 190, 140], [255, 120, 90]], [[70, 235, 255], [190, 95, 255], [90, 110, 255], [255, 130, 220]],
  [[130, 195, 255], [255, 150, 90], [170, 170, 255], [255, 190, 110]], [[255, 70, 85], [140, 215, 255], [110, 100, 255], [255, 200, 90]], [[255, 145, 45], [255, 205, 110], [110, 90, 255], [255, 170, 70]], [[255, 190, 65], [70, 215, 255], [170, 110, 255], [255, 150, 60]], [[255, 120, 30], [255, 200, 80], [60, 200, 210], [255, 170, 60]], null,
  [[255, 120, 60], [255, 190, 110], [70, 190, 230], [255, 170, 70]], [[110, 255, 130], [255, 195, 80], [90, 190, 200], [255, 110, 130]], [[255, 170, 190], [255, 205, 120], [110, 140, 255], [255, 180, 110]], [[255, 90, 45], [255, 185, 80], [60, 190, 215], [255, 150, 60]], [[255, 165, 85], [255, 110, 70], [90, 130, 255], [255, 185, 90]],
  [[80, 255, 160], [255, 185, 50], [50, 190, 180], [255, 130, 80]], [[200, 130, 255], [255, 125, 85], [80, 200, 255], [255, 170, 90]], [[255, 195, 90], [110, 160, 255], [150, 110, 255], [255, 80, 110]], [[90, 185, 255], [255, 130, 180], [80, 110, 255], [255, 195, 110]], [[255, 75, 20], [255, 170, 50], [200, 40, 60], [255, 200, 90]], [[40, 225, 235], [255, 70, 130], [60, 90, 255], [150, 255, 210]]];
export const lightsOf = (ride, colours, accent, pos, drop) => (!LIGHTS[ride] || (colours === 'mixed' && ride === 4) ? palette(colours, accent, pos, drop) : colours === 'theme' ? [accent, ...LIGHTS[ride].slice(1)] : LIGHTS[ride]);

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
export function drawNightTunnel(g, eng, { w, h, dpr, t, accent, colours = 'synth', shade = null, ride = 'all', level = undefined }) {
  let st = states.get(eng);
  if (!st) states.set(eng, st = { gl: null, last: t, melody: newMelody(), width: 1 });
  const gap = t - st.last, dt = clamp(gap, 0, 0.1), drop = eng.drop || 0, kick = eng.kickSharp || 0, pos = ringAt(eng, t); st.last = t;
  feelMelody(st.melody, eng, dt);
  st.width += (widthFor(st.melody) * (1 + 0.08 * drop) - st.width) * (1 - Math.exp(-dt * 3));
  const slices = walk(pos, drop), view = viewOf(slices, pos), seed = eng.grid ? Math.round(eng.grid.bpm * 10) + Math.round((eng.grid.offset || 0) * 1000) : 0, now = rideAt(pos, ride, seed), then = rideAt(pos + RINGS + 4, ride, seed), cut = now === then ? 1e6 : (Math.floor(pos / RIDE) + 1) * RIDE, pal = lightsOf(now, colours, accent, pos, drop), nextPal = lightsOf(then, colours, accent, pos, drop), near = clamp(1 - (cut - pos) / 16), busy = clamp(0.35 + 0.65 * st.melody.busy) * st.melody.there;
  const long = (0.05 + 0.45 * busy) * ([1, 0.35, 0.2, 0.7, 1.6][now] ?? 0.25) + ([1.3, 0.6, 0.5, 0.8, 1.9][now] ?? 0.55) * drop * drop, snow = flakes(slices, pos, t, st.width, long, Math.round(240 - 60 * drop));
  const scene = { w, h, dpr, t, pos, drop, kick, flash: eng.melodyFlash || 0, busy, width: st.width, slices, radius: slices.map((q) => st.width * swell(q.s, pos, kick)), view, pal, nextPal, ride: [now, then], cut, things: ![0, 4, 15].includes(now) || ![0, 4, 15].includes(then) ? things(slices, pos, ride, t, kick, seed) : [], fog: HAZE[now].map((v, i) => v + (HAZE[then][i] - v) * near * near), snow, long, bands: eng.bands, lens: lens(w, h), level, middle: shade == null ? 0.47 : 0.42 };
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
