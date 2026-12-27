// Night tunnel, a Disco mode look: a wireframe tunnel you drive through at night. It moves like the road of Drive: it winds, the view banks into the bends, a striped sun sits at the far
// end, lane dashes run along the floor, and the rings come on the beat (two a beat, the first of a bar in the sun's colour), so each one reaches you as it is heard. A ring keeps the
// shape the music had when it appeared far off: you see the song coming. On a drop (eng.drop, 0..1) the sides throw out further, the tunnel twists, the view punches in, streaks fly
// past and the colours run hot; then it settles back.
// Kept light: some 600 straight lines a frame, drawn in one go by the graphics chip, and no particles or blur filters.
import { shadeControls, hsl } from './lightfall.js';
import { makeNeon, strokeNeon, FLOATS } from './neonlines.js';

export const SIDES = 14, RINGS = 20;
const PER_BEAT = 2;                        // rings a beat
const STREAKS = 40;
const MOST = SIDES * RINGS * 2 + RINGS + STREAKS;      // line segments at most
const NEAR = 0.2, STEP = 0.36;             // depth of the nearest ring and between rings (the picture shrinks as 1 / depth)

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mixRGB = (a, b, u) => a.map((c, i) => c + (b[i] - c) * u);
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// the colours of Drive: violet and magenta with a warm sun
const VIOLET = [150, 90, 220], PINK = [225, 70, 190], HOT = [255, 120, 70], SUN_TOP = [240, 170, 120], SUN_LOW = [190, 70, 140], DASH = [235, 225, 255];

/** how the road lies at ring number u (about -1.6 .. 1.6): the bends are fixed to the rings, so they come towards you */
export const road = (u) => Math.sin(u * 0.17) + 0.6 * Math.sin(u * 0.071 + 2);
const hill = (u) => Math.sin(u * 0.11 + 4) * 0.7;

/** where the song is in rings (two a beat); without a beat grid, at the tempo heard */
export function ringAt(eng, t) {
  if (eng.grid && eng.songTime != null) return ((eng.songTime - eng.grid.offset) * eng.grid.bpm * PER_BEAT) / 60;
  return (t * (eng.bpm || 120) * PER_BEAT) / 60;
}

/** the rings in front of you, far to near: { n (its number), depth, x, y (centre), r (radius) } for a screen of w x h at ring position `pos` */
export function rings(w, h, pos, drop = 0) {
  const first = Math.floor(pos) + 1, size = Math.min(w, h) * 0.5 * (1 + 0.14 * drop), out = [];
  const x0 = road(pos), y0 = hill(pos);
  for (let k = RINGS - 1; k >= 0; k--) {
    const n = first + k, ahead = n - pos, depth = NEAR + ahead * STEP, far = clamp(ahead / RINGS);
    out.push({ n, depth, far, x: w / 2 + (road(n) - x0) * w * 0.085 * far, y: h * 0.42 + (hill(n) - y0) * h * 0.045 * far, r: size / depth });
  }
  return out;
}

const states = new WeakMap();

