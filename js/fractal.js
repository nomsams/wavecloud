// Fractal zoom, a Disco mode look: an endless dive into neon fractals. Six kinds (ZOOMS): the Mandelbrot set, Julia spirals, the Burning Ship, a kaleidoscope, a neon spiral and a temple you fly through.
// Every 64 beats a new world opens as a small disc in the middle of the old one and grows until it is all there is, at the speed of the zoom.
// How it can go on for ever: the dive goes to a point where the set looks the same again and again the deeper you get (a Misiurewicz point: its path under z -> z*z + c ends in a circle, `m` steps in and `p` steps round).
// The path of that point is worked out here, in full precision; the graphics chip (js/fractalgl.js) only follows how far each dot strays from it, small numbers it is good at, so nothing turns to blocks at any depth.
// The first steps, where the straying is still tiny, are done here for all dots at once (`skip`), so deep pictures cost no more than shallow ones.
import { shadeControls } from './lightfall.js';
import { hash, ringAt, palette, newMelody, feelMelody } from './nighttunnel.js';
import { makeFractal } from './fractalgl.js';

export const ZOOMS = ['mandel', 'julia', 'ship', 'mirror', 'spiral', 'temple'];
export const STAY = 128, OCT = 0.25, OPEN = 7;      // rings (two a beat) a world lasts, doublings a ring, and how many doublings before its time the disc of the next one appears
/** the points of the Mandelbrot set to dive to: c, m, p */
export const SPOTS = [[-0.7377036356852226, 0.17448833328206176, 18, 2], [-0.012069642605315664, 0.7979549890524477, 10, 3], [0.3493717834389703, 0.5120744459782922, 9, 1], [-0.5801774608453524, 0.5776007570199667, 13, 1], [-1.2964730879088473, 0.06979074303837082, 17, 2], [0.3294172403074701, 0.042020607905896075, 11, 1], [-0.10794084010033683, 0.9059139635974537, 7, 3]];
/** and of the Burning Ship: all on its mast, where both sets are the same line of real numbers */
export const SHIPS = [[-1.543689012692076, 0, 3, 1], [-1.4074051181647018, 0, 9, 4], [-2, 0, 2, 1]];

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], times = (a, k) => [a[0] * k, a[1] * k], size = (a) => Math.hypot(a[0], a[1]);
const div = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };

/** the path of a spot: z[0..m+p-1]; after the last one comes z[m] again */
export function pathOf([x, y, m, p]) {
  let c = [x, y]; const go = (n) => { const z = [[0, 0]], d = [[0, 0]]; for (let i = 0; i < n; i++) { z.push(add(mul(z[i], z[i]), c)); d.push(add(times(mul(z[i], d[i]), 2), [1, 0])); } return { z, d }; };
  for (let i = 0; i < 4; i++) { const { z, d } = go(m + p), off = add(z[m + p], times(z[m], -1)), way = add(d[m + p], times(d[m], -1)); if (size(way) > 0) c = add(c, times(div(off, way), -1)); }      // the last digits
  return { c, m, p, z: go(m + p - 1).z };
}
/** how far the dots of a disc of `scale` round the spot have strayed after the first n steps, as long as that is little: dz = A*d + B*d*d, d the place in the disc (up to 1 from its middle). turn: the disc is turned by it (a number of length 1) */
export function skip(path, scale, turn = [1, 0], small = 0.012) {
  const { z, m, p } = path, s = times(turn, scale); let A = [0, 0], B = [0, 0], n = 0, at = 0;
  for (; n < 4000; n++) { const nextA = add(times(mul(z[at], A), 2), s), nextB = add(times(mul(z[at], B), 2), mul(A, A)); if (size(nextA) > small || size(nextB) > small * 0.3) break; A = nextA; B = nextB; at = at + 1 === m + p ? m : at + 1; }
  return { A, B, n, at, s };
}
/** a Julia set round its own resting point: near it one step is a turn and a stretch by `l`. h(w) = w + b2 w^2 + ... makes that exact, so the zoom can go round and round: h(l*w) = l*h(w) + h(w)^2 */
export function straight(l) {
  const b = [[0, 0], [1, 0]]; let pow = l; for (let n = 2; n <= 5; n++) { pow = mul(pow, l); let sum = [0, 0]; for (let i = 1; i < n; i++) sum = add(sum, mul(b[i], b[n - i])); b.push(div(sum, add(pow, times(l, -1)))); } return b;
}

