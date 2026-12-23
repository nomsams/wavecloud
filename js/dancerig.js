// The body between the moves and a character. `skeleton` turns a pose (js/dancemoves.js) into joints using the character's proportions;
// the character only draws over them. Hands and the effects (air piano, breeze, confetti) are drawn here, so every character
// has them. A character is { name, body, draw(c, rig, pose, accent, options), behind?(c, pose, accent, options) } with
//   body: { stand: hip height at rest, torso: hip to neck, head: neck to the middle of the head, hipHalf, thigh, shin, ankle,
//           footSpread, shoulderAt: up the torso, shoulderHalf, upper, fore, reach: how far hand positions scale, ear: [out, down],
//           crown: [out, up] where a hand rests on top of the head }
// Add one to CHARACTERS in js/dancer.js and it knows every move.

import { PORTALS } from './dancefx.js';
const TAU = Math.PI * 2;

/**
 * two bones from a towards t: the middle joint on the side `pick` prefers, and where the end lands. With `soft` (a band in the units of
 * `pick`) the joint does not jump when the preferred side changes (a hand swinging past the shoulder): inside the band it slides from one
 * side to the other through the straight arm.
 */
export function reach(a, t, l1, l2, pick, soft = 0) {
  const dx = t.x - a.x, dy = t.y - a.y, d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(dx, dy)));
  const th = Math.atan2(dy, dx), al = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
  const j = [1, -1].map((s) => ({ x: a.x + l1 * Math.cos(th + s * al), y: a.y + l1 * Math.sin(th + s * al) }));
  const diff = pick(j[0]) - pick(j[1]), w = soft > 0 ? Math.max(0, Math.min(1, 0.5 + diff / (2 * soft))) : diff >= 0 ? 1 : 0;
  const w3 = w * w * (3 - 2 * w), joint = soft > 0 ? { x: j[1].x + (j[0].x - j[1].x) * w3, y: j[1].y + (j[0].y - j[1].y) * w3 } : w ? j[0] : j[1];
  return { joint, end: { x: a.x + d * Math.cos(th), y: a.y + d * Math.sin(th) } };
}

/** the joints of `body` in pose p; `at(up, side)` gives a point on the leaning torso */
export function skeleton(p, body) {
  const hip = { x: p.hx, y: p.hy - (body.stand - 104) };
  const ux = Math.sin(p.lean), uy = -Math.cos(p.lean);
  const at = (up, side) => ({ x: hip.x + ux * up - uy * side, y: hip.y + uy * up + ux * side });
  const neck = at(body.torso, 0);
  const tilt = p.lean + p.tilt, head = { x: neck.x + body.head * Math.sin(tilt), y: neck.y - body.head * Math.cos(tilt) };
  const legs = [-1, 1].map((side) => {
    const left = side < 0, root = { x: hip.x + side * body.hipHalf, y: hip.y + 4 + Math.sin(p.roll || 0) * side * body.hipHalf };
    const to = { x: (left ? p.flx : p.frx) * body.footSpread, y: (left ? p.fly : p.fry) - body.ankle };
    const leg = reach(root, to, body.thigh, body.shin, (j) => (left ? p.kl : p.kr) * j.x, 30);
    return { side, root, knee: leg.joint, foot: leg.end, toe: side * (1 - Math.abs(p.face)) + p.face + (left ? p.ptl : p.ptr), heel: left ? p.tl : p.tr, pivot: left ? p.ptl : p.ptr };
  });
  {                                                      // knees that bend inwards never pass through each other: they stop side by side
    const [l, r] = legs;
    if (l.knee.x > r.knee.x - 6 && Math.abs(l.knee.y - r.knee.y) < 12) { const m = (l.knee.x + r.knee.x) / 2; l.knee = { x: m - 3, y: l.knee.y }; r.knee = { x: m + 3, y: r.knee.y }; }
  }
  const arms = [-1, 1].map((side) => {
    const left = side < 0, shoulder = at(body.shoulderAt + (left ? p.sl : p.sr), side * body.shoulderHalf), toEar = left ? p.el : p.er, long = 1 + p.long;
    const to = { x: neck.x + (left ? p.alx : p.arx) * body.reach, y: neck.y + (left ? p.aly : p.ary) * body.reach };
    const [out, down] = body.ear, ear = { x: head.x + side * out * Math.cos(tilt) - down * Math.sin(tilt), y: head.y + side * out * Math.sin(tilt) + down * Math.cos(tilt) };
    to.x += (ear.x - to.x) * toEar; to.y += (ear.y - to.y) * toEar;
    const onTop = left ? p.cl : p.cr, [wide, up] = body.crown, crown = { x: head.x + side * wide * Math.cos(tilt) + up * Math.sin(tilt), y: head.y + side * wide * Math.sin(tilt) - up * Math.cos(tilt) };
    to.x += (crown.x - to.x) * onTop; to.y += (crown.y - to.y) * onTop;
    const arm = reach(shoulder, to, body.upper * long, body.fore * long, (j) => (left ? p.ul : p.ur) * j.x + 0.4 * j.y, 14);
    return { side, shoulder, elbow: arm.joint, hand: arm.end, open: left ? p.ol : p.or, near: left ? p.zl : p.zr, breeze: left ? p.bl : p.br, piano: p.piano, flat: p.flat, play: p.play, ears: onTop, flick: p.flick };
  });
  return { hip, neck, head, tilt, at, legs, arms, face: p.face, shrug: [p.sl, p.sr] };   // shrug: for the top of the torso
}

