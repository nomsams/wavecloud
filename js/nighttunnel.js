// Night tunnel, a Disco mode look: a drive through a neon tunnel in a Tokyo of the future. The road is a real one in three dimensions (walk): it turns left and right, climbs, dives
// and sometimes rolls over, one move every eight beats, and you always look along it, a little into the bend. Two rings of light a beat, so each reaches you as it is heard. The
// tunnel is as wide as the music asks (feelMelody): long, held notes open it, quick busy ones draw it tight and give it corners, and it swells on every beat. Particles hang in the
// air of the whole tunnel and are passed at the speed of the walls: snow when it is calm, rain when it gets busy, long warp lines at the drop (eng.drop, 0..1).
// It is not only Tokyo: every 64 beats another ride begins (rideAt): cherry trees in flower, the sea by Atlantis, a gorge under the northern lights, a street of neon signs, ruins, a glass tube past the planets; or always the one the listener picked.
// Which ride comes next is a matter of chance, but it mostly goes with the last (js/scenes.js), and each may come in other colours (lookFor). Another song does not begin the journey again: you go on where you are (follow), and its first new ride comes into sight soon.
// The picture is made by the graphics chip (js/tunnelgl.js); without WebGL2 it is a plain wireframe of the same road.
import { shadeControls, hsl } from './lightfall.js';
import { makeTunnel } from './tunnelgl.js';
import { PALM, CHERRY, PINE, COLUMN, RUIN, KELP, CORAL, JELLY, FISH, WHALE, TORII, ARCH, LANTERN, CRYSTAL, BALLOON, CHIMNEY, HOUSES, CACTUS, GIANT, LEAVES, PARROT, GLOWPLANT, ISLAND, WILLOW, BIRCH, CABIN, BERG, BEAR, IGLOO, SKYLANTERN, PYRAMID, CAMEL, ACACIA, ELEPHANT, GIRAFFE, PAGODA, REINDEER, ROCKARCH, TREASURY, MACHU, STONEHOUSE, LLAMA, TAJ, CYPRESS, WATCHTOWER, MAPLE, COLOSSEUM, UMBRELLA, STEPS, MOAI, EIFFEL, SANTORINI, VOLCANO, OCTOPUS, ANGLER, HUMPBACK, MANTA, SHARK, VIPER, WRECK, MEDUSA, SIGN, TOWER, KOI, RUINED, WORKS, PYLON, NEONPALM, LOLLY, GINGER, GINGERMAN, CANE, CANDYTREE, CUPCAKE, CHOCWORKS, CHOCFALL, TEDDY, BALL, SHROOM, TEACUP, CASTLE, CLOUD, LIGHT } from './drivepics.js';
import { nextScene } from './scenes.js';
import { JOURNEY, BODY, ballOf } from './planets.js';

