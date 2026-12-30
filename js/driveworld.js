// What there is to see along the road of Drive (js/drive.js): eleven worlds, one after the other as the song goes on, and everything that stands in them. The calm parts of a song go through a city at night, a coast with palms, hills of wire,
// a land of ice, cherry trees in flower, a mountain pass under the northern lights and the sea floor by Atlantis; the loud ones through turning gates in space, a tunnel of lamps, a row of red torii and a glass tunnel under the sea.
// A new world comes towards you down the road and begins at a lit gate. Everything stands at a fixed place on the road, and the road runs faster where the song is louder. Lengths are in lanes (one lane is 1 wide).
// Plain numbers here (tools/test-driveworld.mjs); js/drivegl.js draws them.
import { PALM, CHERRY, PINE, COLUMN, RUIN, KELP, CORAL, JELLY, FISH, PETAL, BUBBLE, WHALE, TEMPLE, LIGHT } from './drivepics.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k, ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const mixed = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
export const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const FAR = 92, CAR = 1.76;           // how far you see, how long the car is

/** colours: sky at the top and at the horizon, the glow over the road's end, lines between lanes, rails, slabs, the lines on the ground; and how much there is of each thing in the sky */
export const WORLDS = {
  city: { id: 0, top: [0.012, 0.004, 0.035], low: [0.20, 0.035, 0.36], glow: [1.15, 0.36, 0.95], lane: [0.05, 0.72, 1.0], rail: [0.05, 0.85, 1.0], slab: [1.0, 0.16, 0.72], grid: [0.52, 0.20, 1.0], stars: 1 },
  coast: { id: 1, top: [0.07, 0.045, 0.28], low: [0.52, 0.09, 0.42], glow: [0.80, 0.26, 0.42], lane: [0.80, 0.62, 1.0], rail: [1.0, 0.38, 0.16], slab: [0.30, 0.90, 1.0], grid: [0.95, 0.32, 0.72], sun: 1, stars: 0.25 },
  hills: { id: 2, top: [0.008, 0.010, 0.05], low: [0.10, 0.045, 0.28], glow: [0.55, 0.32, 0.95], lane: [0.66, 0.56, 1.0], rail: [1.0, 0.36, 0.14], slab: [1.0, 0.22, 0.85], grid: [0.46, 0.42, 1.0], planet: 1, cloud: 0.8, stars: 1 },
  ice: { id: 3, top: [0.03, 0.13, 0.40], low: [0.09, 0.40, 0.54], glow: [0.42, 0.72, 0.72], lane: [0.05, 0.62, 1.0], rail: [0.20, 0.95, 1.0], slab: [1.0, 0.30, 0.62], grid: [0.12, 0.66, 1.0], ring: 1 },
  gates: { id: 4, top: [0.035, 0.010, 0.07], low: [0.12, 0.02, 0.17], glow: [0.30, 0.75, 1.0], lane: [0.10, 0.85, 1.0], rail: [0.25, 0.95, 1.0], slab: [1.0, 0.45, 0.12], grid: [0.2, 0.2, 0.6], cloud: 1.2, stars: 1.3, loud: true },
  leds: { id: 5, top: [0.02, 0.008, 0.05], low: [0.10, 0.03, 0.16], glow: [1.0, 0.75, 0.45], lane: [1.0, 0.55, 0.08], rail: [1.0, 0.50, 0.05], slab: [0.25, 0.90, 1.0], grid: [0.6, 0.2, 0.5], loud: true },
  sakura: { id: 6, top: [0.045, 0.030, 0.15], low: [0.36, 0.13, 0.33], glow: [0.95, 0.44, 0.52], lane: [1.0, 0.55, 0.78], rail: [1.0, 0.26, 0.36], slab: [0.25, 0.85, 1.0], grid: [1.0, 0.55, 0.75], moon: 1, fuji: 1, stars: 0.5 },
  peaks: { id: 7, top: [0.008, 0.022, 0.070], low: [0.045, 0.14, 0.24], glow: [0.26, 0.55, 0.68], lane: [0.50, 0.92, 1.0], rail: [0.20, 1.0, 0.66], slab: [1.0, 0.28, 0.50], grid: [0.25, 1.0, 0.75], aurora: 1, stars: 1 },
  sea: { id: 8, top: [0.010, 0.085, 0.17], low: [0.008, 0.115, 0.205], glow: [0.14, 0.66, 0.72], lane: [0.20, 1.0, 0.86], rail: [1.0, 0.70, 0.26], slab: [1.0, 0.30, 0.50], grid: [0.2, 0.8, 0.8], rays: 1 },
  glass: { id: 9, top: [0.008, 0.065, 0.16], low: [0.008, 0.085, 0.19], glow: [0.16, 0.58, 0.80], lane: [0.25, 0.90, 1.0], rail: [1.0, 0.70, 0.26], slab: [1.0, 0.32, 0.55], grid: [0.2, 0.7, 0.9], rays: 1, loud: true },
  torii: { id: 10, top: [0.030, 0.012, 0.055], low: [0.26, 0.050, 0.10], glow: [1.0, 0.42, 0.26], lane: [1.0, 0.66, 0.40], rail: [1.0, 0.30, 0.10], slab: [0.25, 0.85, 1.0], grid: [1.0, 0.5, 0.6], moon: 1, stars: 0.6, loud: true },
};
const CALM = ['city', 'sakura', 'coast', 'sea', 'peaks', 'hills', 'ice'], LOUD = ['gates', 'torii', 'leds', 'glass'], SKY = ['stars', 'sun', 'planet', 'ring', 'cloud', 'moon', 'fuji', 'aurora', 'rays'];
/** the worlds in the order the button goes through them */
export const TOUR = ['city', 'sakura', 'torii', 'sea', 'glass', 'peaks', 'coast', 'gates', 'hills', 'ice', 'leds'];
const shuffled = (list, seed) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(hash(seed + i * 17) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** how loud the song is at every step of its envelopes (0..1, smoothed over about two seconds) */
function loudness(song) {
  const n = song.env[0].length, raw = new Float32Array(n), e = song.env; for (let i = 0; i < n; i++) raw[i] = e[0][i] + 0.8 * (e[1]?.[i] || 0) + 0.4 * (e[2]?.[i] || 0) + 0.5 * ((e[3]?.[i] || 0) + (e[4]?.[i] || 0));
  const half = Math.max(1, Math.round(song.per)), sum = new Float64Array(n + 1), out = new Float32Array(n); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + raw[i];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - half), b = Math.min(n, i + half + 1); out[i] = (sum[b] - sum[a]) / (b - a); }
  const top = Array.from(out).sort((a, b) => a - b)[Math.floor(n * 0.92)] || 1; for (let i = 0; i < n; i++) out[i] = clamp(out[i] / (top || 1)); return out;
}

