// The party stage behind the dancer. The first look is the Caramelldansen video's: a floor and a ceiling of lights that close in on every bounce, a band of sound along the
// horizon and twinkling stars; every other sixteen beats the lights give way to a turning sunburst. Nothing flashes hard: it all
// swells and fades.

import { bounceOf } from './dancemoves.js';

const TAU = Math.PI * 2;
const frac = (v) => v - Math.floor(v);
const rand = (n) => frac(Math.sin(n * 91.7) * 43758.5453);          // the same "random" every frame
const rgb = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

const COLOURS = [[255, 186, 30], [232, 52, 224], [30, 208, 232], [80, 110, 255]];

function star(g, x, y, r, turn) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = turn + (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.45 : r;
    g[i ? 'lineTo' : 'moveTo'](x + d * Math.cos(a), y + d * Math.sin(a));
  }
  g.closePath(); g.stroke();
}

/** rows of lights running to the horizon; `way` is 1 for the floor and -1 for the ceiling */
function lights(g, W, from, depth, way, colour, beat) {
  const rows = 11;
  for (let k = 1; k <= rows + 4; k++) {          // the extra rows fill the edges while the floor is drawn in
    const near = k / rows, y = from + way * depth * Math.pow(near, 1.7), gap = 8 + 30 * near, r = gap * 0.3, count = Math.ceil(W / gap / 2) + 1;
    for (let i = -count; i <= count; i++) {
      const glow = 0.25 + 0.75 * Math.pow(rand(i * 7 + k * 31 + Math.floor(beat) * 13 * way), 2);
      g.fillStyle = rgb(colour, glow * (0.35 + 0.65 * near));
      g.beginPath(); g.ellipse(W / 2 + i * gap, y, r, r * (0.35 + 0.3 * near), 0, 0, TAU); g.fill();
    }
  }
}

/** the looks of the stage: the first is the Caramelldansen one; 'mix' goes through all of them, thirty-two beats each */
export const STAGE_STYLES = [['caramell', 'Caramell lights'], ['sakura', 'Sakura sunset'], ['synth', 'Synthwave sun'], ['hearts', 'Kawaii hearts'], ['rainbow', 'Rainbow burst'], ['confetti', 'Confetti'], ['warp', 'Star warp'], ['floor', 'Disco floor']];
/** how much of the stage lets the picture behind it through: the dark base of the stage, and the whole stage, for each choice of the setting */
export const SEE = { old: { base: 0.62, all: 1 }, slight: { base: 0.3, all: 0.78 }, more: { base: 0.1, all: 0.55 } };
const hsl = (h, s, l, a = 1) => `hsla(${Math.round(((h % 360) + 360) % 360)},${s}%,${l}%,${a})`;