export const RINGS = 22;                   // how far you see, in rings
export const MOVE = 16;                    // rings a move lasts: eight beats
const PER_BEAT = 2;                        // rings a beat
const PER = 2, BACK = 1.5;                 // slices of the tunnel a ring, and how far behind you it still goes on
const STEP = 1.25;                         // from ring to ring, in tunnel radii
const RUSH = 0.55;                         // how much further apart they are at the drop: still two a beat, but the road goes by that much faster
export const FLAKES = 340;
export const RIDES = ['tokyo', 'sakura', 'sea', 'peak', 'warp', 'balloons', 'rio', 'canyon', 'amazon', 'floating', 'siberia', 'pole', 'lanterns', 'egypt', 'safari', 'fractal', 'petra', 'machu', 'taj', 'wall', 'rome', 'maya', 'easter', 'paris', 'santorini', 'volcano', 'abyss', 'neon', 'outrun', 'wasteland', 'factory', 'planets', 'choco', 'candy', 'ginger', 'toys', 'wonder', 'clouds'], RIDE = 128;      // the rides in their order, and how many rings one lasts: 64 beats
/** which ride ring s belongs to (its number in RIDES). choice: one of them for the whole song, or 'all': as `way` has them (newWay), or without a way in the order of RIDES */
export const rideAt = (s, choice = 'all', way = null) => { if (way) return stretch(way, s).id; const own = RIDES.indexOf(choice), n = RIDES.length; return own >= 0 ? own : ((Math.floor(s / RIDE) % n) + n) % n; };
/** the journey: list: [{ s: where it begins, id: which ride, look: one of LOOKS or null, o: where its patterns are counted from }] */
export const newWay = (rnd = Math.random) => ({ list: [], seen: [], rnd, choice: 'all' });
export const stretch = (way, s) => { const l = way.list; let i = l.length - 1; while (i > 0 && l[i].s > s) i--; return l[i]; };
const TONES = [null, null, null, { tone: [0.55, 0.62, 0.95] }, { tone: [1.12, 0.88, 0.70] }, { tone: [0.98, 0.84, 1.06] }, { tone: [0.68, 0.88, 0.96] }], TURNS = [null, null, { turn: 0.10 }, { turn: -0.10 }, { turn: 0.18 }, { turn: -0.16 }];
const MADE = ['tokyo', 'warp', 'fractal', 'neon', 'outrun', 'planets', 'candy', 'toys', 'wonder'], WET = ['sea', 'abyss'];
/** what a ride may look like this time: the same place in the light of another hour (tone), or with its lights in other colours (turn: how far round the circle of colours) */
export const lookFor = (id, rnd) => { const list = MADE.includes(RIDES[id]) ? TURNS : WET.includes(RIDES[id]) ? TONES.slice(0, 3).concat(TONES[6]) : TONES; return list[Math.floor(rnd() * list.length)]; };
/** sees to it that the journey goes on at least as far as the eye reaches. fresh: another song, or another ride was picked: the next stretch begins as soon as it can do so out of sight */
export function goOn(way, pos, choice = 'all', fresh = false) {
  const own = RIDES.includes(choice) ? choice : null, add = (s) => { const last = way.list[way.list.length - 1], name = own || nextScene(last ? RIDES[last.id] : null, RIDES, way.seen, way.rnd), id = RIDES.indexOf(name); way.list.push({ s, id, look: lookFor(id, way.rnd), o: s < -1e8 ? Math.floor(pos / 8) * 8 : s }); };
  if (!way.list.length) { way.choice = choice; add(-1e9); way.next = Math.ceil((pos + RIDE * (0.5 + 0.5 * way.rnd())) / 8) * 8; } const far = pos + RINGS + 5, picked = way.choice !== choice; way.choice = choice;
  if (fresh || picked) { way.list = way.list.filter((q) => q.s < far); way.next = Math.ceil(far / 8) * 8; const last = way.list[way.list.length - 1]; if (!picked) way.next = Math.max(way.next, last.s + 48); else if (own && RIDES[last.id] === own) way.next = Math.max(way.next, last.s + RIDE); }
  while (way.next < far + 8) { add(way.next); way.next += RIDE; } while (way.list.length > 1 && way.list[1].s < pos - 8) way.list.shift(); return way;
}
/** the haze at the end of each ride */
const HAZE = [[0.030, 0.012, 0.062], [0.150, 0.042, 0.110], [0.008, 0.080, 0.125], [0.022, 0.060, 0.105], [0.022, 0.012, 0.062], [0.360, 0.170, 0.140], [0.230, 0.080, 0.150], [0.330, 0.125, 0.075], [0.040, 0.120, 0.070], [0.022, 0.075, 0.170], [0.230, 0.205, 0.265], [0.020, 0.060, 0.150], [0.110, 0.045, 0.060], [0.100, 0.070, 0.120], [0.390, 0.140, 0.040], [0.026, 0.008, 0.070],
  [0.150, 0.060, 0.062], [0.230, 0.300, 0.300], [0.370, 0.205, 0.285], [0.350, 0.190, 0.130], [0.200, 0.110, 0.170], [0.045, 0.110, 0.095], [0.270, 0.105, 0.200], [0.100, 0.068, 0.165], [0.400, 0.210, 0.235], [0.170, 0.034, 0.018], [0.004, 0.030, 0.058], [0.120, 0.026, 0.175], [0.230, 0.036, 0.260], [0.420, 0.170, 0.050], [0.150, 0.070, 0.034], [0.010, 0.012, 0.044], [0.250, 0.095, 0.150], [0.260, 0.085, 0.290], [0.100, 0.085, 0.210], [0.095, 0.070, 0.160], [0.085, 0.036, 0.185], [0.290, 0.195, 0.360]];

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** where the song is in rings (two a beat); without a beat grid, at the tempo heard */
export function ringAt(eng, t) {
  if (eng.grid && eng.songTime != null) return ((eng.songTime - eng.grid.offset) * eng.grid.bpm * PER_BEAT) / 60;
  return (t * (eng.bpm || 120) * PER_BEAT) / 60;
}

