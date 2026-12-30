// The frequency bars of Disco mode. How they look, where they stand and their colours are chosen apart, in any combination:
// a place lays out "runs" of bars (each with a foot, a way it grows and a longest length), a style draws along them.

export const BAR_STYLES = [['off', 'Hidden'], ['led', 'LED'], ['tubes', 'Neon tubes'], ['ribbon', 'Neon wave'], ['liquid', 'Liquid blob'], ['laser', 'Lasers'], ['fall', 'Light fall'], ['tunnel', 'Night tunnel'], ['zoom', 'Fractal zoom']];      // the last three are no bars but a picture over the whole screen (js/lightfall.js, js/nighttunnel.js, js/fractal.js)
export const SCREENS = ['fall', 'tunnel', 'zoom'], OPAQUE = ['tunnel', 'zoom'];                  // those, and which of them hide the artwork behind them altogether
export const BAR_PLACES = [['mirror', 'Mirror (from the middle)'], ['middle', 'Middle'], ['bottom', 'Bottom'], ['sides', 'Sides'], ['frame', 'Top + bottom'], ['ring', 'Ring']];
export const BAR_COLOURS = [['mixed', 'Mixed'], ['theme', 'Theme'], ['synth', 'Synthwave']];

const TAU = Math.PI * 2;
const mixRGB = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const white = (c, u) => mixRGB(c, [255, 255, 255], u);

function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}

const SYNTH = [[0, 229, 255], [128, 96, 255], [255, 45, 170]];
/** the colour of the bar at `u` (0 lowest, 1 highest frequency) */
function colourAt(scheme, u, accent, bass, t) {
  if (scheme === 'theme') return white(accent, 0.45 * u);
  if (scheme === 'synth') return u < 0.5 ? mixRGB(SYNTH[0], SYNTH[1], u * 2) : mixRGB(SYNTH[1], SYNTH[2], u * 2 - 1);
  return u < bass ? accent : hsl((((20 + ((u - bass) / (1 - bass)) * 300 + t * 18) % 360) + 360) % 360, 0.95, 0.58);
}

/**
 * The runs of bars for a place. `top` and `bottom` bound the part of the screen that is free (everything, in full screen).
 * @returns {{runs: {bars: {u, x, y, dx, dy, len, wide}[], closed?: boolean}[], floor: number|null}} `u`: 0 lowest to 1 highest frequency
 */
export function layout(place, N, { w, h, top, bottom, full, dpr }) {
  const run = (n, at) => ({ bars: Array.from({ length: n }, (_, k) => at(k, (k + 0.5) / n)) });
  if (place === 'mirror') {                    // the bass in the middle of the screen, the highs towards both edges, and up and down from the middle line: a spectrogram that starts at the middle
    const cy = full ? h * 0.5 : (top + bottom) / 2, len = (full ? h * 0.38 : (bottom - top) * 0.47), p = w / N;
    const side = (dy) => run(N, (k, v) => ({ u: Math.min(0.999, Math.abs(v - 0.5) * 2), x: (k + 0.5) * p, y: cy, dx: 0, dy, len, wide: p * 0.74 }));
    return { runs: [side(-1), side(1)], floor: null, spine: cy };
  }
  if (place === 'bottom') {
    const y = full ? h - 4 * dpr : bottom - 6 * dpr, len = full ? h * 0.34 : (bottom - top) * 0.55, p = w / N;
    return { runs: [run(N, (k, u) => ({ u, x: (k + 0.5) * p, y, dx: 0, dy: -1, len, wide: p * 0.74 }))], floor: full ? null : y };
  }
  if (place === 'sides') {
    const y0 = full ? h * 0.05 : top, y1 = full ? h * 0.95 : bottom, n = Math.min(36, N), p = (y1 - y0) / n, len = w * (full ? 0.3 : 0.27);
    return { runs: [-1, 1].map((side) => run(n, (k, u) => ({ u, x: side < 0 ? 0 : w, y: y1 - (k + 0.5) * p, dx: -side, dy: 0, len, wide: p * 0.68 }))), floor: null };
  }
  if (place === 'frame') {
    const p = w / N, len = h * (full ? 0.2 : 0.14);
    return {
      runs: [run(N, (k, u) => ({ u, x: (k + 0.5) * p, y: full ? h : bottom, dx: 0, dy: -1, len, wide: p * 0.74 })),
        run(N, (k, u) => ({ u: 1 - u, x: (k + 0.5) * p, y: full ? 0 : top + 4 * dpr, dx: 0, dy: 1, len: len * 0.75, wide: p * 0.74 }))],
      floor: null,
    };
  }
  if (place === 'ring') {
    const cy = full ? h * 0.48 : (top + bottom) / 2, r = full ? Math.min(w * 0.37, h * 0.28) : Math.min(w * 0.32, (bottom - top) * 0.39);
    const len = Math.min(r * 0.75, w / 2 - r + 6 * dpr), n = Math.min(72, N);
    // bass at the bottom, climbing both sides to the highs at the top
    const ring = run(n, (k, v) => { const a = v * TAU, dx = Math.sin(a), dy = Math.cos(a); return { u: v < 0.5 ? v * 2 : 2 - v * 2, x: w / 2 + dx * r, y: cy + dy * r, dx, dy, len, wide: (TAU * r * 0.62) / n }; });
    ring.closed = true;
    return { runs: [ring], floor: null };
  }
  const y = h * 0.5, p = w / N;
  return { runs: [run(N, (k, u) => ({ u, x: (k + 0.5) * p, y, dx: 0, dy: -1, len: h * 0.35, wide: p * 0.74 }))], floor: y };
}

