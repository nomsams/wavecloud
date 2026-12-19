// Beat layers: things that come in over the backdrop and bounce with the music, like the dancer does when she covers the back with her own
// stuff: hearts that rise and pop on every beat, neon rings that spread out from the middle, a grid floor that runs towards you and
// flashes on the beat, twinkling stars, and bars that jump. Neon pink / violet / cyan, sensual and not loud. Where each thing is, at a given
// beat of the song, is a plain function of the beat (nothing is kept between frames), so it is the same when you seek and is tested in
// tools/test-clipbeat.mjs; only the drawing needs a canvas.

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const frac = (x) => x - Math.floor(x);
const rnd = (seed) => frac(Math.sin(seed * 127.1 + 311.7) * 43758.5453);
const PINK = [255, 45, 149], VIOLET = [150, 80, 255], CYAN = [0, 229, 255], WARM = [255, 120, 160];
const COLOURS = [PINK, VIOLET, CYAN, WARM];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a).toFixed(3)})`;

/** the layers of each mode */
export const MODES = { off: [], rise: ['hearts'], soft: ['hearts', 'rings', 'stars'], full: ['hearts', 'rings', 'grid', 'stars', 'bars'] };

/** a push on the beat that dies away: 1 on the beat, about 0.1 at three quarters of a beat after it */
export const kick = (b) => Math.exp(-5 * frac(b));
/** a bounce: up on the beat, then back down, with a little overshoot (a spring) */
export const bounce = (b) => { const f = frac(b); return Math.exp(-6 * f) * Math.cos(11 * f); };

/** a heart: where it is (0..1 of the width and height of the picture), how big (as a share of the width), its colour, and how it pops with the beat */
export function heartAt(i, b, speed = 0.05) {
  const s = i * 17.31, rise = frac(rnd(s + 1) + b * speed * (0.6 + 0.8 * rnd(s + 2)));
  return {
    x: 0.06 + 0.88 * rnd(s + 3) + 0.03 * Math.sin(b * 0.9 + rnd(s + 4) * 6.28),
    y: 1.08 - 1.2 * rise,                                                        // from below the picture to above it
    size: 0.025 + 0.05 * rnd(s + 5),
    colour: COLOURS[Math.floor(rnd(s + 6) * COLOURS.length) % COLOURS.length],
    pop: 1 + 0.45 * kick(b + rnd(s + 7)) + 0.12 * bounce(b),                    // each one pops on its own beat offset
    alpha: 0.9 * Math.min(1, rise * 6, (1 - rise) * 3),
    tilt: (rnd(s + 8) - 0.5) * 0.7,
  };
}
/** a star: where, how big, how bright it is (twinkling on the beat, it only shows part of the time) */
export function starAt(i, b) {
  const s = i * 29.7, on = frac(b * 0.25 + rnd(s + 1)), shown = on < 0.5;
  return { x: rnd(s + 2), y: rnd(s + 3) * 0.85, size: 0.01 + 0.02 * rnd(s + 4), alpha: shown ? Math.sin(on * 2 * Math.PI) * (0.5 + 0.5 * kick(b + rnd(s + 5))) : 0 };
}
/** a ring: how far out it has gone (0..1 of the biggest) and how bright, three rings, each a third of a beat after the one before */
export function ringAt(i, b) {
  const f = frac(b * 0.5 - i / 3);                                               // one every second beat
  return { r: f, alpha: (1 - f) * (1 - f) * 0.7 };
}
/** how high a bar is (0..1): the loudness of its band if there is one, else the beat */
export function barAt(i, n, b, bands = null) {
  const v = bands?.length ? bands[Math.min(bands.length - 1, Math.floor((i / n) * bands.length))] : null;
  const base = v != null ? clamp(v) : 0.25 + 0.35 * rnd(i * 7.7);
  return clamp(base * (0.55 + 0.7 * kick(b + (i % 4) * 0.125)));
}

function heartPath(g, x, y, s, tilt) {
  g.save(); g.translate(x, y); g.rotate(tilt); g.scale(s, s);
  g.beginPath(); g.moveTo(0, 0.35);
  g.bezierCurveTo(-1.05, -0.35, -0.55, -1.1, 0, -0.5);
  g.bezierCurveTo(0.55, -1.1, 1.05, -0.35, 0, 0.35);
  g.closePath(); g.restore();
}
/** the shape that rises instead of a heart: a heart, a diamond, a note, a glow dot */
export const SHAPES = ['heart', 'diamond', 'note', 'dot', 'symbols', 'none'];
/** the mix of fun symbols that 'symbols' picks from, one for each rising thing */
export const SYMBOLS = ['heart', 'star', 'spade', 'club', 'diamond', 'sparkle', 'note', 'bolt', 'flower', 'dot'];
function shapePath(g, shape, x, y, s, tilt) {
  if (shape === 'heart') return heartPath(g, x, y, s, tilt);
  g.save(); g.translate(x, y); g.rotate(tilt); g.scale(s, s); g.beginPath();
  if (shape === 'star') { for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.4 : 0.95, a = -Math.PI / 2 + i * Math.PI / 5; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }
  else if (shape === 'spade') { g.moveTo(0, -0.95); g.bezierCurveTo(-1.1, -0.1, -0.7, 0.75, 0, 0.35); g.bezierCurveTo(0.7, 0.75, 1.1, -0.1, 0, -0.95); g.moveTo(0, 0.2); g.lineTo(-0.3, 1); g.lineTo(0.3, 1); g.closePath(); }
  else if (shape === 'club') { for (const [cx, cy] of [[0, -0.5], [-0.46, 0.15], [0.46, 0.15]]) { g.moveTo(cx + 0.4, cy); g.arc(cx, cy, 0.4, 0, Math.PI * 2); } g.moveTo(0, 0); g.lineTo(-0.3, 1); g.lineTo(0.3, 1); g.closePath(); }
  else if (shape === 'sparkle') { g.moveTo(0, -1); g.quadraticCurveTo(0, 0, 0.35, 0); g.quadraticCurveTo(0, 0, 0, 1); g.quadraticCurveTo(0, 0, -0.35, 0); g.quadraticCurveTo(0, 0, 0, -1); g.moveTo(-0.8, 0); g.quadraticCurveTo(0, 0, 0.8, 0); g.closePath(); }
  else if (shape === 'bolt') { g.moveTo(0.25, -1); g.lineTo(-0.55, 0.15); g.lineTo(-0.05, 0.15); g.lineTo(-0.25, 1); g.lineTo(0.6, -0.2); g.lineTo(0.08, -0.2); g.closePath(); }
  else if (shape === 'flower') { for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 - Math.PI / 2, cx = Math.cos(a) * 0.45, cy = Math.sin(a) * 0.45; g.moveTo(cx + 0.33, cy); g.arc(cx, cy, 0.33, 0, Math.PI * 2); } g.moveTo(0.18, 0); g.arc(0, 0, 0.18, 0, Math.PI * 2); }
  else if (shape === 'diamond') { g.moveTo(0, -0.8); g.lineTo(0.55, 0); g.lineTo(0, 0.8); g.lineTo(-0.55, 0); g.closePath(); }
  else if (shape === 'note') { g.ellipse(0, 0.55, 0.45, 0.32, -0.4, 0, Math.PI * 2); g.moveTo(0.4, 0.5); g.lineTo(0.4, -0.9); g.lineTo(0.95, -0.5); }
  else g.arc(0, 0, 0.5, 0, Math.PI * 2);
  g.restore();
}
function star(g, x, y, r) {
  g.beginPath(); g.moveTo(x, y - r); g.quadraticCurveTo(x, y, x + r * 0.35, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r * 0.35, y); g.quadraticCurveTo(x, y, x, y - r);
  g.moveTo(x - r * 0.8, y); g.quadraticCurveTo(x, y, x + r * 0.8, y); g.closePath();
}

/** Draws the layers of a mode over the picture of `g`.
 *  @param b  the beat of the song (anything that grows by 1 per beat)  @param level 0..1 how strong  @param bands  loudness of the frequency bands, 0..1, if known */
export function drawBeat(g, mode, b, { level = 1, bands = null, shape = 'heart', bars = true, light = false } = {}) {
  const layers = (MODES[mode] || []).filter((l) => (l !== 'hearts' || shape !== 'none') && (l !== 'bars' || bars));      // light: no soft glows, fewer of everything
  if (!layers.length || !Number.isFinite(b)) return;
  const W = g.canvas.width, H = g.canvas.height, m = Math.min(W, H), lv = clamp(level), k = kick(b);
  g.save();
  g.globalCompositeOperation = 'lighter';
  if (layers.includes('grid')) {
    const hz = H * 0.62, rows = 9, scroll = frac(b * 0.5);
    g.lineWidth = Math.max(1, m / 500); g.strokeStyle = rgba(VIOLET, (0.22 + 0.4 * k) * lv);
    for (let i = -10; i <= 10; i++) { g.beginPath(); g.moveTo(W / 2 + i * W * 0.012, hz); g.lineTo(W / 2 + i * W * 0.22, H); g.stroke(); }
    for (let r = 0; r < rows; r++) { const t = (r + scroll) / rows, y = hz + (H - hz) * t * t; g.strokeStyle = rgba(r % 2 ? CYAN : PINK, (0.15 + 0.5 * k) * t * lv); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  }
  if (layers.includes('rings')) {
    const R = Math.hypot(W, H) * 0.42; g.lineWidth = Math.max(1.5, m / 220);
    for (let i = 0; i < 3; i++) { const r = ringAt(i, b); g.strokeStyle = rgba(i % 2 ? VIOLET : PINK, r.alpha * 0.8 * lv); g.shadowColor = rgba(PINK, r.alpha * lv); g.shadowBlur = light ? 0 : m / 40; g.beginPath(); g.arc(W / 2, H * 0.42, R * (0.08 + 0.92 * r.r), 0, Math.PI * 2); g.stroke(); }
    g.shadowBlur = 0;
  }
  if (layers.includes('bars')) {
    const n = light ? 16 : 28, bw = W / n, floor = H;
    for (let i = 0; i < n; i++) { const h = barAt(i, n, b, bands) * H * 0.2; g.fillStyle = rgba(i % 3 ? PINK : CYAN, 0.28 * lv); g.fillRect(i * bw + bw * 0.18, floor - h, bw * 0.64, h); g.fillStyle = rgba([255, 220, 240], 0.5 * lv); g.fillRect(i * bw + bw * 0.18, floor - h, bw * 0.64, Math.max(1, m / 400)); }
  }
  if (layers.includes('stars')) {
    for (let i = 0; i < (light ? 8 : 16); i++) { const s = starAt(i, b); if (s.alpha <= 0.02) continue; g.fillStyle = rgba([255, 230, 245], s.alpha * 0.9 * lv); star(g, s.x * W, s.y * H, s.size * W * (0.7 + 0.5 * k)); g.fill(); }
  }
  if (layers.includes('hearts')) {
    g.shadowBlur = light ? 0 : m / 45;
    for (let i = 0; i < (light ? 6 : 12); i++) {
      const h = heartAt(i, b); if (h.alpha <= 0.02) continue;
      g.shadowColor = rgba(h.colour, h.alpha * lv); g.fillStyle = rgba(h.colour, h.alpha * 0.45 * lv); g.strokeStyle = rgba(h.colour, h.alpha * 0.9 * lv); g.lineWidth = Math.max(1.2, m / 350);
      const sh = shape === 'symbols' ? (SYMBOLS[Math.floor(rnd(i * 5.3 + 1.1) * SYMBOLS.length)]) : shape;
      if (sh === 'heart') heartPath(g, h.x * W, h.y * H, h.size * W * h.pop, h.tilt); else shapePath(g, sh, h.x * W, h.y * H, h.size * W * h.pop, h.tilt);
      g.fill(); g.stroke();
    }
    g.shadowBlur = 0;
  }
  g.restore();
}
