// The dance moves. They move a body, not a character: a pose is a few numbers (where the hips, feet and hands are), js/dancerig.js turns
// them into joints, and a character is only a drawing over those joints, so characters can be swapped without touching a move.
// Units: the floor is y = 0 and y grows downwards, the hips rest at -104, hands are measured from the base of the neck.

import { compile, playTrace } from './movefmt.js';
import { TRACES } from './movedata.js';

const TAU = Math.PI * 2;

const REST = { hx: 0, hy: -104, lean: 0, tilt: 0, flx: -20, fly: 0, frx: 20, fry: 0, alx: -46, aly: 58, arx: 46, ary: 58, sx: 1, lift: 0, mouth: 0, happy: 0,
  face: 0,            // head and shoes turned to the left (-1) or right (1)
  kl: -1, kr: 1,      // which way each knee bends (the default is outwards)
  ul: -1, ur: 1,      // which way each elbow bends (the default is outwards)
  tl: 0, tr: 0,       // heel raised, standing on the toe (negative: only the heel touches)
  dx: 0,              // how far the whole body has travelled sideways
  el: 0, er: 0,       // the hand goes to the ear (1), wherever this character has its ears
  ol: 0, or: 0,       // open hand
  zl: 0, zr: 0,       // the hand comes towards you
  long: 0,            // the arms stretch, cartoon style
  piano: 0, play: 0,  // fingers pointing down and tapping (play counts the taps)
  flat: 0,            // the palm held flat towards the floor, fingers together and pointing outwards (hitting an air drum from underneath)
  keys: 0,            // the air piano shows
  bl: 0, br: 0,       // the breeze of a fanning hand
  sl: 0, sr: 0,       // shoulder lifted (negative: dropped)
  ptl: 0, ptr: 0,     // the shoe pivots (left foot: positive turns the toes in; right foot: negative)
  burst: 0,           // confetti as the drop lands
  rope: 0, spin: 0,   // a lasso swung over the raised right hand (spin: how far round it is, in turns)
  cl: 0, cr: 0,       // the hand sits on top of the head as a bunny ear (1)
  flick: 0,           // the bunny-ear palms closing (0 open, 1 folded)
  roll: 0,            // the hip line tilted (radians, positive: the right side lower)
  skirt: 0, hair: 0,
  glow: 0,            // a glow stick in each hand (spin: how far round they have turned)
  go: 0,              // running off the screen: -1 just past the left edge, 1 just past the right
  dash: 0,            // speed lines behind her
  gun: 0, aim: 1,     // the portal blaster, in the hand on the side `aim` points (-1 left, 1 right)
  bolt: 0,            // its shot on the way, 0 to 1
  gl: 0, gr: 0,       // the left and right portal, 0 shut to 1 open
  melt: 0,            // the portals crumbling away
  lap: 0 };           // between the portals, in trips from one to the other
//// extra kicks for the secondary motion: the skirt's cloth sees the hips this much higher (pixels), the hair swings this far (radians)
const pose = (p) => ({ ...REST, ...p });
/** a dance traced off a clip: js/movedata.js (made by tools/trace-moves.mjs), the same angles for any body */
/** (the move gets the body that plays it, as `poseOf(move, b, body)`, and puts its hands and feet where that body's own arms and legs reach) */
const traced = (name) => { const c = compile(TRACES[name]); return (b, body) => playTrace(c, b, REST, body); };

const hit = (b) => (Math.cos(TAU * b) + 1) / 2;              // 1 on the beat, 0 half-way to the next
const swing = (b, beats = 2) => Math.sin((TAU * b) / beats); // one full left-right per `beats`
const frac = (v) => v - Math.floor(v);
const wrap = (v, m) => ((v % m) + m) % m;
const ease = (u) => { const v = Math.max(0, Math.min(1, u)); return v * v * (3 - 2 * v); };
export const mix = (a, b, u) => { const o = {}; for (const k in a) o[k] = a[k] + (b[k] - a[k]) * u; return o; };
/** the same pose, left and right swapped */
export const mirror = (p) => ({ ...p, hx: -p.hx, lean: -p.lean, tilt: -p.tilt, roll: -p.roll, hair: -p.hair, flx: -p.frx, fly: p.fry, frx: -p.flx, fry: p.fly, alx: -p.arx, aly: p.ary, arx: -p.alx, ary: p.aly, kl: -p.kr, kr: -p.kl, ul: -p.ur, ur: -p.ul, tl: p.tr, tr: p.tl,
  face: -p.face, dx: -p.dx, go: -p.go, lap: -p.lap, aim: -p.aim, gl: p.gr, gr: p.gl, el: p.er, er: p.el, ol: p.or, or: p.ol, zl: p.zr, zr: p.zl, bl: p.br, br: p.bl, sl: p.sr, sr: p.sl, ptl: -p.ptr, ptr: -p.ptl, cl: p.cr, cr: p.cl });
/** held poses, one every `len` beats: the body snaps into each so that it arrives exactly on its time */
const keys = (frames, len, b, snap = 0.65) => { const t = b / len, i = Math.floor(t); return mix(frames[wrap(i, frames.length)], frames[wrap(i + 1, frames.length)], ease((frac(t) - (1 - snap)) / snap)); };

/** a move that turns to face the other way every `every` beats, swinging round over half a beat */
const turning = (move, every) => (b) => {
  const p = move(b), side = (t) => (wrap(Math.floor(t / every), 2) ? mirror(p) : p), into = wrap(b, every);
  return into < 0.5 ? mix(side(b - every / 2), side(b), ease(into / 0.5)) : side(b);
};

// Brazilian funk footwork, one position every half beat: heel kicks, crossed feet, knees in and out, back kicks.
const HEEL = pose({ hx: -9, hy: -97, lean: -0.07, tilt: -0.12, flx: -12, frx: 52, fry: -9, tr: -0.8, alx: -62, aly: 14, arx: 16, ary: 30, mouth: 1 });
const CROSS = pose({ hy: -99, flx: 13, frx: -13, tl: 0.7, alx: -16, aly: 24, arx: 16, ary: 24 });
const KNEES_IN = pose({ hy: -90, flx: -34, frx: 34, kl: 1, kr: -1, tilt: 0.1, alx: -60, aly: 30, arx: 60, ary: 30, mouth: 1 });
const KNEES_OUT = pose({ hy: -88, flx: -28, frx: 28, tilt: -0.1, alx: -26, aly: 6, arx: 26, ary: 6, happy: 1 });
const KICK = pose({ hx: 8, hy: -100, lean: 0.1, tilt: 0.08, flx: -34, fly: -28, tl: 0.8, frx: 12, alx: -58, aly: -6, arx: 34, ary: 44, mouth: 1 });
const PASSINHO = [HEEL, CROSS, mirror(HEEL), mirror(CROSS), KNEES_IN, KNEES_OUT, KICK, mirror(KICK)];
const SNAP = pose({ ul: -0.3, ur: 0.3, hx: 7, lean: 0.07, tilt: 0.14, flx: -24, frx: 26, tr: 0.5, alx: 10, aly: 20, arx: 58, ary: 2, happy: 1 });
const SNAPS = [SNAP, mirror(SNAP)];
// the Trump dance: one fist pumps in front while the other draws back, hips swinging against them
const FIST = pose({ hx: 11, hy: -101, lean: -0.08, tilt: 0.09, flx: -25, frx: 25, tl: 0.4, alx: -8, aly: 28, zl: 1, arx: 64, ary: 43, mouth: 0.2 });
const FISTS = [FIST, mirror(FIST)];

// the C-walk, footwork only: step behind, heel out, toes in, toes out, then the same on the other side
const BEHIND = pose({ hx: 7, hy: -99, lean: -0.09, tilt: 0.11, flx: -18, ptl: -0.6, frx: -3, fry: -10, tr: 0.9, ptr: -1.4, alx: -56, aly: 28, arx: 34, ary: 46 });
const HEEL_OUT = pose({ hx: -10, hy: -96, lean: 0.1, tilt: -0.08, flx: -20, ptl: 2, tl: 0.4, frx: 52, fry: -5, tr: -0.9, alx: -34, aly: 46, arx: 62, ary: 20 });
const TOES_IN = pose({ hy: -106, lean: 0.03, tilt: -0.05, flx: -22, frx: 22, ptl: 2, ptr: -2, tl: 0.4, tr: 0.4, alx: -48, aly: 34, arx: 48, ary: 34 });      // standing tall, feet under the hips, the toes turned in (knees in made the shins cross like an X)
const TOES_OUT = pose({ hy: -95, tilt: 0.05, flx: -10, frx: 10, ptl: -0.9, ptr: 0.9, alx: -40, aly: 46, arx: 40, ary: 46, mouth: 0.3 });
const CWALK = [BEHIND, HEEL_OUT, TOES_IN, TOES_OUT, mirror(BEHIND), mirror(HEEL_OUT), mirror(TOES_IN), mirror(TOES_OUT)];

// the two-step: step out, bring the other foot in with a clap beside the head, then the same to the other side
const OPEN = pose({ hx: 5, lean: 0.04, tilt: -0.07, flx: -30, frx: 30, alx: -40, aly: 54, arx: 52, ary: 46, mouth: 0.3 });
const CLOSE = pose({ dx: 24, hx: 6, lean: 0.07, tilt: 0.13, flx: -9, tl: 0.7, frx: 10, alx: 38, aly: 2, arx: 54, ary: -6, ol: 1, or: 1, happy: 1 });
const TWOSTEP = [OPEN, CLOSE, mirror(OPEN), mirror(CLOSE)];

