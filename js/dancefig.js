// The built-in dancer: a small character drawn on a canvas, posed by a few numbers, so every move lands exactly on the beat.
// Drawing space: the feet stand at (0, 0), y grows downwards, she is about 290 units tall.

const TAU = Math.PI * 2;
const SKIN = '#ffd9c4', SKIN_SHADE = '#f0b9a2', HAIR = '#2a2030', INK = '#150f1c', CLOTH = '#4a4458', SKIRT = '#37323f';

const REST = { hx: 0, hy: -104, lean: 0, tilt: 0, flx: -20, fly: 0, frx: 20, fry: 0, alx: -46, aly: 58, arx: 46, ary: 58, sx: 1, lift: 0, mouth: 0, happy: 0,
  face: 0,            // head and shoes turned to the left (-1) or right (1)
  kl: -1, kr: 1,      // which way each knee bends (the default is outwards)
  tl: 0, tr: 0,       // heel raised, standing on the toe (negative: only the heel touches)
  dx: 0 };            // how far she has travelled sideways
const pose = (p) => ({ ...REST, ...p });

const hit = (b) => (Math.cos(TAU * b) + 1) / 2;              // 1 on the beat, 0 half-way to the next
const swing = (b, beats = 2) => Math.sin((TAU * b) / beats); // one full left-right per `beats`

const frac = (v) => v - Math.floor(v);
const wrap = (v, m) => ((v % m) + m) % m;
const ease = (u) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
/** the same pose, left and right swapped */
const mirror = (p) => ({ ...p, hx: -p.hx, lean: -p.lean, tilt: -p.tilt, flx: -p.frx, fly: p.fry, frx: -p.flx, fry: p.fly, alx: -p.arx, aly: p.ary, arx: -p.alx, ary: p.aly, kl: -p.kr, kr: -p.kl, tl: p.tr, tr: p.tl, face: -p.face, dx: -p.dx });
/** held poses, one every `len` beats: she snaps into each so that she arrives exactly on its time */
const keys = (frames, len, b, snap = 0.65) => { const t = b / len, i = Math.floor(t); return mix(frames[wrap(i, frames.length)], frames[wrap(i + 1, frames.length)], ease((frac(t) - (1 - snap)) / snap)); };

// Brazilian funk footwork, one position every half beat: heel kicks, crossed feet, knees in and out, back kicks.
const HEEL = pose({ hx: -9, hy: -97, lean: -0.07, tilt: -0.12, flx: -12, frx: 52, fry: -9, tr: -0.8, alx: -62, aly: 14, arx: 16, ary: 30, mouth: 1 });
const CROSS = pose({ hy: -99, flx: 13, frx: -13, tl: 0.7, alx: -16, aly: 24, arx: 16, ary: 24 });
const KNEES_IN = pose({ hy: -90, flx: -34, frx: 34, kl: 1, kr: -1, tilt: 0.1, alx: -60, aly: 30, arx: 60, ary: 30, mouth: 1 });
const KNEES_OUT = pose({ hy: -88, flx: -28, frx: 28, tilt: -0.1, alx: -26, aly: 6, arx: 26, ary: 6, happy: 1 });
const KICK = pose({ hx: 8, hy: -100, lean: 0.1, tilt: 0.08, flx: -34, fly: -28, tl: 0.8, frx: 12, alx: -58, aly: -6, arx: 34, ary: 44, mouth: 1 });
const PASSINHO = [HEEL, CROSS, mirror(HEEL), mirror(CROSS), KNEES_IN, KNEES_OUT, KICK, mirror(KICK)];
const SNAP = pose({ hx: 7, lean: 0.07, tilt: 0.14, flx: -24, frx: 26, tr: 0.5, alx: 10, aly: 20, arx: 58, ary: 2, happy: 1 });
const SNAPS = [SNAP, mirror(SNAP)];