/** The road of a song: { at(t) -> how far along it the car is, t(s) back, speed(t), loud(t), parts: [{ t, s, name }] }. The parts change every eight or sixteen bars (about 14 to 40 s), on a kick, where the music changes most */
export function roadOf(song, grid = null) {
  const loud = loudness(song), n = loud.length, per = song.per, way = new Float64Array(n + 1), pace = (v) => 8 + 5 * v; for (let i = 0; i < n; i++) way[i + 1] = way[i] + pace(loud[i]) / per;
  const total = n / per, at = (t) => { const x = t * per; if (x <= 0) return (x / per) * pace(loud[0] || 0); if (x >= n) return way[n] + (x - n) / per * pace(loud[n - 1] || 0); const i = Math.floor(x); return mix(way[i], way[i + 1], x - i); }, level = (t) => loud[clamp(Math.round(t * per), 0, n - 1)] || 0;
  let bar = grid?.P > 0 ? grid.P * (grid.M || 4) : 2, bars = 8; while (bar * bars > 28) bars /= 2; while (bar * bars < 14) bars *= 2;
  const mean = (a, b) => { let v = 0, k = 0; for (let i = Math.max(0, Math.floor(a * per)); i < Math.min(n, b * per); i++) { v += loud[i]; k++; } return k ? v / k : 0; }, long = bar * bars, first = grid?.P > 0 ? grid.o - Math.floor(grid.o / bar) * bar : 0;
  let best = 0, most = -1; for (let k = 0; k < bars; k++) { let jump = 0; for (let t = first + k * bar; t < total; t += long) if (t > long / 2) jump += Math.abs(mean(t, t + long / 2) - mean(t - long / 2, t)); if (jump > most + 1e-6) { most = jump; best = k; } }
  const cuts = [0]; for (let t = first + best * bar; t < total - long * 0.4; t += long) if (t > long * 0.45) cuts.push(t);
  const kicks = song.lanes[0].filter((x) => x.lv >= 2).map((x) => x.t), blocks = cuts.map((t, i) => ({ t, v: mean(t, cuts[i + 1] ?? total) })), sorted = blocks.map((b) => b.v).sort((a, b) => a - b), over = Math.max(sorted[Math.floor(sorted.length * 0.55)] || 0, mean(0, total) * 1.04);
  const parts = [], used = { calm: 0, loud: 0 }, calm = shuffled(CALM, n + kicks.length), fierce = shuffled(LOUD, n * 3 + 1); let kind = null;      // every song has its own order
  blocks.forEach((b, i) => {
    const k = i > 0 && b.v > over ? 'loud' : 'calm'; if (k === kind && b.t - Math.max(0, parts[parts.length - 1].t) < 22) return; kind = k;
    let t = b.t; if (i) { let near = 0.3; for (const x of kicks) if (Math.abs(x - b.t) < near) { near = Math.abs(x - b.t); t = x; } }
    const list = k === 'loud' ? fierce : calm; parts.push({ t: i ? t : -1e6, s: i ? at(t) + CAR : -1e9, name: list[used[k]++ % list.length] });
  });
  return { at, level, parts, speed: (t) => pace(level(t)) };
}
/** the listener wants another world: the next one of the tour begins a little way ahead (or, when one is already coming, that one becomes the next) */
export function nextWorld(road, time) {
  const s = road.at(time) + CAR + 24, i = partAt(road, s), here = partAt(road, road.at(time) + CAR), coming = i > here ? i : 0, name = (from) => TOUR[(TOUR.indexOf(from) + 1) % TOUR.length]; let t = time; while (road.at(t) + CAR < s) t += 0.02;
  if (coming) road.parts[coming].name = name(road.parts[coming].name); else road.parts.splice(here + 1, 0, { t, s, name: name(road.parts[here].name) });
  const at = coming || here + 1; road.parts = road.parts.filter((p, k) => k <= at || p.s > road.parts[at].s + 110);                    // it may stay a while before the song's own next one
  if (road.parts[at + 1]?.name === road.parts[at].name) road.parts.splice(at + 1, 1); return road.parts[at].name;
}
/** which part of the road a place is in */
export const partAt = (road, s) => { let i = 0; while (i + 1 < road.parts.length && road.parts[i + 1].s <= s) i++; return i; };

