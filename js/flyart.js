// The fly at its decks, drawn on a stage of 1000 x 600. What never changes (head, eyes, thorax, wings, desk) is painted once into
// pictures of its own; what the fly is doing is drawn on top every frame. Every moving part stands for something:
//   front legs  on the faders while it mixes; otherwise one taps the beat its beat brain hears, and goes to the next record to cue it
//   wings       only when it works a deck: a wide flick = it presses start; a raised, buzzing wing = it is nudging that deck
//   antennae    its ears: they shake with what each deck sends
//   eyes        the dark spot follows the deck it is minding

const TAU = Math.PI * 2;
export const SCENE = { w: 1000, h: 600 };
export const DECK_COLOURS = ['#ff4d5e', '#38d9ff'];

const rand = (n) => { const v = Math.sin(n * 127.1 + 31.7) * 43758.5453; return v - Math.floor(v); };       // the same every time
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ellipse = (g, x, y, rx, ry, fill, turn = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } };
const radial = (g, x, y, r, stops, x0 = x, y0 = y) => { const f = g.createRadialGradient(x0, y0, 0, x, y, r); for (const [at, c] of stops) f.addColorStop(at, c); return f; };
const stroke = (g, pts, width, colour) => { g.strokeStyle = colour; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
const box = (g, x, y, w, h, r, fill) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); };

function picture(x0, y0, w, h, k, paint) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
  const g = c.getContext('2d');
  g.scale(k, k); g.translate(-x0, -y0);
  paint(g);
  return { c, x: x0, y: y0, w, h };
}
const put = (g, p, x = 0, y = 0) => g.drawImage(p.c, x + p.x, y + p.y, p.w, p.h);

/** stiff hairs from points inside an ellipse, bending away from its middle */
function bristles(g, cx, cy, rx, ry, count, len, seed, colour) {
  g.strokeStyle = colour; g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = rand(seed + i) * TAU, d = 0.35 + 0.65 * Math.sqrt(rand(seed + i + 500)), x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d;
    const out = Math.atan2(y - cy, x - cx) - 0.35 * (x < cx ? -1 : 1), l = len * (0.4 + rand(seed + i + 900));
    g.lineWidth = 0.7 + rand(seed + i + 77);
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(out) * l * 0.6, y + Math.sin(out) * l * 0.6 - l * 0.25, x + Math.cos(out) * l, y + Math.sin(out) * l - l * 0.45); g.stroke();
  }
}

