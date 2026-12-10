// The built-in dancer: a small character drawn on a canvas, posed by a few numbers, so every move lands exactly on the beat.
// Drawing space: the feet stand at (0, 0), y grows downwards, she is about 290 units tall.

const TAU = Math.PI * 2;
const SKIN = '#ffd9c4', SKIN_SHADE = '#f0b9a2', HAIR = '#2a2030', INK = '#150f1c', CLOTH = '#4a4458', SKIRT = '#37323f';

const REST = { hx: 0, hy: -104, lean: 0, tilt: 0, flx: -20, fly: 0, frx: 20, fry: 0, alx: -46, aly: 58, arx: 46, ary: 58, sx: 1, lift: 0, mouth: 0, happy: 0 };
const pose = (p) => ({ ...REST, ...p });

const hit = (b) => (Math.cos(TAU * b) + 1) / 2;              // 1 on the beat, 0 half-way to the next
const swing = (b, beats = 2) => Math.sin((TAU * b) / beats); // one full left-right per `beats`

// Every move is a function of the beat position (0 = the first beat of a bar).
const BANK = {
  bounce: (b) => pose({ hy: -104 + 12 * hit(b), tilt: 0.1 * swing(b), alx: -52, aly: 30 + 28 * swing(b), arx: 52, ary: 30 - 28 * swing(b), mouth: hit(b) }),
  pump: (b) => pose({ hy: -102 + 11 * hit(b), lean: 0.06, tilt: -0.08, alx: -34, aly: 48, arx: 52, ary: -18 - 46 * hit(b), flx: -28, frx: 28, mouth: 1 }),
  jump: (b) => { const up = Math.abs(Math.sin(Math.PI * b)); return pose({ lift: 30 * up, hy: -104 + 14 * hit(b), alx: -62, aly: -34 - 22 * up, arx: 62, ary: -34 - 22 * up, flx: -22 - 8 * up, fly: -14 * up, frx: 22 + 8 * up, fry: -14 * up, mouth: up, happy: 1 }); },
  point: (b) => { const up = Math.floor(b) % 2 === 0; return pose({ hx: up ? 9 : -9, hy: -102 + 8 * hit(b), lean: up ? 0.09 : -0.09, tilt: up ? 0.13 : -0.1, alx: -32, aly: 44, arx: up ? 66 : -30, ary: up ? -50 : 46, flx: -30, frx: 30, mouth: hit(b) }); },
  sway: (b) => { const s = swing(b, 4); return pose({ hx: 18 * s, hy: -105 + 5 * hit(b), lean: -0.1 * s, tilt: 0.16 * s, alx: -66 + 18 * s, aly: -48, arx: 66 + 18 * s, ary: -48, happy: 1 }); },
  wave: (b) => pose({ hx: 10 * swing(b, 4), hy: -105 + 6 * hit(b), tilt: 0.09 * swing(b, 4), alx: -62, aly: 6 + 34 * swing(b, 2), arx: 62, ary: 6 + 34 * swing(b - 0.5, 2), mouth: 0.3 }),
  step: (b) => {
    const s = swing(b, 4), lift = Math.max(0, Math.sin(TAU * b)) * 16, right = swing(b - 0.25, 4) >= 0, clap = Math.floor(b) % 2 ? hit(b) : 0;
    return pose({ hx: 22 * s, hy: -103 + 7 * hit(b), lean: 0.05 * s, flx: -22 + 14 * s, fly: right ? 0 : -lift, frx: 22 + 14 * s, fry: right ? -lift : 0, alx: -44 + 38 * clap, aly: 28 - 14 * clap, arx: 44 - 38 * clap, ary: 28 - 14 * clap, mouth: clap });
  },
  twirl: (b) => {
    const q = ((b % 4) + 4) % 4, turn = q > 2 ? (q - 2) / 2 : 0, ease = turn * turn * (3 - 2 * turn);
    return pose({ hy: -104 + 10 * hit(b), alx: -70, aly: 4 - 30 * ease, arx: 70, ary: 4 - 30 * ease, sx: Math.cos(TAU * ease), tilt: 0.08 * swing(b), happy: turn > 0 ? 1 : 0, mouth: hit(b) });
  },
};