// ---------- ombrinho: Brazil's shoulder dance ----------
const pop = (x) => Math.tanh(2.6 * x) / Math.tanh(2.6);       // hurries between the ends and stays there a moment
/** the basic: one shoulder up per beat, the other down, forearms loose in front */
const ombrinho = (b) => {
  const s = pop(Math.cos(Math.PI * b)), sl = 12 * s, sr = -12 * s;
  return pose({ hx: -6 * s, hy: -101 + 6 * hit(b), lean: -0.06 * s, tilt: 0.13 * s, flx: -24, frx: 24, tr: 0.4 * Math.max(0, s), tl: 0.4 * Math.max(0, -s),
    sl, sr, alx: -34, aly: 36 - 1.5 * sl, arx: 34, ary: 36 - 1.5 * sr, zl: Math.max(0, s) * 0.5, zr: Math.max(0, -s) * 0.5, mouth: 0.3 });
};
/** double: like the basic, but the raised shoulder pops twice before the other one takes over */
const ombrinhoDouble = (b) => {
  const v = wrap(b + 0.25, 2), s = (v < 1 ? 1 : -1) * ease(Math.min(wrap(v, 1), 1 - wrap(v, 1)) / 0.22), twice = 0.4 + 0.6 * hit(2 * b);
  const sl = s > 0 ? 15 * s * twice : 9 * s, sr = s < 0 ? -15 * s * twice : -9 * s;
  return pose({ hx: -6 * s, hy: -101 + 5 * hit(2 * b), lean: -0.06 * s, tilt: 0.13 * s, flx: -24, frx: 24, tr: 0.4 * Math.max(0, s), tl: 0.4 * Math.max(0, -s),
    sl, sr, alx: -34, aly: 36 - 1.4 * sl, arx: 34, ary: 36 - 1.4 * sr, zl: Math.max(0, s) * 0.5, zr: Math.max(0, -s) * 0.5, mouth: 0.3 });
};
/** rolling: the shoulders circle one after the other, the whole body riding the wave */
const ombrinhoRoll = (b) => {
  const l = Math.sin(Math.PI * b), r = Math.sin(Math.PI * b - 1.9), s = Math.sin((Math.PI * b) / 2);
  return pose({ hx: 11 * s, hy: -102 + 5 * hit(b), lean: -0.09 * s, tilt: 0.12 * s, flx: -26, frx: 26, sl: 11 * l, sr: 11 * r,
    alx: -46 + 12 * Math.cos(Math.PI * b), aly: 42 - 1.3 * 11 * l, arx: 46 + 12 * Math.cos(Math.PI * b - 1.9), ary: 42 - 1.3 * 11 * r,
    zl: Math.max(0, Math.cos(Math.PI * b)) * 0.7, zr: Math.max(0, Math.cos(Math.PI * b - 1.9)) * 0.7, happy: 1 });
};
/** low: sinking down over four beats and coming back up, shoulders never stopping */
const ombrinhoLow = (b) => {
  const deep = ease(1 - Math.abs(wrap(b, 8) - 4) / 4), p = ombrinho(b);
  return { ...p, hy: p.hy + 21 * deep, flx: -24 - 18 * deep, frx: 24 + 18 * deep, alx: -34 - 10 * deep, aly: p.aly + 8 * deep, arx: 34 + 10 * deep, ary: p.ary + 8 * deep, mouth: deep };
};
/** travelling: four beats of small slides to one side with the leading arm out, then back */
const ombrinhoStep = (b) => {
  const q = wrap(b + 2, 8), right = q < 4, p = ombrinho(b), lift = Math.max(0, Math.sin(TAU * b)) * 13, go = ease(Math.min(wrap(q, 4), 4 - wrap(q, 4)) / 0.6);
  const out = { dx: right ? -46 + 23 * q : 46 - 23 * (q - 4), fly: right ? 0 : -lift, fry: right ? -lift : 0, face: (right ? 0.45 : -0.45) * go };
  const arm = right ? { arx: 34 + 38 * go, ary: p.ary - 34 * go, or: 1 } : { alx: -34 - 38 * go, aly: p.aly - 34 * go, ol: 1 };
  return { ...p, ...out, ...arm };
};

// ---------- hopak, the Cossack dance ----------
// squat kicks: down low with the arms folded, one leg shooting out on every beat
const SQUAT = pose({ hy: -56, flx: -22, frx: 22, tl: 0.7, tr: 0.7, alx: 18, aly: 22, arx: -18, ary: 30, mouth: 0.5 });
const SHOOT = pose({ hx: -7, hy: -52, lean: -0.1, tilt: 0.07, flx: -14, tl: 0.7, frx: 96, fry: -13, tr: -1, alx: 18, aly: 22, arx: -18, ary: 30, mouth: 1 });
const SQUATS = [SHOOT, SQUAT, mirror(SHOOT), SQUAT];
const hopakSquat = (b) => { const p = keys(SQUATS, 0.5, b, 0.7); p.hy -= 7 * Math.sin(Math.PI * frac(b)) ** 2; return p; };
// heel taps: one heel out, the arm on that side thrown wide, the other hand on the hip
const TAP = pose({ hx: -9, hy: -99, lean: -0.09, tilt: 0.13, flx: -14, frx: 54, fry: -6, tr: -1, alx: -26, aly: 40, arx: 84, ary: -10, or: 1, long: 0.12, happy: 1 });
const HOME = pose({ hy: -93, flx: -13, frx: 13, alx: -26, aly: 40, arx: 26, ary: 40, mouth: 0.5 });
const TAPS = [TAP, HOME, mirror(TAP), HOME];
const hopakHeel = (b) => { const p = keys(TAPS, 1, b, 0.6); p.hy += 5 * hit(2 * b); return p; };
// the split jump: crouch on one beat, fly with the legs wide on the next, hands towards the toes
const LOAD = pose({ hy: -66, flx: -26, frx: 26, alx: -30, aly: 38, arx: 30, ary: 38 });
const SPLIT = pose({ lift: 36, hy: -92, flx: -88, fly: -34, tl: 0.8, frx: 88, fry: -34, tr: 0.8, alx: -86, aly: 26, arx: 86, ary: 26, ol: 1, or: 1, long: 0.18, mouth: 1, happy: 1 });
const hopakJump = (b) => keys([LOAD, SPLIT], 1, b, 0.55);

// ---------- Gangnam style ----------
// riding the horse: legs wide, bouncing from foot to foot (right, left, right, right, then the other way round) with the wrists
// crossed on the reins; every other eight beats one arm leaves them to swing the lasso
const GALLOP = [1, -1, 1, 1, -1, 1, -1, -1];
const gangnam = (b) => {
  const u = frac(b), hop = Math.sin(Math.PI * u), right = GALLOP[wrap(Math.floor(b), GALLOP.length)] > 0, jolt = hit(b);
  const p = pose({ hx: (right ? -6 : 6) * hop, hy: -90 + 8 * jolt, tilt: 0.07 * swing(b, 4), lift: 5 * hop, flx: -38, fly: right ? 0 : -17 * hop, frx: 38, fry: right ? -17 * hop : 0,
    alx: 9, aly: 28 + 10 * jolt, arx: -9, ary: 23 + 10 * jolt, zl: 0.3, zr: 0.3, mouth: 0.4 });
  const w = ease(Math.min(wrap(b, 16) - 8, 16 - wrap(b, 16)) / 0.6);          // 0 on the reins, 1 swinging
  if (w <= 0) return p;
  return mix(p, { ...p, arx: 70 + 15 * Math.cos(TAU * b), ary: -70 + 7 * Math.sin(TAU * b), long: 0.55, zr: 0, rope: 1, spin: b, happy: 1, mouth: 1 }, w);
};

// ---------- the Caramell dance and friends ----------
/** the eyes: open for a while, then squeezed shut with joy */
const glee = (b) => (wrap(b, 16) >= 8 && wrap(b, 16) < 12 ? 1 : 0);
// Measured off the Caramelldansen video, in tenths of a beat from the beat: where the hips are (the side changes every beat) and
// how low the body is. The hips are thrown across just before the beat, rest there and drift back; the body drops as they land.
const SWAY = [0.8, 1, 0.95, 0.8, 0.65, 0.5, 0.35, 0.2, 0.05, -0.35];
const DIP = [0.8, 1, 0.9, 0.6, 0.3, 0.2, 0.05, 0, 0, 0.3];
const tenths = (table, b, after) => { const u = frac(b) * 10, i = Math.min(9, Math.floor(u)), next = i < 9 ? table[i + 1] : after; return table[i] + (next - table[i]) * (u - i); };
/** how far down the bounce is at this beat: 0 standing tall, 1 at the bottom (the party stage and the camera follow it too) */
export const bounceOf = (b) => tenths(DIP, b, DIP[0]);
const swayOf = (b) => (wrap(Math.floor(b), 2) ? -1 : 1) * tenths(SWAY, b, -SWAY[0]);
/** moves one after another, each for its beats, sliding from one into the next */
const medley = (parts) => {
  const total = parts.reduce((n, [, beats]) => n + beats, 0);
  return (b) => {
    let t = wrap(b, total), i = 0;
    while (t >= parts[i][1]) t -= parts[i++][1];
    const here = parts[i][0](b);
    return t < 0.5 ? mix(parts[wrap(i - 1, parts.length)][0](b), here, ease(t / 0.5)) : here;
  };
};

