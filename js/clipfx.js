// Transition effects for the visual DJ: what happens for a moment after a cut (the change of a clip, the join of two parts of a clip), in
// a neon / cyberpunk look with a sensual tone: a scan line that draws the picture in from black, a glitch with a
// red / cyan split, a heartbeat that zooms in with a red vignette, a flash of pink, pixels that sharpen, a worn video tape. They are drawn over
// the finished picture of the backdrop canvas (no filters of the canvas, which Safari does not have: only drawing, compositing and copies).
// The choice of effect and the timing are plain functions (tools/test-clipfx.mjs); the drawing needs a canvas.

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const rnd = (seed) => { const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export const PINK = [255, 45, 149], VIOLET = [124, 58, 237], CYAN = [0, 229, 255], RED = [255, 23, 68];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;

/** all the effects, with how much each suits a calm (slow, languid) or a hard (fast, busy) clip */
export const EFFECTS = {
  scan: { calm: 3, hard: 1 },          // a line of light draws the picture in from black
  pulse: { calm: 3, hard: 1 },         // a heartbeat: a push in with a red vignette
  flash: { calm: 1, hard: 2 },         // a flash of pink
  split: { calm: 1, hard: 2 },         // red and cyan pull apart and come together
  glitch: { calm: 0.3, hard: 3 },      // slices of the picture slip sideways
  mosaic: { calm: 0.3, hard: 1.5 },    // the picture sharpens out of big pixels
  vhs: { calm: 0.5, hard: 2 },         // tracking lines and noise of a worn tape
};

/** how long an effect lasts in beats of the song: about 3/4 of a beat, but 220 to 520 ms */
export const fxBeats = (P) => Math.min(520, Math.max(220, 0.75 * P * 1000)) / (P * 1000);

/** where in the effect we are (0 to 1) `since` beats after a cut, or null when it is over (or there was none) */
export function fxProgress(since, P) {
  if (since == null || !(since >= 0)) return null;
  const fb = fxBeats(P);
  return since < fb ? since / fb : null;
}

/** the effect for a cut: the same cut always gets the same one; calm clips and calm parts of a song get the slow, soft ones, hard ones the busy ones.
 *  @param seed  any number that is the same for the same cut  @param hard 0..1 how hard the clip and the song are */
export function pickFx(seed, hard, avoid = null) {
  const h = clamp(hard), names = Object.keys(EFFECTS), w = names.map((n) => (n === avoid ? 0 : EFFECTS[n].calm * (1 - h) + EFFECTS[n].hard * h));
  const total = w.reduce((a, b) => a + b, 0);
  let x = rnd(seed) * total;
  for (let i = 0; i < names.length; i++) { x -= w[i]; if (x < 0) return names[i]; }
  return names[0];
}

// ---------- drawing (needs a canvas)
const scr = [];
function scratch(n, w, h) {
  const c = (scr[n] ||= document.createElement('canvas'));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}
const copyOf = (g, n) => { const c = scratch(n, g.canvas.width, g.canvas.height); c.getContext('2d').clearRect(0, 0, c.width, c.height); c.getContext('2d').drawImage(g.canvas, 0, 0); return c; };

function vignette(g, W, H, colour, a) {
  const r = Math.hypot(W, H) / 2, gr = g.createRadialGradient(W / 2, H / 2, r * 0.35, W / 2, H / 2, r);
  gr.addColorStop(0, rgba(colour, 0)); gr.addColorStop(1, rgba(colour, a));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}

/** red and cyan copies of the picture slid apart (the two are added: where they overlap the picture is whole again) */
function chroma(g, W, H, d) {
  if (d < 0.5) return;
  const src = copyOf(g, 0), r = scratch(1, W, H), c = scratch(2, W, H), rg = r.getContext('2d'), cg = c.getContext('2d');
  rg.globalCompositeOperation = 'source-over'; rg.clearRect(0, 0, W, H); rg.drawImage(src, 0, 0); rg.globalCompositeOperation = 'multiply'; rg.fillStyle = 'rgb(255,0,0)'; rg.fillRect(0, 0, W, H);
  cg.globalCompositeOperation = 'source-over'; cg.clearRect(0, 0, W, H); cg.drawImage(src, 0, 0); cg.globalCompositeOperation = 'multiply'; cg.fillStyle = 'rgb(0,255,255)'; cg.fillRect(0, 0, W, H);
  g.save(); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter'; g.drawImage(r, -d, 0); g.drawImage(c, d, 0); g.restore();
}

const EFFECT_DRAW = {
  scan(g, W, H, p, k) {
    const y = ease(p) * H;
    g.fillStyle = '#000'; g.fillRect(0, y, W, H - y);
    const band = H * 0.07 * k, gr = g.createLinearGradient(0, y - band, 0, y + band * 0.4);
    gr.addColorStop(0, rgba(PINK, 0)); gr.addColorStop(0.8, rgba(PINK, 0.55 * k)); gr.addColorStop(1, rgba(PINK, 0));
    g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(0, y - band, W, band * 1.4);
    g.fillStyle = rgba([255, 200, 235], 0.9 * (1 - p)); g.fillRect(0, y - 1, W, Math.max(2, H / 450)); g.restore();
  },
  pulse(g, W, H, p, k) {
    const z = 1 + 0.08 * k * (1 - p) * (1 - p), src = copyOf(g, 0);
    g.save(); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.translate(W / 2, H / 2); g.scale(z, z); g.drawImage(src, -W / 2, -H / 2); g.restore();
    vignette(g, W, H, RED, 0.6 * k * (1 - p) * (1 - p));
  },
  flash(g, W, H, p, k) {
    g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = rgba(PINK, 0.6 * k * (1 - p) * (1 - p)); g.fillRect(0, 0, W, H); g.restore();
    vignette(g, W, H, VIOLET, 0.45 * k * (1 - p));
  },
  split(g, W, H, p, k) { chroma(g, W, H, W * 0.014 * k * (1 - p) * (1 - p)); },
  glitch(g, W, H, p, k, seed) {
    const frame = Math.floor(p * 9), src = copyOf(g, 0), n = 9;
    for (let i = 0; i < n; i++) {
      const y = rnd(seed + frame * 7 + i) * H, h = (0.02 + 0.08 * rnd(seed + frame * 3 + i * 5)) * H, dx = (rnd(seed + frame * 11 + i * 13) - 0.5) * W * 0.18 * k * (1 - p);
      g.drawImage(src, 0, y, W, h, dx, y, W, h);
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) { g.fillStyle = rgba(i % 2 ? CYAN : PINK, 0.22 * k * (1 - p)); g.fillRect(0, rnd(seed + frame + i * 17) * H, W, Math.max(2, H * 0.006)); }
    g.restore();
    chroma(g, W, H, W * 0.008 * k * (1 - p));
  },
  mosaic(g, W, H, p, k) {
    const block = Math.max(1, Math.round((1 + 40 * k * (1 - ease(p))) * Math.max(1, W / 900)));
    if (block <= 1) return;
    const sw = Math.ceil(W / block), sh = Math.ceil(H / block), s = scratch(0, sw, sh);
    s.getContext('2d').drawImage(g.canvas, 0, 0, sw, sh);
    g.save(); g.imageSmoothingEnabled = false; g.drawImage(s, 0, 0, sw, sh, 0, 0, W, H); g.restore();
  },
  vhs(g, W, H, p, k, seed) {
    const frame = Math.floor(p * 10), src = copyOf(g, 0);
    for (let i = 0; i < 6; i++) {
      const y = rnd(seed + frame * 5 + i * 3) * H, h = (0.01 + 0.03 * rnd(seed + i)) * H, dx = (rnd(seed + frame * 9 + i) - 0.5) * W * 0.07 * k * (1 - p);
      g.drawImage(src, 0, y, W, h, dx, y, W, h);
    }
    g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = rgba(VIOLET, 0.16 * k * (1 - p)); g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.07)';
    for (let i = 0; i < 14; i++) g.fillRect(rnd(seed + frame + i) * W, rnd(seed + frame * 2 + i * 9) * H, W * 0.25 * rnd(seed + i * 4), Math.max(1, H / 500));
    g.restore();
    chroma(g, W, H, W * 0.006 * k * (1 - p));
  },
};