// ---------------------------------------------------------------- the head, its middle at 0, 0
function paintHead(g) {
  const capsule = () => { g.beginPath(); g.moveTo(-104, -20); g.bezierCurveTo(-108, -86, -52, -104, 0, -104); g.bezierCurveTo(52, -104, 108, -86, 104, -20); g.bezierCurveTo(100, 48, 52, 96, 0, 96); g.bezierCurveTo(-52, 96, -100, 48, -104, -20); g.closePath(); };
  capsule(); g.fillStyle = radial(g, 0, -10, 130, [[0, '#f0bd74'], [0.55, '#b9772f'], [1, '#5a3112']], -20, -60); g.fill();
  g.save(); capsule(); g.clip();
  ellipse(g, 0, 14, 34, 76, 'rgba(255,224,170,.34)');                       // the face plate
  stroke(g, [[-34, -50], [-22, 36], [-12, 64]], 2, 'rgba(80,40,10,.45)'); stroke(g, [[34, -50], [22, 36], [12, 64]], 2, 'rgba(80,40,10,.45)');
  ellipse(g, 0, -92, 30, 18, 'rgba(70,34,10,.55)');
  g.restore();
  bristles(g, 0, -62, 40, 40, 90, 13, 11, 'rgba(48,24,8,.8)');
  for (const [x, y] of [[0, -90], [-12, -76], [12, -76]]) { ellipse(g, x, y, 5.5, 5.5, radial(g, x, y, 6, [[0, '#fff2b0'], [1, '#a5601a']], x - 2, y - 2)); }
  for (const s of [-1, 1]) {                                                 // the long bristles of the crown
    for (const [x, y, dx, dy] of [[16, -94, 20, -38], [30, -88, 40, -26], [10, -70, 4, -44]]) { g.strokeStyle = '#2b1507'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(s * x, y); g.quadraticCurveTo(s * (x + dx * 0.35), y + dy * 0.85, s * (x + dx), y + dy); g.stroke(); }
  }
  for (const s of [-1, 1]) {                                                 // the compound eyes
    const x = s * 80, y = -8, rx = 58, ry = 77, turn = s * -0.2;
    ellipse(g, x, y, rx + 4, ry + 4, '#3a1306', turn);
    ellipse(g, x, y, rx, ry, null, turn);
    g.save(); g.clip();
    g.fillStyle = radial(g, x, y, 90, [[0, '#ff7560'], [0.3, '#e0202c'], [0.7, '#99081a'], [1, '#470210']], x - 20 * s - 6, y - 30); g.fillRect(x - 90, y - 90, 180, 180);
    const R = 5.2, H = R * Math.sqrt(3);                                     // facets
    for (let col = -12; col <= 12; col++) for (let row = -11; row <= 11; row++) {
      const hx = x + col * R * 1.5, hy = y + row * H + (col & 1 ? H / 2 : 0);
      g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g[i ? 'lineTo' : 'moveTo'](hx + R * Math.cos(a), hy + R * Math.sin(a)); } g.closePath();
      g.strokeStyle = 'rgba(40,0,6,.5)'; g.lineWidth = 0.9; g.stroke();
      if (rand(col * 41 + row * 7 + s) > 0.8) ellipse(g, hx - 1.4, hy - 1.6, 1.4, 1.4, 'rgba(255,190,170,.5)');
    }
    g.fillStyle = radial(g, x, y, 84, [[0.55, 'rgba(0,0,0,0)'], [1, 'rgba(20,0,4,.7)']]); g.fillRect(x - 90, y - 90, 180, 180);
    g.restore();
  }
}
/** the shine on the eyes lies over the dark spots that move, so it is a picture of its own */
function paintShine(g) {
  for (const s of [-1, 1]) {
    const x = s * 80 - 20, y = -44;
    ellipse(g, x, y, 20, 28, radial(g, x, y, 28, [[0, 'rgba(255,255,255,.7)'], [0.5, 'rgba(255,255,255,.18)'], [1, 'rgba(255,255,255,0)']]), 0.45);
    ellipse(g, x - 4, y - 8, 5, 8, 'rgba(255,255,255,.85)', 0.45);
    ellipse(g, s * 80 + 24, 36, 4, 7, 'rgba(255,255,255,.28)', -0.5);
  }
}

// ---------------------------------------------------------------- thorax and abdomen, in the scene's own numbers
function paintBody(g) {
  for (const s of [-1, 1]) {                                                 // middle legs, resting on the desk
    stroke(g, [[500 + s * 90, 345], [500 + s * 215, 292], [500 + s * 300, 388]], 17, '#3a200d');
    stroke(g, [[500 + s * 90, 345], [500 + s * 215, 292], [500 + s * 300, 388]], 11, '#8d5a2a');
    stroke(g, [[500 + s * 300, 388], [500 + s * 336, 396]], 7, '#3a200d');
  }
  const abdomen = () => ellipse(g, 500, 402, 112, 112, null);
  abdomen(); g.fillStyle = radial(g, 500, 402, 125, [[0, '#d59a4a'], [0.7, '#8c5522'], [1, '#3e220c']], 470, 370); g.fill();
  g.save(); abdomen(); g.clip();
  for (const y of [352, 392, 432]) stroke(g, [[380, y - 14], [500, y + 12], [620, y - 14]], 17, 'rgba(30,14,4,.82)');
  g.restore();
  const thorax = () => ellipse(g, 500, 318, 138, 102, null);
  thorax(); g.fillStyle = radial(g, 500, 318, 150, [[0, '#cf9250'], [0.6, '#8a5527'], [1, '#34190a']], 465, 262); g.fill();
  g.save(); thorax(); g.clip();
  for (const x of [-46, 0, 46]) stroke(g, [[500 + x * 0.8, 225], [500 + x * 1.15, 410]], x ? 15 : 8, 'rgba(48,22,6,.4)');
  g.restore();
  bristles(g, 500, 300, 130, 92, 190, 17, 3000, 'rgba(32,16,5,.75)');
}

