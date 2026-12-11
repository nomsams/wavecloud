// What goes on inside the fly: its two brains drawn as maps of their neurons, what its ears hear and what its eyes see ahead.
// Nothing here is made up for show. Dots light up when that neuron of the net really fires, lines are the strongest links it learned
// (warm ones push the other neuron to fire, cool ones hold it back), and the ears and eyes show the very numbers the nets are fed.
import { BANDS } from '../fly/features.js';
import { DECK_COLOURS } from './flyart.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** fit a canvas to its box; draw in `w` x `h` design units */
function fit(canvas, w, h) {
  const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
  if (!W || !H) return null;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const g = canvas.getContext('2d'), u = Math.min(W / w, H / h);
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  g.setTransform(u, 0, 0, u, (W - w * u) / 2, (H - h * u) / 2);
  return g;
}
function glow(colour) {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d'), f = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  f.addColorStop(0, '#fff'); f.addColorStop(0.18, colour); f.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = f; g.fillRect(0, 0, 48, 48);
  return c;
}
/** n places spread evenly over a disc, like seeds in a sunflower */
const cluster = (cx, cy, rx, ry, n, turn = 0) => Array.from({ length: n }, (_, i) => { const r = Math.sqrt((i + 0.5) / n), a = i * GOLDEN + turn; return [cx + Math.cos(a) * r * rx, cy + Math.sin(a) * r * ry]; });

function strongest(loop, n, count) {
  const all = [];
  for (let to = 0; to < n; to++) for (let from = 0; from < n; from++) if (from !== to) all.push({ from, to, w: loop[to * n + from] });
  return all.sort((a, b) => Math.abs(b.w) - Math.abs(a.w)).slice(0, count);
}

function outline(g) {
  const lobe = (x, y, rx, ry, turn = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, TAU); g.fill(); g.stroke(); };
  g.fillStyle = 'rgba(150,120,255,.07)'; g.strokeStyle = 'rgba(190,170,255,.28)'; g.lineWidth = 1.2;
  lobe(54, 140, 44, 92, 0.1); lobe(426, 140, 44, 92, -0.1);
  g.beginPath(); g.moveTo(98, 130); g.bezierCurveTo(100, 40, 200, 18, 240, 46); g.bezierCurveTo(280, 18, 380, 40, 382, 130); g.bezierCurveTo(384, 205, 330, 250, 272, 248); g.quadraticCurveTo(240, 236, 208, 248); g.bezierCurveTo(150, 250, 96, 205, 98, 130); g.closePath(); g.fill(); g.stroke();
}