/** bunny ears: elbows wide, hands on top of the head folding with every bounce, hips thrown from side to side on the spot */
const bunny = (b) => {
  const x = swayOf(b), d = bounceOf(b), knee = x > 0 ? -1 : 1;
  return pose({ hx: 22 * x, hy: -108 + 17 * d, lean: -0.3 * x, tilt: 0.19 * x, flx: -11, frx: 11, kl: knee, kr: knee,
    cl: 1, cr: 1, long: 0.95, flick: d, happy: glee(b), mouth: wrap(b, 8) < 6 ? 1 : 0.5 });
};
// sweep and clap: on one beat an arm is thrown out to the side while the other lies across the chest, on the next the hands
// clap together by the other hip
const SWEEP = pose({ flx: -17, frx: 17, alx: 12, aly: 18, arx: 82, ary: 32, ol: 1, or: 1, long: 0.12, mouth: 1 });
const CLAP = pose({ flx: -17, frx: 17, alx: -36, aly: 44, arx: -25, ary: 43, ur: 0, ol: 1, or: 1, long: 0.15, mouth: 1 });
const APART = pose({ flx: -17, frx: 17, alx: -42, aly: 36, arx: 42, ary: 36, ol: 1, or: 1, mouth: 1 });
const FLING = pose({ flx: -17, frx: 17, alx: -88, aly: -34, arx: 88, ary: -34, ol: 1, or: 1, long: 0.2, mouth: 1 });
// eight beats that do not repeat: sweep and clap to one side, to the other, quick alternating claps, then both arms flung wide twice before the turn
const CLAPS = [SWEEP, SWEEP, CLAP, APART,  mirror(SWEEP), mirror(SWEEP), mirror(CLAP), APART,  SWEEP, CLAP, mirror(SWEEP), mirror(CLAP),  FLING, APART, FLING, CLAP];
const clapFling = turning((b) => {
  const x = swayOf(b), knee = x > 0 ? -1 : 1;
  return { ...keys(CLAPS, 0.5, b, 0.6), hx: 15 * x, hy: -106 + 14 * bounceOf(b), lean: -0.2 * x, tilt: 0.14 * x, kl: knee, kr: knee, happy: wrap(b, 8) < 4 ? 1 : 0 };
}, 8);
// skipping: a leg is flicked out to the side, drawn in, set out again, then the other leg takes over; the arms swing out wide
// on every other beat
const FLICK = pose({ flx: -54, fly: -22, tl: 0.8, frx: 13 });
const DRAW_IN = pose({ flx: -14, fly: -24, tl: 1, frx: 13 });
const SHUT = pose({ flx: -8, frx: 8 });
const SET_OUT = pose({ flx: -34, fly: -12, tl: 0.5, frx: 10 });
const SKIP = [FLICK, DRAW_IN, SHUT, SET_OUT, mirror(FLICK), mirror(DRAW_IN), mirror(SHUT), mirror(SET_OUT)];
const flail = (b) => {
  const legs = keys(SKIP, 0.5, b, 0.75), x = Math.cos((Math.PI * b) / 2), wide = (1 - Math.cos(Math.PI * b)) / 2, out = 36 + 46 * wide, up = 52 - 28 * wide;
  return { ...legs, dx: 24 * x, hx: 7 * x, hy: -105 + 12 * bounceOf(b), lean: 0.09 * x, tilt: 0.1 * x, alx: -out, aly: up, arx: out, ary: up, ol: 1, or: 1, long: 0.12, happy: glee(b + 8), mouth: 1 };
};
/** a hand shading the eyes, looking one way and then the other, the other hand on the hip */
const peek = (b) => {
  const look = Math.tanh(2 * Math.cos((Math.PI * b) / 4));
  return pose({ hx: -6 * look, hy: -103 + 4 * hit(b), lean: 0.06 * look, tilt: 0.1 * look, face: 0.6 * look, flx: -22, frx: 22, alx: -24, aly: 40, arx: 30, ary: -70, long: 0.45, or: 1, mouth: 0.8 });
};
/** hands on the hips, swaying */
const hips = (b) => {
  const s = swing(b, 4);
  return pose({ hx: 15 * s, hy: -102 + 4 * hit(b), lean: -0.1 * s, tilt: 0.14 * s, flx: -19, frx: 19, alx: -24, aly: 40, arx: 24, ary: 40, tr: 0.4 * Math.max(0, s), tl: 0.4 * Math.max(0, -s), happy: glee(b + 6), mouth: 0.4 });
};
/** the three together, the way the dance goes: ears for sixteen beats, eight of claps, eight of skipping */
const routine = medley([[bunny, 16], [clapFling, 8], [flail, 8]]);

// ---------- Mr. Bean ----------
// "Boombastic" on the street in Mr. Bean's Holiday: the wings (the leg strut and the full dance were taken out).
// arms out like wings, tipping from side to side over crossing feet
const WING = pose({ hx: -6, hy: -99, lean: 0.13, tilt: -0.1, flx: 6, frx: 30, tl: 0.6, alx: -86, aly: 40, arx: 78, ary: -42, ol: 1, or: 1, long: 0.35, mouth: 0.5 });
const WINGS = [WING, mirror(WING)];
const beanWings = (b) => { const p = keys(WINGS, 1, b, 0.7); p.hy += 8 * bounceOf(b); p.dx = 26 * swing(b, 8); return p; };


// ---------- the way into a drop ----------
/** fanning herself with one hand, changing hands every four beats */
const fan = (b) => {
  const f = Math.sin(TAU * 2 * b), p = pose({ hx: -5, hy: -103 + 3 * hit(b), lean: -0.03, tilt: -0.14, alx: -34, aly: 46, arx: 66 + 11 * f, ary: -6 - 6 * f, or: 1, br: 1, zr: 0.35 + 0.25 * f, happy: 1, mouth: 0.8 });
  return wrap(Math.floor(b / 4), 2) === 0 ? p : mirror(p);
};
const piano = (b) => {
  const s = swing(b, 4);
  return pose({ hx: 6 * s, hy: -102 + 5 * hit(b), lean: 0.03 * s, tilt: 0.1 * swing(b), flx: -24, frx: 24, alx: -30 + 17 * s, aly: 26 + 4 * hit(2 * b), arx: 30 + 17 * s, ary: 26 + 4 * hit(2 * b + 0.5),
    ol: 1, or: 1, piano: 1, play: 4 * b, keys: 1, happy: frac(b / 8) < 0.5 ? 0 : 1, mouth: 0.3 });
};
/** the knees shaking, harder the closer the drop (k 0..1): four knocks a beat, the knees going in and out, the body quivering with them */
const quake = (b, k) => {
  const f = Math.sin(TAU * 4 * b), n = Math.tanh(3 * f);
  return { dy: 3.5 * k * f, feet: 7 * k * (1 - n), kl: -(1 - k) - n * k, kr: (1 - k) + n * k };
};
/**
 * u 0..1: the hands climb with the energy, flat and palms down, each beat pushing up as if she were hitting an air drum from underneath
 * (the pulse doubling near the top and the body starting to hop)
 */
const raise = (u, b) => {
  const k = ease(u), pulse = hit(u < 0.6 ? b : 2 * b), push = Math.pow(pulse, 2), up = 62 - 128 * k - (10 + 16 * k) * push, out = 44 + 50 * k;
  return pose({ hx: 2 * swing(b, 4) * k, hy: -104 + (5 + 7 * k) * pulse, lift: 7 * k * k * pulse, tilt: 0.04 * swing(b), flx: -22 - 8 * k, frx: 22 + 8 * k, alx: -out, aly: up, arx: out, ary: up, ol: 1, or: 1, flat: 1, long: 0.3 * k, mouth: k, happy: k > 0.7 ? 1 : 0 });
};
/** the hands high, waving and shaking, the knees starting to tremble: left is how many beats the drop is away */
const holdUp = (b, left = 4) => {
  const k = ease(1 - left / 4.5), shake = Math.sin(TAU * 4 * b), w = quake(b, k);
  return pose({ hx: 2 * k * shake, hy: -98 + 3 * hit(2 * b) + w.dy, flx: -30 + w.feet, frx: 30 - w.feet, kl: w.kl, kr: w.kr,
    alx: -100 + (2 + 5 * k) * shake, aly: -70 + (2.5 + 4 * k) * shake, arx: 100 + (2 + 5 * k) * shake, ary: -70 - (2.5 + 4 * k) * shake, ol: 1, or: 1, long: 0.4 + 0.15 * k, mouth: 1, happy: k > 0.4 ? 1 : 0 });
};
/** the music holds its breath: a low crouch, the arms drawn in like a spring, the knees knocking fast */
const coil = (b) => {
  const w = quake(b, 1);
  return pose({ hy: -84 + w.dy, flx: -26 + w.feet, frx: 26 - w.feet, kl: w.kl, kr: w.kr, tilt: 0.05 * Math.sin(TAU * 4 * b), alx: -30, aly: 28, arx: 30, ary: 28, ul: -1, ur: 1, zl: 0.6, zr: 0.6, mouth: 1, happy: 1 });
};
/** the fist pumps, one hand or two: `size` 0 is a small bounce of the fist by the shoulder, 1 the full swing overhead */
// the small pumps keep the forearm upright (within about 8 degrees) and move the fist straight up and down by the shoulder: w is 1 for the small
// one and fades out as the pump grows, and the hand target of the small one is (38, 8) to (38, 0) from the neck, where the arm has that shape
const smallness = (size) => Math.max(0, 1 - 2 * size);
const onePump = (b, size) => {
  const up = hit(b), w = smallness(size);
  return pose({ hy: -102 + (4 + 7 * size) * up, lean: 0.03 + 0.03 * size, tilt: -0.04 - 0.04 * size, alx: -34, aly: 48, flx: -28, frx: 28, ...(size < 0.5 ? { ur: 0.3 } : {}),       // the small one keeps its elbow down: fist straight up and down
    arx: w * 38 + (1 - w) * (48 + (2 + 46 * size) * up), ary: w * (8 - 8 * up) + (1 - w) * (28 - 12 * size - (12 + 92 * size) * up), long: 0.65 * size * up, mouth: 0.2 + 0.8 * size });
};
const twoPump = (b, size) => {
  const up = hit(b), w = smallness(size), out = w * 38 + (1 - w) * (40 + (4 + 52 * size) * up), high = w * (8 - 8 * up) + (1 - w) * (26 - 12 * size - (10 + 90 * size) * up);
  return pose({ hy: -101 + (4 + 6 * size) * up, tilt: 0.07 * swing(b, 4), flx: -29, frx: 29, ...(size < 0.5 ? { ul: -0.3, ur: 0.3 } : {}), alx: -out, aly: high, arx: out, ary: high, long: 0.6 * size * up, zl: 0.4 * size * up, zr: 0.4 * size * up,
    mouth: 0.2 + 0.8 * size, happy: size > 0.5 && frac(b / 8) > 0.5 ? 1 : 0 });
};
const PUMPED = { fist: onePump, pumps: twoPump };     // these drops are led in by their own small version