export const MOVES = [['bounce', 'Bounce'], ['pump', 'Fist pump'], ['jump', 'Jump'], ['point', 'Disco point'], ['twirl', 'Twirl'], ['sway', 'Sway'], ['wave', 'Arm wave'], ['step', 'Side step']];
export const HIGH = ['bounce', 'pump', 'jump', 'point', 'twirl'];
export const CALM = ['sway', 'wave', 'step'];

/** the pose of `move` at beat position b */
export const poseOf = (move, b) => (BANK[move] || BANK.bounce)(b);
/** standing still, breathing slowly (nothing plays) */
export const idlePose = (sec) => pose({ hy: -105 + 1.5 * Math.sin(sec * 2), tilt: 0.04 * Math.sin(sec * 0.7) });
/** dangling while you drag her somewhere else */
export const heldPose = () => pose({ hy: -112, alx: -58, aly: -40, arx: 58, ary: -40, flx: -14, fly: 6, frx: 20, fry: -6, tilt: 0.12, mouth: 1 });
export const mix = (a, b, u) => { const o = {}; for (const k in a) o[k] = a[k] + (b[k] - a[k]) * u; return o; };

/** two bones from a towards t: the middle joint on the side `pick` prefers, and where the end lands */
export function reach(a, t, l1, l2, pick) {
  const dx = t.x - a.x, dy = t.y - a.y, d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(dx, dy)));
  const th = Math.atan2(dy, dx), al = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
  const j = [1, -1].map((s) => ({ x: a.x + l1 * Math.cos(th + s * al), y: a.y + l1 * Math.sin(th + s * al) }));
  return { joint: pick(j[0]) >= pick(j[1]) ? j[0] : j[1], end: { x: a.x + d * Math.cos(th), y: a.y + d * Math.sin(th) } };
}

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
export function drawFigure(c, p, accent, { ponytail = 0, blink = false } = {}) {
  const main = shade(accent, 1), dark = shade(accent, 0.62), eye = shade(accent, accent[0] + accent[1] + accent[2] > 600 ? 0.4 : 0.7);
  c.save();
  c.translate(0, -p.lift);
  c.scale(Math.abs(p.sx) < 0.06 ? 0.06 : p.sx, 1);

  const hip = { x: p.hx, y: p.hy };
  const neck = { x: hip.x + 62 * Math.sin(p.lean), y: hip.y - 62 * Math.cos(p.lean) };
  const a = p.lean + p.tilt, head = { x: neck.x + 44 * Math.sin(a), y: neck.y - 44 * Math.cos(a) };

  // ponytail and the hair behind the head
  c.save(); c.translate(head.x, head.y); c.rotate(a);
  c.save(); c.translate(34, -28); c.rotate(ponytail);
  shape(c, HAIR, () => { c.moveTo(-6, -8); c.bezierCurveTo(46, -22, 70, 18, 50, 74); c.bezierCurveTo(46, 40, 30, 30, 20, 34); c.bezierCurveTo(24, 16, 12, 8, -4, 10); });
  c.beginPath(); c.moveTo(12, -8); c.bezierCurveTo(42, -6, 52, 18, 49, 50); c.lineWidth = 5; c.strokeStyle = main; c.stroke();
  c.restore();
  shape(c, HAIR, () => { c.moveTo(-50, -4); c.bezierCurveTo(-56, -62, 56, -62, 50, -4); c.bezierCurveTo(56, 26, 52, 40, 40, 46); c.lineTo(-40, 46); c.bezierCurveTo(-52, 40, -56, 26, -50, -4); });
  c.restore();

  // legs and shoes
  for (const side of [-1, 1]) {
    const root = { x: hip.x + side * 13, y: hip.y + 4 }, foot = side < 0 ? { x: p.flx, y: p.fly - 8 } : { x: p.frx, y: p.fry - 8 };
    const leg = reach(root, foot, 48, 48, (j) => side * j.x);
    limb(c, [root, leg.joint, leg.end], 17, CLOTH);
    const sock = { x: leg.joint.x + (leg.end.x - leg.joint.x) * 0.45, y: leg.joint.y + (leg.end.y - leg.joint.y) * 0.45 };
    limb(c, [sock, leg.end], 17, '#f4f1f6');                                            // white socks with a stripe in the app colour
    c.beginPath(); { const dx = leg.end.x - sock.x, dy = leg.end.y - sock.y, n = Math.hypot(dx, dy) || 1, px = (-dy / n) * 8.5, py = (dx / n) * 8.5; c.moveTo(sock.x + (dx / n) * 6 - px, sock.y + (dy / n) * 6 - py); c.lineTo(sock.x + (dx / n) * 6 + px, sock.y + (dy / n) * 6 + py); } c.lineWidth = 4; c.lineCap = 'butt'; c.strokeStyle = main; c.stroke();
    oval(c, leg.end.x + side * 6, leg.end.y + 4, 17, 11, '#fff', 2.5);
    c.beginPath(); c.moveTo(leg.end.x + side * 6 - 15, leg.end.y + 9); c.lineTo(leg.end.x + side * 6 + 15, leg.end.y + 9); c.lineWidth = 4; c.strokeStyle = main; c.stroke();
  }

  // skirt and hoodie
  const up = { x: neck.x - hip.x, y: neck.y - hip.y }, len = Math.hypot(up.x, up.y) || 1, ux = up.x / len, uy = up.y / len, rx = -uy, ry = ux;
  const at = (along, side) => ({ x: hip.x + ux * along + rx * side, y: hip.y + uy * along + ry * side });
  const poly = (colour, pts) => shape(c, colour, () => pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))));
  poly(SKIRT, [at(12, -22), at(12, 22), at(-24, 38), at(-24, -38)]);
  c.beginPath(); { const l = at(-16, -33), r = at(-16, 33); c.moveTo(l.x, l.y); c.lineTo(r.x, r.y); } c.lineWidth = 3.5; c.strokeStyle = main; c.stroke();
  poly(main, [at(58, -22), at(60, 0), at(58, 22), at(6, 27), at(6, -27)]);
  poly(dark, [at(16, -17), at(16, 17), at(6, 21), at(6, -21)]);
  for (const [i, h] of [9, 17, 25, 15, 8].entries()) { const lo = at(36 - h / 2, (i - 2) * 6), hi = at(36 + h / 2, (i - 2) * 6); c.beginPath(); c.moveTo(lo.x, lo.y); c.lineTo(hi.x, hi.y); c.lineWidth = 3.4; c.lineCap = 'round'; c.strokeStyle = '#fff'; c.stroke(); }

  // head: face, fringe, headphones
  c.save(); c.translate(head.x, head.y); c.rotate(a);
  oval(c, 0, 4, 42, 40, SKIN, 3);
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
  shape(c, HAIR, () => { c.moveTo(-45, 14); c.bezierCurveTo(-52, -52, 52, -52, 45, 14); c.bezierCurveTo(38, 8, 36, -4, 34, -14); c.bezierCurveTo(24, -4, 14, -4, 8, -8); c.bezierCurveTo(10, -14, 10, -16, 9, -20); c.bezierCurveTo(-2, -4, -20, 0, -30, -8); c.bezierCurveTo(-36, 0, -38, 8, -45, 14); });
  c.beginPath(); c.moveTo(6, -36); c.bezierCurveTo(18, -32, 28, -22, 32, -10); c.lineWidth = 5; c.lineCap = 'round'; c.strokeStyle = main; c.stroke();
  c.beginPath(); c.arc(0, 2, 49, Math.PI * 1.06, Math.PI * 1.94); c.lineWidth = 11; c.strokeStyle = INK; c.stroke(); c.lineWidth = 6; c.strokeStyle = '#3a3644'; c.stroke();
  for (const side of [-1, 1]) { oval(c, side * 47, 8, 11, 18, main, 3); oval(c, side * 49, 8, 4.5, 9, '#fff'); }
  c.restore();

  // arms last: raised hands stay in front of the hair
  for (const side of [-1, 1]) {
    const root = at(50, side * 19), t = side < 0 ? { x: neck.x + p.alx, y: neck.y + p.aly } : { x: neck.x + p.arx, y: neck.y + p.ary };
    const arm = reach(root, t, 35, 33, (j) => side * j.x + 0.4 * j.y);
    const wrist = { x: arm.joint.x + (arm.end.x - arm.joint.x) * 0.82, y: arm.joint.y + (arm.end.y - arm.joint.y) * 0.82 };
    limb(c, [root, arm.joint, wrist], 15, main);
    oval(c, arm.end.x, arm.end.y, 8.5, 8.5, SKIN, 2.5);
  }
  c.restore();
}