/** the neon corner marks that come with an effect: four brackets, and a cross in the middle, fading out */
function hud(g, W, H, p, k) {
  const a = 0.85 * k * (1 - p), m = Math.min(W, H) * 0.05, l = Math.min(W, H) * 0.07, lw = Math.max(1.5, Math.min(W, H) / 400);
  g.save(); g.strokeStyle = rgba(PINK, a); g.lineWidth = lw; g.shadowColor = rgba(PINK, a); g.shadowBlur = lw * 6;
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { g.beginPath(); g.moveTo(x + sx * l, y); g.lineTo(x, y); g.lineTo(x, y + sy * l); g.stroke(); }
  g.strokeStyle = rgba(CYAN, a * 0.7); g.beginPath(); g.moveTo(W / 2 - l * 0.4, H / 2); g.lineTo(W / 2 + l * 0.4, H / 2); g.moveTo(W / 2, H / 2 - l * 0.4); g.lineTo(W / 2, H / 2 + l * 0.4); g.stroke();
  g.restore();
}

/** Draws one effect over the canvas of `g` (the picture is already on it).
 *  @param kind  a name of EFFECTS  @param p 0..1 progress  @param level 0..1 how strong (subtle .55)  @param seed same for the same cut */
export function drawFx(g, kind, p, { level = 1, seed = 0, brackets = true } = {}) {
  const W = g.canvas.width, H = g.canvas.height, fn = EFFECT_DRAW[kind];
  if (!fn || !(p >= 0 && p <= 1)) return;
  g.save(); fn(g, W, H, p, level, seed); g.restore();
  if (brackets && level >= 0.9) hud(g, W, H, p, level);
}