export const BUILD_BEATS = 32;     // how long before a drop the build-up starts, at most
export const HIT_BEATS = 8;        // how long the celebration lasts once it lands
/** jumping with the arms thrown up, once a beat */
const leap = (a) => {
  const up = Math.abs(Math.sin(Math.PI * a)), high = -64 + 18 * (1 - up);
  return pose({ lift: 38 * up, hy: -92 - 12 * up, flx: -24 - 12 * up, fly: -16 * up, frx: 24 + 12 * up, fry: -16 * up, tl: up, tr: up, alx: -94, aly: high, arx: 94, ary: high, long: 0.38, mouth: 1, happy: up > 0.5 ? 1 : 0 });
};
/** what the drop can bring (one is drawn at random for each drop), each a function of the beats since it landed */
const LANDINGS = { leap, pumps: (a) => twoPump(a, 1), fist: (a) => onePump(a, 1), roof: (a) => BANK.handsup(a), spin: (a) => BANK.twirl(a + 2) };
export const DROPS = Object.keys(LANDINGS);
const landing = (pick, after) => ({ ...(LANDINGS[pick] || leap)(after), burst: Math.max(0, 1 - after / 1.8) });

/**
 * The stage of a build-up and its pose: `left` beats until the drop (zero or less: it has landed), `length` the whole build-up,
 * `b` the beat position, `pick` one of DROPS. Fan, then air piano, then the hands climb and stay up
 * (or the small version of the pump that is coming), and the drop is celebrated.
 */
export function buildUp(left, length, b, pick, hush = 0) {
  if (left <= 0) return ['hit', landing(pick, -left)];
  if (left <= hush) {                                                // the music holds its breath, so she does too
    const still = coil(b);
    return ['hush', left < 0.4 ? mix(still, { ...landing(pick, 0), burst: 0 }, ease(1 - left / 0.4)) : still];
  }
  const open = length >= 32 ? 16 : length >= 16 ? 8 : 0;       // beats of fan and air piano before the hands start to climb, 8 each
  const p = 1 - left / length, from = open / length, top = 0.86;
  if (length - left < open) return open === 16 && length - left < 8 ? ['fan', fan(b)] : ['piano', piano(b)];
  if (PUMPED[pick]) return ['pumpup', PUMPED[pick](-left, 0.3 * Math.max(0, p - from))];     // small, on the beat of the drop to come
  if (p < top && left > 1.5) return ['raise', raise((p - from) / (top - from), b)];
  const up = holdUp(b, left);
  return ['hold', left < 0.4 ? mix(up, { ...landing(pick, 0), burst: 0 }, ease(1 - left / 0.4)) : up];
}

// The slow ones, for melodic parts: two beats to one side, two beats to the other.
const drift = (b) => Math.tanh(1.5 * Math.sin((Math.PI * b) / 2));
const breathe = (b) => (Math.cos(Math.PI * b) + 1) / 2;
/**
 * Just chilling: both feet flat on the ground, the knees giving a little on every beat, the hips rolling over from side to side and the
 * hands hanging loose. Eight beats with the hands drifting along with the hips, eight with one and then the other coming up.
 */
const chill = (b) => {
  const s = swing(b, 4), down = hit(b), q = wrap(b, 16), was = q < 8 ? 1 - ease(q) : ease(q - 8);      // was: how far into the second eight
  const lag = swing(b - 0.5, 4), up = swing(b, 2), lift = (v) => Math.max(0, v) ** 1.5;
  const hands = (drifting, pumping) => mix({ v: drifting }, { v: pumping }, was).v;
  return pose({ hx: 9 * s, hy: -103 + 6 * down, lean: -0.05 * s, roll: -0.09 * s, tilt: 0.09 * lag + 0.03 * down, flx: -19, frx: 19,
    alx: hands(-55 + 15 * lag, -50), aly: hands(63 - 4 * down - 9 * Math.abs(lag), 63 - 4 * down - 36 * lift(up)),
    arx: hands(55 + 15 * lag, 50), ary: hands(63 - 4 * down - 9 * Math.abs(lag), 63 - 4 * down - 36 * lift(-up)),      // low and wide, so that the arms hang: any nearer it reads as hands on hips
    sl: 3 * lift(up), sr: 3 * lift(-up), hair: 0.07 * lag, mouth: 0.15, happy: q >= 12 ? 1 : 0 });
};
/** both hands on the headphones, eyes closed, the head going over slowly */
const headsway = (b) => { const s = drift(b); return pose({ hx: 9 * s, hy: -105 + 3 * breathe(b), lean: -0.05 * s, tilt: 0.27 * s, el: 1, er: 1, happy: 1 }); };
/** one hand on the headphones, the other draws slow circles in the air */
const headone = (b) => { const s = drift(b), a = (Math.PI * b) / 4; return pose({ hx: 8 * s, hy: -105 + 3 * breathe(b), lean: -0.04 * s, tilt: 0.2 * s - 0.05, el: 1, arx: 74 + 14 * Math.cos(a), ary: -6 + 34 * Math.sin(a), or: 1, long: 0.2, happy: frac(b / 16) < 0.5 ? 1 : 0, mouth: 0.2 }); };
/** hands over the heart */
const heart = (b) => { const s = drift(b); return pose({ hx: 12 * s, hy: -104 + 4 * breathe(b), lean: -0.08 * s, tilt: 0.22 * s, alx: 10, aly: 24, arx: -10, ary: 30, ul: -1, ur: 1, tl: s > 0 ? 0.35 * s : 0, tr: s < 0 ? -0.35 * s : 0, happy: 1 }); };
/** both arms up, swaying like lighters at a concert */
const lighters = (b) => { const s = drift(b); return pose({ hx: -10 * s, hy: -105 + 3 * breathe(b), lean: 0.12 * s, tilt: 0.13 * s, alx: -80 + 30 * s, aly: -78, arx: 80 + 30 * s, ary: -78, ol: 1, or: 1, long: 0.65, mouth: 0.25 }); };
/** arms out, one rising while the other sinks */
const float = (b) => { const s = drift(b); return pose({ hx: 9 * s, hy: -104 + 4 * breathe(b), lean: -0.07 * s, tilt: 0.17 * s, alx: -84, aly: 14 + 36 * s, arx: 84, ary: 14 - 36 * s, ol: 1, or: 1, long: 0.25, happy: 1 }); };

// ---------- more moves ----------
/** the twist: hips thrown from side to side, heels grinding, the arms swinging against them */
const twist = (b) => {
  const s = swing(b, 2), d = hit(2 * b);
  return pose({ hx: 15 * s, hy: -93 + 4 * d, lean: -0.1 * s, tilt: -0.1 * s, flx: -28 - 5 * s, frx: 28 - 5 * s, ptl: 1.2 * s, ptr: 1.2 * s, tl: 0.4 * Math.max(0, s), tr: 0.4 * Math.max(0, -s),
    alx: -36 - 24 * s, aly: 32 + 10 * s, arx: 36 - 24 * s, ary: 32 - 10 * s, zl: 0.35, zr: 0.35, happy: glee(b), mouth: 0.4 });
};
/** the stomp: a knee drawn up and driven down on the beat, the fist on that side raised, then the other side */
const stomp = (b) => {
  const left = wrap(Math.floor(b), 2) === 0, up = Math.sin(Math.PI * Math.min(1, frac(b) / 0.85)) ** 1.2, dip = hit(b);
  const arm = { aly: -46 * up + 30 * (1 - up), alx: -52 - 10 * up };
  return pose({ hx: (left ? -7 : 7) * up, hy: -100 + 9 * dip, tilt: (left ? -0.08 : 0.08) * up, lean: (left ? -0.05 : 0.05) * up, flx: -26 - (left ? 8 : 0) * up, fly: left ? -30 * up : 0, tl: left ? up : 0,
    frx: 26 + (left ? 0 : 8) * up, fry: left ? 0 : -30 * up, tr: left ? 0 : up,
    ...(left ? { ...arm, arx: 44, ary: 44 } : { alx: -44, aly: 44, arx: 52 + 10 * up, ary: -46 * up + 30 * (1 - up) }), ol: left ? 0 : 0, long: 0.2 * up, mouth: 1, happy: dip > 0.9 ? 1 : 0 });
};
/** clapping overhead on every beat, the hands flying apart between them */
const clapOver = (b) => {
  const gap = 1 - hit(b), x = 7 + 46 * gap, y = -78 - 12 * (1 - gap);
  return pose({ hx: 5 * swing(b, 4), hy: -102 + 8 * hit(b), tilt: 0.06 * swing(b, 4), flx: -24, frx: 24, alx: -x, aly: y, arx: x, ary: y, ol: 1, or: 1, long: 0.45, mouth: 1, happy: wrap(b, 8) >= 4 ? 1 : 0 });
};
// the robot: stiff arms snapping into new corners, one position a beat
const BOT = [
  pose({ face: 0.35, alx: -26, aly: -56, ul: 1, arx: 88, ary: 40, ur: 1, flx: -13, frx: 13, tilt: 0.16 }),
  pose({ face: -0.35, alx: -14, aly: 10, arx: 14, ary: 10, zl: 1, zr: 1, ul: 1, ur: -1, flx: -13, frx: 13, tilt: -0.1, hy: -100 }),
  pose({ face: -0.35, alx: -88, aly: 40, ul: -1, arx: 26, ary: -56, ur: -1, flx: -13, frx: 13, tilt: -0.16 }),
  pose({ face: 0.35, alx: -50, aly: 58, arx: 50, ary: 58, flx: -14, frx: 14, tilt: 0.1, hy: -102 }),
];
const robot = (b) => { const p = keys(BOT, 1, b, 0.22); p.hy += 3 * hit(2 * b); p.mouth = 0; return p; };
/** the sprinkler: one hand behind the head, the other arm jerking along an arc in four stops and back */
const sprinkler = (b) => {
  const q = wrap(b, 8), stop = q < 4 ? Math.floor(q) : 7 - Math.floor(q), prev = q < 4 ? stop - 1 : stop + 1;
  const at = (n) => -0.3 + 0.52 * Math.max(0, n), ang = at(prev) + (at(stop) - at(prev)) * ease(frac(q) / 0.35);
  return pose({ hx: 5 * Math.sin(ang), hy: -102 + 4 * hit(b), tilt: 0.1 * Math.sin(ang), flx: -22, frx: 22, el: 1, arx: 22 + 66 * Math.cos(ang), ary: 6 - 66 * Math.sin(ang), or: 1, long: 0.15, mouth: 0.5, happy: 1 });
};
/** both arms up and rolling like a wave through a crowd */
const waveArms = (b) => {
  const s = Math.sin(TAU * b / 4), t = Math.sin(TAU * b / 4 - 0.9);
  return pose({ hx: 7 * s, hy: -104 + 3 * breathe(b), tilt: 0.1 * s, lean: -0.05 * s, alx: -62 - 26 * s, aly: -66 + 16 * Math.cos(TAU * b / 4), arx: 62 - 26 * t, ary: -66 + 16 * Math.cos(TAU * b / 4 - 0.9), ol: 1, or: 1, long: 0.55, happy: 1, mouth: 0.3 });
};