const line = (g, x0, y0, x1, y1, width, style) => { g.lineWidth = width; g.strokeStyle = style; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
const along = (b, d) => [b.x + b.dx * d, b.y + b.dy * d];

/** segmented bars with ghost segments and floating peak caps; on a floor they are reflected in it */
function led(g, bars, { level, cap, colour, dpr, floor }) {
  g.lineCap = 'butt';
  for (const back of floor == null ? [false] : [false, true]) {
    const alpha = back ? 0.22 : 1, scale = back ? -0.34 : 1;
    for (const b of bars) {
      const lvl = level(b), c = colour(b), len = b.len * scale, rows = Math.max(6, Math.min(20, Math.floor(b.len / (4 * dpr))));
      const seg = len / rows, gap = Math.max(1.5, Math.abs(seg) * 0.16) * Math.sign(seg), lit = lvl * rows, full = Math.floor(lit), part = lit - full;
      const peak = Math.min(rows - 1, Math.floor(cap(b) * rows));
      if (lvl > 0.05) line(g, ...along(b, 0), ...along(b, lvl * len), b.wide * 1.9, rgba(c, 0.1 * alpha));      // soft glow behind
      for (let row = 0; row < rows; row++) {
        let a, hot = false;
        if (row < full) { a = 0.55 + 0.4 * (row / rows); hot = row === full - 1 && lvl > 0.1; }
        else if (row === full && part > 0.15) a = 0.55 * part + 0.1;
        else if (row === peak && cap(b) > lvl + 0.04) { a = 0.95; hot = true; }
        else if (back) continue; else a = 0.028;
        line(g, ...along(b, row * seg + gap / 2), ...along(b, (row + 1) * seg - gap / 2), b.wide, rgba(hot ? white(c, 0.47) : c, a * alpha));
      }
    }
  }
}

/** glowing tubes: a wide halo, the coloured glass and a white-hot core; fewer and fatter than the LEDs */
function tubes(g, bars, { level, cap, colour }) {
  const step = bars.length > 40 ? 2 : 1;
  g.lineCap = 'round';
  for (let k = 0; k < bars.length; k += step) {
    const b = bars[k], c = colour(b), width = b.wide * step * 0.6, len = Math.max(width * 0.2, level(b) * b.len);
    const from = along(b, width * 0.5), to = along(b, width * 0.5 + len);
    line(g, ...from, ...to, width * 3.4, rgba(c, 0.14));
    line(g, ...from, ...to, width * 1.9, rgba(c, 0.34));
    line(g, ...from, ...to, width, rgba(c, 0.95));
    line(g, ...from, ...to, width * 0.3, rgba(white(c, 0.85), 0.9));
    const peak = cap(b) * b.len;
    if (peak > len + width * 2) { const at = along(b, peak + width); line(g, ...at, ...at, width * 0.8, rgba(white(c, 0.5), 0.85)); }
  }
}

/** one neon line through the tops, with light under it and a fainter echo inside */
function ribbon(g, bars, { level, colour, dpr, closed }) {
  const n = bars.length, raw = bars.map(level);
  const soft = raw.map((v, i) => { const a = raw[closed ? (i + n - 1) % n : Math.max(0, i - 1)], z = raw[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]; return (a + 2 * v + z) / 4; });
  const first = bars[0], last = bars[n - 1];
  let paint = (a, light = 0) => rgba(white(colour(bars[n >> 2]), light), a);
  const stops = (make) => { for (let i = 0; i <= 6; i++) { const b = bars[Math.min(n - 1, Math.round((i / 6) * (n - 1)))]; make(i / 6, b); } };
  if (closed && g.createConicGradient) {
    const cx = bars.reduce((s, b) => s + b.x, 0) / n, cy = bars.reduce((s, b) => s + b.y, 0) / n;
    paint = (a, light = 0) => { const p = g.createConicGradient(Math.PI / 2, cx, cy); stops((at, b) => p.addColorStop(at, rgba(white(colour(b), light), a))); return p; };
  } else if (!closed) {
    paint = (a, light = 0) => { const p = g.createLinearGradient(first.x, first.y, last.x, last.y); stops((at, b) => p.addColorStop(at, rgba(white(colour(b), light), a))); return p; };
  }
  const path = (scale, back) => {
    const pts = bars.map((b, i) => along(b, 2 * dpr + soft[i] * b.len * scale)), mid = (a, z) => [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2];
    g.beginPath();
    if (closed) {
      g.moveTo(...mid(pts[n - 1], pts[0]));
      for (let i = 0; i < n; i++) g.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n]));
      g.closePath();
      if (back) { g.moveTo(bars[0].x, bars[0].y); for (let i = n - 1; i >= 0; i--) g.lineTo(bars[i].x, bars[i].y); g.closePath(); }
    } else {
      g.moveTo(...pts[0]);
      for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[i + 1]));
      g.lineTo(...pts[n - 1]);
      if (back) { g.lineTo(last.x, last.y); g.lineTo(first.x, first.y); g.closePath(); }
    }
  };
  g.lineCap = 'round'; g.lineJoin = 'round';
  path(1, true); g.fillStyle = paint(0.2); g.fill('evenodd');
  path(0.55, false); g.lineWidth = 2 * dpr; g.strokeStyle = paint(0.5); g.stroke();
  path(1, false);
  for (const [width, a, light] of [[13, 0.12, 0], [6, 0.4, 0], [2.4, 1, 0.45]]) { g.lineWidth = width * dpr; g.strokeStyle = paint(a, light); g.stroke(); }
}