// ---------------------------------------------------------------- a wing, hinge at 0, 0, hanging down
function paintWing(g) {
  const edge = () => { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(34, 20, 66, 130, 58, 230); g.bezierCurveTo(52, 300, 6, 332, -20, 296); g.bezierCurveTo(-58, 240, -52, 110, 0, 0); g.closePath(); };
  edge(); const f = g.createLinearGradient(-50, 20, 60, 300);
  f.addColorStop(0, 'rgba(255,236,214,.30)'); f.addColorStop(0.4, 'rgba(176,214,255,.22)'); f.addColorStop(0.7, 'rgba(228,176,255,.20)'); f.addColorStop(1, 'rgba(168,255,224,.24)');
  g.fillStyle = f; g.fill();
  g.strokeStyle = 'rgba(255,240,225,.55)'; g.lineWidth = 2.4; g.stroke();
  const vein = (pts, w) => { g.strokeStyle = 'rgba(255,226,196,.45)'; g.lineWidth = w; g.beginPath(); g.moveTo(0, 4); g.bezierCurveTo(...pts); g.stroke(); };
  vein([24, 40, 50, 130, 54, 214], 2.2); vein([14, 70, 34, 190, 30, 300], 2); vein([2, 80, 4, 200, -6, 305], 1.8); vein([-14, 70, -34, 180, -40, 258], 1.6); vein([-20, 40, -48, 100, -46, 165], 1.3);
  stroke(g, [[24, 170], [3, 182]], 1.4, 'rgba(255,226,196,.4)'); stroke(g, [[2, 232], [-33, 218]], 1.4, 'rgba(255,226,196,.4)');
}

// ---------------------------------------------------------------- the desk
const PLATTER = [{ x: 215, y: 482 }, { x: 785, y: 482 }];
const RX = 148, RY = 66;
function paintDesk(g) {
  g.beginPath(); g.moveTo(58, 396); g.lineTo(942, 396); g.lineTo(994, 570); g.lineTo(6, 570); g.closePath();
  const top = g.createLinearGradient(0, 396, 0, 570); top.addColorStop(0, '#26242f'); top.addColorStop(1, '#100f15');
  g.fillStyle = top; g.fill(); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1.5; g.stroke();
  const front = g.createLinearGradient(0, 570, 0, 600); front.addColorStop(0, '#15141b'); front.addColorStop(1, '#050507');
  g.fillStyle = front; g.fillRect(6, 570, 988, 30);
  PLATTER.forEach(({ x, y }, i) => {
    ellipse(g, x, y + 9, RX + 6, RY + 4, 'rgba(0,0,0,.55)');
    ellipse(g, x, y + 3, RX, RY, '#4a4a56'); ellipse(g, x, y, RX, RY, radial(g, x, y, RX, [[0.8, '#2a2a33'], [0.93, '#8d8d9c'], [1, '#3b3b46']]));
    ellipse(g, x, y, RX - 12, RY - 6, '#0b0b0e');
    for (let r = 0.86; r > 0.36; r -= 0.07) { ellipse(g, x, y, (RX - 12) * r, (RY - 6) * r, null); g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; g.stroke(); }
    ellipse(g, x, y, 46, 20, DECK_COLOURS[i]);
    ellipse(g, x, y, 5, 2.4, '#e9e9f2');
    for (let d = 0; d < 40; d++) { const a = (d / 40) * TAU; ellipse(g, x + Math.cos(a) * (RX - 5), y + Math.sin(a) * (RY - 2.5), 1.6, 1, 'rgba(255,255,255,.45)'); }
  });
  box(g, 388, 402, 224, 164, 12, '#07070a');
  box(g, 392, 405, 216, 158, 10, '#1a1922');
  for (const x of [448, 552]) { box(g, x - 3, 462, 6, 76, 3, '#050507'); for (let k = 0; k <= 4; k++) stroke(g, [[x - 14, 466 + k * 17], [x - 8, 466 + k * 17]], 1, 'rgba(255,255,255,.3)'); }
  box(g, 448, 549, 104, 6, 3, '#050507');
  g.fillStyle = 'rgba(255,255,255,.4)'; g.font = '600 9px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText('HI-PASS', 500, 440); g.fillText('A', 436, 556); g.fillText('B', 564, 556);
}