// ---------- the cute ones ----------
/** little hops with the paws curled up at the chest, the head tipping from side to side */
const bunnyHop = (b) => {
  const up = Math.abs(Math.sin(Math.PI * b)), s = swing(b, 4);
  return pose({ hx: 3 * s, lift: 15 * up, hy: -100 + 7 * hit(b), tilt: 0.13 * s, flx: -10, frx: 10, fly: -9 * up, fry: -9 * up, tl: up, tr: up,
    alx: -17, aly: 22, arx: 17, ary: 22, ul: -1, ur: 1, zl: 0.7, zr: 0.7, happy: 1, mouth: up });
};
/** a beckoning cat paw by the cheek, the other paw on the hip; the paws swap every eight beats */
const catPaw = (b) => {
  const flap = hit(2 * b), s = swing(b, 4);
  const p = pose({ hx: 6 * s, hy: -103 + 4 * hit(b), tilt: 0.11 * s, flx: -19, frx: 19, alx: -26, aly: 42, arx: 40 + 6 * flap, ary: -24 - 16 * flap, ur: 1, zr: 0.5, happy: 1, mouth: 0.6 });
  return wrap(Math.floor(b / 8), 2) ? mirror(p) : p;
};
/** shy: hands behind the back, the toes turned in, rocking from side to side with the head on one shoulder */
const shyWiggle = (b) => {
  const s = swing(b, 2), d = hit(2 * b);
  return pose({ hx: 8 * s, hy: -108 + 3 * d, lean: -0.05 * s, tilt: 0.2 * s, flx: -18, frx: 18, ptl: 1.4, ptr: -1.4, tl: 0.5 * Math.max(0, s), tr: 0.5 * Math.max(0, -s),         // pigeon-toed, the shoes apart so that they do not lie on each other (knees bent in made the legs cross while the hips swayed)
    alx: -13, aly: 62, arx: 13, ary: 62, happy: 1, mouth: 0.2 });
};
/** a waddling penguin: stiff flippers flapping, the body rocking from foot to foot */
const penguin = (b) => {
  const s = swing(b, 2), flap = hit(2 * b), left = s > 0;
  return pose({ hx: 9 * s, hy: -100 + 5 * hit(2 * b), lean: -0.08 * s, tilt: -0.14 * s, flx: -17, frx: 17, fly: left ? -8 : 0, fry: left ? 0 : -8, tl: left ? 0.5 : 0, tr: left ? 0 : 0.5, ptl: -1 * s, ptr: -1 * s,
    alx: -58 - 14 * flap, aly: 44 - 22 * flap, arx: 58 + 14 * flap, ary: 44 - 22 * flap, ol: 1, or: 1, long: 0.1, happy: 1, mouth: 0.6 });
};
/** sparkle hands: open hands by the face twinkling in turn, up on the toes */
const twinkle = (b) => {
  const s = swing(b, 2), a = TAU * 2 * b;
  return pose({ hx: 5 * s, hy: -102 + 6 * hit(b), tilt: 0.1 * s, flx: -17, frx: 17, tl: 0.8, tr: 0.8,
    alx: -42 + 6 * Math.sin(a), aly: -34 + 7 * Math.cos(a), arx: 42 + 6 * Math.sin(a + 2.2), ary: -34 + 7 * Math.cos(a + 2.2), ol: 1, or: 1, long: 0.15, happy: 1, mouth: 1 });
};
/** tiptoeing along daintily, the arms floating up and down like a ballerina's */
const tiptoe = (b) => {
  const s = swing(b, 2), left = wrap(Math.floor(b), 2) === 0, step = Math.sin(Math.PI * frac(b));
  return pose({ hx: 6 * s, hy: -101 + 3 * hit(b), tilt: 0.1 * s, flx: -12, frx: 12, tl: 1, tr: 1, fly: left ? -7 * step : 0, fry: left ? 0 : -7 * step,
    alx: -52 - 6 * s, aly: 18 + 14 * s, arx: 52 - 6 * s, ary: 18 - 14 * s, ol: 1, or: 1, long: 0.1, happy: 1, mouth: 0.4 });
};
/** both hands on the cheeks, squishing from side to side */
const cheeks = (b) => {
  const s = Math.tanh(2 * Math.cos(Math.PI * b)), squish = hit(2 * b);
  return pose({ hx: 3 * s, hy: -102 + 5 * squish, lean: -0.04 * s, tilt: 0.22 * s, flx: -17, frx: 17, tl: 0.4 * Math.max(0, s), tr: 0.4 * Math.max(0, -s), el: 1, er: 1, happy: 1, mouth: 0 });
};
/** waving hello with a big hand, the other hand tucked at the chest */
const hello = (b) => {
  const w = Math.sin(TAU * 2 * b);
  return pose({ hx: -4, hy: -103 + 4 * hit(b), tilt: -0.1 + 0.04 * w, flx: -19, frx: 19, alx: -16, aly: 30, ul: -1, zl: 0.4, arx: 54 + 16 * w, ary: -62 + 6 * Math.cos(TAU * 2 * b), or: 1, long: 0.3, happy: 1, mouth: 1 });
};

// Every move is a function of the beat position (0 = the first beat of a bar).
// ---------- the rave: hardstyle, hardcore and techno ----------
// Jumpstyle: a hop on every beat, and on the hop one leg is thrown out: the right one to the side, then its heel flicked up behind, then
// the same with the left. Each leg stays on its own side, so the legs never tangle.
const jumpstyle = (b) => {
  const n = wrap(Math.round(b), 4), k = hit(b) ** 1.4, side = n < 2 ? 1 : -1, out = n % 2 === 0, air = Math.sin(Math.PI * frac(b));
  const stand = 9, kick = stand + (out ? 58 : 3) * k, up = (out ? -20 : -36) * k;      // far enough out that the leg is thrown straight
  const arm = (mine) => (mine === side ? [36, 40] : [36 + 26 * k, 40 - 34 * k]);             // the arm across from the kicking leg swings out
  const [lx, ly] = arm(-1), [rx, ry] = arm(1);
  return pose({ hx: -side * 6 * k, hy: -99 + 5 * hit(b), lift: 9 * air, lean: -side * 0.08 * k, tilt: side * 0.09 * k,
    flx: -(side < 0 ? kick : stand), fly: side < 0 ? up : -4 * air, frx: side > 0 ? kick : stand, fry: side > 0 ? up : -4 * air,
    tl: side < 0 ? k : air, tr: side > 0 ? k : air, alx: -lx, aly: ly, arx: rx, ary: ry, hair: side * 0.18 * k, mouth: 0.6, happy: wrap(b, 16) >= 8 ? 1 : 0 });
};
// Hakken: the hardcore footwork, two steps a beat on the balls of the feet, the fists pumping against the feet
const hakken = (b) => {
  const side = wrap(Math.round(2 * b), 2) ? -1 : 1, k = hit(2 * b), wide = wrap(b, 8) >= 6 ? 26 : 17;
  return pose({ hx: -side * 5 * k, hy: -96 + 5 * (1 - k), tilt: side * 0.07 * k, lean: side * 0.04 * k,
    flx: -13 - (side < 0 ? wide * k : 0), fly: side < 0 ? -15 * k : 0, tl: side < 0 ? k : 0.45, frx: 13 + (side > 0 ? wide * k : 0), fry: side > 0 ? -15 * k : 0, tr: side > 0 ? k : 0.45,
    alx: -38 - (side > 0 ? 8 * k : 0), aly: 34 - (side > 0 ? 26 * k : 0), arx: 38 + (side < 0 ? 8 * k : 0), ary: 34 - (side < 0 ? 26 * k : 0),
    sl: side > 0 ? 4 * k : 0, sr: side < 0 ? 4 * k : 0, hair: side * 0.14 * k, mouth: 0.8 });
};
// The T-step of the Melbourne shuffle: gliding sideways, the standing foot twisting heel and toe while the other knee is drawn up and out
// and tapped down again. Four beats one way, four back.
const tStepBody = (b) => {
  const up = Math.sin(Math.PI * frac(b)) ** 0.8, twist = Math.sin(TAU * b);
  return pose({ hx: -7 * up, hy: -98 + 5 * hit(b), lean: 0.08, tilt: -0.06, flx: -11 - 4 * twist, ptl: 1.3 * twist, frx: 22 - 8 * up, fry: -30 * up, tr: up,
    alx: -60 + 10 * up, aly: 22 - 12 * up, arx: 52 - 10 * up, ary: 40 + 8 * up, hair: 0.1 * twist, mouth: 0.4 });
};
const tStepTurn = turning(tStepBody, 4);
const tStep = (b) => ({ ...tStepTurn(b), dx: 34 * (1 - 2 * Math.abs(wrap(b, 8) / 4 - 1)) });
// Hardstyle's reverse bass: a wide stance, the whole body dropping on every beat, one fist after the other punched to the sky; on the
// seventh beat both are cocked and on the eighth both go up
const PUNCH = pose({ flx: -32, frx: 32, hx: 6, lean: 0.05, tilt: 0.12, alx: -34, aly: 24, arx: 84, ary: -92, sr: 3, long: 0.7, mouth: 1 });       // beside the big head, not across the face
const COCK = pose({ flx: -32, frx: 32, alx: -38, aly: 20, arx: 38, ary: 20, mouth: 0.4 });
const BOTH_UP = pose({ flx: -32, frx: 32, alx: -84, aly: -92, arx: 84, ary: -92, long: 0.7, happy: 1, mouth: 1 });
const SKY = [PUNCH, mirror(PUNCH), PUNCH, mirror(PUNCH), PUNCH, mirror(PUNCH), COCK, BOTH_UP];
const fistSky = (b) => {
  const p = keys(SKY, 1, b, 0.45), d = hit(b);
  p.hy = -95 + 11 * d; p.tl = p.tr = 0.35 * (1 - d); p.hair = 0.3 * Math.sin(TAU * b); p.skirt = 4 * d;
  return p;
};
// Glow sticks: eight beats of windmills, a hand each side going round against the other, then both swung overhead
const windmill = (b) => {
  const a = Math.PI * b;
  return pose({ hx: 6 * swing(b, 4), hy: -102 + 7 * hit(b), tilt: 0.07 * swing(b, 4), flx: -24, frx: 24, alx: -66 - 14 * Math.cos(a), aly: 2 + 36 * Math.sin(a),
    arx: 66 + 14 * Math.cos(a + Math.PI), ary: 2 + 36 * Math.sin(a + Math.PI), long: 0.15, glow: 1, spin: b, mouth: 0.5 });
};
const overhead = (b) => {
  const s = swing(b, 4);
  return pose({ hx: 11 * s, hy: -102 + 7 * hit(b), lean: -0.07 * s, tilt: 0.14 * s, flx: -24, frx: 24, alx: -74 + 16 * s, aly: -76 - 8 * Math.abs(s),
    arx: 74 + 16 * s, ary: -76 - 8 * Math.abs(s), long: 0.55, glow: 1, spin: b, happy: 1, mouth: 0.8 });
};
const glowsticks = (b) => {
  const q = wrap(b, 16), now = q < 8 ? windmill : overhead, was = q < 8 ? overhead : windmill, into = q % 8;
  return into < 1 ? mix(was(b), now(b), ease(into)) : now(b);
};
// Big fish, little fish, cardboard box: two beats of each fish, then the box drawn with both hands, a side on each beat
const HANDS = (x, y, more) => pose({ flx: -22, frx: 22, alx: -x, aly: y, arx: x, ary: y, ol: 1, or: 1, ...more });
const FISH = [HANDS(68, 6, { mouth: 1 }), HANDS(56, 12, { mouth: 1 }), HANDS(9, 18, { zl: 0.7, zr: 0.7, tilt: 0.12, happy: 1 }), HANDS(18, 18, { zl: 0.7, zr: 0.7, tilt: -0.12, happy: 1 }),
  HANDS(10, 12, { mouth: 0.3 }), HANDS(46, 12, { mouth: 0.3 }), HANDS(46, 46, { mouth: 0.3 }), HANDS(10, 46, { mouth: 0.3 })];