// Every move is a function of the beat position (0 = the first beat of a bar).
const BANK = {
  bounce: (b) => pose({ hy: -104 + 8 * hit(b), tilt: 0.1 * swing(b), alx: -52, aly: 30 + 28 * swing(b), arx: 52, ary: 30 - 28 * swing(b), mouth: hit(b) }),
  pump: (b) => pose({ hy: -102 + 11 * hit(b), lean: 0.06, tilt: -0.08, alx: -34, aly: 48, arx: 52, ary: -18 - 46 * hit(b), flx: -28, frx: 28, mouth: 1 }),
  jump: (b) => { const up = Math.abs(Math.sin(Math.PI * b)); return pose({ lift: 20 * up, hy: -104 + 11 * hit(b), alx: -62, aly: -34 - 22 * up, arx: 62, ary: -34 - 22 * up, flx: -22 - 8 * up, fly: -10 * up, frx: 22 + 8 * up, fry: -10 * up, mouth: up, happy: 1 }); },
  point: (b) => { const up = Math.floor(b) % 2 === 0; return pose({ hx: up ? 9 : -9, hy: -102 + 8 * hit(b), lean: up ? 0.09 : -0.09, tilt: up ? 0.13 : -0.1, alx: -32, aly: 44, arx: up ? 66 : -30, ary: up ? -50 : 46, flx: -30, frx: 30, mouth: hit(b) }); },
  sway: (b) => { const s = swing(b, 4); return pose({ hx: 18 * s, hy: -105 + 5 * hit(b), lean: -0.1 * s, tilt: 0.16 * s, alx: -66 + 18 * s, aly: -48, arx: 66 + 18 * s, ary: -48, happy: 1 }); },
  wave: (b) => pose({ hx: 10 * swing(b, 4), hy: -105 + 6 * hit(b), tilt: 0.09 * swing(b, 4), alx: -62, aly: 6 + 34 * swing(b, 2), arx: 62, ary: 6 + 34 * swing(b - 0.5, 2), mouth: 0.3 }),
  step: (b) => {
    const s = swing(b, 4), lift = Math.max(0, Math.sin(TAU * b)) * 16, right = swing(b - 0.25, 4) >= 0, clap = Math.floor(b) % 2 ? hit(b) : 0;
    return pose({ hx: 22 * s, hy: -103 + 7 * hit(b), lean: 0.05 * s, flx: -22 + 14 * s, fly: right ? 0 : -lift, frx: 22 + 14 * s, fry: right ? -lift : 0, alx: -44 + 38 * clap, aly: 28 - 14 * clap, arx: 44 - 38 * clap, ary: 28 - 14 * clap, mouth: clap });
  },
  // She faces one way and glides the other: one foot stays on its toe while the flat one slides back, swapping every beat.
  moonwalk: (b) => {
    const q = wrap(b + 2, 8), right = q < 4, face = right ? -1 : 1, u = frac(b), far = 72, step = 19;
    const turn = ease(Math.min(wrap(q, 4), 4 - wrap(q, 4)) / 0.35);                // she looks at you while she turns round
    const toe = -face * step * (1 - 2 * u), up = ease(Math.min(u, 1 - u) / 0.2), left = wrap(Math.floor(b), 2) === 0;
    const x = (isToe) => (isToe ? toe : -toe);
    const w = (1 - face * turn) / 2, swung = 10 * swing(b);                      // the leading hand rests on her headphones
    return pose({
      dx: right ? -far + (q / 4) * 2 * far : far - ((q - 4) / 4) * 2 * far,
      face: face * turn, hy: -98 + 3 * hit(b), lean: face * 0.11 * turn, tilt: face * 0.05,
      kl: face, kr: face, flx: -4 + x(left), frx: 4 + x(!left), fly: left ? -11 * up : 0, fry: left ? 0 : -11 * up, tl: left ? up : 0, tr: left ? 0 : up,
      alx: -52 - (1 - w) * swung, aly: 40 - 74 * w, arx: 52 - w * swung, ary: -34 + 74 * w,
    });
  },
  passinho: (b) => { const p = keys(PASSINHO, 0.5, b); p.hy += 4 * hit(2 * b); return p; },
  runningman: (b) => {
    const u = frac(b), up = Math.sin(Math.PI * u), left = wrap(Math.floor(b), 2) === 0, pump = hit(b);
    return pose({ hy: -99 + 7 * pump, lean: 0.05, flx: left ? -14 : -30 + 8 * u, fly: left ? -34 * up : 0, frx: left ? 30 - 8 * u : 14, fry: left ? 0 : -34 * up, tl: left ? up : 0, tr: left ? 0 : up,
      alx: -30, aly: 8 + 30 * pump, arx: 30, ary: 8 + 30 * pump, tilt: left ? -0.07 : 0.07, mouth: pump });
  },
  handsup: (b) => { const s = swing(b, 4), push = hit(b); return pose({ hx: 9 * s, hy: -102 + 9 * push, lean: -0.05 * s, tilt: 0.1 * s, flx: -26, frx: 26, alx: -100 + 28 * push + 8 * s, aly: -35 + 45 * push, arx: 100 - 28 * push + 8 * s, ary: -35 + 45 * push, mouth: 1 }); },
  lean: (b) => { const s = Math.tanh(2.4 * Math.cos((Math.PI * b) / 2)); return pose({ hx: -11 * s, hy: -101 + 6 * hit(b), lean: 0.19 * s, tilt: -0.07 * s, flx: -30, frx: 30, alx: -44 + 16 * s, aly: 44 + 12 * s, arx: 44 + 16 * s, ary: 44 - 12 * s, tl: s > 0 ? 0.5 * s : 0, tr: s < 0 ? -0.5 * s : 0, mouth: 0.3 }); },
  snap: (b) => { const p = keys(SNAPS, 2, b, 0.3); p.hy += 6 * hit(b); p.aly -= 12 * hit(b); p.ary -= 12 * hit(b); return p; },
  // the quiet ones: her head goes side to side on the beat
  headnod: (b) => { const s = Math.tanh(1.8 * Math.cos(Math.PI * b)); return pose({ hx: 3 * s, hy: -105 + 2.5 * hit(b), tilt: 0.24 * s, alx: -7, aly: 56, arx: 7, ary: 56, happy: frac(b / 8) < 0.5 ? 1 : 0 }); },
  headphones: (b) => {
    const t = 0.18 * Math.tanh(1.5 * Math.cos(Math.PI * b)), at = (x, y) => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
    const [alx, aly] = at(-55, -36), [arx, ary] = at(55, -36);
    return pose({ hx: 6 * swing(b, 4), hy: -104 + 4 * hit(b), tilt: t, alx, aly, arx, ary, tr: 0.4 * hit(b), happy: 1 });
  },
  twirl: (b) => {
    const q = ((b % 4) + 4) % 4, turn = q > 2 ? (q - 2) / 2 : 0, ease = turn * turn * (3 - 2 * turn);
    return pose({ hy: -104 + 10 * hit(b), alx: -70, aly: 4 - 30 * ease, arx: 70, ary: 4 - 30 * ease, sx: Math.cos(TAU * ease), tilt: 0.08 * swing(b), happy: turn > 0 ? 1 : 0, mouth: hit(b) });
  },
};