/** how many doublings deep the song is at ring `pos`: a little faster on each beat, slower between them */
export const depthAt = (pos) => OCT * (pos + (0.35 * Math.sin(Math.PI * pos)) / Math.PI);
const orders = new Map();
/** world number i of a song: { kind (its number in ZOOMS), spot (a number to choose its place by) }. choice: one kind for the whole song, or 'all': each kind once before any comes again, the Mandelbrot set first */
export function worldAt(i, choice = 'all', seed = 0) {
  const own = ZOOMS.indexOf(choice), n = ZOOMS.length, round = Math.floor(i / n), spot = own >= 0 ? i + Math.floor(hash(seed + 3) * 7) : round + Math.floor(hash(seed * 0.7 + 5) * 7); if (own >= 0) return { kind: own, spot: ((spot % 420) + 420) % 420 };
  let o = orders.get(seed); if (!o) { o = ZOOMS.map((_, k) => k); if (seed) for (let k = n - 1; k > 1; k--) { const j = 1 + Math.floor(hash(seed * 0.37 + k * 13) * k); [o[k], o[j]] = [o[j], o[k]]; } if (orders.size > 50) orders.clear(); orders.set(seed, o); }
  return { kind: o[((i % n) + n) % n], spot: ((spot % 420) + 420) % 420 };
}
/** the worlds to be seen at a depth: [{ i, deep (doublings since it filled the screen, below 0: still a disc), disc (its radius, 1: to the corners) }], one or two */
export function worldsAt(depth) { const all = STAY * OCT, i = Math.floor(depth / all), deep = depth - i * all, out = [{ i, deep, disc: 1e9 }]; if (deep > all - OPEN) out.push({ i: i + 1, deep: deep - all, disc: 2 ** (deep - all) }); return out; }

const paths = new Map(), pathFor = (spot) => { let q = paths.get(spot); if (!q) paths.set(spot, q = pathOf(spot)); return q; };
const states = new WeakMap(), TAU = Math.PI * 2;

/** what a world needs besides what all have in common */
function worldOf(st, w, kind, spot, { depth, turn, feel, pos, seed }) {
  const name = ZOOMS[kind], q = { kind: name, deep: w.deep, disc: w.disc, i: w.i };
  if (name === 'mandel' || name === 'ship') {
    const list = name === 'ship' ? SHIPS : SPOTS, path = pathFor(list[spot % list.length]), scale = 3 * 2 ** -w.deep;
    if (name === 'ship') return { ...q, path, A: [0, 0], B: [0, 0], n: 0, at: 0, s: [scale, 0] };
    return { ...q, path, ...skip(path, scale) };
  }
  if (name === 'julia' || name === 'mirror') {
    // the stretch and the turn of one step drift slowly, and with them the number of arms and how they curl
    const base = name === 'julia' ? [0.36, 0.215, 0.41, 0.29, 0.445][spot % 5] : [0.34, 0.27, 0.46, 0.19][spot % 4], way = pos * 0.011 + spot, a = TAU * (base + 0.022 * Math.sin(way) + 0.010 * Math.sin(way * 2.7 + 1)), r = 1.17 + 0.05 * Math.sin(way * 1.7) + 0.06 * feel, l = [r * Math.cos(a), r * Math.sin(a)], b = straight(l);
    const key = w.i + name; let j = st.loops.get(key); if (!j) { for (const [k, v] of st.loops) if (Math.abs(v.i - w.i) > 1) st.loops.delete(k); st.loops.set(key, j = { i: w.i, w: [0.05, 0], n: 0, depth }); }
    const step = clamp(depth - j.depth, 0, 2); j.depth = depth; j.w = times(j.w, 2 ** -step); while (size(j.w) < 0.05) { j.w = mul(j.w, l); j.n++; }      // one step of the set further in: the same picture
    return { ...q, l, b, w: j.w, n: j.n % 5040, fold: name === 'mirror' ? [6, 8, 5, 10][(spot + w.i) % 4] : 0 };
  }
  return { ...q, arms: [3, 4, 5, 6][spot % 4], curl: [1, 2, -1, 3][spot % 4], spot };
}

