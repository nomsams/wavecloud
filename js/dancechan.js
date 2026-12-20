// The anime character: big shiny eyes, twin tails, cat-ear headphones and a frilly stage dress. Drawing only: the body is
// js/dancerig.js and the moves are js/dancemoves.js, shared with every other character.
import { drawHand, hemPoint, legCover, legOrder } from './dancerig.js';

const TAU = Math.PI * 2;
const INK = '#4b2438', SKIN = '#ffe4d4', SKIN_SHADE = '#f4b9a6', WHITE = '#fffafc';

const css = ([r, g, b], a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
const blend = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);

/** hair, eyes and dress follow the colour of the app; a colourless app colour gives silver lavender hair */
function palette(accent) {
  const grey = Math.max(...accent) - Math.min(...accent) < 30;
  const base = grey ? [168, 160, 214] : accent;
  return {
    main: css(base), deep: css(blend(base, [60, 10, 50], 0.4)), soft: css(blend(base, [255, 255, 255], 0.55)),
    hair: css(blend(base, [255, 255, 255], 0.56)), hairLow: css(blend(base, [255, 255, 255], 0.2)), hairHigh: css(blend(base, [255, 255, 255], 0.86)),
    irisTop: css(blend(base, [40, 0, 40], 0.6)), irisLow: css(blend(base, [255, 255, 255], 0.35)),
  };
}

const oval = (c, x, y, rx, ry, fill, line = 0, rot = 0) => {
  c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU);
  if (line) { c.lineWidth = line * 2; c.strokeStyle = INK; c.stroke(); }
  c.fillStyle = fill; c.fill();
};
const shape = (c, fill, path, line = 2.2) => { c.beginPath(); path(); c.closePath(); c.lineJoin = 'round'; if (line) { c.lineWidth = line * 2; c.strokeStyle = INK; c.stroke(); } c.fillStyle = fill; c.fill(); };
const stroke = (c, colour, width, path) => { c.beginPath(); path(); c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = colour; c.stroke(); };
const limb = (c, pts, width, colour) => { for (const [w, s] of [[width + 4, INK], [width, colour]]) stroke(c, s, w, () => { c.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) c.lineTo(p.x, p.y); }); };

function heart(c, x, y, r, fill) {
  c.beginPath(); c.moveTo(x, y + r * 0.9);
  c.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.8, y - r * 1.25, x, y - r * 0.4);
  c.bezierCurveTo(x + r * 0.8, y - r * 1.25, x + r * 1.5, y - r * 0.1, x, y + r * 0.9);
  c.fillStyle = fill; c.fill();
}
function sparkle(c, x, y, r, fill) {
  c.beginPath(); c.moveTo(x, y - r);
  for (const [px, py] of [[r, 0], [0, r], [-r, 0], [0, -r]]) c.quadraticCurveTo(x, y, x + px, y + py);
  c.fillStyle = fill; c.fill();
}
function bow(c, x, y, s, colour, tails = true) {
  if (tails) for (const side of [-1, 1]) shape(c, colour, () => { c.moveTo(x + side * 2 * s, y); c.lineTo(x + side * 11 * s, y + 17 * s); c.lineTo(x + side * 3 * s, y + 14 * s); }, 1.6);
  for (const side of [-1, 1]) shape(c, colour, () => { c.moveTo(x, y); c.bezierCurveTo(x + side * 9 * s, y - 13 * s, x + side * 20 * s, y - 9 * s, x + side * 15 * s, y); c.bezierCurveTo(x + side * 20 * s, y + 9 * s, x + side * 9 * s, y + 11 * s, x, y); }, 1.8);
  oval(c, x, y, 4 * s, 4.6 * s, colour, 1.6);
}