const bigFish = (b) => {
  const p = keys(FISH, 1, b, 0.55);
  p.hy = -102 + 7 * hit(b); p.hx = 6 * swing(b, 4);
  return p;
};
// Techno in a warehouse: heavy knees, a stamp on every beat from one foot and then the other, shoulders rolling, eyes shut
const warehouse = (b) => {
  const left = wrap(Math.floor(b), 2) === 0, up = Math.sin(Math.PI * frac(b)), s = Math.sin(Math.PI * b);
  return pose({ hx: (left ? 7 : -7) * up, hy: -95 + 8 * hit(b), lean: (left ? 0.05 : -0.05) * up, tilt: 0.11 * s, flx: -25, fly: left ? -12 * up : 0, tl: left ? up : 0, frx: 25, fry: left ? 0 : -12 * up, tr: left ? 0 : up,
    alx: -36 - 10 * s, aly: 40 - 18 * s, arx: 36 - 10 * s, ary: 40 + 18 * s, sl: 7 * Math.max(0, s), sr: 7 * Math.max(0, -s), hair: 0.12 * s, happy: 1 });
};

// ---------- the stunts ----------
// Routines with a story, so they are played from their own beginning: t beats into a stretch L beats long (js/dancer.js gives them the
// phrase they have; picked by hand they go round and round). They leave her where they found her. `go` takes her off the screen
// (1: just past the right edge), `lap` moves her between the portals (1: all the way round), js/dancefx.js draws the portals.

// The ninja run: a hand sign, then off to the right bent low with both arms trailing behind, and back in from the left; next time the
// other way round. Eight beats a round.
const SIGN = pose({ flx: -28, frx: 28, alx: -5, aly: 24, arx: 5, ary: 24, hy: -96, zl: 0.5, zr: 0.5, happy: 1, mouth: 0.2 });
const sprint = (t) => {
  const s = Math.sin(TAU * t), c = Math.cos(TAU * t);
  return pose({ hx: 6, hy: -90 + 6 * Math.abs(c), lean: 0.28, tilt: -0.14, face: 0.85, flx: -20 + 12 * s, fly: -22 * Math.max(0, c), tl: Math.max(0, c), frx: 20 + 12 * s, fry: -22 * Math.max(0, -c), tr: Math.max(0, -c),
    alx: -76, aly: 22 + 5 * s, arx: -34, ary: 50 - 5 * s, ol: 1, or: 1, long: 0.25, hair: 0.45, skirt: 3 * Math.abs(c), dash: 1, mouth: 0.6 });
};
const ninjaRun = (t, L) => {
  const round = Math.floor(t / 8), u = t - 8 * round, way = round % 2 ? -1 : 1;
  const sign = (k) => ({ ...SIGN, hy: -96 + 3 * hit(k), happy: wrap(k, 8) < 4 ? 1 : 0 });
  if ((round + 1) * 8 > L + 0.01) return sign(t);                                 // no room for another round: she stays
  const run = way > 0 ? sprint(2 * u) : mirror(sprint(2 * u));
  if (u < 2) return mix(sign(u), { ...run, dash: 0 }, ease((u - 1.4) / 0.6));
  if (u < 5) return { ...run, go: way * ((u - 2) / 3) ** 1.6 };                    // faster and faster, and gone
  if (u < 7.4) return { ...run, go: -way * (1 - (u - 5) / 2.4) ** 1.6 };           // in from the other side, slowing
  return mix({ ...run, dash: 0 }, sign(u), ease((u - 7.4) / 0.6));                 // and a skid to a stop
};

// The portals: she pulls out her blaster, shoots one portal at each side of the screen, then dances in and out between them, and they
// crumble away before the next move.
const READY = pose({ flx: -22, frx: 22, alx: -26, aly: 34, arx: 30, ary: -30, gun: 1, aim: 1, happy: 1, mouth: 1 });
const AIM_LEFT = pose({ hx: 6, hy: -100, lean: 0.07, tilt: -0.05, face: -0.75, flx: -34, frx: 24, alx: -82, aly: 8, arx: -34, ary: 22, long: 0.15, gun: 1, aim: -1, mouth: 0.2 });
const AIM_RIGHT = mirror(AIM_LEFT);
/** one shot from an aiming pose, `since` beats after the trigger: the kick of it, and the bolt on its way */
const shot = (aimed, since) => {
  const kick = since >= 0 && since < 0.6 ? Math.min(1, since / 0.14) * (1 - since / 0.6) : 0, side = aimed.aim;
  return { ...aimed, hx: aimed.hx - side * 8 * kick, lean: aimed.lean - side * 0.1 * kick, aly: aimed.aly - (side < 0 ? 16 * kick : 0), ary: aimed.ary - (side > 0 ? 16 * kick : 0), bolt: since > 0 && since < 0.55 ? since / 0.55 : 0 };
};
// the ways through, each a whole number of laps, so that she is home again after it
const still = (p) => ({ ...p, dx: 0 });
const spinHop = (u) => {                                                                     // a hop a beat, turning
  const up = Math.sin(Math.PI * frac(u));
  return pose({ hy: -102 + 7 * hit(u), lift: 26 * up, sx: Math.cos(Math.PI * u), flx: -16, frx: 16, fly: -14 * up, fry: -14 * up, tl: up, tr: up, alx: -68, aly: -8 - 16 * up, arx: 68, ary: -8 - 16 * up, ol: 1, or: 1, happy: 1, mouth: 1 });
};
const WAYS = [
  { beats: 4, laps: 1, pose: (u) => ({ ...still(BANK.runningman(u)), face: 0.6 }) },                        // running man to the right
  { beats: 2, laps: 0, pose: (u) => BANK.bounce(u) },
  { beats: 4, laps: 2, pose: (u) => ({ ...sprint(2 * u), dash: 1 }) },                                       // twice round, flat out
  { beats: 2, laps: 0, pose: (u) => BANK.clapover(u) },
  { beats: 4, laps: -1, pose: (u) => still(BANK.moonwalk(2 + u)) },                                          // moonwalking backwards into the left one
  { beats: 4, laps: 1, pose: (u) => spinHop(u) },                                                              // spinning leaps
];
const travel = (t, room) => {
  let start = 0, i = 0;
  for (;;) {
    const way = WAYS[i % WAYS.length];
    if (start + way.beats > room + 0.01) break;
    if (t < start + way.beats) {
      const u = t - start, v = u / way.beats, p = way.pose(u), home = BANK.bounce(u);
      const blend = mix(home, p, ease(Math.min(u, way.beats - u) / 0.5));
      return { ...blend, sx: p.sx, lap: way.laps * (v * v * (3 - 2 * v)) };
    }
    start += way.beats; i++;
  }
  return BANK.bounce(t);
};
const portalShow = (t, L) => {
  const end = L - 4, open = (from) => Math.min(1, Math.max(0, (t - from) / 0.8));
  const gates = { gl: open(2.95), gr: open(5.2), melt: t < end ? 0 : Math.min(1, (t - end) / 2.5) };
  if (t >= end + 2.5) gates.gl = gates.gr = gates.melt = 0;                          // gone
  let p;
  if (t < 1) p = mix(pose({}), READY, ease(t));                                      // out comes the blaster
  else if (t < 2.4) p = mix(READY, AIM_LEFT, ease((t - 1.6) / 0.6));
  else if (t < 3.6) p = shot(AIM_LEFT, t - 2.5);
  else if (t < 4.7) p = mix(AIM_LEFT, AIM_RIGHT, ease((t - 3.8) / 0.7));
  else if (t < 6) p = shot(AIM_RIGHT, t - 4.75);
  else if (t < 7) p = mix(mix(AIM_RIGHT, READY, ease((t - 6) / 0.4)), BANK.bounce(t - 7), ease((t - 6.45) / 0.55));       // and the blaster is put away
  else if (t < end) p = travel(t - 7, end - 7);
  else {                                                                             // waving them goodbye, then ready for whatever comes next
    const wave = BANK.hello(t), rest = BANK.bounce(t);
    p = mix(mix(travel(end - 7, end - 7), wave, ease((t - end) / 0.6)), rest, ease((t - end - 2.6) / 0.9));
  }
  return { ...p, ...gates, lap: p.lap - Math.round(p.lap) };                          // whole laps are home: nothing is left to unwind
};
/** the stunts: how long one is picked by hand, and the shortest stretch Auto may give it */
export const STUNTS = { ninjarun: { beats: 16, min: 8, play: ninjaRun }, portals: { beats: 32, min: 16, play: portalShow } };