/** the legs in the order to draw them: a foot that is off the floor goes behind the one that stands (a foot stepped behind the other leg is not drawn over it) */
export const legOrder = (rig) => [...rig.legs].sort((a, b) => (Math.abs(a.foot.y - b.foot.y) < 3 ? 0 : a.foot.y - b.foot.y));

/**
 * Where the legs are at a height: the outermost x of the two legs there, with half a leg's width on each side (null if no leg reaches
 * that far down). A skirt uses it to stay over them.
 */
export function legCover(rig, y, radius) {
  let left = Infinity, right = -Infinity;
  for (const { root, knee, foot } of rig.legs) {
    for (const [a, b] of [[root, knee], [knee, foot]]) {
      if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;                      // this bone does not cross that height
      const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
      left = Math.min(left, x - radius); right = Math.max(right, x + radius);
    }
  }
  return left <= right ? { left, right } : null;
}

/**
 * A point of a skirt's hem: `up` down the torso (negative is below the hips) and `side` across it, moved by the swinging cloth (js/dancecloth.js)
 * and then kept outside the legs: the hem never ends inside a leg that is spread or kicked out, and a swing never pulls it off one.
 * `cover` is legCover() at the height of this hem, or a function of the height that gives it (the hem of a leaning skirt is not level, and the
 * legs under each of its points are the ones at that point's own height); u (-1..1) is the place along it.
 */
export function hemPoint(rig, up, side, u, cloth, k, cover) {
  const q = rig.at(up, side), o = cloth ? cloth.at(u, k) : null;
  let x = o ? q.x + o.dx : q.x; const y = o ? q.y + o.dy : q.y;
  if (typeof cover === 'function') cover = cover(y);
  if (cover) {
    const mid = rig.hip.x;
    if (u > 0) x = Math.max(x, mid + (cover.right - mid) * u); else if (u < 0) x = Math.min(x, mid + (cover.left - mid) * -u);
  }
  return { x, y };
}