/** one brain: its neurons in clusters, its strongest links, and what goes in and comes out */
class BrainMap {
  constructor({ cells, edges, inputs, outputs }) {
    Object.assign(this, { cells, edges, inputs, outputs });
    this.heat = new Float32Array(cells.length);
    this.warm = glow('rgba(255,170,70,.9)'); this.cool = glow('rgba(90,200,255,.9)'); this.base = null; this.size = 0;
  }
  still(w) {
    const c = document.createElement('canvas');
    c.width = w; c.height = Math.round((w * 300) / 480);
    const g = c.getContext('2d');
    g.scale(w / 480, w / 480);
    outline(g);
    for (const e of this.edges) { g.strokeStyle = e.w > 0 ? 'rgba(255,170,90,.13)' : 'rgba(110,190,255,.13)'; g.lineWidth = 0.8; this.arc(g, e); }
    for (const [x, y] of this.cells) { g.beginPath(); g.arc(x, y, 2.1, 0, TAU); g.fillStyle = 'rgba(215,205,255,.35)'; g.fill(); }
    return c;
  }
  arc(g, e) {
    const [x0, y0] = this.cells[e.from], [x1, y1] = this.cells[e.to];
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + (240 - (x0 + x1) / 2) * 0.25, (y0 + y1) / 2 + (150 - (y0 + y1) / 2) * 0.4, x1, y1); g.stroke();
  }
  /** @param fired per neuron, 0..1 (what fired since the last drawing); dt ms; inputs and outputs: 0..1 for each */
  draw(canvas, fired, dt, inputs, outputs) {
    const g = fit(canvas, 480, 300);
    if (!g) return;
    if (!this.base || this.size !== canvas.width) { this.size = canvas.width; this.base = this.still(Math.min(960, canvas.width)); }
    g.drawImage(this.base, 0, 0, 480, 300);
    const keep = Math.exp(-dt / 130);
    for (let i = 0; i < this.heat.length; i++) this.heat[i] = Math.max(fired?.[i] || 0, this.heat[i] * keep);
    g.globalCompositeOperation = 'lighter';
    for (const e of this.edges) {
      const h = this.heat[e.from];
      if (h < 0.3) continue;
      g.strokeStyle = e.w > 0 ? `rgba(255,180,90,${0.5 * h})` : `rgba(100,200,255,${0.5 * h})`; g.lineWidth = 1.1; this.arc(g, e);
    }
    this.cells.forEach(([x, y, kind], i) => {
      const h = this.heat[i];
      if (h < 0.04) return;
      const s = 8 + 14 * h;
      g.globalAlpha = h; g.drawImage(kind ? this.cool : this.warm, x - s / 2, y - s / 2, s, s);
    });
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    for (const [i, at] of this.inputs.entries()) {
      const v = clamp(inputs?.[i] ?? 0, 0, 1);
      g.fillStyle = at.colour || '#e7dcff'; g.globalAlpha = 0.14 + 0.86 * v; g.fillRect(at.x - 3.5, at.y - 3.5, 7, 7); g.globalAlpha = 1;
    }
    g.font = '600 10px system-ui, sans-serif'; g.textAlign = 'center';
    for (const [i, o] of this.outputs.entries()) {
      const v = clamp(outputs?.[i] ?? 0, 0, 1);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(o.x - 17, 268, 34, 6);
      g.fillStyle = o.colour || '#fff'; g.fillRect(o.x - 17, 268, 34 * v, 6);
      g.fillStyle = 'rgba(255,255,255,.65)'; g.fillText(o.name, o.x, 290);
    }
    g.fillStyle = 'rgba(255,255,255,.45)'; g.font = '10px system-ui, sans-serif';
    for (const t of this.titles || []) g.fillText(t.text, t.x, t.y);
  }
}

const SPOTS = [[150, 105], [205, 66], [275, 66], [330, 105], [240, 130]];

/** the brain that listens: 64 neurons fed by the ear, 160 that keep time among themselves, two that tap */
export function beatMap(net) {
  const ears = [...cluster(190, 196, 42, 32, net.A / 2), ...cluster(290, 196, 42, 32, net.A / 2, 2)].map((p) => [...p, 1]);
  const per = net.W / SPOTS.length;
  const inner = SPOTS.flatMap(([x, y], i) => cluster(x, y, 36, 31, per, i)).map((p) => [...p, 0]);
  const edges = strongest(net.loop, net.W, 170).map((e) => ({ ...e, from: e.from + net.A, to: e.to + net.A }));
  const inputs = Array.from({ length: BANDS }, (_, i) => ({ x: i < BANDS / 2 ? 36 + (i % 4) * 11 : 411 + (i % 4) * 11, y: 96 + Math.floor((i % (BANDS / 2)) / 4) * 29, colour: '#bfe6ff' }));
  const map = new BrainMap({ cells: [...ears, ...inner], edges, inputs, outputs: [{ name: 'beat', x: 205, colour: '#ffb04a' }, { name: 'bar', x: 275, colour: '#ff5a6a' }] });
  map.titles = [{ text: 'low → high', x: 54, y: 66 }, { text: 'low → high', x: 426, y: 66 }];
  return map;
}