function heart(g, x, y, s) {
  g.beginPath(); g.moveTo(x, y + s * 0.35); g.bezierCurveTo(x - s * 1.05, y - s * 0.35, x - s * 0.55, y - s * 1.1, x, y - s * 0.5); g.bezierCurveTo(x + s * 0.55, y - s * 1.1, x + s * 1.05, y - s * 0.35, x, y + s * 0.35); g.closePath();
}
let STACKED = false;                                                            // a look drawn over another leaves out its own sky
function sky(g, W, H, stops) {
  if (STACKED) return;
  const gr = g.createLinearGradient(0, 0, 0, H); stops.forEach(([p, c]) => gr.addColorStop(p, c)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
}

const LOOKS = {
  caramell(g, W, H, horizon, beat, kick, colour, mo, accent) {
    const burst = (((Math.floor(beat / 16) % 2) + 2) % 2) === 1;
    if (burst) {                                                                    // the sunburst
      const reach = Math.hypot(W, H), rays = 18, turn = mo ? beat * 0.06 : 0;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * TAU + turn;
        g.fillStyle = rgb(colour, (i % 2 ? 0.55 : 0.28) + 0.12 * kick);
        g.beginPath(); g.moveTo(W / 2, horizon); g.arc(W / 2, horizon, reach, a, a + TAU / rays); g.closePath(); g.fill();
      }
    } else {
      const close = 1 - 0.28 * kick;                                                // floor and ceiling come in as she drops
      lights(g, W, horizon + 18 * close, (H - horizon - 6) * close * 0.8, 1, colour, beat);
      lights(g, W, horizon - 18 * close, (horizon - 4) * close * 0.9, -1, colour, beat);
      const bars = Math.ceil(W / 5);                                                // the band of sound
      for (let i = 0; i < bars; i++) {
        const h = 3 + 22 * Math.pow(rand(i + Math.floor(beat * 4) * 57), 2) * (0.5 + 0.8 * kick);
        g.fillStyle = rgb(colour, 0.85); g.fillRect(i * 5, horizon - h / 2, 3, h);
      }
    }
    const glow = g.createRadialGradient(W / 2, horizon, 0, W / 2, horizon, W * 0.55);
    glow.addColorStop(0, `rgba(255,255,255,${0.2 + 0.18 * kick})`); glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    g.lineWidth = 2; g.lineJoin = 'round';
    for (let i = 0; i < 11; i++) {                                                  // stars drifting down, each swelling on its own beat
      const x = rand(i + 3) * W, y = horizon + (frac(rand(i + 11) + (mo ? beat * 0.015 : 0)) * H - horizon) * (1 - 0.2 * kick);
      g.strokeStyle = `rgba(255,255,255,${0.35 + 0.55 * kick})`;
      star(g, x, y, (6 + 11 * rand(i + 23)) * (0.85 + 0.35 * kick), mo ? beat * 0.2 * (i % 2 ? 1 : -1) : 0);
    }
  },
  sakura(g, W, H, horizon, beat, kick, colour, mo) {                                // a pink evening, a big sun and drifting petals
    sky(g, W, H, [[0, 'rgba(255,140,190,.8)'], [0.5, 'rgba(255,205,170,.75)'], [1, 'rgba(120,50,120,.8)']]);
    const sr = W * 0.2 * (1 + 0.05 * kick), sy = horizon * 0.95;
    const sun = g.createRadialGradient(W / 2, sy, sr * 0.2, W / 2, sy, sr * 1.5); sun.addColorStop(0, 'rgba(255,250,225,.95)'); sun.addColorStop(0.45, 'rgba(255,230,200,.85)'); sun.addColorStop(1, 'rgba(255,200,220,0)');
    g.fillStyle = sun; g.beginPath(); g.arc(W / 2, sy, sr * 1.5, 0, TAU); g.fill();
    for (let i = 0; i < 26; i++) {
      const x = rand(i + 5) * W + (mo ? Math.sin(beat * 0.16 + i) * W * 0.04 : 0), y = frac(rand(i + 9) + (mo ? beat * 0.011 * (0.6 + rand(i + 2)) : 0)) * (H + 30) - 15, s = 5 + 7 * rand(i + 17);
      g.save(); g.translate(x, y); g.rotate((mo ? beat * 0.3 : 0) * (i % 2 ? 1 : -1) + i); g.scale(1, 0.6); g.fillStyle = `rgba(255,${200 + 40 * rand(i)},${225 + 25 * rand(i + 1)},${0.55 + 0.35 * kick})`;
      g.beginPath(); g.moveTo(0, -s); g.bezierCurveTo(s, -s * 0.5, s, s * 0.7, 0, s); g.bezierCurveTo(-s, s * 0.7, -s, -s * 0.5, 0, -s); g.fill(); g.restore();
    }
  },
  synth(g, W, H, horizon, beat, kick, colour, mo) {                                 // a striped sun over a grid that runs towards you
    sky(g, W, H, [[0, 'rgba(25,5,60,.75)'], [0.55, 'rgba(120,20,140,.6)'], [1, 'rgba(10,0,30,.75)']]);
    const sr = W * 0.27 * (1 + 0.04 * kick), sun = g.createLinearGradient(0, horizon - sr, 0, horizon); sun.addColorStop(0, 'rgba(255,230,80,.95)'); sun.addColorStop(1, 'rgba(255,40,150,.95)');
    g.fillStyle = sun; g.beginPath(); g.arc(W / 2, horizon, sr, Math.PI, 0); g.fill();
    g.save(); g.beginPath(); g.arc(W / 2, horizon, sr, Math.PI, 0); g.clip(); g.globalCompositeOperation = 'destination-out';      // the stripes of the sun are cut out of it
    for (let i = 1; i < 6; i++) g.fillRect(W / 2 - sr, horizon - sr * (i / 6.5) * (0.9 + 0.1 * kick), sr * 2, 1 + i * 0.9);
    g.restore();
    const depth = H - horizon, scroll = mo ? frac(beat * 0.5) : 0;
    g.lineWidth = 1.6; g.strokeStyle = `rgba(80,240,255,${0.45 + 0.4 * kick})`;
    for (let r = 0; r < 12; r++) { const y = horizon + depth * Math.pow((r + scroll) / 12, 2); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.strokeStyle = `rgba(255,70,200,${0.4 + 0.4 * kick})`;
    for (let i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(W / 2 + i * W * 0.012, horizon); g.lineTo(W / 2 + i * W * 0.2, H); g.stroke(); }
  },
  hearts(g, W, H, horizon, beat, kick, colour, mo) {                                // pastel rings and hearts floating up
    sky(g, W, H, [[0, 'rgba(255,120,190,.75)'], [0.6, 'rgba(190,110,255,.65)'], [1, 'rgba(80,60,200,.75)']]);
    g.lineWidth = 3;
    for (let i = 0; i < 3; i++) { const f = frac((mo ? beat * 0.5 : 0) - i / 3); g.strokeStyle = `rgba(255,255,255,${(1 - f) * 0.55})`; g.beginPath(); g.arc(W / 2, horizon, f * W * 0.75, 0, TAU); g.stroke(); }
    for (let i = 0; i < 20; i++) {
      const s = (9 + 18 * rand(i + 4)) * (1 + 0.25 * kick), x = rand(i + 1) * W + (mo ? Math.sin(beat * 0.12 + i * 2) * 12 : 0), y = H + s - frac(rand(i + 6) + (mo ? beat * 0.018 * (0.6 + rand(i + 8)) : 0)) * (H + s * 3);
      g.fillStyle = i % 3 ? `rgba(255,${150 + 80 * rand(i)},${200 + 40 * rand(i + 2)},.6)` : 'rgba(255,255,255,.65)'; heart(g, x, y, s); g.fill();
    }
  },
  rainbow(g, W, H, horizon, beat, kick, colour, mo) {                               // a turning rainbow burst with rings
    const reach = Math.hypot(W, H), rays = 24, turn = mo ? beat * 0.05 : 0, hue = mo ? beat * 9 : 0;
    for (let i = 0; i < rays; i++) { const a = (i / rays) * TAU + turn; g.fillStyle = hsl(i * (360 / rays) + hue, 90, 58, (i % 2 ? 0.5 : 0.3) + 0.1 * kick); g.beginPath(); g.moveTo(W / 2, horizon); g.arc(W / 2, horizon, reach, a, a + TAU / rays); g.closePath(); g.fill(); }
    g.lineWidth = 4;
    for (let i = 0; i < 4; i++) { const f = frac((mo ? beat * 0.25 : 0) + i / 4); g.strokeStyle = hsl(hue + f * 360, 100, 75, (1 - f) * 0.7); g.beginPath(); g.arc(W / 2, horizon, f * W * 0.6, 0, TAU); g.stroke(); }
  },
  confetti(g, W, H, horizon, beat, kick, colour, mo) {                              // pieces falling and turning, a rush at the start of every bar
    sky(g, W, H, [[0, 'rgba(20,10,60,.7)'], [1, 'rgba(60,20,90,.7)']]);
    const rush = mo ? Math.pow(1 - frac(beat / 4), 3) : 0;
    for (let i = 0; i < 70; i++) {
      const sp = 0.6 + rand(i + 2), x = rand(i + 7) * W + (mo ? Math.sin(beat * 0.2 * sp + i) * 14 : 0), y = frac(rand(i + 13) + (mo ? beat * 0.012 * sp * (1 + rush * 0.6) : 0)) * (H + 20) - 10;
      g.save(); g.translate(x, y); g.rotate((mo ? beat * 0.5 * sp : 0) + i); g.scale(1, Math.abs(Math.cos((mo ? beat * 0.35 : 0) * sp + i))); g.fillStyle = hsl(i * 47, 95, 62, 0.8); g.fillRect(-4, -2, 8 + 3 * kick, 4); g.restore();
    }
  },
  warp(g, W, H, horizon, beat, kick, colour, mo) {                                  // stars streaking out from the middle, faster on the kick
    sky(g, W, H, [[0, 'rgba(0,0,25,.75)'], [1, 'rgba(10,0,40,.75)']]);
    const maxR = Math.hypot(W, H) * 0.6; g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const a = rand(i + 3) * TAU, f = frac(rand(i + 8) + (mo ? beat * 0.045 : 0)), r = Math.pow(f, 1.6) * maxR, r0 = r * (1 - (0.08 + 0.1 * kick) * (0.4 + f));
      g.strokeStyle = i % 4 ? `rgba(255,255,255,${0.2 + 0.7 * f})` : hsl(190 + 60 * rand(i), 100, 70, 0.2 + 0.7 * f); g.lineWidth = 0.8 + 2.4 * f;
      g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * r0, horizon + Math.sin(a) * r0); g.lineTo(W / 2 + Math.cos(a) * r, horizon + Math.sin(a) * r); g.stroke();
    }
  },
  floor(g, W, H, horizon, beat, kick, colour, mo) {                                 // a lit dance floor and a mirror ball
    sky(g, W, H, [[0, 'rgba(15,5,35,.7)'], [1, 'rgba(40,10,70,.7)']]);
    const rows = 9, cols = 12, depth = H - horizon, step = Math.floor(beat);
    for (let r = 0; r < rows; r++) {
      const y0 = horizon + depth * Math.pow(r / rows, 1.8), y1 = horizon + depth * Math.pow((r + 1) / rows, 1.8), s0 = (y0 - horizon) / depth + 0.05, s1 = (y1 - horizon) / depth + 0.05;
      for (let c = 0; c < cols; c++) {
        const x = (k, s) => W / 2 + ((k / cols) - 0.5) * W * 1.6 * s, lit = rand(r * 13 + c * 7 + (mo ? step : 0)) > 0.72;
        g.fillStyle = lit ? hsl((r * 40 + c * 25 + step * 30) % 360, 95, 60, 0.55 + 0.25 * kick) : ((r + c) % 2 ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.25)');
        g.beginPath(); g.moveTo(x(c, s0), y0); g.lineTo(x(c + 1, s0), y0); g.lineTo(x(c + 1, s1), y1); g.lineTo(x(c, s1), y1); g.closePath(); g.fill();
      }
    }
    const br = W * 0.07 * (1 + 0.05 * kick), by = horizon * 0.45;
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, by - br); g.stroke();
    const ball = g.createRadialGradient(W / 2 - br * 0.3, by - br * 0.3, br * 0.1, W / 2, by, br); ball.addColorStop(0, 'rgba(255,255,255,.95)'); ball.addColorStop(1, 'rgba(150,150,200,.8)'); g.fillStyle = ball; g.beginPath(); g.arc(W / 2, by, br, 0, TAU); g.fill();
    g.lineWidth = 1; g.strokeStyle = 'rgba(40,40,80,.35)'; for (let i = -3; i <= 3; i++) { g.beginPath(); g.ellipse(W / 2, by, br * Math.abs(Math.cos((i / 7) * Math.PI)), br, 0, 0, TAU); g.stroke(); }
    for (let i = 0; i < 14; i++) { const a = rand(i + 2) * TAU + (mo ? beat * 0.12 : 0), d = br * (2 + 7 * rand(i + 9)); g.fillStyle = `rgba(255,255,255,${0.3 + 0.5 * rand(i + Math.floor(beat * 2))})`; g.beginPath(); g.arc(W / 2 + Math.cos(a) * d * 1.8, by + Math.sin(a) * d, 2.4, 0, TAU); g.fill(); }
  },
};