// ---------------------------------------------------------------- moving parts
/** a two-bone leg from the hip to the ankle, the knee out to the side, then the foot down to where it touches */
function leg(g, hip, tip, side) {
  const A = 132, B = 150, ankle = [tip[0] - side * 4, tip[1] - 30];
  let dx = ankle[0] - hip[0], dy = ankle[1] - hip[1];
  const d = clamp(Math.hypot(dx, dy), Math.abs(A - B) + 1, A + B - 1), a = Math.atan2(dy, dx), bend = Math.acos(clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1));
  const knee = [hip[0] + Math.cos(a - side * bend) * A, hip[1] + Math.sin(a - side * bend) * A];
  const end = [hip[0] + Math.cos(a) * d, hip[1] + Math.sin(a) * d];
  const toe = [(end[0] + tip[0]) / 2 + side * 7, (end[1] + tip[1]) / 2 - 2];
  const parts = [[[hip, knee], 24], [[knee, end], 16], [[end, toe], 10], [[toe, tip], 7]];
  for (const [p, w] of parts) stroke(g, p, w + 4, '#2c1608');
  for (const [p, w] of parts) { stroke(g, p, w, '#9c6430'); stroke(g, [[p[0][0] - 2, p[0][1] - 2], [p[1][0] - 2, p[1][1] - 2]], w * 0.32, 'rgba(255,214,150,.55)'); }
  g.strokeStyle = 'rgba(40,20,6,.85)'; g.lineWidth = 1.4;
  for (const [from, to] of [[hip, knee], [knee, end]]) {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, nx = (-(to[1] - from[1]) / len) * side, ny = ((to[0] - from[0]) / len) * side;
    for (let k = 1; k < 8; k++) { const u = k / 8, x = from[0] + (to[0] - from[0]) * u, y = from[1] + (to[1] - from[1]) * u; g.beginPath(); g.moveTo(x + nx * 8, y + ny * 8); g.lineTo(x + nx * 17, y + ny * 17 + 5); g.stroke(); }
  }
  ellipse(g, knee[0], knee[1], 12, 12, '#7c4c20');
  for (const k of [-1, 1]) { g.strokeStyle = '#1d0e04'; g.lineWidth = 3; g.beginPath(); g.moveTo(tip[0], tip[1]); g.quadraticCurveTo(tip[0] + k * 9, tip[1] + 1, tip[0] + k * 10, tip[1] + 8); g.stroke(); }
}