/** a list of things of the same kind, as rows of numbers for the graphics chip */
class Bag { constructor(wide) { this.wide = wide; this.data = new Float32Array(wide * 256); this.n = 0; } clear() { this.n = 0; }
  /** the far ones first (k: which number is the distance) */ far(k) { const w = this.wide, o = Array.from({ length: this.n }, (_, i) => i).sort((a, b) => this.data[b * w + k] - this.data[a * w + k]), c = this.data.slice(0, this.n * w); o.forEach((i, j) => this.data.set(c.subarray(i * w, i * w + w), j * w)); }
  add(...v) { if ((this.n + 1) * this.wide > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; } this.data.set(v, this.n++ * this.wide); } }
export const newStage = () => ({ boxes: new Bag(12), lines: new Bag(11), cards: new Bag(9), lights: new Bag(9), levels: new Float32Array(8), trail: [], last: null, loud: 0.5, lean: 0, x: 0, cam: 0 });
export const BUILDING = 0, SLAB = 1, GLOW = 2, BAR = 3, SPIRE = 4, POD = 5;                                // the kinds of boxes

/**
 * Everything to draw at a moment: fills the lists of `st` (newStage) and gives the scene for js/drivegl.js.
 * boxes: middle, half size, roll, kind, colour, extra; lines: from (and light), to (and thickness), colour; cards and lights: middle, half size, picture, colour
 */