const BANK = {
  // the TikTok ones, traced off reference clips (js/movedata.js): hip sways with hands behind the head, on the cheeks, on the hips
  zerotwo: traced('zerotwo'),
  mwa: traced('mwa'),
  hipsway: traced('hipsway'),
  shoulderflick: traced('shoulderflick'),
  ninjarun: (b) => ninjaRun(wrap(b, 16), 16),
  portals: (b) => portalShow(wrap(b, 32), 32),
  jumpstyle,
  hakken,
  tstep: tStep,
  fistsky: fistSky,
  glowsticks,
  bigfish: bigFish,
  warehouse,
  bunnyhop: bunnyHop,
  catpaw: catPaw,
  shywiggle: shyWiggle,
  penguin,
  twinkle,
  tiptoe,
  cheeks,
  hello,
  twist,
  stomp,
  clapover: clapOver,
  robot,
  sprinkler,
  wavearms: waveArms,
  chill,
  headsway,
  headone,
  heart,
  lighters,
  float,
  bounce: (b) => pose({ hy: -104 + 8 * hit(b), tilt: 0.1 * swing(b), alx: -52, aly: 30 + 28 * swing(b), arx: 52, ary: 30 - 28 * swing(b), mouth: hit(b) }),
  pump: (b) => onePump(b, 1),
  pumpsmall: (b) => onePump(b, 0),
  jump: (b) => { const up = Math.abs(Math.sin(Math.PI * b)); return pose({ lift: 20 * up, hy: -104 + 11 * hit(b), alx: -62, aly: -34 - 22 * up, arx: 62, ary: -34 - 22 * up, flx: -22 - 8 * up, fly: -10 * up, frx: 22 + 8 * up, fry: -10 * up, mouth: up, happy: 1 }); },
  point: (b) => { const up = Math.floor(b) % 2 === 0; return pose({ hx: up ? 9 : -9, hy: -102 + 8 * hit(b), lean: up ? 0.09 : -0.09, tilt: up ? 0.13 : -0.1, alx: -32, aly: 44, arx: up ? 66 : -30, ary: up ? -50 : 46, flx: -30, frx: 30, mouth: hit(b) }); },
  sway: (b) => { const s = swing(b, 4); return pose({ hx: 18 * s, hy: -105 + 5 * hit(b), lean: -0.1 * s, tilt: 0.16 * s, alx: -66 + 18 * s, aly: -48, arx: 66 + 18 * s, ary: -48, happy: 1 }); },
  wave: (b) => pose({ hx: 10 * swing(b, 4), hy: -105 + 6 * hit(b), tilt: 0.09 * swing(b, 4), alx: -62, aly: 6 + 34 * swing(b, 2), arx: 62, ary: 6 + 34 * swing(b - 0.5, 2), mouth: 0.3 }),
  step: (b) => {
    const p = keys(TWOSTEP, 1, b, 0.6), lift = 11 * Math.sin(Math.PI * ease((frac(b) - 0.4) / 0.6)), left = wrap(Math.floor(b), 4) < 2;
    return { ...p, hy: p.hy + 6 * hit(b), fly: left ? -lift : 0, fry: left ? 0 : -lift };     // only the foot that moves leaves the floor
  },
  // Facing one way and gliding the other: one foot stays on its toe while the flat one slides back, swapping every beat.
  moonwalk: (b) => {
    const q = wrap(b + 2, 8), right = q < 4, face = right ? -1 : 1, u = frac(b), far = 72, step = 19;
    const turn = ease(Math.min(wrap(q, 4), 4 - wrap(q, 4)) / 0.35);                // looking at you while turning round
    const toe = -face * step * (1 - 2 * u), up = ease(Math.min(u, 1 - u) / 0.2), left = wrap(Math.floor(b), 2) === 0;
    const x = (isToe) => (isToe ? toe : -toe);
    const w = (1 - face * turn) / 2, swung = 10 * swing(b);                      // the leading hand rests on the headphones
    return pose({
      dx: right ? -far + (q / 4) * 2 * far : far - ((q - 4) / 4) * 2 * far,
      face: face * turn, hy: -98 + 3 * hit(b), lean: face * 0.11 * turn, tilt: face * 0.05,
      kl: face, kr: face, flx: -4 + x(left), frx: 4 + x(!left), fly: left ? -11 * up : 0, fry: left ? 0 : -11 * up, tl: left ? up : 0, tr: left ? 0 : up,
      alx: -52 - (1 - w) * swung, aly: 40, el: w, arx: 52 - w * swung, ary: 40, er: 1 - w,
    });
  },
  passinho: (b) => { const p = keys(PASSINHO, 0.5, b); p.hy += 4 * hit(2 * b); return p; },
  // Seen half from the side. On the beat the legs are split, one ahead and one behind; between beats the back knee comes up and
  // through while the front foot slides back under the body. Fists drive down together on each landing.
  runningman: (b) => {
    const q = wrap(b, 8), dir = q < 4 ? 1 : -1, turn = ease(Math.min(wrap(q, 4), 4 - wrap(q, 4)) / 0.3);
    const u = frac(b), stride = 42 * Math.cos(Math.PI * u), knee = 40 * Math.sin(Math.PI * u), left = wrap(Math.floor(b), 2) === 0;
    const sliding = dir * stride, lifted = -dir * stride, pull = Math.sin(Math.PI * u);
    return pose({
      face: 0.8 * dir * turn, hy: -92 + 6 * hit(b) - 6 * pull, lean: 0.13 * dir * turn, tilt: -0.04 * dir, kl: dir, kr: dir, ul: -dir, ur: -dir,
      flx: -3 + (left ? sliding : lifted), fly: left ? 0 : -knee, tl: left ? 0 : 0.6, frx: 3 + (left ? lifted : sliding), fry: left ? -knee : 0, tr: left ? 0.6 : 0,
      alx: -22 + 26 * dir, aly: 50 - 22 * pull, arx: 22 + 26 * dir, ary: 50 - 22 * pull, mouth: pull,
    });
  },
  /** both fists punch up and out on the beat */
  pump2: (b) => twoPump(b, 1),
  pump2small: (b) => twoPump(b, 0),
  cwalk: (b) => { const p = keys(CWALK, 0.5, b, 0.7); p.hy += 4 * hit(2 * b); p.dx = 28 * swing(b, 8); return p; },
  ombrinho,
  ombrinho2: ombrinhoDouble,
  ombroroll: ombrinhoRoll,
  ombrolow: ombrinhoLow,
  ombrostep: ombrinhoStep,
  trump: (b) => { const p = keys(FISTS, 1, b, 0.75); p.hy += 5 * hit(b); return p; },
  handsup: (b) => { const s = swing(b, 4), push = hit(b); return pose({ hx: 9 * s, hy: -102 + 9 * push, lean: -0.05 * s, tilt: 0.1 * s, flx: -26, frx: 26, alx: -100 + 28 * push + 8 * s, aly: -35 + 45 * push, arx: 100 - 28 * push + 8 * s, ary: -35 + 45 * push, mouth: 1 }); },
  lean: (b) => { const s = Math.tanh(2.4 * Math.cos((Math.PI * b) / 2)); return pose({ hx: -11 * s, hy: -101 + 6 * hit(b), lean: 0.19 * s, tilt: -0.07 * s, flx: -30, frx: 30, alx: -44 + 16 * s, aly: 44 + 12 * s, arx: 44 + 16 * s, ary: 44 - 12 * s, tl: s > 0 ? 0.5 * s : 0, tr: s < 0 ? -0.5 * s : 0, mouth: 0.3 }); },
  // the hands swap sides over the top of the shoulders (a straight path would pass right through the shoulder and the elbow would flip)
  snap: (b) => {      // the hands change sides in a low arc in front of the chest (a high one went over the face and swung the shoulders and sleeves round with it)
    const p = keys(SNAPS, 2, b, 0.4), arc = Math.sin(Math.PI * ease((frac(b / 2) - 0.6) / 0.4)); p.hy += 6 * hit(b); p.aly -= 12 * hit(b) + 34 * arc; p.ary -= 12 * hit(b) + 34 * arc; return p;
  },
  // the quiet ones: the head goes side to side on the beat
  headnod: (b) => { const s = Math.tanh(1.8 * Math.cos(Math.PI * b)); return pose({ hx: 3 * s, hy: -105 + 2.5 * hit(b), tilt: 0.24 * s, alx: -7, aly: 56, arx: 7, ary: 56, happy: frac(b / 8) < 0.5 ? 1 : 0 }); },
  headphones: (b) => pose({ hx: 6 * swing(b, 4), hy: -104 + 4 * hit(b), tilt: 0.18 * Math.tanh(1.5 * Math.cos(Math.PI * b)), el: 1, er: 1, tr: 0.4 * hit(b), happy: 1 }),
  twirl: (b) => {
    const q = wrap(b, 4), turn = ease(q > 2 ? (q - 2) / 2 : 0);
    return pose({ hy: -104 + 10 * hit(b), alx: -70, aly: 4 - 30 * turn, arx: 70, ary: 4 - 30 * turn, sx: Math.cos(TAU * turn), tilt: 0.08 * swing(b), happy: turn > 0 ? 1 : 0, mouth: hit(b) });
  },
  fan,
  piano,
  hopak: hopakSquat,
  hopakheel: hopakHeel,
  hopakjump: hopakJump,
  gangnam,
  caramell: routine,
  beanwings: beanWings,
  bunny,
  clapfling: clapFling,
  flail,
  peek,
  hips,
  // the whole way into a drop, over and over, to look at it without waiting for one (the landings take turns)
  buildup: (b) => { const round = BUILD_BEATS + HIT_BEATS; return buildUp(BUILD_BEATS - wrap(b, round), BUILD_BEATS, b, DROPS[wrap(Math.floor(b / round), DROPS.length)])[1]; },
};