/** draws it all on a clear canvas of w x h device pixels; see drawLightFall for the arguments */
export function drawNightTunnel(g, eng, { w, h, dpr, t, accent, colours = 'synth', shade = null }) {
  let st = states.get(eng);
  if (!st) states.set(eng, st = { shapes: new Map(), data: new Float32Array(MOST * FLOATS), gl: null });
  const drop = eng.drop || 0, ks = eng.kickSharp, pos = ringAt(eng, t), list = rings(w, h, pos, drop), N = eng.bands.length;
  // a ring takes the shape of the music when it appears
  for (const ring of list) {
    if (st.shapes.has(ring.n)) continue;
    const shape = new Float32Array(SIDES);
    for (let i = 0; i < SIDES; i++) { const half = i <= SIDES / 2 ? i : SIDES - i; shape[i] = eng.bands[Math.min(N - 1, Math.floor((half / (SIDES / 2 + 1)) * N * 0.85))] || 0; }
    st.shapes.set(ring.n, shape);
  }
  if (st.shapes.size > RINGS * 3) for (const n of st.shapes.keys()) if (n < pos - 2 || n > pos + RINGS + 2) st.shapes.delete(n);

  const tint = colours === 'theme' ? [accent.map((c) => c * 0.75), accent, accent.map((c) => c + (255 - c) * 0.45)] : [VIOLET, PINK, HOT];
  const colourOf = (n) => {
    if (colours === 'mixed') return hsl((((n * 11 + drop * 120) % 360) + 360) % 360, 0.9, 0.62);
    const bar = n % (PER_BEAT * 4) === 0, base = mixRGB(tint[0], tint[1], 0.5 + 0.5 * Math.sin(n * 0.35));
    return bar ? mixRGB(SUN_TOP, tint[2], drop) : mixRGB(base, tint[2], drop * (n % 2 ? 0.55 : 0.15));
  };

  // the view banks into the bend that is coming
  const bank = clamp((road(pos + 6) - road(pos)) * 0.09, -0.16, 0.16), twist = drop * 0.05;
  const points = list.map((ring) => {
    const shape = st.shapes.get(ring.n), turn = bank + ring.n * twist + Math.PI / 2;                 // corner 0 is at the bottom: the middle of the floor
    const out = new Float32Array(SIDES * 2);
    for (let i = 0; i < SIDES; i++) {
      const a = turn + (i / SIDES) * Math.PI * 2, r = ring.r * (1 + shape[i] * (0.14 + 0.3 * drop) + 0.05 * ks);
      out[i * 2] = ring.x + Math.cos(a) * r; out[i * 2 + 1] = ring.y + Math.sin(a) * r;
    }
    return out;
  });

  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(6,3,16,0.92)'; g.fillRect(0, 0, w, h);                        // night
  // the sun at the end of the road
  const end = list[0], R = Math.min(w, h) * (0.075 + 0.018 * ks + 0.02 * drop), sun = g.createLinearGradient(0, end.y - R, 0, end.y + R);
  sun.addColorStop(0, `rgba(${SUN_TOP},0.9)`); sun.addColorStop(1, `rgba(${SUN_LOW},0.85)`);
  const halo = g.createRadialGradient(end.x, end.y, R * 0.6, end.x, end.y, R * 3.4);
  halo.addColorStop(0, `rgba(${SUN_LOW},${(0.32 + 0.3 * ks).toFixed(3)})`); halo.addColorStop(1, `rgba(${SUN_LOW},0)`);
  g.fillStyle = halo; g.fillRect(end.x - R * 3.4, end.y - R * 3.4, R * 6.8, R * 6.8);
  g.fillStyle = sun; g.beginPath(); g.arc(end.x, end.y, R, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(6,3,16,0.92)';
  for (let i = 0; i < 4; i++) g.fillRect(end.x - R, end.y + R * (0.08 + i * 0.23), R * 2, Math.max(1, R * (0.035 + i * 0.022)));

  // the lines: collected here, drawn in one go by the graphics chip (js/neonlines.js)
  let n = 0;
  const data = st.data;
  const line = (x0, y0, x1, y1, width, glow, strength, rgb, alpha) => {
    data.set([x0, y0, x1, y1, width / 2, glow, clamp(strength), rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, clamp(alpha)], n * FLOATS); n++;
  };
  const fade = (ring) => clamp((1 - ring.far) * 1.25) * clamp((ring.depth - NEAR) / 0.25 + 0.35);
  // the lines along the tunnel
  for (let k = 0; k < list.length - 1; k++) {
    const rgb = colourOf(list[k + 1].n), a = 0.45 * fade(list[k + 1]) + 0.05, width = Math.max(1, dpr * (0.7 + 0.9 * (k / RINGS)));
    for (let i = 0; i < SIDES; i++) line(points[k][i * 2], points[k][i * 2 + 1], points[k + 1][i * 2], points[k + 1][i * 2 + 1], width, 0, 0, rgb, a);
  }
  // the rings, the nearer the brighter and thicker, each with its neon glow (stronger on the first of a bar)
  for (let k = 0; k < list.length; k++) {
    const ring = list[k], p = points[k], bar = ring.n % (PER_BEAT * 4) === 0, a = fade(ring), wide = Math.max(1.2, Math.min(3.6, 1.1 / ring.depth)) * dpr * (bar ? 1.5 : 1) * (1 + 0.5 * ks);
    const rgb = colourOf(ring.n), strength = (bar ? 0.7 : 0.42) * (1 + 0.6 * drop) * a * (1 + ks), alpha = a * (0.7 + 0.3 * ks + (bar ? 0.2 : 0));
    for (let i = 0; i < SIDES; i++) { const j = (i + 1) % SIDES; line(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1], wide, wide * 3, strength, rgb, alpha); }
  }
  // the lane dashes down the middle of the floor (corner 0), every other stretch, running at you
  for (let k = 0; k < list.length - 1; k++) {
    if (list[k].n % 2) continue;
    line(points[k][0], points[k][1], points[k + 1][0], points[k + 1][1], Math.max(1, Math.min(5, 1.4 / list[k + 1].depth) * dpr), 0, 0, DASH, 0.5 * fade(list[k + 1]));
  }
  // a drop: streaks fly past
  if (drop > 0.02) {
    const reach = Math.hypot(w, h) * 0.6;
    for (let i = 0; i < STREAKS; i++) {
      const a = hash(i) * Math.PI * 2, u = (hash(i + 71) + pos * (0.22 + 0.2 * hash(i + 33))) % 1, from = u * u * reach, to = from * 1.18 + 6 * dpr;
      line(end.x + Math.cos(a) * from, end.y + Math.sin(a) * from, end.x + Math.cos(a) * to, end.y + Math.sin(a) * to, dpr * 1.4, dpr * 4, 0.25 * drop, tint[2], 0.6 * drop);
    }
  }
  g.globalCompositeOperation = 'lighter';
  if (st.gl && st.gl.gl.isContextLost()) st.gl = null;
  if (st.gl === null) st.gl = typeof document === 'undefined' ? undefined : makeNeon() || undefined;
  if (st.gl) { st.gl.draw(w, h, data, n); g.drawImage(st.gl.canvas, 0, 0); }
  else strokeNeon(g, data, n);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  shadeControls(g, w, h, shade);
}