function antenna(g, side, level, now, perk) {
  const shake = level * Math.sin(now / 19 + side) * 2.4, x = side * 15, y = -20;
  ellipse(g, x, y, 9, 8, '#8f5826');
  ellipse(g, x + side * 5, y + 7, 8, 8, '#a7692f');
  g.save(); g.translate(x + side * 9, y + 12); g.rotate(side * (-0.5 - 0.25 * perk) + shake * 0.02);
  ellipse(g, 0, 17, 9.5, 19, radial(g, 0, 17, 20, [[0, '#e5a65a'], [1, '#7d4818']], -3, 8));
  const tip = [side * (44 + 10 * perk) + shake, -30 - 20 * perk + shake], mid = [side * 26, 2 - 8 * perk];
  g.strokeStyle = '#5b3212'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(side * 4, 14); g.quadraticCurveTo(mid[0], mid[1], tip[0], tip[1]); g.stroke();
  g.lineWidth = 1.1;
  for (let k = 1; k <= 7; k++) {                                              // the feathery arista
    const u = k / 8, px = (1 - u) ** 2 * side * 4 + 2 * (1 - u) * u * mid[0] + u * u * tip[0], py = (1 - u) ** 2 * 14 + 2 * (1 - u) * u * mid[1] + u * u * tip[1], l = 15 * (1 - u * 0.5);
    g.beginPath(); g.moveTo(px, py); g.lineTo(px - side * l * 0.35 + shake * u, py - l); g.moveTo(px, py); g.lineTo(px + side * l * 0.85, py + l * 0.1 + shake * u); g.stroke();
  }
  g.restore();
}

function headphones(g, levels) {
  g.lineCap = 'round';
  g.strokeStyle = '#0d0d12'; g.lineWidth = 22; g.beginPath(); g.moveTo(-146, -6); g.bezierCurveTo(-150, -168, 150, -168, 146, -6); g.stroke();
  g.strokeStyle = '#34343f'; g.lineWidth = 9; g.beginPath(); g.moveTo(-142, -28); g.bezierCurveTo(-132, -160, 132, -160, 142, -28); g.stroke();
  for (const [i, s] of [[0, -1], [1, 1]]) {
    const x = s * 148, glow = clamp(levels[i], 0, 1);
    box(g, x - 22, -50, 44, 100, 20, '#0d0d12');
    box(g, x - 15, -42, 30, 84, 14, '#23232d');
    g.save(); g.globalAlpha = 0.25 + 0.75 * glow; g.strokeStyle = DECK_COLOURS[i]; g.lineWidth = 4; g.shadowColor = DECK_COLOURS[i]; g.shadowBlur = 6 + 22 * glow;
    ellipse(g, x, 0, 9, 25 + 5 * glow, null); g.stroke(); g.restore();
  }
}

function proboscis(g, reach) {
  stroke(g, [[0, 68], [0, 84 + 10 * reach]], 18, '#7b4819');
  stroke(g, [[0, 70], [0, 82 + 10 * reach]], 11, '#c4874a');
  ellipse(g, -8, 90 + 10 * reach, 10, 7, '#a8682f', -0.35); ellipse(g, 8, 90 + 10 * reach, 10, 7, '#a8682f', 0.35);
  for (const s of [-1, 1]) { stroke(g, [[s * 17, 64], [s * 27, 86]], 6, '#6d3f16'); ellipse(g, s * 28, 88, 5, 7, '#8f5826', s * -0.5); }
}

// ---------------------------------------------------------------- the whole scene
export class FlyArt {
  constructor() { this.k = 0; this.pics = null; this.feet = null; this.last = 0; }

  build(k) {
    this.k = k;
    this.pics = {
      head: picture(-160, -150, 320, 260, k, paintHead),
      shine: picture(-160, -110, 320, 190, k, paintShine),
      body: picture(150, 200, 700, 320, k, paintBody),
      wing: picture(-75, -8, 150, 350, k, paintWing),
      desk: picture(0, 390, 1000, 210, k, paintDesk),
    };
  }

