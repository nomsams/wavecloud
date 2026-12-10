// The party stage behind the dancer, as in the Caramelldansen video: a floor and a ceiling of lights that close in on every bounce, a band of sound along the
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

/**
 * Draws the stage on a W x H canvas with the horizon at `horizon`. `beat` is the beat position, `accent` the colour of the app,
 * `calm` leaves out the bouncing (for people who asked their device for less motion).
 */
export function drawStage(g, W, H, horizon, beat, accent, calm = false) {
  const kick = calm ? 0 : bounceOf(beat), eight = Math.floor(beat / 8), colour = [...COLOURS, accent][((eight % 5) + 5) % 5];
  const burst = (((Math.floor(beat / 16) % 2) + 2) % 2) === 1;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(6,3,14,.62)'; g.fillRect(0, 0, W, H);

  if (burst) {                                                                    // the sunburst
    const reach = Math.hypot(W, H), rays = 18, turn = calm ? 0 : beat * 0.06;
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
    const x = rand(i + 3) * W, y = horizon + (frac(rand(i + 11) + (calm ? 0 : beat * 0.015)) * H - horizon) * (1 - 0.2 * kick), mine = kick;
    g.strokeStyle = `rgba(255,255,255,${0.35 + 0.55 * mine})`;
    star(g, x, y, (6 + 11 * rand(i + 23)) * (0.85 + 0.35 * mine), calm ? 0 : beat * 0.2 * (i % 2 ? 1 : -1));
  }
}