function eye(c, x, y, side, col, how) {
  if (how !== 'open') {
    const up = how === 'happy';
    stroke(c, INK, 4, () => { if (up) { c.moveTo(x - 11, y + 5); c.quadraticCurveTo(x, y - 11, x + 11, y + 5); } else { c.moveTo(x - 11, y - 1); c.quadraticCurveTo(x, y + 9, x + 11, y - 1); } });
    stroke(c, INK, 2.2, () => { c.moveTo(x + side * 10, up ? y + 3 : y + 1); c.lineTo(x + side * 16, up ? y + 1 : y + 3); });
    return;
  }
  oval(c, x, y + 1, 12.5, 15.5, WHITE);
  const g = c.createLinearGradient(0, y - 13, 0, y + 15);
  g.addColorStop(0, col.irisTop); g.addColorStop(0.55, col.main); g.addColorStop(1, col.irisLow);
  oval(c, x - side * 0.5, y + 2, 10.5, 14, g);
  oval(c, x - side * 0.5, y + 2, 4.8, 7, col.irisTop);
  oval(c, x - 3.8, y - 5, 4.4, 5.2, WHITE, 0, -0.35);                  // the two catch lights anime eyes live from
  oval(c, x + 4, y + 8, 2.2, 2.4, WHITE);
  sparkle(c, x + 4.5, y - 3.5, 3, WHITE);
  stroke(c, INK, 5, () => { c.moveTo(x - 13.5, y - 7); c.quadraticCurveTo(x, y - 20, x + 13.5, y - 7); });      // lashes
  stroke(c, INK, 3, () => { c.moveTo(x + side * 12, y - 9); c.lineTo(x + side * 18, y - 12); c.moveTo(x + side * 13, y - 5); c.lineTo(x + side * 17, y - 5); });
  stroke(c, INK, 1.4, () => { c.moveTo(x - 6, y + 17); c.quadraticCurveTo(x, y + 19, x + 6, y + 17); });
}

/** hearts and sparkles around her while the music plays */
function charms(c, beat, col) {
  const pulse = (k) => 0.45 + 0.55 * Math.pow((Math.cos(TAU * (beat - k)) + 1) / 2, 2);
  for (const [i, [x, y, r]] of [[-112, -232, 11], [110, -168, 8], [-104, -92, 7], [96, -278, 9]].entries()) { const u = pulse(i * 0.5); sparkle(c, x, y, r * (0.6 + u * 0.7), `rgba(255,255,255,${(0.35 + 0.6 * u).toFixed(2)})`); }
  for (const [side, off] of [[-1, 0], [1, 2]]) {
    const q = ((((beat + off) / 4) % 1) + 1) % 1;
    c.globalAlpha = Math.sin(Math.PI * q) * 0.9;
    heart(c, side * (92 + 12 * Math.sin(q * 9)), -110 - 130 * q, 7 + 3 * q, col.main);
    c.globalAlpha = 1;
  }
}

/** hearts and sparkles, behind her */
function behind(c, p, accent, { beat = null } = {}) {
  if (beat != null) charms(c, beat, palette(accent));
}