export const MOVES = [['passinho', 'Passinho (Brazil phonk)'], ['moonwalk', 'Moonwalk'], ['runningman', 'Running man'], ['handsup', 'Hands up'], ['pump', 'Fist pump'], ['point', 'Disco point'], ['bounce', 'Bounce'],
  ['lean', 'Shoulder lean'], ['snap', 'Finger snaps'], ['step', 'Side step'], ['wave', 'Arm wave'], ['sway', 'Sway'], ['headnod', 'Head side to side'], ['headphones', 'Headphone vibe'], ['twirl', 'Twirl'], ['jump', 'Jump']];
/** what Auto dances, in order, in each kind of part: d = drop, m = melodic, c = intro, break and outro */
export const AUTO = {
  d: ['passinho', 'pump', 'runningman', 'point', 'handsup', 'moonwalk', 'bounce', 'twirl', 'jump'],
  m: ['headnod', 'lean', 'moonwalk', 'snap', 'headphones', 'step', 'wave'],
  c: ['headnod', 'sway', 'headphones', 'wave'],
};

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
    const leg = reach(root, foot, 48, 48, (j) => (side < 0 ? p.kl : p.kr) * j.x);
    limb(c, [root, leg.joint, leg.end], 17, CLOTH);
    const sock = { x: leg.joint.x + (leg.end.x - leg.joint.x) * 0.45, y: leg.joint.y + (leg.end.y - leg.joint.y) * 0.45 };
    limb(c, [sock, leg.end], 17, '#f4f1f6');                                            // white socks with a stripe in the app colour
    c.beginPath(); { const dx = leg.end.x - sock.x, dy = leg.end.y - sock.y, n = Math.hypot(dx, dy) || 1, px = (-dy / n) * 8.5, py = (dx / n) * 8.5; c.moveTo(sock.x + (dx / n) * 6 - px, sock.y + (dy / n) * 6 - py); c.lineTo(sock.x + (dx / n) * 6 + px, sock.y + (dy / n) * 6 + py); } c.lineWidth = 4; c.lineCap = 'butt'; c.strokeStyle = main; c.stroke();
    const toe = side * (1 - Math.abs(p.face)) + p.face;
    c.save(); c.translate(leg.end.x + toe * 6, leg.end.y + 4); c.rotate(toe * 0.75 * (side < 0 ? p.tl : p.tr));
    oval(c, 0, 0, 17, 11, '#fff', 2.5);
    c.beginPath(); c.moveTo(-15, 5); c.lineTo(15, 5); c.lineWidth = 4; c.strokeStyle = main; c.stroke();
    c.restore();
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
  c.save(); c.translate(p.face * 9, 0);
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
  for (const side of [-1, 1]) {
    const root = at(50, side * 19), t = side < 0 ? { x: neck.x + p.alx, y: neck.y + p.aly } : { x: neck.x + p.arx, y: neck.y + p.ary };
    const arm = reach(root, t, 35, 33, (j) => side * j.x + 0.4 * j.y);
    const wrist = { x: arm.joint.x + (arm.end.x - arm.joint.x) * 0.82, y: arm.joint.y + (arm.end.y - arm.joint.y) * 0.82 };
    limb(c, [root, arm.joint, wrist], 15, main);
    oval(c, arm.end.x, arm.end.y, 8.5, 8.5, SKIN, 2.5);
  }
  c.restore();
}
