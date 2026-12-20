// The classic character (the first look): dark bob with a side ponytail, hoodie and skirt. Drawing only: the body is js/dancerig.js and
// the moves are js/dancemoves.js. Drawing space: the feet stand at (0, 0), y grows downwards, she is about 290 units tall.
import { drawHand, hemPoint, legCover, legOrder } from './dancerig.js';

const TAU = Math.PI * 2;
const SKIN = '#ffd9c4', SKIN_SHADE = '#f0b9a2', HAIR = '#2a2030', INK = '#150f1c', CLOTH = '#4a4458', SKIRT = '#37323f';

function limb(c, pts, width, colour) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [w, s] of [[width + 5, INK], [width, colour]]) {
    c.beginPath(); c.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) c.lineTo(p.x, p.y);
    c.lineWidth = w; c.strokeStyle = s; c.stroke();
  }
}
const oval = (c, x, y, rx, ry, fill, line = 0, rot = 0) => {
  c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU);
  if (line) { c.lineWidth = line * 2; c.strokeStyle = INK; c.stroke(); }
  c.fillStyle = fill; c.fill();
};
const shape = (c, fill, path, line = 3) => { c.beginPath(); path(); c.closePath(); c.lineWidth = line * 2; c.lineJoin = 'round'; c.strokeStyle = INK; c.stroke(); c.fillStyle = fill; c.fill(); };