/**
 * Draws the stage on a W x H canvas with the horizon at `horizon`. `beat` is the beat position, `accent` the colour of the app,
 * `calm` leaves out the bouncing (for people who asked their device for less motion), `style` one of STAGE_STYLES ('mix' = all of them in turn),
 * `see` how much the picture behind shows through (a key of SEE).
 */
/** the looks asked for: a name, or several joined with '+' (stacked, at most three); 'mix' is the one that changes every 32 beats */
export function stackOf(style) {
  const names = STAGE_STYLES.map((s) => s[0]), want = String(style || 'caramell').split('+').filter((s) => s === 'mix' || names.includes(s));
  return [...new Set(want.length ? want : ['caramell'])].slice(0, 3);
}
export function drawStage(g, W, H, horizon, beat, accent, calm = false, style = 'caramell', see = 'old') {
  const kick = calm ? 0 : bounceOf(beat), eight = Math.floor(beat / 8), colour = [...COLOURS, accent][((eight % 5) + 5) % 5];
  const names = STAGE_STYLES.map((s) => s[0]), mixed = names[(((Math.floor(beat / 32) % names.length) + names.length) % names.length)];
  g.clearRect(0, 0, W, H);
  g.fillStyle = `rgba(6,3,14,${(SEE[see] || SEE.old).base})`; g.fillRect(0, 0, W, H);
  const layers = stackOf(style);
  layers.forEach((id, i) => {
    STACKED = i > 0; g.save(); if (i > 0) g.globalAlpha = 0.8;
    try { LOOKS[id === 'mix' ? mixed : id](g, W, H, horizon, beat, kick, colour, calm ? 0 : 1, accent); } finally { g.restore(); STACKED = false; }
  });
}