/** one hand: a fist with its thumb, or open with fingers (spread, or hanging down and tapping the air piano) */
export function drawHand(c, arm, r, skin, ink) {
  const { x, y } = arm.hand, s = r * (1 + 0.45 * arm.near);
  const disc = (px, py, rad, fill) => { c.beginPath(); c.arc(px, py, rad, 0, TAU); c.fillStyle = fill; c.fill(); };
  c.lineCap = 'round';
  if (arm.ears > 0.5) {                                          // a palm standing up like a rabbit ear, opening and closing
    const open = 1 - arm.flick, big = s * 1.2, fingers = [];
    for (let i = 0; i < 4; i++) { const off = (i - 1.5) * big * 0.5; fingers.push([x + off, y, x + off * (1 + 0.5 * open) + arm.side * big * 0.25 * arm.flick, y - big * (0.7 + 1.9 * open)]); }
    fingers.push([x, y, x - arm.side * big * (1 + 0.55 * open), y - big * (0.2 + 0.6 * open)]);
    const strokes = (width, colour) => { c.lineWidth = width; c.strokeStyle = colour; for (const [x0, y0, x1, y1] of fingers) { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); } };
    strokes(big * 0.52 + 3.6, ink); disc(x, y, big + 2.2, ink); strokes(big * 0.52, skin); disc(x, y, big, skin);
    return;
  }
  if (arm.open < 0.5) {
    disc(x, y, s + 2.2, ink); disc(x, y, s, skin);
    disc(x - arm.side * s * 0.75, y - s * 0.5, s * 0.42 + 1.6, ink); disc(x - arm.side * s * 0.75, y - s * 0.5, s * 0.42, skin);
    return;
  }
  if (arm.flat > 0.5) {                                          // a flat palm towards the floor, the fingers together and pointing out: a hand that is about to hit something from underneath
    const out = arm.side, reachX = s * 2.5, thick = s * 1.05, tip = { x: x + out * reachX, y: y + s * 0.1 };
    const bar = (width, colour) => { c.lineWidth = width; c.strokeStyle = colour; c.beginPath(); c.moveTo(x, y); c.lineTo(tip.x, tip.y); c.stroke(); };
    bar(thick * 2 + 3.6, ink); disc(x, y, thick + 1.8, ink); bar(thick * 2, skin); disc(x, y, thick, skin);
    c.lineWidth = 1.3; c.strokeStyle = ink; c.beginPath(); c.moveTo(x + out * s * 1.3, y + thick * 0.15); c.lineTo(tip.x - out * 1, tip.y + thick * 0.15); c.stroke();         // where the fingers part
    disc(x + out * s * 0.35, y + thick * 0.95, s * 0.42 + 1.6, ink); disc(x + out * s * 0.35, y + thick * 0.95, s * 0.42, skin);                       // the thumb under the palm
    return;
  }
  const fingers = [];
  if (arm.piano > 0.5) {
    for (let i = 0; i < 4; i++) {
      const px = x + (i - 1.5) * s * 0.52, tap = Math.max(0, Math.sin(TAU * (arm.play + i * 0.37 + arm.side * 0.2)));
      fingers.push([px, y, px + (i - 1.5) * s * 0.1, y + s * (1.05 + 0.75 * tap)]);
    }
    fingers.push([x, y, x - arm.side * s * 1.35, y + s * 0.35]);
  } else {
    const dir = Math.atan2(y - arm.elbow.y, x - arm.elbow.x);
    for (const [turn, len] of [[-0.66, 1.65], [-0.22, 1.85], [0.22, 1.8], [0.66, 1.55], [-arm.side * 1.55, 1.35]]) fingers.push([x, y, x + Math.cos(dir + turn) * s * len, y + Math.sin(dir + turn) * s * len]);
  }
  const strokes = (width, colour) => { c.lineWidth = width; c.strokeStyle = colour; for (const [x0, y0, x1, y1] of fingers) { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); } };
  strokes(s * 0.5 + 3.4, ink); disc(x, y, s * 0.9 + 2.2, ink);
  strokes(s * 0.5, skin); disc(x, y, s * 0.9, skin);
}