const shade = ([r, g, b], f) => `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;

/**
 * Draws her. `accent` is the colour of the app ([r, g, b]): clothes, headphones, hair streaks and eyes take it, her skin never does.
 * `ponytail` is the angle her hair has swung to, `blink` closes the eyes.
 */
function draw(c, rig, p, accent, { ponytail = 0, blink = false, cloth = null } = {}) {
  const main = shade(accent, 1), dark = shade(accent, 0.62), eye = shade(accent, accent[0] + accent[1] + accent[2] > 600 ? 0.4 : 0.7);
  const { head, tilt: a, at } = rig;

  // ponytail and the hair behind the head
  c.save(); c.translate(head.x, head.y); c.rotate(a);
  c.save(); c.translate(34, -28); c.rotate(ponytail);
  shape(c, HAIR, () => { c.moveTo(-6, -8); c.bezierCurveTo(46, -22, 70, 18, 50, 74); c.bezierCurveTo(46, 40, 30, 30, 20, 34); c.bezierCurveTo(24, 16, 12, 8, -4, 10); });
  c.beginPath(); c.moveTo(12, -8); c.bezierCurveTo(42, -6, 52, 18, 49, 50); c.lineWidth = 5; c.strokeStyle = main; c.stroke();
  c.restore();
  shape(c, HAIR, () => { c.moveTo(-50, -4); c.bezierCurveTo(-56, -62, 56, -62, 50, -4); c.bezierCurveTo(56, 26, 52, 40, 40, 46); c.lineTo(-40, 46); c.bezierCurveTo(-52, 40, -56, 26, -50, -4); });
  c.restore();

  // legs and shoes
  for (const { root, knee, foot, toe, heel, pivot } of legOrder(rig)) {
    limb(c, [root, knee, foot], 17, CLOTH);
    const sock = { x: knee.x + (foot.x - knee.x) * 0.45, y: knee.y + (foot.y - knee.y) * 0.45 };
    limb(c, [sock, foot], 17, '#f4f1f6');                                            // white socks with a stripe in the app colour
    c.beginPath(); { const dx = foot.x - sock.x, dy = foot.y - sock.y, n = Math.hypot(dx, dy) || 1, px = (-dy / n) * 8.5, py = (dx / n) * 8.5; c.moveTo(sock.x + (dx / n) * 6 - px, sock.y + (dy / n) * 6 - py); c.lineTo(sock.x + (dx / n) * 6 + px, sock.y + (dy / n) * 6 + py); } c.lineWidth = 4; c.lineCap = 'butt'; c.strokeStyle = main; c.stroke();
    c.save(); c.translate(foot.x + toe * 6, foot.y + 4); c.rotate(toe * 0.75 * heel + pivot * 0.25);
    oval(c, 0, 0, 17, 11, '#fff', 2.5);
    c.beginPath(); c.moveTo(-15, 5); c.lineTo(15, 5); c.lineWidth = 4; c.strokeStyle = main; c.stroke();
    c.restore();
  }

  // skirt and hoodie
  const poly = (colour, pts) => shape(c, colour, () => pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))));
  // the skirt: its hem is a row of points that swing with the hips (js/dancecloth.js)
  const cover = legCover(rig, at(-24, 0).y, 11), hemAt = (u) => hemPoint(rig, -24, 38 * u, u, cloth, 1, cover);   // and it stays over her legs
  poly(SKIRT, [at(12, -22), at(12, 22), ...[1, 0.5, 0, -0.5, -1].map(hemAt)]);
  c.beginPath(); { const l = at(-16, -33), r = at(-16, 33); c.moveTo(l.x, l.y); c.lineTo(r.x, r.y); } c.lineWidth = 3.5; c.strokeStyle = main; c.stroke();
  const [sl, sr] = rig.shrug;
  poly(main, [at(58 + sl, -22), at(60 + (sl + sr) / 4, 0), at(58 + sr, 22), at(6, 27), at(6, -27)]);
  poly(dark, [at(16, -17), at(16, 17), at(6, 21), at(6, -21)]);
  for (const [i, h] of [9, 17, 25, 15, 8].entries()) { const lo = at(36 - h / 2, (i - 2) * 6), hi = at(36 + h / 2, (i - 2) * 6); c.beginPath(); c.moveTo(lo.x, lo.y); c.lineTo(hi.x, hi.y); c.lineWidth = 3.4; c.lineCap = 'round'; c.strokeStyle = '#fff'; c.stroke(); }

  // head: face, fringe, headphones
  c.save(); c.translate(head.x, head.y); c.rotate(a);
  oval(c, 0, 4, 42, 40, SKIN, 3);
  c.save(); c.translate(rig.face * 9, 0);
  oval(c, -26, 20, 9, 5, 'rgba(255,105,125,.42)'); oval(c, 26, 20, 9, 5, 'rgba(255,105,125,.42)');
  for (const side of [-1, 1]) {
    const x = side * 17, y = 9;
    if (blink || p.happy > 0.5) {
      c.beginPath(); if (p.happy > 0.5 && !blink) c.arc(x, y + 4, 9, Math.PI * 1.15, Math.PI * 1.85); else c.arc(x, y - 3, 9, Math.PI * 0.2, Math.PI * 0.8);
      c.lineWidth = 4; c.lineCap = 'round'; c.strokeStyle = INK; c.stroke();
    } else {
      oval(c, x, y, 9.5, 12, '#fff', 1.5); oval(c, x + side * 0.5, y + 1, 7.5, 10.5, eye); oval(c, x + side * 0.5, y + 2, 4, 6, INK);
      oval(c, x - 2.5, y - 4, 3, 3.5, '#fff'); oval(c, x + 3, y + 5, 1.5, 1.5, '#fff');
      c.beginPath(); c.arc(x, y + 1, 11.5, Math.PI * 1.17, Math.PI * 1.83); c.lineWidth = 3.5; c.strokeStyle = INK; c.stroke();
    }
  }
  if (p.mouth > 0.55) { c.beginPath(); c.arc(0, 24, 8, 0, Math.PI); c.closePath(); c.fillStyle = '#7a2038'; c.fill(); oval(c, 0, 29, 4.5, 2.6, '#ff7d92'); c.beginPath(); c.arc(0, 24, 8, 0, Math.PI); c.closePath(); c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke(); }
  else { c.beginPath(); c.arc(0, 21, 8, Math.PI * 0.22, Math.PI * 0.78); c.lineWidth = 2.8; c.lineCap = 'round'; c.strokeStyle = INK; c.stroke(); }
  c.beginPath(); c.moveTo(-3, 17); c.lineTo(0, 18.5); c.lineWidth = 1.8; c.strokeStyle = SKIN_SHADE; c.stroke();
  c.restore();
  shape(c, HAIR, () => { c.moveTo(-45, 14); c.bezierCurveTo(-52, -52, 52, -52, 45, 14); c.bezierCurveTo(38, 8, 36, -4, 34, -14); c.bezierCurveTo(24, -4, 14, -4, 8, -8); c.bezierCurveTo(10, -14, 10, -16, 9, -20); c.bezierCurveTo(-2, -4, -20, 0, -30, -8); c.bezierCurveTo(-36, 0, -38, 8, -45, 14); });
  c.beginPath(); c.moveTo(6, -36); c.bezierCurveTo(18, -32, 28, -22, 32, -10); c.lineWidth = 5; c.lineCap = 'round'; c.strokeStyle = main; c.stroke();
  c.beginPath(); c.arc(0, 2, 49, Math.PI * 1.06, Math.PI * 1.94); c.lineWidth = 11; c.strokeStyle = INK; c.stroke(); c.lineWidth = 6; c.strokeStyle = '#3a3644'; c.stroke();
  for (const side of [-1, 1]) { oval(c, side * 47, 8, 11, 18, main, 3); oval(c, side * 49, 8, 4.5, 9, '#fff'); }
  c.restore();

  // arms last: raised hands stay in front of the hair
  rig.props();
  for (const arm of rig.arms) {
    const { shoulder, elbow, hand } = arm;
    const wrist = { x: elbow.x + (hand.x - elbow.x) * 0.82, y: elbow.y + (hand.y - elbow.y) * 0.82 };
    limb(c, [shoulder, elbow, wrist], 15, main);
  }
  for (const arm of rig.arms) drawHand(c, arm, 8.5, SKIN, INK);
}

export const CLASSIC = {
  name: 'Classic',
  body: { stand: 104, torso: 62, head: 44, hipHalf: 13, thigh: 48, shin: 48, ankle: 8, footSpread: 1, shoulderAt: 50, shoulderHalf: 19, upper: 35, fore: 33, reach: 1, ear: [55, 8], crown: [22, 44] },
  draw,
  skirt: true,
};