export function buildDrive(st, { song, road, plan, game, time, now, grid = null, w, h }) {
  const dt = st.last == null ? 1 : clamp(time - st.last, 0, 0.1), jumped = st.last == null || Math.abs(time - st.last) > 0.5, soft = (k) => (jumped ? 1 : 1 - Math.exp(-dt / k)); st.last = time;
  const { boxes, lines, cards, lights } = st; for (const b of [boxes, lines, cards, lights]) b.clear();
  const i0 = clamp(Math.floor(time * song.per), 0, song.env[0].length - 1), env = (l) => song.env[l]?.[i0] || 0, kick = env(0);
  for (let i = 0; i < 8; i++) { const v = env([0, 0, 1, 3, 3, 4, 4, 2][i]); st.levels[i] += (v - st.levels[i]) * soft(v > st.levels[i] ? 0.06 : 0.28); }
  st.kick = (st.kick || 0) + (kick - (st.kick || 0)) * soft(kick > (st.kick || 0) ? 0.04 : 0.2); st.loud += (road.level(time) - st.loud) * soft(0.8);
  const pos = road.at(time), hw = Math.min(w * 0.36, h * 0.6), carY = h * 0.86, horizon = Math.max(h * 0.42, carY - hw * 1.25), deep = 3.35 - 0.75 * st.loud, F = (deep * hw) / 1.5, eye = (1.5 * (carY - horizon)) / hw;
  const carX = game.pos - 1, side = clamp((carX - st.x) / Math.max(dt, 1 / 240), -14, 14); st.x = carX; st.lean += ((jumped || !dt ? 0 : side) - st.lean) * soft(0.07); st.cam = 0.3 * carX;
  // the road sways left and right, up and down; more when it is loud
  const sway = 0.6 + 0.6 * st.loud, hill = { v: 0 }, bend = [(Math.sin(pos * 0.0123) * 0.6 + Math.sin(pos * 0.0291 + 1.3) * 0.4) * 0.0030 * sway, (Math.sin(pos * 0.0171 + 0.6) * 0.6 + Math.sin(pos * 0.0397) * 0.4) * 0.0010 * sway];
  const Z = (s) => s - pos + deep, here = partAt(road, pos + 1), next = road.parts[here + 1], A = WORLDS[road.parts[here].name], B = next && next.s < pos + FAR ? WORLDS[next.name] : A, cut = B === A && !(next && next.s < pos + FAR) ? 1e6 : Z(next.s);
  const prev = road.parts[here - 1], fresh = prev ? 1 - ease((pos - road.parts[here].s + 26) / 40) : 0, coming = cut < 1e5 ? ease((26 - (cut - deep)) / 40) : 0;     // the sky begins to change before the gate and has changed a little after it
  const O = prev ? WORLDS[prev.name] : A, sky = {}; for (const k of ['top', 'low', 'glow']) sky[k] = mixed(mixed(A[k], O[k], fresh), B[k], coming); for (const k of SKY) sky[k] = mix(mix(A[k] || 0, O[k] || 0, fresh), B[k] || 0, coming);
  const share = (id) => mix(mix(A.id === id ? 1 : 0, O.id === id ? 1 : 0, fresh), B.id === id ? 1 : 0, coming);
  hill.v = share(7); bend[0] *= 1 + 0.5 * hill.v; bend[1] += Math.sin(pos * 0.052) * 0.0017 * hill.v;                    // the mountain road climbs and dives
  const from = (step) => Math.ceil((pos - deep) / step), to = (step) => Math.floor((pos + FAR - 2) / step), each = (step, ids, f) => { for (let k = from(step); k <= to(step); k++) { const s = k * step, wd = WORLDS[road.parts[partAt(road, s)].name]; if (ids.includes(wd.id)) f(k, Z(s), wd, s); } };
  const box = (x, y, z, a, b, c, roll, kind, col, extra = 0) => boxes.add(x, y, z, a, b, c, roll, kind, ...col, extra), line = (a, b, light, thick, col) => lines.add(...a, light, ...b, thick, ...col), light = (x, y, z, r, col, power = 1) => lights.add(x, y, z, r, r, LIGHT, col[0] * power, col[1] * power, col[2] * power);
  const lit = 0.8 + 0.3 * st.kick, fade = (z) => clamp((z - 1) / 1.5);

  // far away: the skyline of the city, the great spire of the ice
  const town = share(0), frost = share(3);
  if (town > 0.02) for (let i = 0; i < 56; i++) {
    const u = (i + 0.5) / 56 * 2 - 1, tall = (5 + 21 * hash(i + 7) ** 1.5) * (1 - 0.66 * Math.abs(u)) * ease(town * 1.3), x = u * 50 + hash(i + 60) - 0.5, wide = 0.8 + 0.7 * hash(i + 31), z = FAR - 4 + 3 * hash(i + 3); if (Math.abs(x) < 1.7) continue;
    box(x, tall / 2, z, wide, tall / 2, 0.8, 0, BUILDING, hash(i + 90) < 0.55 ? [0.95, 0.35, 0.95] : [0.25, 0.8, 1.0], 1 + i);
    if (hash(i + 15) > 0.72) { line([x, tall, z], [x, tall + 3.5, z], 0.8 * town, 0.05, [1.0, 0.2, 0.35]); light(x, tall + 3.5, z, 0.9, [1.0, 0.15, 0.25], 0.8 * town); }
  }
  if (frost > 0.02) { const t = 19 * ease(frost); box(0, t / 2, FAR - 3, 3.4, t / 2, 3.4, 0, SPIRE, A.id === 3 || B.id === 3 ? [0.1, 0.8, 1.0] : [0.1, 0.8, 1.0], 1); }

  // the city: lit posts on both sides, towers going past, others on the road next to yours
  each(6, [0], (k, z, wd) => { for (const sd of [-1, 1]) { line([sd * 2.35, 0, z], [sd * 2.35, 1.5, z], 0.85 * lit * fade(z), 0.026, k % 2 ? wd.rail : wd.slab); light(sd * 2.35, 1.5, z, 0.3, k % 2 ? wd.rail : wd.slab, 0.55 * lit * fade(z)); } });
  each(3.6, [0], (k, z) => { for (const sd of [-1, 1]) { if (hash(k * 2 + sd) < 0.3) continue; const wide = 0.6 + 0.9 * hash(k + sd * 40), tall = 1.6 + 8.5 * hash(k * 3 + sd) ** 1.8; box(sd * (7.2 + wide + 17 * hash(k * 5 + sd)), tall / 2, z, wide, tall / 2, wide, 0, BUILDING, hash(k + 9 * sd) < 0.5 ? [1.0, 0.3, 0.85] : [0.2, 0.75, 1.0], 0); } });
  // the coast: palms by the water, slanting beams over it, high towers on the land side
  each(3.6, [1], (k, z) => cards.add(-2.75 - 0.35 * hash(k + 5), 1.72, z, (k % 2 ? 1 : -1) * 1.55, 1.75, PALM + Math.floor(hash(k) * 2), 1, 1, 1));
  each(3.4, [1], (k, z) => { const wide = 1.0 + 0.9 * hash(k + 40), tall = 3.5 + 9 * hash(k * 3); box(7.4 + wide + 7 * hash(k * 5), tall / 2, z, wide, tall / 2, 1.3, 0, BUILDING, hash(k + 3) < 0.6 ? [1.0, 0.45, 0.75] : [0.3, 0.8, 1.0], 0); });
  each(9, [1], (k, z, wd) => { line([4.9, 0, z], [4.9, 1.7, z], 0.75 * lit * fade(z), 0.03, [0.5, 0.6, 1.0]); line([4.9, 1.7, z], [4.35, 2.25, z], 0.95 * lit * fade(z), 0.04, [0.45, 0.8, 1.0]); });
  const shore = share(1); if (shore > 0.02) [[1.0, 0.42, 0.22], [0.35, 1.0, 0.66], [0.66, 0.55, 1.0]].forEach((c, i) => line([-19 - i * 7.5, 0, 74], [-53 - i * 7.5, 58, 74], 1.0 * shore * (0.75 + 0.35 * st.levels[3 + i]), 0.42, c));
  // small lamps on the kerb
  each(1.5, [1, 2], (k, z, wd) => { for (const sd of [-1, 1]) box(sd * 2.12, 0.03, z, 0.022, 0.018, 0.10, 0, GLOW, wd.id === 1 ? [0.45, 0.75, 1.0] : [0.6, 0.8, 1.0], 0.9); });
  // the ice: towers that hang in the air on a beam of light
  each(7.5, [3], (k, z) => { const sd = k % 2 ? 1 : -1, x = sd * (6.5 + 20 * hash(k + 2)), tall = 1.6 + 2.2 * hash(k + 8), y = 2.6 + 4.5 * hash(k + 4) + 0.25 * Math.sin(now / 1100 + k); box(x, y + tall, z, tall * 0.24, tall, tall * 0.24, 0, SPIRE, [0.1, 0.8, 1.0], 0); light(x, y, z, 1.3, [0.35, 0.85, 1.0], 0.8 + 0.4 * st.kick); line([x, 0, z], [x, y, z], 0.32, 0.09, [0.4, 0.85, 1.0]); });
  each(6, [3], (k, z, wd) => { for (const sd of [-1, 1]) line([sd * 2.35, 0, z], [sd * 2.35, 0.55, z], 0.9 * fade(z), 0.03, wd.rail); });
  // the gates: square frames that turn around the road, each a little further than the one before
  const PAINT = [[0.08, 0.75, 0.95], [0.30, 0.10, 0.85], [0.92, 0.10, 0.72], [0.12, 0.26, 0.95]];
  each(2.6, [4], (k, z) => { const R = 3.05 + 0.18 * st.levels[k & 7], turn = k * 0.13 + time * 0.16, c = PAINT[((k % 4) + 4) % 4], v = 1.0 + 0.25 * st.levels[(k * 3) & 7]; for (let q = 0; q < 4; q++) { const a = turn + q * Math.PI / 2; box(Math.sin(a) * R, 1.15 + Math.cos(a) * R, z, R + 0.16, 0.16, 0.26, -a, BAR, c.map((x) => x * v), 0); } });
  // cherry trees in flower: two rows on each side, stone lanterns, now and then a red gate over the road; and the way of the thousand gates, one after the other
  const wood = (x, y, z, a, b, c, col) => box(x, y, z, a, b, c, 0, BAR, col, 0), RED = [0.95, 0.10, 0.045], DARK = [0.07, 0.03, 0.05];
  const torii = (z, k, col) => { for (const sd of [-1, 1]) { wood(sd * 2.45, 1.35 * k, z, 0.12, 1.35 * k, 0.12, col); wood(sd * 2.45, 0.14, z, 0.15, 0.14, 0.15, DARK); } wood(0, 2.30 * k, z, 2.75, 0.085, 0.08, col); wood(0, 2.80 * k, z, 3.15, 0.10, 0.13, col); wood(0, 2.95 * k, z, 3.35, 0.05, 0.17, DARK); };
  each(3.1, [6], (k, z) => { for (const sd of [-1, 1]) { const big = 1.75 + 0.55 * hash(k * 2 + sd); cards.add(sd * (3.45 + 0.5 * hash(k + sd * 7)), big * 0.97, z + 0.8 * hash(k * 5 + sd), (hash(k + sd) < 0.5 ? 1 : -1) * big, big, CHERRY + Math.floor(hash(k * 3 + sd) * 2), 0.68, 0.58, 0.66); if (hash(k * 7 + sd) < 0.75) { const far = 2.1 + 0.8 * hash(k * 11 + sd); cards.add(sd * (7 + 5 * hash(k * 13 + sd)), far * 0.97, z + 1.5, far, far, CHERRY + Math.floor(hash(k * 17 + sd) * 2), 0.48, 0.40, 0.54); } } });
  each(6.2, [6, 10], (k, z, wd) => { if (wd.id === 10 && k % 2) return; for (const sd of [-1, 1]) { const x = sd * (wd.id === 10 ? 2.95 : 2.32); wood(x, 0.20, z + 1, 0.05, 0.20, 0.05, [0.30, 0.27, 0.34]); box(x, 0.47, z + 1, 0.085, 0.07, 0.085, 0, GLOW, [1.0, 0.62, 0.25], 0.95); wood(x, 0.58, z + 1, 0.15, 0.035, 0.15, [0.30, 0.27, 0.34]); light(x, 0.47, z + 0.9, 0.42, [1.0, 0.50, 0.18], 0.55 * lit * fade(z)); } });
  each(26, [6], (k, z) => torii(z, 1, RED)); each(2.3, [10], (k, z) => { const v = 0.80 + 0.22 * st.levels[k & 7]; torii(z, 0.98, [RED[0] * v, RED[1] * v, RED[2] * v]); if (k % 4 === 0) for (const sd of [-1, 1]) { light(sd * 1.55, 1.98, z, 0.36, [1.0, 0.45, 0.14], 0.75 * lit * fade(z)); box(sd * 1.55, 1.98, z, 0.10, 0.14, 0.10, 0, GLOW, [1.0, 0.45, 0.16], 0.9); } });
  each(5.5, [10], (k, z) => { for (const sd of [-1, 1]) { const big = 2.3 + 0.9 * hash(k * 2 + sd); cards.add(sd * (5.3 + 1.6 * hash(k + sd * 3)), big * 0.95, z, big, big, CHERRY + (k & 1), 0.62, 0.40, 0.46); } });
  // the mountain pass: pines on both sides, posts that shine
  each(2.3, [7], (k, z) => { for (const sd of [-1, 1]) for (const row of [0, 1]) { if (hash(k * 5 + sd + row * 31) < 0.28) continue; const big = 0.95 + 0.85 * hash(k * 3 + sd * 2 + row * 7), x = 2.9 + row * 2.4 + 1.3 * hash(k * 7 + sd + row); cards.add(sd * x, big + 0.02 + Math.max(0, x - 4.2) * 0.25, z + hash(k + row), big * 0.8, big, PINE + ((k + row) & 1), 1, 1, 1); } });
  each(4, [7], (k, z, wd) => { for (const sd of [-1, 1]) line([sd * 2.2, 0, z], [sd * 2.2, 0.34, z], 0.9 * fade(z), 0.022, k % 4 ? wd.rail : [1.0, 0.45, 0.2]); });
  // the sea: columns and broken ones, weed, coral, golden arches; the palace far off; fish in schools, jellyfish that breathe on the beat, a whale. The glass tunnel has them around it
  const deepSea = share(8) + share(9), GOLD = [0.95, 0.62, 0.20];
  each(4.6, [8], (k, z) => { for (const sd of [-1, 1]) { const whole = hash(k * 3 + sd) < 0.62, big = 1.55 + 0.35 * hash(k + sd); cards.add(sd * 2.95, big * 0.98, z, big, big, whole ? COLUMN : RUIN, 1, 1, 1); } });
  each(1.9, [8, 9], (k, z, wd) => { for (const sd of [-1, 1]) { const out = wd.id === 9 ? 1.0 : 0, x = sd * (3.7 + out + 6.5 * hash(k * 2 + sd) ** 1.5), h = hash(k * 7 + sd), big = h < 0.62 ? 0.9 + 1.4 * hash(k * 5 + sd) : 0.45 + 0.4 * hash(k * 5 + sd); cards.add(x, big * 0.98, z, big * 0.9, big, h < 0.62 ? KELP : CORAL, 1, 1, 1); if (h > 0.86) light(x, big * 0.8, z - 0.05, 0.5, [1.0, 0.35, 0.65], 0.32); } });
  each(21, [8], (k, z) => { for (const sd of [-1, 1]) wood(sd * 2.5, 1.5, z, 0.14, 1.5, 0.14, GOLD); wood(0, 3.05, z, 2.75, 0.10, 0.16, GOLD); wood(0, 3.32, z, 1.5, 0.12, 0.13, GOLD); light(0, 3.75, z, 0.8, [0.35, 1.0, 0.95], 0.8 * lit); box(0, 3.72, z, 0.11, 0.16, 0.11, 0.78, GLOW, [0.4, 1.0, 0.95], 0.95); });
  each(5.2, [8, 9], (k, z, wd) => { const sd = hash(k + 3) < 0.5 ? -1 : 1, beat = 0.10 * st.kick, big = 0.45 + 0.5 * hash(k + 1), x = sd * ((wd.id === 9 ? 4.2 : 3.0) + 4.5 * hash(k + 5)), y = 2.2 + 2.6 * hash(k + 9) + 0.25 * Math.sin(now / 900 + k); cards.add(x, y, z, big * (1 + beat), big * (1 - beat * 0.6), JELLY, 1.05, 1.05, 1.05); light(x, y + big * 0.3, z - 0.02, big * 1.5, k % 2 ? [0.35, 0.75, 1.0] : [0.75, 0.40, 1.0], 0.22 + 0.2 * st.levels[k & 7]); });
  each(8.5, [8, 9], (k, z, wd) => { const way = hash(k * 3) < 0.5 ? 1 : -1, x0 = ((((hash(k) * 30 + way * time * (0.9 + hash(k + 2))) % 30) + 30) % 30) - 15, y0 = (wd.id === 9 ? 4.9 : 2.7) + 2.2 * hash(k + 4); for (let i = 0; i < 9; i++) { const x = x0 + (hash(k * 9 + i) - 0.5) * 2.6, y = y0 + (hash(k * 9 + i + 70) - 0.5) * 1.1 + 0.05 * Math.sin(now / 200 + i); if (y < 4.8 && Math.abs(x) < 3.4 && wd.id === 9) continue; cards.add(x, y, z + hash(i + k) * 1.4, way * 0.19, 0.13, FISH, 1, 1, 1); } });
  if (deepSea > 0.02) { const u = (((time * 0.021 + hash(song.lanes[0].length)) % 1) + 1) % 1, side = Math.floor(time * 0.021 + hash(song.lanes[0].length)) % 2 ? 1 : -1, v = 0.85 * ease(deepSea); cards.add(side * (30 - 60 * u), 13 + 1.5 * Math.sin(time * 0.3), 52, side * -9, 9, WHALE, v, v, v); }
  const old = share(8); if (old > 0.02) { const t = 15 * ease(old); cards.add(0, t * 0.96, FAR - 2, 15, t, TEMPLE, 1, 1, 1); light(0, t * 1.62, FAR - 3, 5, [1.0, 0.85, 0.5], 0.5 * old); }
  // petals in the air, bubbles in the water: they hang in the world and you drive through them
  for (let i = 0; i < 190; i++) { const L = 34, sp = Math.floor((pos + L - 2 - hash(i + 40) * L) / L) * L + hash(i + 40) * L, z = Z(sp), id = z > 0.7 ? WORLDS[road.parts[partAt(road, sp)].name].id : -1; if (id === 6 || id === 10) { const down = 0.55 + 0.5 * hash(i + 3), y = 4.4 - (((hash(i + 9) * 4.4 + time * down) % 4.4) + 4.4) % 4.4, x = (hash(i + 77) - 0.5) * 13 + 0.35 * Math.sin(time * 1.3 + i), r = 0.045 + 0.03 * hash(i + 5); cards.add(x, y, z, r * Math.cos(time * (2 + hash(i)) + i), r, PETAL, 1, 1, 1); } else if (id === 8 || (id === 9 && i % 3 === 0)) { const y = (((hash(i + 9) * 4.6 + time * (0.35 + 0.4 * hash(i + 3))) % 4.6) + 4.6) % 4.6, x = (hash(i + 77) - 0.5) * 12, r = 0.02 + 0.045 * hash(i + 5) ** 3; if (id === 9 && Math.abs(x) < 3.4) continue; cards.add(x + 0.1 * Math.sin(time * 2 + i), y, z, r, r, BUBBLE, 1, 1, 1); } }
  // others on the road: they come towards you on the right, and on the left you overtake them
  for (const [x, gap, move, front] of [[3.15, 13, -7, 1], [4.0, 17, -9, 1], [-3.2, 19, 4.5, 0]]) for (let k = Math.ceil((pos - 2 - move * time) / gap); k * gap + move * time < pos + FAR - 4; k++) { const s = k * gap + move * time + 4 * hash(k + x * 9), z = Z(s), id = WORLDS[road.parts[partAt(road, s)].name].id; if (hash(k * 3 + x) < 0.35 || z < 0.6 || !(id === 0 || (id === 1 && x > 0) || id === 3)) continue; box(x, 0.2, z, 0.27, 0.13, 0.62, 0, POD, front ? [0.55, 0.9, 1.0] : [1.0, 0.14, 0.2], front); light(x, 0.2, z - 0.64, front ? 0.5 : 0.36, front ? [0.35, 0.75, 1.0] : [1.0, 0.1, 0.15], 0.55 * fade(z)); }

  cards.far(2);
  // the gate where a new world begins
  for (const p of road.parts) { const z = Z(p.s); if (z < 0.6 || z > FAR) continue; const c = WORLDS[p.name], a = 1.0 * fade(z), ring = [[-2.25, 0], [-2.25, 1.7], [-1.35, 2.6], [1.35, 2.6], [2.25, 1.7], [2.25, 0]]; for (const [g, col, th] of [[0, c.rail, 0.06], [0.28, c.slab, 0.035]]) for (let i = 0; i < 5; i++) { const q = (v) => [v[0] * (1 + g * 0.45), v[1] * (1 + g * 0.45), z + g]; line(q(ring[i]), q(ring[i + 1]), a, th, col); } }

  // the beat on the road, the slabs, the little lights of the melody
  const P = grid?.P > 0 ? grid.P : 0.5, o = grid?.P > 0 ? grid.o : 0, M = grid?.M || 4;
  for (let n = Math.ceil((time - 0.2 - o) / P); ; n++) { const t = o + n * P, z = Z(road.at(t) + CAR); if (z > 60 || t > time + 9) break; if (z < 1) continue; const bar = ((n % M) + M) % M === 0, wd = z > cut ? B : A; line([-1.5, 0.004, z], [1.5, 0.004, z], (bar ? 0.55 : 0.2) * clamp(1.2 - z / 55), bar ? 0.016 : 0.01, wd.lane); }
  const long = game.diff === 'drivehard' ? 0.42 : 0.68;
  for (let i = Math.max(0, game.ri - 3); i < plan.rows.length; i++) { const r = plan.rows[i], s = road.at(r.t) + CAR, z = Z(s); if (z > FAR - 6) break; if (z + long * 2 < 0.6) continue; const wd = z > cut ? B : A; for (const b of r.blocked) { box(b - 1, 0.075, z + long, 0.45, 0.055, long, 0, SLAB, wd.slab, lit); } }
  for (let i = Math.max(0, game.oi - 2); i < plan.orbs.length; i++) { const q = plan.orbs[i], z = Z(road.at(q.t) + CAR * 0.5); if (z > 62) break; if (q.got || z < 1.4) continue; const c = (z > cut ? B : A).slab.map((v) => 0.55 + 0.45 * v), y = 0.3 + 0.03 * Math.sin(now / 260 + i); light(q.lane - 1, y, z, 0.30, c, 0.7); light(q.lane - 1, y, z, 0.115, [1, 1, 1], 1.2); }
  const pop = game.pop, age = pop ? (now - pop.at) / 1000 : 9;
  if (pop && age < 0.45 && age >= 0) { const c = pop.kind === 'crash' ? [1.0, 0.25, 0.15] : A.slab.map((v) => 0.5 + 0.5 * v), many = pop.kind === 'crash' ? 16 : 10, near = pop.kind === 'crash' ? 1 : 0.55; for (let i = 0; i < many; i++) { const a = (i / many) * 6.283 + hash(i + Math.floor(pop.at)) * 0.5, r = (0.25 + age * 2.4) * near, k = (1 - age / 0.45); line([pop.lane - 1 + Math.cos(a) * r * 0.75, 0.35 + Math.abs(Math.sin(a)) * r * 0.75, deep + 0.7], [pop.lane - 1 + Math.cos(a) * r, 0.35 + Math.abs(Math.sin(a)) * r, deep + 0.6], k, pop.kind === 'crash' ? 0.013 : 0.007, c); } }

  // light in the air that you drive through, and the tail lamps that draw lines behind the car
  const inside = (A.id === 5 || A.id === 9) && cut > 20, v = road.speed(time), streak = 0.2 + 0.09 * v * (0.4 + st.loud);
  for (let i = 0; i < 80; i++) { const deepness = FAR * 0.6, s = Math.floor((pos + deepness - hash(i + 400) * deepness) / deepness) * deepness + hash(i + 400) * deepness, z = Z(s) - deep + 1, sd = i % 2 ? 1 : -1, x = sd * (inside ? 2 + 1.0 * hash(i + 500) : 2.3 + 10 * hash(i + 500) ** 1.4), y = 0.1 + (inside ? 2.0 : 3.4) * hash(i + 600) ** 1.6; if (z < 0.9) continue; line([x, y, z], [x, y, z + streak], (0.16 + 0.34 * st.loud) * (A.id === 6 || A.id === 8 ? 0.45 : 1) * clamp((z - 0.9) / 2) * clamp((deepness - z) / 14), 0.0045, mixed(A.rail, [1, 1, 1], 0.45)); }
  if (jumped) st.trail = []; else if (dt > 0) { st.trail.unshift({ s: pos, x: carX }); while (st.trail.length > 40 || (st.trail.length && pos - st.trail[st.trail.length - 1].s > 2.4)) st.trail.pop(); }
  const run = clamp((game.combo - 5) / 25), hot = mixed([1.0, 0.12, 0.14], [1.0, 0.55, 0.2], run);
  for (let i = 1; i < st.trail.length; i++) { const p = st.trail[i - 1], q = st.trail[i], a = 1 - (pos - q.s) / (1.0 + 1.4 * run); if (a <= 0) break; for (const sd of [-1, 1]) line([p.x + sd * 0.29, 0.26, Z(p.s) - 0.02], [q.x + sd * 0.29, 0.26, Z(q.s) - 0.02], a * a * (0.25 + 0.55 * run + 0.05 * Math.abs(st.lean)), 0.02, hot); }

  const hurt = now - game.hurtAt, blink = hurt < 700 && Math.floor(now / 110) % 2 === 0;
  return { w, h, F, horizon, eye, deep, bend, pos, cam: st.cam, time, sky, A, B, cut, parts: road.parts, boxes, lines, cards, lights, levels: st.levels, kick: st.kick, loud: st.loud, hurt: hurt < 400 ? 1 - hurt / 400 : 0,
    tubes: road.parts.map((p, i) => ({ name: p.name, grid: WORLDS[p.name].grid, a: Z(p.s), b: road.parts[i + 1] ? Z(road.parts[i + 1].s) : 1e6 })).filter((p) => p.b > 0 && p.a < FAR),
    car: { x: carX, y: 0.012 * st.kick, z: deep, yaw: clamp(st.lean * 0.035, -0.2, 0.2), roll: clamp(st.lean * -0.012, -0.07, 0.07), dim: blink ? 0.35 : 1 } };
}