/** the brain that turns the knobs: 80 neurons, told 27 things on every beat, answering with five */
export function djMap(net) {
  const per = net.W / SPOTS.length;
  const cells = SPOTS.flatMap(([x, y], i) => cluster(x, y + 14, 38, 33, per, i)).map((p, i) => [...p, i % 3 === 0 ? 1 : 0]);
  const at = [], spot = (x, y, colour) => at.push({ x, y, colour });
  // djfeat.js: 0-5 deck A now and ahead, 6-11 deck B, 12-17 the clock of the bar, 18-22 where it is in the songs, 23-26 the blend
  for (let i = 0; i < 27; i++) {
    if (i < 12) { const deck = i < 6 ? 0 : 1, j = i % 6; spot((deck ? 411 : 36) + (j % 3) * 14, j < 3 ? 118 : 150, DECK_COLOURS[deck]); }
    else if (i < 18) spot(205 + (i - 12) * 14, 200, '#fff');
    else if (i < 23) spot(212 + (i - 18) * 14, 218, '#ffe08a');
    else spot(219 + (i - 23) * 14, 236, '#8affc1');
  }
  const names = [['start', '#fff'], ['vol A', DECK_COLOURS[0]], ['vol B', DECK_COLOURS[1]], ['filter A', DECK_COLOURS[0]], ['filter B', DECK_COLOURS[1]]];
  const map = new BrainMap({ cells, edges: strongest(net.loop, net.W, 130), inputs: at, outputs: names.map(([name, colour], k) => ({ name, colour, x: 140 + k * 50 })) });
  map.titles = [{ text: 'deck A', x: 54, y: 100 }, { text: 'deck B', x: 426, y: 100 }];
  return map;
}

/** both ears: the 32 bands each deck's record has at this very moment. ears: [{frame (Float32Array of BANDS) or null, heard 0..1}] */
export function drawEars(canvas, ears) {
  const g = fit(canvas, 480, 150);
  if (!g) return;
  ears.forEach((e, i) => {
    const x0 = i ? 254 : 12, w = 214 / BANDS, mid = 70;
    for (let b = 0; b < BANDS; b++) {
      const band = i ? b : BANDS - 1 - b;                                    // low in the middle, high at the outside
      const v = e.frame ? clamp(e.frame[band] / 5, 0, 1) : 0, h = 2 + v * 58;
      g.globalAlpha = e.frame ? 0.25 + 0.75 * e.heard : 0.18;
      g.fillStyle = DECK_COLOURS[i];
      g.beginPath(); g.roundRect(x0 + b * w + 0.8, mid - h, w - 1.6, h * 2, 2); g.fill();
    }
    g.globalAlpha = 1; g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '11px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(`${i ? 'right' : 'left'} ear · deck ${i ? 'B' : 'A'}${e.frame && e.heard < 0.05 ? ' (headphones)' : ''}`, x0 + 107, 145);
  });
}

/** both eyes: low, middle and high of the next 16 beats of each deck. eyes: [{song, beat, one, marks: [{beat, text}]} or null] */
export function drawEyes(canvas, eyes) {
  const g = fit(canvas, 480, 150);
  if (!g) return;
  eyes.forEach((e, i) => {
    const x0 = i ? 254 : 12, cw = 214 / 16;
    g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '11px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(`next 16 beats · deck ${i ? 'B' : 'A'}`, x0 + 107, 145);
    for (let k = 0; k < 16; k++) {
      const v = e ? e.song.at(e.beat + k) : null, x = x0 + k * cw;
      for (let p = 0; p < 3; p++) {                                          // high on top, low at the bottom
        const level = v ? clamp((v[2 - p] + 1.3) / 1.8, 0, 1) : 0;
        g.globalAlpha = 0.09 + 0.91 * level * level; g.fillStyle = DECK_COLOURS[i];
        g.beginPath(); g.roundRect(x + 1, 28 + p * 30, cw - 2, 27, 3); g.fill();
      }
      g.globalAlpha = 1;
      if (e?.kick?.[e.beat + k]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x + cw / 2, 124, 2.4, 0, TAU); g.fill(); }
      if (e && (((e.beat + k - e.one) % 4) + 4) % 4 === 0) { g.fillStyle = '#fff'; g.fillRect(x + 1, 22, cw - 2, 2.5); }
    }
    if (!e) return;
    g.font = '600 10px system-ui, sans-serif';
    for (const m of e.marks) {
      const k = m.beat - e.beat;
      if (k < 0 || k >= 16) continue;
      const x = x0 + k * cw;
      g.fillStyle = '#ffe08a'; g.fillRect(x - 1, 14, 2, 114); g.textAlign = k > 10 ? 'right' : 'left'; g.fillText(m.text, x + (k > 10 ? -4 : 4), 14);
    }
  });
}