let lines = null;
/** the look that stays on all the time: dark violet corners and fine scan lines, a little pink glow from below */
export function neonGrade(g) {
  const W = g.canvas.width, H = g.canvas.height;
  g.save();
  vignette(g, W, H, [24, 0, 36], 0.5);
  const gl = g.createLinearGradient(0, H * 0.6, 0, H); gl.addColorStop(0, rgba(PINK, 0)); gl.addColorStop(1, rgba(PINK, 0.1));
  g.globalCompositeOperation = 'screen'; g.fillStyle = gl; g.fillRect(0, H * 0.6, W, H * 0.4);
  g.globalCompositeOperation = 'source-over';
  const step = Math.max(3, Math.round(H / 260));
  if (!lines || lines.step !== step) { const c = document.createElement('canvas'); c.width = 4; c.height = step; const x = c.getContext('2d'); x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, 0, 4, 1); lines = { step, pat: g.createPattern(c, 'repeat') }; }
  g.fillStyle = lines.pat; g.fillRect(0, 0, W, H);
  g.restore();
}

/** a CSS filter that gives the floating picture (not the backdrop) the feel of the effect: a pink glow, a red / cyan split */
export function floatFilter(kind, p, level = 1) {
  const k = level * (1 - p) * (1 - p);
  if (kind === 'flash' || kind === 'pulse') return `brightness(${(1 + 0.7 * k).toFixed(2)}) saturate(${(1 + 0.8 * k).toFixed(2)}) drop-shadow(0 0 ${Math.round(26 * k)}px rgba(255,45,149,${(0.9 * k).toFixed(2)}))`;
  if (kind === 'split' || kind === 'glitch' || kind === 'vhs') { const d = Math.round(14 * k); return `drop-shadow(${d}px 0 0 rgba(255,23,68,.8)) drop-shadow(${-d}px 0 0 rgba(0,229,255,.8))`; }
  if (kind === 'mosaic') return `contrast(${(1 + 0.6 * k).toFixed(2)}) saturate(${(1 + 1.2 * k).toFixed(2)})`;
  return `hue-rotate(${Math.round(40 * k)}deg) saturate(${(1 + 0.8 * k).toFixed(2)})`;
}

// ---------- reeded glass: the picture seen through fluted glass, with the flutes lying (horizontal strips)
/** how each strip of the glass bends what is behind it: a shift of the picture up or down (in strip heights) and a little sideways (-1..1). The same for the same strip and time; a slow drift.
 *  @param strength 0..1 (0.5 is very subtle) */
export function reededStrips(n, t = 0, strength = 0.5) {
  const out = [], s = clamp(strength);
  for (let i = 0; i < n; i++) {
    const r = rnd(i * 3.7) * 2 - 1;
    out.push({ shift: s * 0.5 * (0.6 * Math.sin(i * 0.37 + t * 0.3) + 0.4 * r), dx: s * 0.2 * (0.6 * Math.sin(i * 1.7 - t * 0.5) + 0.4 * r) });
  }
  return out;
}
/** The number of strips and how much each one magnifies, for a canvas of this height. */
export const reededLook = (H, light = false, strength = 0.5) => ({ n: clamp(Math.round(H / (light ? 16 : 11)), 40, 110), mag: 1 - 0.3 * clamp(strength) });

const LENS = [[0.3, 0.38], [0.4, 0.24], [0.3, 0.38]];                      // [share of the strip, share of the piece of the picture]

/** Draws picture `c` (cover-fitted into x0, y0, w, h of the canvas of `g`, which is W x H) in strips: each strip shows a slightly magnified, shifted piece of the picture, with a faint lighter edge, like reeded glass.
 *  @param t seconds (for the slow drift)  @param strength 0..1  @param lookH the height of the full-size canvas when this one is a smaller copy (the number of strips follows it) */
export function drawReeded(g, c, W, H, x0, y0, w, h, { t = 0, strength = 0.5, light = false, lookH = H } = {}) {
  const cw = c.videoWidth || c.width, ch = c.videoHeight || c.height;
  if (!cw || !ch) return;
  const { n, mag } = reededLook(lookH, light, strength), st = reededStrips(n, t, strength), k = w / cw;
  for (let i = 0; i < n; i++) {
    const d0 = Math.round((i * H) / n), d1 = Math.round(((i + 1) * H) / n), dh = d1 - d0;
    if (dh <= 0) continue;
    const sh0 = dh / k, sh = sh0 * mag, mid = (d0 - y0) / k + sh0 / 2 + st[i].shift * sh0;                  // the piece of the picture this strip shows
    let sy = mid - sh / 2; sy = Math.max(0, Math.min(ch - sh, sy));
    const sw = cw * 0.96, sx = cw * 0.02 + st[i].dx * cw * 0.02;
    let dy = d0, sy0 = sy;                                                                                    // each flute is a little lens: the middle is magnified, the edges squeezed, one smooth bend
    for (const [fd, fs] of light || dh < 7 ? [[1, 1]] : LENS) { const hd = dh * fd, hs = sh * fs; g.drawImage(c, sx, sy0, sw, hs, x0, dy, w, hd + 0.5); dy += hd; sy0 += hs; }
  }
  g.fillStyle = 'rgba(255,255,255,.022)';                                                                      // the edge of each flute catches a little light
  for (let i = 1; i < n; i++) g.fillRect(0, Math.round((i * H) / n), W, Math.max(1, Math.round(H / 700)));
}