/** thin beams that brighten towards a spark at their end */
function laser(g, bars, { level, colour, dpr }) {
  g.lineCap = 'round';
  for (const b of bars) {
    const lvl = level(b);
    if (lvl < 0.03) continue;
    const c = colour(b), len = lvl * b.len * 1.2, width = Math.max(2 * dpr, b.wide * 0.3);
    line(g, ...along(b, 0), ...along(b, len), width * 3, rgba(c, 0.1));
    for (const [from, a] of [[0, 0.3], [0.4, 0.5], [0.72, 0.85]]) line(g, ...along(b, from * len), ...along(b, len), width, rgba(c, a));
    line(g, ...along(b, 0.7 * len), ...along(b, len), width * 0.4, rgba(white(c, 0.8), 0.9));
    const tip = along(b, len), r = width * (1 + lvl);
    line(g, ...tip, ...tip, r * 3.4, rgba(c, 0.3 * lvl));
    line(g, ...tip, ...tip, r * 1.3, rgba(white(c, 0.6), 0.5 + 0.5 * lvl));
  }
}

/** three skins of coloured jelly that slosh past each other (lows, mids, highs lead one each), with drops thrown off the peaks */
function liquid(g, bars, { level, cap, colour, dpr, closed, t, kick }) {
  const n = bars.length, wrap = (i) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  let soft = bars.map(level);
  for (let pass = 0; pass < 2; pass++) soft = soft.map((v, i) => (soft[wrap(i - 1)] + 2 * v + soft[wrap(i + 1)]) / 4);
  const sample = (x) => { const i = Math.floor(x), u = x - i; return soft[wrap(i)] * (1 - u) + soft[wrap(i + 1)] * u; };
  const mid = (a, z) => [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2];
  g.lineCap = 'round'; g.lineJoin = 'round';
  const part = (from, to) => { let s = 0; for (let i = Math.floor(from * n); i < to * n; i++) s += soft[i]; return s / Math.max(1, Math.ceil((to - from) * n)); };
  const heard = closed ? [part(0, 0.17), part(0.17, 0.33), part(0.33, 0.5)] : [part(0, 0.33), part(0.33, 0.66), part(0.66, 1)];
  for (const [layer, u, reach, lobes, spin] of [[0, 0.04, 1.25, 3, 1.7], [1, 0.52, 1, 5, -2.3], [2, 0.96, 0.75, 4, 3.1]]) {
    const slide = Math.sin(t * (0.9 + 0.35 * layer) + layer * 2.1) * n * 0.07, swell = 0.12 + 0.55 * heard[layer];       // how hard this skin sloshes
    const pts = bars.map((b, i) => {
      const a = (i / n) * TAU, wave = Math.sin(a * lobes + t * spin) * 0.65 + Math.sin(a * (lobes + 2) - t * spin * 1.4) * 0.35;
      return along(b, Math.max(0.03, 0.2 + wave * swell + (sample(i + slide) - 0.25) * reach + 0.22 * kick) * b.len);
    });
    const skin = () => {
      if (closed) { g.moveTo(...mid(pts[n - 1], pts[0])); for (let i = 0; i < n; i++) g.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n])); g.closePath(); }
      else { g.moveTo(...pts[0]); for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[i + 1])); g.lineTo(...pts[n - 1]); }
    };
    const c = colour({ u });
    g.beginPath(); skin();
    if (closed) { g.moveTo(bars[0].x, bars[0].y); for (let i = n - 1; i >= 0; i--) g.lineTo(bars[i].x, bars[i].y); g.closePath(); }
    else { g.lineTo(bars[n - 1].x, bars[n - 1].y); g.lineTo(bars[0].x, bars[0].y); g.closePath(); }
    g.fillStyle = rgba(c, 0.27); g.fill('evenodd');
    g.beginPath(); skin();
    for (const [width, a, light] of [[11, 0.14, 0], [2.6, 0.95, 0.35]]) { g.lineWidth = width * dpr; g.strokeStyle = rgba(white(c, light), a); g.stroke(); }
  }
  for (let i = 1; i < n; i += 4) {                                    // drops: where a peak is still in the air
    const b = bars[i], gap = cap(b) - level(b);
    if (gap < 0.07) continue;
    const at = along(b, (cap(b) * 1.25 + 0.2) * b.len), c = colour(b), r = (2.5 + 9 * Math.min(0.4, gap)) * dpr;
    line(g, ...at, ...at, r * 2.4, rgba(c, 0.25));
    line(g, ...at, ...at, r, rgba(white(c, 0.45), 0.9));
  }
}