  /**
   * v: { decks: [{on, level 0..1, vol, hp 0..1, spin (s), progress 0..1, name}], cf 0..1, count (beat of the bar 0..3, or null),
   *      bounce 0..1, tap 0..1, legs: [{mode: 'tap' | 'fader' | 'cue' | 'rest'}], wings: [{flick, push}], look -1..1, accent css, calm }
   */
  draw(canvas, v, now) {
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const g = canvas.getContext('2d'), u = Math.min(W / SCENE.w, H / SCENE.h);
    if (!this.pics || Math.abs(u / this.k - 1) > 0.12) this.build(u);
    const dt = Math.min(100, now - (this.last || now)); this.last = now;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    g.setTransform(u, 0, 0, u, (W - SCENE.w * u) / 2, H - SCENE.h * u);
    const P = this.pics, bob = v.calm ? 0 : v.bounce;

    g.fillStyle = radial(g, 500, 260, 340, [[0, 'rgba(6,3,14,.72)'], [1, 'rgba(6,3,14,0)']]); g.fillRect(150, 0, 700, 420);     // so the fly stands out from the lights

    // wings behind everything
    for (const [i, s] of [[0, -1], [1, 1]]) {
      const w = v.wings[i], buzz = w.push ? Math.sin(now / 16) : 0;
      const angle = -s * (1.18 + 1.05 * w.flick + (w.push ? 0.7 + 0.12 * buzz : 0));
      const copies = w.push ? 3 : 1;
      for (let c = copies - 1; c >= 0; c--) {
        g.save(); g.translate(500 + s * 78, 292 + bob * 5); g.rotate(angle + s * c * 0.13 * Math.abs(buzz)); g.scale(s, 1);
        g.globalAlpha = c ? 0.35 : 1;
        if (w.flick > 0.05 || w.push) { g.shadowColor = w.push < 0 ? '#ffae40' : DECK_COLOURS[i]; g.shadowBlur = 34; }
        put(g, P.wing);
        g.restore();
      }
    }
    put(g, P.body, 0, bob * 5);

    // head
    const hx = 500 + v.look * 9, hy = 218 + bob * 15;
    g.save(); g.translate(hx, hy); g.rotate(v.look * 0.05);
    proboscis(g, v.tap);
    put(g, P.head);
    for (const s of [-1, 1]) ellipse(g, s * 80 + v.look * 17, -2, 15, 21, radial(g, s * 80 + v.look * 17, -2, 22, [[0, 'rgba(16,0,4,.9)'], [1, 'rgba(60,0,8,0)']]));      // pseudopupils
    put(g, P.shine);
    for (const [i, s] of [[0, -1], [1, 1]]) antenna(g, s, v.decks[i].level, now, v.decks[i].level);
    headphones(g, [v.decks[0].level, v.decks[1].level]);
    g.restore();

    put(g, P.desk);
    this.decks(g, v, now);

    // front legs, over the desk
    const targets = v.legs.map((l, i) => this.foot(v, i, l.mode, now));
    if (!this.feet) this.feet = targets.map((t) => t.slice());
    const ease = 1 - Math.exp(-dt / 70);
    targets.forEach((t, i) => { this.feet[i][0] += (t[0] - this.feet[i][0]) * ease; this.feet[i][1] += (t[1] - this.feet[i][1]) * (v.legs[i].mode === 'tap' ? 1 - Math.exp(-dt / 25) : ease); });
    for (const [i, s] of [[0, -1], [1, 1]]) leg(g, [500 + s * 84, 336 + bob * 6], this.feet[i], s);

    // the light strip along the front
    g.save(); g.shadowColor = v.accent; g.shadowBlur = 16; g.globalAlpha = 0.45 + 0.55 * v.bounce; g.fillStyle = v.accent; g.fillRect(40, 581, 920, 3); g.restore();
  }

  foot(v, i, mode, now) {
    const s = i ? 1 : -1, p = PLATTER[i];
    if (mode === 'fader') return [i ? 567 : 433, 536 - 70 * v.decks[i].vol];      // (beside the cap, so the knobs stay in view)
    if (mode === 'tap') return [p.x - s * 78, p.y - 24 - 34 * (1 - v.tap)];
    if (mode === 'cue') return [p.x - s * 40 + Math.sin(now / 150) * 16, p.y - 30];
    return [500 + s * 168, 424];
  }

