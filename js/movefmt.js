// Plays the model-free move format of tools/trace-moves.mjs (dances traced off clips: js/movedata.js) as poses of js/dancemoves.js.
// A key holds angles and distances in torso (or leg) lengths, nothing in pixels and nothing that belongs to one character, so the same table
// moves any body of js/dancerig.js: the pose has the hips travelling and rolling, the torso and head tilting and turning, for each arm the
// direction in which the shoulder points at the hand and how far the hand is of what the arm could stretch, and for each leg where the foot is
// and how high it is lifted; the body's own bone lengths then say where its hand and foot actually land (`skeleton` solves the elbows and
// knees), so a long-armed, long-legged character and a short one both move the same way. Pass the body (`moveOf(trace, rest, body)`) to
// have its proportions used for the hands and feet exactly, else the hand-made figure's (REF) are taken, which is what the moves of
// js/dancemoves.js are written in.
//
// A key: { t, x, y, lean, tilt, sl, sr, la, ra, k } and, if the trace has them, roll, turn, ll, rl (the format is described in
// tools/trace-skeleton.mjs). A trace may also carry `fx`: data that is not the skeleton, as names of pose fields with a number or a list
// of one number per key, played along with it: `skirt` (a kick given to the skirt, in pixels of hip height: the cloth swings with it),
// `hair` (a swing of the hair, radians) and any prop of js/dancemoves.js (`piano`, `play`, `keys`, `bl`, `br`, `flick`, ...).

const DEG = Math.PI / 180;
// the proportions a pose is written in (the same as the hand-made moves: the hips at 104, a hand measured from the base of the neck)
export const REF = { torso: 58, arm: 64, shoulder: [16, 11], leg: 92 };

const wrap = (v, m) => ((v % m) + m) % m;
/** a Catmull-Rom curve through p1 and p2 (the ends p0 and p3 only bend it), u from 0 to 1 */
const cr = (p0, p1, p2, p3, u) => p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));

const FIELDS = ['x', 'y', 'lean', 'tilt', 'sl', 'sr', 'roll', 'turn'], ARM = 5, LEG = 3;
/** a trace as number rows, ready to be played: [FIELDS, left arm, right arm, knee, left leg, right leg, fx...] */
export function compile(trace) {
  const fxNames = Object.keys(trace.fx || {}), n = trace.keys.length;
  const fxAt = (name, i) => { const f = trace.fx[name]; return Array.isArray(f) ? f[i % f.length] : f; };
  const rows = trace.keys.map((k, i) => [...FIELDS.map((f) => k[f] || 0), ...k.la, ...k.ra, k.k || 0, ...(k.ll || [0, 0, 0]), ...(k.rl || [0, 0, 0]), ...fxNames.map((f) => fxAt(f, i))]);
  return { ...trace, rows, n, fxNames, legs: trace.keys.some((k) => k.ll || k.rl), knees: trace.keys.some((k) => k.k), times: trace.keys.map((k) => k.t) };
}

/** the pose of a compiled trace at beat position b; `rest` is the standing pose that everything not in the trace is taken from, `body` the proportions to play it on */
export function playTrace(c, b, rest, body) {
  const n = c.rows.length, t = (wrap(b, c.cycle) / c.cycle) * n, i = Math.floor(t) % n, u = t - Math.floor(t);
  const at = (j) => c.rows[wrap(i + j, n)];
  const v = at(0).map((_, f) => cr(at(-1)[f], at(0)[f], at(1)[f], at(2)[f], u));
  return rowPose(v, c, rest, body);
}

const L0 = FIELDS.length + 2 * ARM + 1;
/** one interpolated row to a pose */
export function rowPose(v, c, rest, body) {
  const g = c.gain, T = body ? body.torso : REF.torso, [x, y, lean, tilt, sl, sr, roll, turn] = v;
  const arms = [v.slice(FIELDS.length, FIELDS.length + ARM), v.slice(FIELDS.length + ARM, FIELDS.length + 2 * ARM)], knee = v[FIELDS.length + 2 * ARM];
  const p = { ...rest, hx: x * T * g, hy: rest.hy + y * T * g * 0.7, lean: lean * DEG * g, tilt: tilt * DEG, sl: sl * T, sr: sr * T, roll: roll * DEG * g, face: clampTurn(turn * g), ...c.extra };
  // a hand: from the shoulder (at the width and height of this body's), the arm's own length times how far it reaches; the skeleton scales it by body.reach
  const shoulder = body ? [body.shoulderHalf, body.torso - body.shoulderAt] : REF.shoulder, arm = body ? body.upper + body.fore : REF.arm, scale = body ? 1 / (body.reach || 1) : 1;
  arms.forEach(([theta, reach, bend, ear, crown], i) => {
    const side = i ? 1 : -1, th = theta * DEG, R = reach * arm;
    const hand = [(side * shoulder[0] + side * R * Math.sin(th)) * scale, (shoulder[1] + R * Math.cos(th)) * scale];
    const [kx, ky, ku, ke, kc] = i ? ['arx', 'ary', 'ur', 'er', 'cr'] : ['alx', 'aly', 'ul', 'el', 'cl'];
    p[kx] = hand[0]; p[ky] = hand[1]; p[ku] = side * bend; p[ke] = ear; p[kc] = crown;
  });
  if (c.legs) {                                                       // the feet: where they are of the middle of the stance, and off the floor, in this body's leg lengths
    const len = body ? body.thigh + body.shin : REF.leg, spread = body ? body.footSpread || 1 : 1;
    [['l', 'fl', L0], ['r', 'fr', L0 + LEG]].forEach(([s, f, at]) => {
      const [fx, up, kn] = v.slice(at, at + LEG);
      p[f + 'x'] = rest[f + 'x'] + (fx * len) / spread; p[f + 'y'] = rest[f + 'y'] - Math.max(0, up) * len;
      p['k' + s] = rest['k' + s] * (kn >= 0 ? 1 : Math.max(-1, 1 + kn / 0.075));   // outwards at 0, inwards from -0.15: no jump between, the leg passes through straight
    });
  } else if (c.knees) p.kl = p.kr = knee || 1;                        // which way both knees bend, with the hip that is thrown
  // (a trace with neither legs nor knees leaves the legs of the rest pose)
  c.fxNames.forEach((name, i) => { p[name] = v[L0 + 2 * LEG + i]; });
  return p;
}
const clampTurn = (v) => Math.max(-0.9, Math.min(0.9, v));

/** a move function (of the beat) for a trace of js/movedata.js */
export function moveOf(trace, rest, body) { const c = compile(trace); return (b) => playTrace(c, b, rest, body); }