const DRAW = { led, tubes, ribbon, liquid, laser };

/** What is added to the bars, whatever their look (switched off with Extras): a bright bead on top of every bar, a ghost of where the bars were a moment ago, sparks
 *  thrown off the tops on every kick, and light that runs out from the middle along the line the bars stand on. The state lives on the engine (eng.fx). */
export function drawExtras(g, eng, plan, { colours, accent, t, w, h, dpr }) {
  const N = eng.N, fx = (eng.fx ||= { last: -1e9, lt: t, pulses: [], sparks: [], trail: new Float32Array(N) });
  if (fx.trail.length !== N) fx.trail = new Float32Array(N);
  const dt = Math.min(0.05, Math.max(0, t - fx.lt)); fx.lt = t;
  const bass = eng.bassBands / N, at = (b) => Math.min(N - 1, Math.floor(b.u * N)), bounce = 1 + 0.1 * eng.kickSharp;
  const level = (b) => Math.min(1, eng.bands[at(b)] * bounce), colour = (b) => colourAt(colours, b.u, accent, bass, t);
  const bars = plan.runs.flatMap((r) => r.bars), spine = plan.spine ?? plan.floor, grav = plan.spine != null || plan.floor != null;
  for (let i = 0; i < N; i++) fx.trail[i] = Math.max(Math.min(1, eng.bands[i] * bounce), fx.trail[i] - 0.5 * dt);
  // a kick: sparks off the loudest bars, and a pulse along the line
  if (eng.ringAt !== fx.last) {
    fx.last = eng.ringAt;
    if (t - eng.ringAt < 0.2) {
      if (spine != null) fx.pulses.push({ t });
      const loud = bars.filter((b) => level(b) > 0.3);
      for (let i = 0; i < Math.min(14, loud.length); i++) {
        const b = loud[Math.floor(Math.random() * loud.length)], at0 = along(b, level(b) * b.len), v = (60 + Math.random() * 160) * dpr, side = (Math.random() - 0.5) * 120 * dpr;
        fx.sparks.push({ x: at0[0], y: at0[1], vx: b.dx * v + (b.dy ? side : 0), vy: b.dy * v + (b.dx ? side : 0), t, life: 0.55 + Math.random() * 0.6, c: colour(b), r: (1.2 + Math.random() * 2.2) * dpr });
      }
      if (fx.sparks.length > 160) fx.sparks.splice(0, fx.sparks.length - 160);
    }
  }
  g.lineCap = 'round';
  // the ghost of the bars a moment ago
  for (const b of bars) {
    const tr = fx.trail[at(b)], lv = level(b);
    if (tr > lv + 0.04) { const p0 = along(b, tr * b.len); line(g, p0[0] - b.wide * 0.4 * Math.abs(b.dy), p0[1] - b.wide * 0.4 * Math.abs(b.dx), p0[0] + b.wide * 0.4 * Math.abs(b.dy), p0[1] + b.wide * 0.4 * Math.abs(b.dx), Math.max(1.5 * dpr, b.wide * 0.18), rgba(colour(b), 0.35)); }
  }
  // a bead on the top of every bar
  for (const b of bars) {
    const lv = level(b); if (lv < 0.06) continue;
    const p0 = along(b, lv * b.len + 2 * dpr), c = colour(b);
    line(g, ...p0, ...p0, Math.max(3 * dpr, b.wide * 0.55), rgba(c, 0.28 * Math.min(1, lv * 1.6)));
    line(g, ...p0, ...p0, Math.max(1.6 * dpr, b.wide * 0.22), rgba(white(c, 0.7), 0.9));
  }
  // light that runs out of the middle along the line
  if (spine != null) {
    const cx = w / 2;
    for (const p of fx.pulses) {
      const a = (t - p.t) / 0.95; if (a >= 1) continue;
      const off = (1 - Math.pow(1 - a, 2)) * w * 0.52, fade = (1 - a) * 0.85;
      for (const s of [-1, 1]) {
        const x = cx + s * off, grad = g.createLinearGradient(x - s * w * 0.16, 0, x, 0);
        grad.addColorStop(0, rgba(accent, 0)); grad.addColorStop(1, rgba(white(accent, 0.6), fade));
        g.strokeStyle = grad; g.lineWidth = (3 + 5 * (1 - a)) * dpr; g.beginPath(); g.moveTo(x - s * w * 0.16, spine); g.lineTo(x, spine); g.stroke();
      }
    }
    fx.pulses = fx.pulses.filter((p) => t - p.t < 0.95);
  }
  // the sparks
  for (const s of fx.sparks) {
    const a = (t - s.t) / s.life; if (a >= 1) continue;
    s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 1 - 1.4 * dt; s.vy = s.vy * (1 - 1.4 * dt) + (grav ? 220 * dpr * dt : 0);
    line(g, s.x, s.y, s.x, s.y, s.r * 3.2, rgba(s.c, 0.22 * (1 - a)));
    line(g, s.x, s.y, s.x, s.y, s.r, rgba(white(s.c, 0.6), 0.95 * (1 - a)));
  }
  fx.sparks = fx.sparks.filter((s) => t - s.t < s.life);
}

/** draws the bars of `eng` and returns the layout (the sparkles are placed with it) */
export function drawBars(g, eng, { style, place, colours, accent, t, w, h, top, bottom, full, dpr }) {
  const N = eng.N, plan = layout(place, N, { w, h, top, bottom, full, dpr }), bounce = 1 + 0.1 * eng.kickSharp;
  if (style === 'off') return plan;                                                      // hidden: the layout is still there for whatever hangs on it
  const bass = eng.bassBands / N, at = (b) => Math.min(N - 1, Math.floor(b.u * N));
  const level = (b) => Math.min(1, eng.bands[at(b)] * bounce), cap = (b) => eng.cap[at(b)], colour = (b) => colourAt(colours, b.u, accent, bass, t);
  for (const run of plan.runs) (DRAW[style] || led)(g, run.bars, { level, cap, colour, dpr, floor: plan.floor, closed: run.closed, t, kick: eng.kickSharp });
  return plan;
}
