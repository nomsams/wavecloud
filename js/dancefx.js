// What the dancer's stunts draw over the whole player: the two portals, the shot that opens each, and her going into one and coming
// out of the other. The pose says what happens (js/dancemoves.js: gl, gr, melt, bolt, lap); this file only draws it.

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (v, n) => ((v % n) + n) % n;
/** the left portal's colour and the right one's (also the light in the blaster before each shot) */
export const PORTALS = ['#38e8c6', '#b06cff'];

/** where the two portals stand on a screen W wide, for a dancer whose box is h tall with her feet at y */
export function portalsOn(W, y, h) {
  const rx = Math.max(14, h * 0.14), ry = h * 0.6, margin = rx + 8;
  return { left: margin, right: W - margin, y: y - h * 0.5, rx, ry };
}

/** where her middle is: `lap` screens' worth of the way from one portal to the other, coming back in at the far side */
export function lapped(home, lap, { left, right }, half) {
  const span = right - left, start = clamp(home, left + half, right - half);
  return left + wrap(start + lap * span - left, span);
}

function portal(g, x, y, rx, ry, colour, open, melt, time) {
  if (open <= 0.01) return;
  const grow = open < 1 ? open * (1 + 0.35 * Math.sin(Math.PI * open)) : 1;          // it pops open a little too wide
  const shrink = 1 - 0.55 * melt * melt, a = rx * grow * shrink, b = ry * grow * shrink, fade = 1 - melt;
  g.save(); g.translate(x, y);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, 'rgba(8,4,20,0.95)'); glow.addColorStop(0.55, 'rgba(20,10,44,0.92)'); glow.addColorStop(0.86, colour); glow.addColorStop(1, 'rgba(255,255,255,0.0)');
  g.save(); g.scale(a * 1.18, b * 1.06); g.globalAlpha = 0.95 * fade; g.fillStyle = glow; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore();
  g.lineCap = 'round'; g.shadowColor = colour; g.shadowBlur = 16;
  // the swirl inside, turning with the music
  for (let i = 0; i < 4; i++) {
    const r = 0.25 + i * 0.17, from = time * (2.6 - i * 0.4) + i * 2.1;
    g.globalAlpha = (0.75 - i * 0.1) * fade; g.strokeStyle = i % 2 ? '#fff' : colour; g.lineWidth = 2.4 - i * 0.3;
    g.beginPath(); g.ellipse(0, 0, a * r, b * r, 0, from, from + 2.2); g.stroke();
  }
  // the rim: whole, or broken into pieces that drift off and fall as it dissolves
  const pieces = 28;
  for (let i = 0; i < pieces; i++) {
    const t = (i / pieces) * TAU + time * 0.9, seed = wrap(Math.sin(i * 91.7) * 43758.5, 1), out = 1 + melt * (0.3 + seed) * 0.9;
    g.globalAlpha = clamp(1 - melt * (0.8 + seed * 0.7), 0, 1);
    for (const [width, ink] of [[7, colour], [2.4, '#fff']]) {
      g.lineWidth = width * (1 - 0.6 * melt); g.strokeStyle = ink; g.beginPath();
      g.ellipse(melt * (seed - 0.5) * rx * 3, melt * melt * ry * (0.2 + 0.5 * seed), a * out, b * out, 0, t, t + (TAU / pieces) * (1.15 - 0.85 * melt)); g.stroke();
    }
  }
  g.restore();
}

/** the shot: a ball of light with a tail, `u` of the way from the blaster to where its portal will open */
function bolt(g, from, to, u, colour) {
  const at = (k) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
  const head = at(u), tail = at(Math.max(0, u - 0.35));
  g.save(); g.lineCap = 'round'; g.shadowColor = colour; g.shadowBlur = 18;
  for (const [width, ink, alpha] of [[12, colour, 0.45], [5, colour, 0.9], [2, '#fff', 1]]) { g.globalAlpha = alpha; g.lineWidth = width; g.strokeStyle = ink; g.beginPath(); g.moveTo(tail.x, tail.y); g.lineTo(head.x, head.y); g.stroke(); }
  g.globalAlpha = 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(head.x, head.y, 6, 0, TAU); g.fill();
  g.restore();
}

/**
 * The whole scene on a canvas as big as the player.
 * @param art    her picture as js/dancer.js composed it (reflection and all): {canvas, w, tall, floor} in screen pixels, `floor` from its top
 * @param at     {W, x, y, h}: the screen's width, where she stands (middle, feet) and the height of her box
 * @param muzzle where the blaster's mouth is on the screen
 */
export function drawPortalScene(g, { art, at, pose, muzzle, time, zoom = 0 }) {
  const P = portalsOn(at.W, at.y, at.h), ends = [[P.left, pose.gl, PORTALS[0]], [P.right, pose.gr, PORTALS[1]]];
  for (const [x, open, colour] of ends) portal(g, x, P.y, P.rx, P.ry, colour, open, pose.melt, time);
  const [inL, inR] = [pose.gl > 0.6 && pose.melt < 0.5, pose.gr > 0.6 && pose.melt < 0.5], through = inL && inR;
  const half = at.h * 0.2, middle = through ? lapped(at.x, pose.lap, P, half) : at.x;
  g.save();
  if (through) { g.beginPath(); g.rect(P.left, -at.h, P.right - P.left, at.y + at.h * 3); g.clip(); }       // past a portal she is not here any more
  const span = P.right - P.left, k = 1 + zoom;
  for (const x of through ? [middle - span, middle, middle + span] : [middle]) g.drawImage(art.canvas, x - (art.w / 2) * k, at.y - art.floor * k, art.w * k, art.tall * k);
  g.restore();
  if (through) for (const [x, , colour] of ends) {                                  // a seam of light where she goes in and comes out
    g.save(); g.globalAlpha = 0.6 * (1 - pose.melt); g.strokeStyle = colour; g.shadowColor = colour; g.shadowBlur = 14; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, P.y - P.ry * 0.9); g.lineTo(x, P.y + P.ry * 0.9); g.stroke(); g.restore();
  }
  if (pose.bolt > 0 && pose.bolt < 1 && muzzle) { const right = pose.aim > 0; bolt(g, muzzle, { x: right ? P.right : P.left, y: P.y }, pose.bolt, PORTALS[right ? 1 : 0]); }
}