export const MOVES = [['zerotwo', 'Zero Two dance (hips and hands behind the head)'], ['mwa', 'Mwa (hands on cheeks, head rocking)'], ['hipsway', 'Hip sway, hands on hips'], ['shoulderflick', 'Shoulder flicks and hip sway'], ['chill', 'Chill groove, feet planted'], ['ninjarun', 'Ninja run off the screen and back'], ['portals', 'Portal blaster'], ['jumpstyle', 'Jumpstyle'], ['hakken', 'Hakken'], ['tstep', 'T-step shuffle'], ['fistsky', 'Hardstyle fists to the sky'], ['glowsticks', 'Glow sticks'], ['bigfish', 'Big fish, little fish, cardboard box'], ['warehouse', 'Warehouse stomp (techno)'], ['caramell', 'Caramell dance (all three)'], ['bunny', 'Bunny ears'], ['clapfling', 'Clap and fling'], ['flail', 'Skip and flail'], ['peek', 'Peek'], ['hips', 'Hands on hips'], ['beanwings', 'Mr. Bean: wings'], ['ombrinho', 'Ombrinho'], ['ombrinho2', 'Ombrinho double'], ['ombroroll', 'Ombrinho roll'], ['ombrolow', 'Ombrinho low'], ['ombrostep', 'Ombrinho slide'], ['buildup', 'Build-up and drop'], ['passinho', 'Passinho (Brazil phonk)'], ['cwalk', 'C-walk'], ['gangnam', 'Gangnam style'], ['hopak', 'Hopak squat kicks'], ['hopakheel', 'Hopak heel taps'], ['hopakjump', 'Hopak split jump'], ['moonwalk', 'Moonwalk'], ['trump', 'Trump dance'], ['runningman', 'Running man'], ['handsup', 'Hands up'], ['pump', 'Fist pump'], ['pump2', 'Fist pump (two hands)'],
  ['pumpsmall', 'Fist pump, small'], ['pump2small', 'Two-hand pump, small'], ['point', 'Disco point'], ['bounce', 'Bounce'], ['fan', 'Hand fan'], ['piano', 'Air piano'], ['lean', 'Shoulder lean'], ['snap', 'Finger snaps'], ['step', 'Side step'], ['wave', 'Arm wave'], ['sway', 'Sway'],
  ['headnod', 'Head side to side'], ['headphones', 'Headphone vibe'], ['headsway', 'Headphones, slow sway'], ['headone', 'One ear, slow circles'], ['heart', 'Hands on heart'], ['lighters', 'Arms up, slow sway'], ['float', 'Floating arms'], ['twirl', 'Twirl'], ['jump', 'Jump'], 
  ['twist', 'Twist'], ['stomp', 'Stomp'], ['clapover', 'Clap overhead'], ['robot', 'Robot'], ['sprinkler', 'Sprinkler'], ['wavearms', 'Arms up, rolling wave'], 
  ['bunnyhop', 'Bunny hops'], ['catpaw', 'Cat paw'], ['shywiggle', 'Shy wiggle'], ['penguin', 'Penguin waddle'], ['twinkle', 'Sparkle hands'], ['tiptoe', 'Tiptoe'], ['cheeks', 'Hands on cheeks'], ['hello', 'Waving hello']];
/**
 * How hard each move works, 1 to 5, so that the dancer matches a move to the energy of the music (js/dancemood.js picks the moves
 * whose level is close to what the bar asks for):
 *   1 barely moving: head and hands        2 easy: sway, wave, lean         3 a steady groove: steps, shoulders, small pumps
 *   4 energetic: big arms, bounces, stomps 5 all out: jumps, flails, squat kicks
 */
export const INTENSITY = {
  chill: 2, headsway: 1, headone: 1, heart: 1, headnod: 1, headphones: 1.5,
  lighters: 2, float: 2, sway: 2, peek: 2, hips: 2, lean: 2, wave: 2, wavearms: 2, snap: 2, fan: 2, piano: 2,
  step: 3, point: 3, ombrinho: 3, ombroroll: 3, ombrostep: 3, twist: 3, robot: 3, sprinkler: 3, moonwalk: 3, pumpsmall: 3, pump2small: 3, beanwings: 3,
  bounce: 3.5, bunny: 3.5, clapfling: 3.5, passinho: 3.5, ombrinho2: 4, ombrolow: 4, pump: 4, pump2: 4, handsup: 4, runningman: 4, twirl: 4, stomp: 4, clapover: 4, trump: 4, cwalk: 4, gangnam: 4.5,
  cheeks: 1.5, hello: 2, catpaw: 2, shywiggle: 2, tiptoe: 2.5, twinkle: 3, penguin: 3, bunnyhop: 4,
  zerotwo: 3.5, mwa: 3, hipsway: 2.5, shoulderflick: 3,
  ninjarun: 4.5, portals: 4, jumpstyle: 5, hakken: 5, tstep: 4, fistsky: 4.5, glowsticks: 3.5, bigfish: 3.5, warehouse: 3,
  flail: 5, jump: 5, hopak: 5, hopakheel: 5, hopakjump: 5, caramell: 4,
};
/** what Auto picks from, by what the music is doing (js/dancemood.js); `highEasy` is for the drops of a laid-back song */
export const POOLS = {
  // fast drops (140 beats a minute and up: hardstyle, hardcore, hard techno)
  hard: ['jumpstyle', 'hakken', 'tstep', 'fistsky', 'glowsticks', 'jump', 'flail', 'handsup', 'pump2', 'runningman', 'stomp', 'clapover'],
  high: ['jumpstyle', 'hakken', 'tstep', 'fistsky', 'glowsticks', 'ombrinho', 'ombrinho2', 'ombrolow', 'ombrostep', 'passinho', 'bunny', 'clapfling', 'flail', 'pump', 'pump2', 'runningman', 'point', 'handsup', 'bounce', 'twirl', 'jump', 'stomp', 'clapover', 'twist', 'bunnyhop', 'penguin', 'twinkle', 'zerotwo', 'mwa'],
  highEasy: ['glowsticks', 'bigfish', 'warehouse', 'ombrinho', 'ombroroll', 'ombrolow', 'bunny', 'clapfling', 'flail', 'step', 'bounce', 'point', 'snap', 'lean', 'pump', 'handsup', 'hips', 'twist', 'clapover', 'robot', 'sprinkler', 'stomp', 'bunnyhop', 'penguin', 'twinkle', 'tiptoe', 'zerotwo', 'mwa', 'shoulderflick'],
  groove: ['chill', 'warehouse', 'tstep', 'bigfish', 'glowsticks', 'step', 'lean', 'snap', 'bounce', 'hips', 'ombroroll', 'ombrinho', 'peek', 'wave', 'headnod', 'headphones', 'point', 'twist', 'robot', 'sprinkler', 'ombrostep', 'pumpsmall', 'pump2small', 'wavearms', 'bunny', 'catpaw', 'shywiggle', 'tiptoe', 'twinkle', 'penguin', 'hello', 'zerotwo', 'mwa', 'hipsway', 'shoulderflick'],
  melody: ['chill', 'headsway', 'headone', 'heart', 'lighters', 'float', 'sway', 'peek', 'wavearms', 'sprinkler', 'hips', 'headnod', 'cheeks', 'catpaw', 'shywiggle', 'tiptoe', 'hello', 'hipsway', 'mwa'],
  quiet: ['chill', 'headsway', 'heart', 'float', 'sway', 'cheeks', 'shywiggle', 'hipsway'],
};
/** the unhurried moves: in a fast song they go at half time */
export const SLOW = ['chill', 'headsway', 'headone', 'heart', 'lighters', 'float', 'sway', 'wavearms'];
/** showpieces that wear out quickly: Auto brings in two of these kinds per song, once each (one of a group's moves) */
export const SPECIALS = [['zerotwo'], ['gangnam'], ['cwalk'], ['moonwalk'], ['trump'], ['hopak', 'hopakheel', 'hopakjump']];

/** the pose of `move` at beat position b */
export const poseOf = (move, b, body) => (BANK[move] || BANK.bounce)(b, body);   // `body` (js/dancerig.js) is only used by the traced moves
/** standing still, breathing slowly (nothing plays) */
export const idlePose = (sec) => pose({ hy: -105 + 1.5 * Math.sin(sec * 2), tilt: 0.04 * Math.sin(sec * 0.7) });
/** dangling while you drag the dancer somewhere else */
export const heldPose = () => pose({ hy: -112, alx: -58, aly: -40, arx: 58, ary: -40, flx: -14, fly: 6, frx: 20, fry: -6, tilt: 0.12, mouth: 1 });