  decks(g, v, now) {
    v.decks.forEach((d, i) => {
      const p = PLATTER[i], s = i ? 1 : -1, colour = DECK_COLOURS[i];
      if (d.level > 0.02) { g.save(); g.globalAlpha = clamp(d.level * (0.5 + v.bounce), 0, 0.9); g.strokeStyle = colour; g.lineWidth = 4; g.shadowColor = colour; g.shadowBlur = 18; ellipse(g, p.x, p.y, RX + 3, RY + 2, null); g.stroke(); g.restore(); }
      const a = d.spin * 3.49;                                               // 33 1/3 turns a minute
      for (const k of [0, Math.PI]) { g.beginPath(); g.moveTo(p.x, p.y); g.ellipse(p.x, p.y, RX - 16, RY - 8, 0, a + k - 0.2, a + k + 0.2); g.closePath(); g.fillStyle = 'rgba(255,255,255,.055)'; g.fill(); }
      stroke(g, [[p.x + Math.cos(a) * 12, p.y + Math.sin(a) * 5], [p.x + Math.cos(a) * 42, p.y + Math.sin(a) * 18]], 4, '#fff');
      // the arm rides inwards as the record plays
      const r = 0.92 - 0.5 * (d.on ? d.progress : 0), needle = d.on ? [p.x + s * (RX - 14) * r * 0.82, p.y + (RY - 7) * r * 0.55] : [p.x + s * 168, p.y + 30];
      const pivot = [p.x + s * 160, p.y - 54];
      ellipse(g, pivot[0], pivot[1], 17, 10, '#3d3d48'); ellipse(g, pivot[0], pivot[1] - 3, 11, 6.5, '#b9b9c6');
      stroke(g, [pivot, [pivot[0] + s * 4, needle[1] - 18], needle], 6, '#c9c9d6');
      box(g, needle[0] - 8, needle[1] - 6, 16, 11, 3, '#e9e9f2');
    });
    // mixer
    v.decks.forEach((d, i) => {
      const x = i ? 552 : 448, colour = DECK_COLOURS[i];
      const turn = (-0.75 + 1.5 * d.hp) * Math.PI;
      ellipse(g, x, 429, 19, 19, '#060608'); ellipse(g, x, 427, 16, 16, radial(g, x, 427, 18, [[0, '#6a6a78'], [1, '#24242d']], x - 5, 421));
      g.strokeStyle = colour; g.lineWidth = 3; g.beginPath(); g.arc(x, 427, 22, Math.PI * 0.75, Math.PI * 0.75 + d.hp * Math.PI * 1.5); g.stroke();
      stroke(g, [[x, 427], [x + Math.sin(turn) * 13, 427 - Math.cos(turn) * 13]], 3, '#fff');
      const y = 538 - 70 * d.vol;
      box(g, x - 2.5, y, 5, 540 - y, 2, colour);
      box(g, x - 15, y - 6, 30, 13, 4, '#e7e7f0'); box(g, x - 15, y - 1, 30, 3, 1, colour);
      const lamps = 9, lit = Math.round(d.level * lamps);
      for (let k = 0; k < lamps; k++) box(g, i ? 576 : 414, 530 - k * 9, 10, 6, 2, k < lit ? (k > 6 ? '#ff5a4a' : k > 4 ? '#ffd24a' : '#4dffa0') : 'rgba(255,255,255,.09)');
    });
    for (let k = 0; k < 4; k++) {
      const on = v.count === k, x = 482 + k * 12;
      g.save(); if (on) { g.shadowColor = k ? '#fff' : v.accent; g.shadowBlur = 12; }
      ellipse(g, x, 416, k ? 3.6 : 4.8, k ? 3.6 : 4.8, on ? (k ? '#fff' : v.accent) : 'rgba(255,255,255,.16)');
      g.restore();
    }
    box(g, 450 + 88 * v.cf, 544, 12, 17, 3, '#e7e7f0');
  }
}