/** draws it all on a canvas of w x h device pixels; see drawLightFall for the arguments, zoom: one of ZOOMS or 'all'. Gives back what it drew (for tools/fractal-lab.html) */
export function drawFractal(g, eng, { w, h, dpr, t, accent, colours = 'synth', shade = null, zoom = 'all', level = undefined }) {
  let st = states.get(eng); if (!st) states.set(eng, st = { gl: null, last: t, melody: newMelody(), loops: new Map(), turn: 0, feel: 0, bass: 0 });
  const dt = clamp(t - st.last, 0, 0.1), drop = eng.drop || 0, kick = eng.kickSharp || 0, pos = ringAt(eng, t); st.last = t; feelMelody(st.melody, eng, dt);
  const busy = clamp(0.35 + 0.65 * st.melody.busy) * st.melody.there; st.feel += (clamp(0.5 - 0.5 * st.melody.high) - st.feel) * (1 - Math.exp(-dt * 0.8)); st.bass += (kick - st.bass) * (1 - Math.exp(-dt * (kick > st.bass ? 30 : 7)));
  st.turn = (st.turn + dt * (0.05 + 0.16 * busy + 0.22 * drop) * (Math.floor(pos / 64) % 2 ? -1 : 1) * 1) % TAU;
  const seed = eng.grid ? Math.round(eng.grid.bpm * 10) + Math.round((eng.grid.offset || 0) * 1000) : 0, depth = depthAt(pos), common = { depth, feel: st.feel, pos, seed };
  const worlds = worldsAt(depth).map((q) => { const { kind, spot } = worldAt(q.i, zoom, seed); return worldOf(st, q, kind, spot, common); }), ahead = ZOOMS[worldAt(worlds[0].i + 1, zoom, seed).kind];
  const scene = { w, h, dpr, t, pos, depth, drop, kick: st.bass, flash: eng.melodyFlash || 0, busy, turn: st.turn, pal: palette(colours, accent, pos, drop), worlds, ahead, bands: eng.bands, level, middle: shade == null ? 0.49 : 0.40 };
  if (st.gl && st.gl.gl.isContextLost()) st.gl = null; if (st.gl === null) st.gl = typeof document === 'undefined' ? undefined : makeFractal() || undefined;
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; const pic = st.gl?.draw(scene);
  if (pic) { g.imageSmoothingQuality = pic.width === w ? 'low' : 'high'; g.drawImage(pic, 0, 0, w, h); } else plain(g, scene);
  shadeControls(g, w, h, shade); return scene;
}

/** without WebGL2: turning shapes of light inside each other that grow for ever */
function plain(g, { w, h, dpr, depth, turn, pal, bands, kick, middle }) {
  g.fillStyle = 'rgb(7,4,18)'; g.fillRect(0, 0, w, h); g.save(); g.translate(w / 2, h * middle); g.globalCompositeOperation = 'lighter'; const far = Math.hypot(w, h) * 0.6, from = Math.floor(depth * 2);
  for (let k = 0; k < 18; k++) { const n = from - k + 2, r = far * 2 ** (depth - n / 2 - 7.5 + 0) * 1; if (!(r > 1)) continue; const c = pal[((n % 3) + 3) % 3], v = bands[((n % bands.length) + bands.length) % bands.length] || 0; g.strokeStyle = `rgba(${c.map(Math.round)},${(0.35 + 0.4 * v + 0.2 * kick).toFixed(3)})`; g.lineWidth = dpr * (1 + r / far * 5); g.beginPath(); for (let i = 0; i <= 6; i++) { const a = turn + n * 0.35 + (i / 6) * TAU; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
  g.restore();
}