function draw(c, rig, p, accent, { ponytail = 0, blink = false, beat = null, cloth = null } = {}) {
  const col = palette(accent);
  const wink = beat != null && (((beat % 16) + 16) % 16) >= 14;       // a wink at the end of every fourth bar
  const { head, tilt: a, at } = rig;

  // twin tails and the hair behind the head
  c.save(); c.translate(head.x, head.y); c.rotate(a);
  for (const side of [-1, 1]) {
    c.save(); c.translate(side * 45, -26); c.scale(side, 1); c.rotate(-0.1 + side * ponytail * 0.9);
    const g = c.createLinearGradient(0, 0, 20, 130); g.addColorStop(0, col.hair); g.addColorStop(1, col.hairLow);
    shape(c, g, () => { c.moveTo(-4, -10); c.bezierCurveTo(44, -16, 74, 26, 62, 78); c.bezierCurveTo(56, 104, 62, 118, 76, 130); c.bezierCurveTo(46, 134, 34, 112, 36, 92); c.bezierCurveTo(28, 108, 14, 112, 6, 108); c.bezierCurveTo(24, 86, 20, 60, 14, 44); c.bezierCurveTo(8, 28, -4, 20, -6, 10); });
    stroke(c, col.hairHigh, 5, () => { c.moveTo(24, 2); c.bezierCurveTo(48, 18, 54, 42, 48, 66); });
    c.restore();
  }
  shape(c, col.hairLow, () => { c.moveTo(-55, 0); c.bezierCurveTo(-62, -70, 62, -70, 55, 0); c.bezierCurveTo(60, 30, 54, 46, 42, 52); c.lineTo(-42, 52); c.bezierCurveTo(-54, 46, -60, 30, -55, 0); });
  c.restore();

  // legs: knee socks and strap shoes
  for (const { root, knee, foot, toe, heel, pivot } of legOrder(rig)) {
    const leg = { joint: knee, end: foot };
    limb(c, [root, leg.joint, leg.end], 14, SKIN);
    limb(c, [leg.joint, leg.end], 14, WHITE);
    stroke(c, col.main, 4, () => { c.moveTo(leg.joint.x - 7, leg.joint.y + 2); c.lineTo(leg.joint.x + 7, leg.joint.y + 2); });
    c.save(); c.translate(leg.end.x + toe * 5, leg.end.y + 5); c.rotate(toe * 0.75 * heel + pivot * 0.25);
    oval(c, 0, 0, 15, 10.5, col.deep, 2.2);
    oval(c, -toe * 3, -3.5, 7, 3, 'rgba(255,255,255,.35)');
    c.restore();
    stroke(c, WHITE, 3, () => { c.moveTo(leg.end.x - 7, leg.end.y + 1); c.lineTo(leg.end.x + 7, leg.end.y + 1); });
  }

  // frilly skirt, blouse, big bow
  // the hem swings with the hips (js/dancecloth.js): every point of it is moved by what the cloth says at its place along the hem
  // and it stays over the legs: a hip thrown to one side or a leg spread or kicked out pushes the hem out instead of poking through it
  const hem = (up, side, k, cover, w = 45) => hemPoint(rig, up, side, side / w, cloth, k, cover);          // w: the half width of this frill, so its corner is at u = 1
  // every point of the skirt is kept over the legs at its own height, the sides too (a thigh thrown out under a leaning skirt used to show beside it)
  const cov = (y) => legCover(rig, y, 9);
  // the point of a side of a frill, a fraction f of the way down from its top to its hem (s: -1 left, 1 right)
  const sideAt = (top, wTop, bottom, wBottom, k, s, f) => hemPoint(rig, top + (bottom - top) * f, s * (wTop + (wBottom - wTop) * f), s, cloth, k * f, cov);
  const frill = (top, wTop, bottom, wBottom, colour, k = 1) => shape(c, colour, () => {
    const l = at(top, -wTop), r = at(top, wTop); c.moveTo(l.x, l.y); c.lineTo(r.x, r.y);
    const n = 6;
    for (const f of [0.35, 0.7]) { const q = sideAt(top, wTop, bottom, wBottom, k, 1, f); c.lineTo(q.x, q.y); }
    const edge = hem(bottom, wBottom, k, cov, wBottom); c.lineTo(edge.x, edge.y);
    for (let i = 1; i <= n; i++) { const mid = hem(bottom - 9, wBottom - ((i - 0.5) / n) * 2 * wBottom, k, cov, wBottom), end = hem(bottom, wBottom - (i / n) * 2 * wBottom, k, cov, wBottom); c.quadraticCurveTo(mid.x, mid.y, end.x, end.y); }
    for (const f of [0.7, 0.35]) { const q = sideAt(top, wTop, bottom, wBottom, k, -1, f); c.lineTo(q.x, q.y); }
  });
  // short: the lowest edge of the frill falls halfway between the hip and the knee (a thigh is 44 long, the frill bulges a few units below its hem)
  frill(10, 17, -17, 43, WHITE);
  frill(14, 17, -9, 38, col.main, 0.8);
  {                                                                                    // the white line across the skirt runs from side to side of the coloured frill, so it swings and leans with it
    const f = (14 + 1) / 23, inset = (p, q) => ({ x: p.x + (q.x - p.x) * 0.1, y: p.y + (q.y - p.y) * 0.1 });
    const l = sideAt(14, 17, -9, 38, 0.8, -1, f), r = sideAt(14, 17, -9, 38, 0.8, 1, f), m = at(-4, 0), m0 = at(-1, 0), cx = (l.x + r.x) / 2 + m.x - m0.x, cy = (l.y + r.y) / 2 + m.y - m0.y;
    const a = inset(l, r), b = inset(r, l);
    stroke(c, WHITE, 3, () => { c.moveTo(a.x, a.y); c.quadraticCurveTo(cx, cy, b.x, b.y); });
  }
  const poly = (colour, pts, line) => shape(c, colour, () => pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))), line);
  const [sl, sr] = rig.shrug;
  poly(WHITE, [at(50 + sl, -16), at(53 + (sl + sr) / 4, 0), at(50 + sr, 16), at(12, 17), at(12, -17)]);
  poly(col.deep, [at(18, -17.5), at(18, 17.5), at(11, 18), at(11, -18)], 1.6);
  poly(col.soft, [at(51 + sl, -17), at(53, -4), at(40, 0), at(53, 4), at(51 + sr, 17), at(36 + sr / 2, 8), at(36 + sl / 2, -8)], 1.6);
  { const k = at(35, 0); bow(c, k.x, k.y, 1, col.main); heart(c, k.x, k.y, 3, WHITE); }

  // head
  c.save(); c.translate(head.x, head.y); c.rotate(a);
  shape(c, SKIN, () => { c.moveTo(-49, -4); c.bezierCurveTo(-49, -54, 49, -54, 49, -4); c.bezierCurveTo(49, 26, 30, 45, 0, 47); c.bezierCurveTo(-30, 45, -49, 26, -49, -4); });
  c.save(); c.translate(rig.face * 10, 0);              // her face turns with her
  for (const side of [-1, 1]) {
    const g = c.createRadialGradient(side * 32, 26, 0, side * 32, 26, 13); g.addColorStop(0, 'rgba(255,92,128,.62)'); g.addColorStop(1, 'rgba(255,92,128,0)');
    oval(c, side * 32, 26, 13, 8, g);
    for (let k = 0; k < 3; k++) stroke(c, 'rgba(214,60,100,.7)', 1.5, () => { c.moveTo(side * 32 - 7 + k * 6, 29); c.lineTo(side * 32 - 3 + k * 6, 23); });
  }
  const shut = blink ? 'shut' : p.happy > 0.5 ? 'happy' : 'open';
  eye(c, -22, 10, -1, col, shut);
  eye(c, 22, 10, 1, col, wink && !blink ? 'happy' : shut);
  stroke(c, SKIN_SHADE, 2, () => { c.moveTo(-1, 25); c.lineTo(1.5, 26); });
  if (p.mouth > 0.55) {
    shape(c, '#a02b50', () => { c.moveTo(-8, 31); c.quadraticCurveTo(0, 33, 8, 31); c.quadraticCurveTo(6, 44, 0, 43); c.quadraticCurveTo(-6, 44, -8, 31); }, 1.5);
    oval(c, 0, 39.5, 4.5, 2.6, '#ff8ba5');
  } else stroke(c, INK, 2.4, () => { c.moveTo(-9, 32); c.quadraticCurveTo(-5, 38, 0, 33); c.quadraticCurveTo(5, 38, 9, 32); });      // the little cat mouth
  c.restore();
  // fringe, side locks, the one hair that stands up
  for (const side of [-1, 1]) shape(c, col.hair, () => { c.moveTo(side * 36, -22); c.bezierCurveTo(side * 56, -14, side * 58, 22, side * 46, 54); c.bezierCurveTo(side * 46, 30, side * 40, 20, side * 38, 8); });
  shape(c, col.hair, () => {
    c.moveTo(-53, 8); c.bezierCurveTo(-64, -68, 64, -68, 53, 8);
    c.quadraticCurveTo(42, -6, 40, -20); c.quadraticCurveTo(36, -6, 24, -3); c.quadraticCurveTo(26, -14, 19, -23);
    c.quadraticCurveTo(12, -4, -3, 1); c.quadraticCurveTo(1, -12, -5, -23); c.quadraticCurveTo(-14, -6, -29, -4); c.quadraticCurveTo(-27, -14, -31, -22);
    c.quadraticCurveTo(-42, -10, -53, 8);
  });
  stroke(c, col.hairHigh, 6, () => { c.arc(0, -2, 38, Math.PI * 1.2, Math.PI * 1.36); });
  stroke(c, col.hairHigh, 6, () => { c.arc(0, -2, 38, Math.PI * 1.41, Math.PI * 1.45); });
  stroke(c, col.hairHigh, 6, () => { c.arc(0, -2, 38, Math.PI * 1.62, Math.PI * 1.74); });
  c.save(); c.translate(2, -50); c.rotate(ponytail * 0.8);
  stroke(c, INK, 8, () => { c.moveTo(0, 4); c.bezierCurveTo(-4, -24, 18, -30, 26, -18); });
  stroke(c, col.hair, 4.5, () => { c.moveTo(0, 4); c.bezierCurveTo(-4, -24, 18, -30, 26, -18); });
  c.restore();
  // cat-ear headphones
  stroke(c, INK, 11, () => c.arc(0, 0, 55, Math.PI * 1.08, Math.PI * 1.92));
  stroke(c, WHITE, 6, () => c.arc(0, 0, 55, Math.PI * 1.08, Math.PI * 1.92));
  for (const side of [-1, 1]) {
    c.save(); c.rotate(side * 0.66); c.translate(0, -55);
    shape(c, WHITE, () => { c.moveTo(-17, 2); c.quadraticCurveTo(-6, -22, 1, -27); c.quadraticCurveTo(11, -18, 17, 2); });
    shape(c, col.main, () => { c.moveTo(-9, -1); c.quadraticCurveTo(-3, -14, 1, -18); c.quadraticCurveTo(7, -11, 10, -1); }, 0);
    c.restore();
    oval(c, side * 53, 9, 12, 18, WHITE, 2.4); oval(c, side * 55, 9, 8, 13, col.main);
    heart(c, side * 55, 9, 4.5, WHITE);
    bow(c, side * 45, -31, 0.75, col.main, false);
  }
  c.restore();

  // arms with puffy sleeves, in front so raised hands show
  rig.props();
  // the arm that reaches furthest across the body is drawn last, so its forearm and hand stay in front of the other arm's shoulder and sleeve
  const across = (a) => (a.hand.x - a.shoulder.x) * -a.side, order = [...rig.arms].sort((a, b) => across(a) - across(b));
  for (const arm of order) {
    const { shoulder: root, elbow, hand } = arm;
    limb(c, [root, elbow, hand], 10, SKIN);
    const puff = { x: root.x + (elbow.x - root.x) * 0.22, y: root.y + (elbow.y - root.y) * 0.22 };
    oval(c, puff.x, puff.y, 11, 11, WHITE, 2.2);
    stroke(c, col.main, 3, () => c.arc(puff.x, puff.y, 7, 0.2, Math.PI * 0.9));
    const cuff = { x: elbow.x + (hand.x - elbow.x) * 0.72, y: elbow.y + (hand.y - elbow.y) * 0.72 };
    limb(c, [cuff, { x: cuff.x + (hand.x - cuff.x) * 0.25, y: cuff.y + (hand.y - cuff.y) * 0.25 }], 11, col.main);
  }
  for (const arm of rig.arms) drawHand(c, arm, 8, SKIN, INK);          // both hands last: an arm reaching across never goes under the other shoulder
}

export const CHAN = {
  name: 'Kawaii anime',
  body: { stand: 96, torso: 54, head: 50, hipHalf: 11, thigh: 44, shin: 44, ankle: 9, footSpread: 0.9, shoulderAt: 43, shoulderHalf: 16, upper: 33, fore: 31, reach: 1, ear: [55, 14], crown: [26, 52] },
  behind,
  draw,
  skirt: true,                                  // wears a skirt that swings (js/dancecloth.js)
};