/** the air piano: a floating keyboard under the hands (draw it before the arms) */
export function drawKeys(c, rig, p, accent) {
  if (p.keys < 0.05) return;
  const width = 14, count = 10, left = rig.neck.x - (width * count) / 2, top = rig.neck.y + 38, tint = `rgb(${accent.map(Math.round).join()})`;
  const under = rig.arms.map((a) => Math.floor((a.hand.x - left) / width) + (Math.floor(a.play + a.side) % 3) - 1);
  c.save();
  c.globalAlpha = Math.min(1, p.keys);
  c.lineWidth = 1.6; c.strokeStyle = '#2a1c30';
  for (let i = 0; i < count; i++) { c.fillStyle = under.includes(i) ? tint : '#fff'; c.fillRect(left + i * width, top, width, 23); c.strokeRect(left + i * width, top, width, 23); }
  c.fillStyle = '#2a1c30';
  for (let i = 1; i < count; i++) if (![3, 7].includes(i)) c.fillRect(left + i * width - 4, top, 8, 13);
  c.restore();
}

/** what flies off the hands */
export function drawEffects(c, rig, p, accent) {
  c.save();
  c.lineCap = 'round';
  for (const a of rig.arms) {
    if (a.breeze < 0.05) continue;
    const towards = a.side > 0 ? Math.PI : 0;
    for (let i = 0; i < 3; i++) {
      c.globalAlpha = a.breeze * (0.85 - i * 0.22);
      c.beginPath(); c.arc(a.hand.x, a.hand.y, 18 + i * 8, towards - 0.55, towards + 0.55);
      c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
    }
  }
  if (p.rope > 0.05) {
    const { hand } = rig.arms[1], turn = TAU * p.spin, cx = hand.x + 8 * Math.cos(turn), cy = hand.y - 30 + 4 * Math.sin(turn);
    c.globalAlpha = p.rope;
    for (const [width, colour] of [[6.5, '#4b2438'], [3, '#ffe9a8']]) {
      c.lineWidth = width; c.strokeStyle = colour;
      c.beginPath(); c.moveTo(hand.x, hand.y); c.quadraticCurveTo(hand.x + 12, hand.y - 12, cx + 30 * Math.cos(turn), cy + 11 * Math.sin(turn)); c.stroke();
      c.beginPath(); c.ellipse(cx, cy, 34, 11 + 2 * Math.sin(turn), 0.12 * Math.cos(turn), 0, TAU); c.stroke();
    }
    c.globalAlpha = 1;
  }
  if (p.glow > 0.05) for (const a of rig.arms) glowStick(c, a, p, a.side < 0 ? '#ffe45c' : '#5df2d6');     // two colours that stand out against any theme
  if (p.gun > 0.05) blaster(c, rig.arms[p.aim > 0 ? 1 : 0], p);
  if (p.dash > 0.05) {                                                     // speed lines trailing behind a sprint
    const back = p.face > 0 ? -1 : 1;
    c.lineCap = 'round'; c.strokeStyle = '#fff';
    for (let i = 0; i < 4; i++) {
      const y = rig.hip.y - 92 + i * 34, x = rig.hip.x + back * (78 + (i % 2) * 22);
      c.globalAlpha = p.dash * (0.55 - (i % 2) * 0.15); c.lineWidth = 4 - (i % 2);
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + back * (40 + (i % 3) * 14), y); c.stroke();
    }
    c.globalAlpha = 1;
  }
  if (p.burst > 0.02) {
    const spread = 1 - p.burst, tint = `rgb(${accent.map(Math.round).join()})`;
    c.globalAlpha = p.burst;
    for (let i = 0; i < 16; i++) {
      const dir = (i / 16) * TAU + 0.2, far = 98 + (42 + (i % 3) * 18) * spread, r = 4 + 5 * p.burst + (i % 2) * 2;
      const x = rig.neck.x + Math.cos(dir) * far, y = rig.neck.y - 20 + Math.sin(dir) * far * 1.15;
      c.beginPath(); c.moveTo(x, y - r);
      for (const [px, py] of [[r, 0], [0, r], [-r, 0], [0, -r]]) c.quadraticCurveTo(x, y, x + px, y + py);
      c.fillStyle = i % 2 ? tint : '#fff'; c.fill();
    }
  }
  c.restore();
}