/** where you are on the journey: as many rings on as the song has gone, whatever happens. Another song, or another place in this one, moves the song's ring numbers by any amount; the journey takes them up from where it is (whole bars are left out, so the
 *  rings still come on the beat; the little that is over is made up for in the next seconds). rush: rings to go faster by, softly. st: what this look remembers between two pictures */
export function follow(st, eng, t) {
  const ring = ringAt(eng, t), rate = ((eng.grid?.bpm || eng.bpm || 120) * PER_BEAT) / 60, gap = st.ringT == null ? 0 : Math.max(0, t - st.ringT), dt = Math.min(gap, 0.25); st.ringT = t; st.fresh = false;
  if (st.ring == null) { st.shift = st.from != null ? st.from - ring : 8 * Math.floor(256 * Math.random()) - Math.floor(ring / 8) * 8; st.owe = 0; st.oweV = 0; }
  else if (Math.abs(ring - st.ring) > 0.6 && Math.abs(ring - st.ring - rate * gap) > 0.6) {      // (a long gap between two pictures is no jump in the song)
    const was = st.ring + st.shift + rate * dt; st.shift = Math.ceil((was - ring - 1.5) / 8) * 8; st.owe += ring + st.shift - was; st.fresh = true; }
  if (st.rush) { st.shift += st.rush; st.owe += st.rush; st.rush = 0; } const step = clamp(dt, 0, 0.05), w = 1.8; st.oweV += (w * w * st.owe - 2 * w * st.oweV) * step; st.owe -= st.oweV * step; st.ring = ring; return ring + st.shift - st.owe;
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
export function things(slices, pos, choice, t = 0, kick = 0, way = null) {
  const SUGAR = [[1.0, 0.22, 0.34], [1.0, 0.55, 0.12], [1.0, 0.86, 0.18], [0.24, 0.86, 0.38], [0.20, 0.62, 1.0], [0.68, 0.32, 1.0]], out = [], late = [], G = -0.62, sugar = (i) => SUGAR[((i % 6) + 6) % 6], NEON = [[1.0, 0.25, 0.72], [0.15, 0.85, 1.0], [1.0, 0.72, 0.22], [0.66, 0.36, 1.0]];
  for (let j = slices.length - 1; j >= 0; j--) {
    // what swims or flies goes outwards, the way it looks: you pass it so fast that it would seem to go tail first otherwise. come: 0 far away, 1 here
    const s = slices[j].s, come = 1 - (s - pos) / RINGS, id = rideAt(s - 1e-6, choice, way), tone = way && stretch(way, s - 1e-6).look?.tone, n = Math.round(s * PER); if (s < pos + 0.1 || id === 0 || id === 4 || id === 15) continue;
    const put = (kind, x, w, h, tint = [1, 1, 1], y = G + h * 0.97) => out.push({ j, x, y, w, h, kind, tint: tone && kind < LIGHT ? tint.map((v, i) => v * tone[i]) : tint }), whole = n % PER === 0, r = Math.round(s), lamp = 0.8 + 0.35 * kick, hoop = (tint, power) => { if (whole && r % 2 === 0) put(LIGHT + 1, 0, 1.42, 1.42, tint.map((v) => v * power * lamp * (r % 8 === 0 ? 1.5 : 1)), 0.12); };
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
        else if (id === 27) { if (b < 0.62) { const big = 0.34 + 0.30 * a, q = NEON[(n + (sd > 0 ? 1 : 0)) % 4], v = 0.75 + 0.45 * kick * hash(n + sd); put(SIGN + (e < 0.62 ? 0 : 1), sd * (1.24 + 0.34 * e), big, big, q.map((x) => (0.5 + 0.5 * x) * v * 1.2), G + big * 0.7 + 1.0 * hash(n * 7 + sd)); put(LIGHT, sd * (1.24 + 0.34 * e), big * 1.7, big * 1.7, q.map((x) => x * 0.22), G + big * 0.7 + 1.0 * hash(n * 7 + sd)); } if (e < 0.35) put(SIGN + (n & 1), sd * (2.2 + a), 0.7, 0.7, c(0.75), 0.5 + a); if (post) put(LIGHT, sd * 1.03, 0.26, 0.26, NEON[(r >> 1) & 3].map((x) => x * 0.8), G + 0.24); if (whole && r % 32 === (sd > 0 ? 12 : 28)) put(TOWER, sd * 2.6, 1.3, 1.75, c(0.95));
          if (hash(n * 13 + sd) < 0.5) { const u = (((t * 0.30 * (1 + b) + a) % 1) + 1) % 1; put(LIGHT, sd * (0.35 + 0.8 * b), 0.14, 0.07, sd > 0 ? [0.7, 0.95, 1.0] : [1.0, 0.2, 0.3], 1.25 + 0.5 * e + 0.15 * Math.sin(u * 6.28)); } }
        else if (id === 28) { /* the palms are darker close by, so that they do not flicker past */ if (whole && (r + (sd > 0 ? 1 : 0)) % 2 === 0) { const big = 0.82 + 0.25 * a; put(NEONPALM, sd * (1.42 + 0.2 * e), flip * big, big, c((0.92 + 0.12 * kick) * (0.38 + 0.62 * clamp((s - pos - 0.8) / 4)))); } else if (whole && b < 0.5) put(NEONPALM, sd * far, flip * 1.05, 1.15, c(0.5, 1, 0.8, 1.3)); put(LIGHT, sd * 1.02, 0.09, 0.09, n % 2 ? [0.2, 0.9, 1.0] : [1.0, 0.25, 0.8], G + 0.05); }
        else if (id === 29) { const big = 0.62 + 0.45 * a; if (whole && (r + (sd > 0 ? 1 : 0)) % 3 === 0) put(RUINED, sd * (1.30 + big * 0.62 + 0.3 * e), flip * big, big, c(1, 1.05, 0.88, 0.76)); if (whole && r % 4 === (sd > 0 ? 1 : 3)) put(RUINED, sd * 3.05, flip * 1.35, 1.45, c(0.8, 1.05, 0.76, 0.58)); if (whole && r % 8 === (sd > 0 ? 2 : 6)) put(PYLON, sd * 1.95, 1.05, 1.15, c(0.85, 1, 0.8, 0.7)); if (whole && r % 32 === (sd > 0 ? 8 : 24)) put(MOAI, sd * 2.3, -sd * 1.05, 1.25, c(1, 1.05, 0.66, 0.42)); if (b < 0.3) put(BERG, sd * (1.12 + 0.6 * e), flip * 0.16, 0.10 + 0.08 * a, c(0.35, 1, 0.55, 0.36)); if (e < 0.4) put(LIGHT, sd * (0.3 + 1.8 * a), 0.05, 0.05, [0.9, 0.5, 0.2], -0.3 + 1.4 * b + 0.05 * Math.sin(t + n)); }
        else if (id === 30) { const big = 0.80 + 0.35 * a; if (whole && (r + (sd > 0 ? 2 : 0)) % 4 === 0) put(WORKS, sd * (1.40 + big * 0.72), flip * big, big, c(1)); if (whole && r % 4 === (sd > 0 ? 1 : 3)) put(WORKS, sd * 3.05, flip * 1.4, 1.4, c(0.66, 1, 0.85, 0.85)); if (whole && r % 8 === (sd > 0 ? 7 : 3)) { put(PYLON, sd * 1.75, 1.0, 1.1, c(0.75, 0.9, 1, 1.05)); for (let i = 0; i < 3; i++) put(LIGHT, sd * 1.32 + 0.03 * i * Math.sin(t * 6 + i), 0.34 - 0.08 * i, 0.34 - 0.08 * i, i ? [1.0 * (0.6 + 0.5 * kick), 0.32, 0.06] : [1.0, 0.66, 0.2], 0.62 + 0.2 * i); } if (post) put(LIGHT, sd * 1.03, 0.22, 0.22, r % 4 ? [0.30, 0.9, 0.25] : [0.9, 0.25, 0.1], G + 0.18); if (b < 0.3) put(LIGHT, sd * (0.25 + 1.6 * a), 0.05, 0.05, [1.0, 0.36, 0.08], -0.4 + 1.6 * e + 0.08 * Math.sin(t * 1.3 + n)); }
        else if (id === 32) { const big = 0.60 + 0.35 * a; if (sd > 0 ? whole : whole && r % 2) { if (sd > 0 || r % 8 === 5) put(b < 0.5 ? LOLLY + (n & 1) : CANDYTREE, sd * (sd > 0 ? 1.34 + 0.35 * e : 2.7), big, big, c(0.80, 1, 0.95, 0.96)); } if (sd < 0 && whole && r % 8 === 2) put(CHOCFALL, -2.0, 0.80, 0.86, c(0.92)); if (sd > 0 && whole && r % 2) put(e < 0.5 ? CANDYTREE : LOLLY, 2.75, 1.0, 1.0, c(0.6, 1, 0.9, 1.1)); if (whole && r % 32 === (sd > 0 ? 6 : 22)) put(CHOCWORKS, sd * 3.0, 1.35, 1.40, c(0.92)); put(BALL, sd * 1.08, 0.05 + 0.04 * a, 0.05 + 0.04 * a, sugar(n).map((v) => v * 0.9)); }
        else if (id === 33) { const u = (((t * (0.30 + 0.12 * a) + b) % 1) + 1) % 1, q = 0.06 + 0.07 * e, y = u < 0.42 ? 2.6 * (1 - (u / 0.42) ** 2) : 0.42 * Math.max(0, 1.7 - 1.7 * u) * Math.abs(Math.sin(((u - 0.42) / 0.193) * Math.PI)), k = clamp((1 - u) * 9); if (k > 0.1) put(BALL, sd * (1.10 + 1.5 * a), q * k, q * k, sugar(n * 5 + (sd > 0 ? 2 : 0)), G + q + y); if (whole && b < 0.62) { const big = 0.55 + 0.35 * a; put(b < 0.2 ? CUPCAKE : b < 0.42 ? LOLLY + (r & 1) : CANDYTREE, sd * (1.40 + 0.3 * e), big, big, c(0.80, 1, 0.93, 1)); } else if (whole) put(BALL, sd * (2.2 + a), 0.3 + 0.3 * e, 0.3 + 0.3 * e, sugar(r).map((v) => v * 0.7)); }
        else if (id === 34) { const big = 0.74 + 0.22 * a; if (whole && (r + (sd > 0 ? 1 : 0)) % 2 === 0) { put(GINGER + (b < 0.5 ? 0 : 1), sd * (1.36 + big * 0.62), big, big, c(0.80, 1, 0.95, 1.02)); put(LIGHT, sd * (1.36 + big * 0.62), big * 0.8, big * 0.8, [0.20, 0.12, 0.05], G + big * 0.6); } else if (whole) put(CANE, sd * 1.10, -sd * 0.48, 0.48, c(0.80, 1, 0.95, 1)); if (whole && b < 0.5) put(GINGER + (r & 1), sd * (2.9 + 0.4 * e), 0.95, 0.95, c(0.6, 1, 0.95, 1.2)); if (whole && r % 8 === (sd > 0 ? 3 : 7)) { const hop = 0.05 * Math.abs(Math.sin(t * 3 + r)); put(GINGERMAN, sd * 1.22, (Math.sin(t * 3 + r) > 0 ? 1 : -1) * 0.26, 0.27, c(0.95), G + 0.26 + hop); } put(LIGHT, sd * 1.04, 0.13, 0.13, sugar(n).map((v) => v * (0.7 + 0.4 * kick)), G + 0.05); }
        else if (id === 35) { if (whole && b < 0.42) put(TEDDY, sd * (1.62 + 0.4 * e), sd * (0.55 + 0.25 * a), 0.58 + 0.25 * a, c(0.86, 1, 0.95, 1)); else if (whole && b < 0.72) { const q = 0.26 + 0.24 * a; put(BALL, sd * (1.38 + 0.5 * e), q, q, sugar(r + (sd > 0 ? 3 : 0)).map((v) => v * 0.9)); } if (whole && r % 4 === (sd > 0 ? 1 : 3)) put(e < 0.6 ? TEDDY : BALL, sd * 3.05, sd * 1.35, 1.35, e < 0.6 ? c(0.55, 1, 0.92, 1.15) : sugar(r).map((v) => v * 0.5)); put(BALL, sd * 1.07, 0.055, 0.055, sugar(n + (sd > 0 ? 2 : 0))); if (post) put(LIGHT, sd * 1.07, 0.20, 0.20, [0.7, 0.5, 0.2], G + 0.10); }
        else if (id === 36) { const big = 0.60 + 0.55 * a, v = 0.66 + 0.22 * kick * e, q = [[1, 0.9, 0.95], [0.45, 0.8, 1.5], [0.75, 1.1, 0.8], [0.95, 0.75, 1.3]][Math.floor(b * 4)]; if (whole && e < 0.80) { put(SHROOM, sd * (1.24 + big * 0.62), flip * big, big, q.map((x) => x * v)); put(LIGHT, sd * (1.24 + big * 0.62), big, big, [0.16 * q[0], 0.08 * q[1], 0.12 * q[2]], G + big); } if (whole && r % 4 === (sd > 0 ? 0 : 2)) put(SHROOM, sd * 3.0, flip * 1.4, 1.4, q.map((x) => x * 0.42)); if (whole && r % 8 === (sd > 0 ? 1 : 5)) { const u = Math.cos(t * 0.8 + r); put(TEACUP, sd * (1.0 + 0.5 * a), (u < 0 ? -1 : 1) * 0.30 * Math.max(0.35, Math.abs(u)), 0.30, c(0.82, 1, 0.93, 1.05), 0.75 + 0.35 * e + 0.06 * Math.sin(t * 1.1 + r)); } put(LIGHT, sd * (0.4 + 1.6 * a), 0.06, 0.06, n % 3 ? [1.0, 0.8, 0.35] : [0.4, 1.0, 0.8], -0.3 + 1.5 * b + 0.08 * Math.sin(t + n)); }
        else if (id === 37) { const big = 0.45 + 0.45 * a; put(CLOUD, sd * (1.12 + big * 0.95 + 0.5 * e), flip * big * 1.25, big * 0.8, c(0.62, 1, 0.82, 1.1), G + big * 0.55); if (whole && b < 0.6) put(CLOUD, sd * (2.6 + 0.7 * e), 1.2, 0.8, c(0.46, 1, 0.82, 1.2), G + 0.6 + 1.6 * a); if (whole && r % 8 === (sd > 0 ? 2 : 6)) { const q = 0.85 + 0.4 * a; put(CASTLE, sd * (1.55 + q * 0.6), q, q, c(0.72, 1, 0.92, 1.06), 0.30 + 0.45 * e + 0.05 * Math.sin(t * 0.5 + r)); } if (whole && r % 16 === (sd > 0 ? 13 : 5)) put(HUMPBACK, sd * (1.3 + 0.9 * come), sd * 0.85, 0.50 * (0.94 + 0.06 * Math.sin(t * 1.4 + r)), c(1.1), 1.15 + 0.1 * Math.sin(t * 0.6 + r)); if (whole && r % 16 === (sd > 0 ? 9 : 1)) put(BALLOON + (r >> 4) % 3, sd * 1.7, 0.42, 0.42, c(0.92), 1.2 + 0.3 * e); }
        else if (id === 31) { if (whole) { const o = way ? stretch(way, s - 1e-6).o : Math.floor((s - 1e-6) / RIDE) * RIDE, at_ = r - o, q = JOURNEY.findIndex((x) => Math.round(4 + x.at * 116) === at_), see = clamp((RINGS - (r - pos)) / 5) * (q ? 1 : 0.25 + 0.75 * clamp((r - pos - 0.5) / 6)); if (q >= 0 && (q % 2 ? 1 : -1) === sd) { const p = JOURNEY[q], R = 0.26 + 1.12 * p.size, x = sd * (1.22 + R), y = 0.12 + 0.42 * R, k = 1 / ballOf(p.name); if (!q) put(LIGHT, x, R * 3.4, R * 3.4, [0.45 * see, 0.25 * see, 0.08 * see], y); p.moons.forEach(([m, size, way_, fast], i) => { const v = t * fast * 0.5 + i * 2.4 + q, far_ = Math.sin(v) > 0; (far_ ? put : (...z) => late.push(z))(BODY[m], x + Math.cos(v) * way_ * R * 0.8, Math.max(0.035, size * R), Math.max(0.035, size * R), [see, 1, 1], y + 0.3 * R + 0.12 * Math.cos(v) * way_ * R * sd); }); put(BODY[p.name], x, R * k, R * k, [see, 1, 1], y); while (late.length) put(...late.shift()); }
            const belt = at_ / 116 - 4 / 116; if (belt > 0.49 && belt < 0.555) for (let i = 0; i < 4; i++) { const v = 0.05 + 0.15 * hash(n * 9 + i + sd) ** 2; put(BODY.phobos, sd * (1.25 + 2.0 * hash(n * 3 + i * 7 + sd)), v, v, [see, 1, 1], -0.55 + 2.2 * hash(n * 5 + i * 11 + sd)); } } }
        else { if (b < 0.30) { const big = 0.75 + 0.3 * a; put(ACACIA, sd * (1.75 + 0.4 * e), flip * big * 1.1, big, c(1)); } if (e < 0.35) put(ACACIA, sd * 2.9, 1.2, 1.05, c(0.8)); if (whole && r % 8 === (sd > 0 ? 3 : 7)) { const big = r % 16 < 8 ? 0.42 : 0.62; for (let i = 0; i < 2; i++) put(r % 16 < 8 ? ELEPHANT : GIRAFFE, sd * (1.45 + 0.62 * i), flip * big * (1 - 0.25 * i), big * (1 - 0.25 * i), c(0.9)); } }
      }
      if (id === 27 && whole && r % 24 === 0) { const way_ = r % 48 ? 1 : -1; put(KOI, way_ * (-0.5 + 1.3 * come), way_ * 0.95, 0.95, c(0.85 + 0.3 * kick), 1.45 + 0.05 * Math.sin(t + r)); }
      if (id === 7 && whole && r % 16 === 0) put(ROCKARCH, 0, 1.75, 1.15, c(0.92, 1, 0.9, 0.9));
      if ((id === 8 || id === 21) && h(19) < 0.35) for (let i = 0; i < 2; i++) { const way = h(23) < 0.5 ? -1 : 1, x = way * (0.3 + 0.9 * h(1) + 2.2 * come + i * 0.3), flap = Math.sin(t * 9 + i * 2 + n); put(PARROT, x, way * 0.15, 0.13 * (0.72 + 0.28 * flap), c(1.05), 0.5 + 0.8 * h(29) + 0.14 * i); }
      hoop([null, null, null, null, null, [1.0, 0.55, 0.20], [1.0, 0.75, 0.15], [1.0, 0.40, 0.15], [0.40, 1.0, 0.35], [0.45, 0.50, 1.0], [0.60, 0.70, 1.0], [0.90, 0.25, 0.35], [1.0, 0.50, 0.15], [1.0, 0.70, 0.25], [1.0, 0.50, 0.12], null, [1.0, 0.45, 0.22], [0.55, 1.0, 0.50], [1.0, 0.62, 0.72], [1.0, 0.42, 0.14], [1.0, 0.62, 0.30], [0.35, 1.0, 0.60], [0.85, 0.50, 1.0], [1.0, 0.74, 0.34], [0.40, 0.72, 1.0], [1.0, 0.28, 0.06], [0.15, 0.65, 0.85], [1.0, 0.22, 0.70], r % 4 ? [0.15, 0.85, 1.0] : [1.0, 0.22, 0.80], [1.0, 0.48, 0.14], [1.0, 0.30, 0.12], [0.35, 0.62, 1.0], [1.0, 0.45, 0.70], [[1.0, 0.24, 0.35], [1.0, 0.80, 0.20], [0.25, 0.85, 1.0], [0.30, 0.95, 0.45]][(r >> 1) & 3], r % 4 ? [1.0, 0.88, 0.84] : [1.0, 0.25, 0.32], [[1.0, 0.70, 0.22], [0.35, 0.75, 1.0]][(r >> 1) & 1], [0.75, 0.38, 1.0], [1.0, 0.68, 0.80]][id], id === 6 || id === 12 ? 0.34 : id === 28 || id === 31 || id === 33 ? 0.42 : 0.22);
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
  [[80, 255, 160], [255, 185, 50], [50, 190, 180], [255, 130, 80]], [[200, 130, 255], [255, 125, 85], [80, 200, 255], [255, 170, 90]], [[255, 195, 90], [110, 160, 255], [150, 110, 255], [255, 80, 110]], [[90, 185, 255], [255, 130, 180], [80, 110, 255], [255, 195, 110]], [[255, 75, 20], [255, 170, 50], [200, 40, 60], [255, 200, 90]], [[40, 225, 235], [255, 70, 130], [60, 90, 255], [150, 255, 210]],
  [[255, 45, 160], [30, 225, 255], [150, 80, 255], [255, 185, 60]], [[30, 225, 255], [255, 50, 200], [140, 70, 255], [255, 200, 70]], [[255, 125, 40], [255, 195, 95], [40, 200, 235], [255, 160, 60]], [[255, 80, 35], [120, 255, 105], [255, 170, 60], [235, 220, 70]], [[90, 165, 255], [190, 220, 255], [110, 90, 255], [255, 170, 80]],
  [[255, 105, 175], [90, 235, 205], [255, 160, 90], [255, 215, 140]], [[70, 215, 255], [255, 215, 70], [255, 90, 175], [150, 255, 120]], [[255, 70, 90], [70, 235, 140], [255, 235, 225], [255, 185, 90]], [[255, 185, 60], [90, 195, 255], [255, 90, 95], [255, 215, 150]], [[255, 85, 185], [110, 255, 205], [160, 90, 255], [255, 200, 70]], [[255, 160, 205], [255, 235, 195], [130, 170, 255], [255, 205, 120]]];
/** colours with their hue turned (1: all the way round) */
const turnedBy = (list, by) => { const a = by * 2 * Math.PI, u = Math.cos(a), v = Math.sin(a) / Math.sqrt(3), k = (1 - u) / 3, m = [u + k, k - v, k + v]; return list.map((c) => [0, 1, 2].map((i) => clamp(c[0] * m[(3 - i) % 3] + c[1] * m[(4 - i) % 3] + c[2] * m[(5 - i) % 3], 0, 255))); };
export const lightsOf = (ride, colours, accent, pos, drop, look = null) => (look?.turn && colours === 'synth' ? turnedBy(lightsOf(ride, colours, accent, pos, drop), look.turn) : !LIGHTS[ride] || (colours === 'mixed' && ride === 4) ? palette(colours, accent, pos, drop) : colours === 'theme' ? [accent, ...LIGHTS[ride].slice(1)] : LIGHTS[ride]);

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

const states = new WeakMap(), DAY = [1, 1, 1];

/** draws it all on a clear canvas of w x h device pixels; see drawLightFall for the arguments; journey: { way, pos } to begin with one of its own (the test page). Gives back what it drew (for tools/tunnel-lab.html) */
export function drawNightTunnel(g, eng, { w, h, dpr, t, accent, colours = 'synth', shade = null, ride = 'all', level = undefined, journey = null }) {
  let st = states.get(eng);
  if (!st) states.set(eng, st = { gl: null, last: t, melody: newMelody(), width: 1, way: journey?.way || newWay(), from: journey?.pos });
  const gap = t - st.last, dt = clamp(gap, 0, 0.1), drop = eng.drop || 0, kick = eng.kickSharp || 0; st.last = t;
  if (st.way.list.length && st.way.choice !== ride) st.rush = 16;                          // another ride was picked: hurry there
  const pos = follow(st, eng, t); goOn(st.way, pos, ride, st.fresh); feelMelody(st.melody, eng, dt);
  st.width += (widthFor(st.melody) * (1 + 0.08 * drop) - st.width) * (1 - Math.exp(-dt * 3));
  const slices = walk(pos, drop), view = viewOf(slices, pos), one = stretch(st.way, pos), two = stretch(st.way, pos + RINGS + 4), now = one.id, then = two.id, cut = one === two ? 1e6 : two.s, pal = lightsOf(now, colours, accent, pos, drop, one.look), nextPal = lightsOf(then, colours, accent, pos, drop, two.look), near = clamp(1 - (cut - pos) / 16), busy = clamp(0.35 + 0.65 * st.melody.busy) * st.melody.there;
  const turning = near * near * (3 - 2 * near), both = (f) => f(now) + (f(then) - f(now)) * turning;      // near the next ride everything that fills the air changes little by little, so that nothing is left to change at its first ring
  const long = (0.05 + 0.45 * busy) * both((id) => [1, 0.35, 0.2, 0.7, 1.6][id] ?? (id === 31 ? 1.2 : 0.25)) + both((id) => [1.3, 0.6, 0.5, 0.8, 1.9][id] ?? (id === 31 ? 1.6 : 0.55)) * drop * drop, snow = flakes(slices, pos, t, st.width, long, Math.round(240 - 60 * drop));
  const scene = { w, h, dpr, t, pos, drop, kick, flash: eng.melodyFlash || 0, busy, width: st.width, slices, radius: slices.map((q) => st.width * swell(q.s, pos, kick)), view, pal, nextPal, ride: [now, then], from: [one.o, two.o], tone: [one.look?.tone || DAY, two.look?.tone || DAY], white: both((id) => (id === 1 ? 0.25 : id === 2 ? 0.55 : 0.72)), airPal: pal.map((c, k) => c.map((v, q) => v + (nextPal[k][q] - v) * turning)), cut, things: ![0, 4, 15].includes(now) || ![0, 4, 15].includes(then) ? things(slices, pos, ride, t, kick, st.way) : [], fog: [0, 1, 2].map((i) => both((id) => HAZE[id][i]) * (1 + ((one.look?.tone?.[i] ?? 1) - 1) * (1 - turning) + ((two.look?.tone?.[i] ?? 1) - 1) * turning)), snow, long, bands: eng.bands, lens: lens(w, h), level, middle: shade == null ? 0.47 : 0.42 };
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