/** where the mouth of the blaster is, in the dancer's own units (feet at 0, 0) */
export function muzzleOf(rig, p) {
  const { hand, elbow } = rig.arms[p.aim > 0 ? 1 : 0], dir = Math.atan2(hand.y - elbow.y, hand.x - elbow.x);
  return { x: hand.x + Math.cos(dir) * 44 + Math.sin(dir) * 11 * p.aim, y: hand.y + Math.sin(dir) * 44 - Math.cos(dir) * 11 * p.aim, dir };
}

/** her portal blaster: a stubby white toy with a glass ball that shows the colour of the next shot and a ring for a mouth */
function blaster(c, arm, p) {
  const { hand, elbow, side } = arm, dir = Math.atan2(hand.y - elbow.y, hand.x - elbow.x), colour = PORTALS[side > 0 ? 1 : 0];
  c.save(); c.translate(hand.x, hand.y); c.rotate(dir); c.scale(1.45, Math.cos(dir) < 0 ? -1.45 : 1.45); c.globalAlpha = p.gun; c.lineJoin = 'round'; c.lineCap = 'round';
  const shape = (draw, fill) => { c.beginPath(); draw(); c.fillStyle = fill; c.fill(); c.lineWidth = 2.2; c.strokeStyle = '#2b1a2c'; c.stroke(); };
  shape(() => c.roundRect(-5, -2, 9, 15, 3), '#4a3b5c');                                  // the grip in her fist
  shape(() => c.roundRect(-11, -16, 33, 17, 8), '#f4f1fb');                               // the body
  shape(() => c.roundRect(20, -13, 8, 11, 2), '#4a3b5c');
  shape(() => c.ellipse(30, -7.5, 4, 8.5, 0, 0, Math.PI * 2), colour);                    // the mouth
  shape(() => c.arc(4, -17, 7.5, 0, Math.PI * 2), colour);                                // the glass ball
  c.fillStyle = '#fff'; c.beginPath(); c.arc(1.5, -19.5, 2.4, 0, Math.PI * 2); c.fill();
  c.restore();
}

/** a glow stick in a hand, carried on along the forearm, with two fading copies behind it where it has just been (the windmills go round) */
function glowStick(c, arm, p, colour) {
  const { hand, elbow, side } = arm, along = Math.atan2(hand.y - elbow.y, hand.x - elbow.x) + 0.3 * side * Math.sin(Math.PI * 2 * p.spin);
  c.save(); c.lineCap = 'round';
  for (const [back, alpha] of [[0.8, 0.16], [0.4, 0.34], [0, 1]]) {
    const dir = along + back * side, x = hand.x + Math.cos(dir) * 34, y = hand.y + Math.sin(dir) * 34;
    for (const [width, ink, a] of [[13, colour, 0.3], [6, colour, 1], [2.2, '#fff', 0.9]]) {
      c.globalAlpha = p.glow * alpha * a; c.lineWidth = width; c.strokeStyle = ink;
      c.beginPath(); c.moveTo(hand.x, hand.y); c.lineTo(x, y); c.stroke();
    }
  }
  c.restore();
}

/** a character in a pose, feet at (0, 0) */
export function drawDancer(c, character, p, accent, options = {}) {
  character.behind?.(c, p, accent, options);
  c.save();
  c.translate(0, -p.lift);
  c.scale(Math.abs(p.sx) < 0.06 ? 0.06 : p.sx, 1);
  const rig = skeleton(p, character.body);
  rig.props = () => drawKeys(c, rig, p, accent);       // the character calls this before it draws the arms
  character.draw(c, rig, p, accent, options);
  drawEffects(c, rig, p, accent);
  c.restore();
}
