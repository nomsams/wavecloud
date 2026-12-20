// Plays the model-free move format of tools/trace-moves.mjs (dances traced off clips: js/movedata.js) as poses of js/dancemoves.js.
// A key holds angles and distances in torso lengths, nothing in pixels and nothing that belongs to one character, so the same table
// moves any body of js/dancerig.js: the pose has the hips travelling, the torso and head tilting, and for each arm the direction in
// which the shoulder points at the hand and how far the hand is of what the arm could stretch; the body's own bone lengths then say
// where its hand actually lands (`skeleton` solves the elbow), so a long-armed character and a short-armed one both reach the same way.

const DEG = Math.PI / 180;
// the proportions a pose is written in (the same as the hand-made moves: the hips at 104, a hand measured from the base of the neck)
export const REF = { torso: 58, arm: 64, shoulder: [16, 11] };

const wrap = (v, m) => ((v % m) + m) % m;
/** a Catmull-Rom curve through p1 and p2 (the ends p0 and p3 only bend it), u from 0 to 1 */
const cr = (p0, p1, p2, p3, u) => p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));

const FIELDS = ['x', 'y', 'lean', 'tilt', 'sl', 'sr'], ARM = 5;
/** a trace as number rows, ready to be played */
export function compile(trace) {
  const rows = trace.keys.map((k) => [...FIELDS.map((f) => k[f]), ...k.la, ...k.ra, k.k]);
  return { ...trace, rows, times: trace.keys.map((k) => k.t) };
}

/** the pose of a compiled trace at beat position b; `rest` is the standing pose that everything not in the trace is taken from */
export function playTrace(c, b, rest) {
  const n = c.rows.length, t = (wrap(b, c.cycle) / c.cycle) * n, i = Math.floor(t) % n, u = t - Math.floor(t);
  const at = (j) => c.rows[wrap(i + j, n)];
  const v = at(0).map((_, f) => cr(at(-1)[f], at(0)[f], at(1)[f], at(2)[f], u));
  return rowPose(v, c, rest);
}

/** one interpolated row to a pose */
export function rowPose(v, c, rest) {
  const g = c.gain, T = REF.torso, [x, y, lean, tilt, sl, sr] = v, arms = [v.slice(6, 6 + ARM), v.slice(6 + ARM, 6 + 2 * ARM)], knee = v[6 + 2 * ARM];
  const p = { ...rest, hx: x * T * g, hy: rest.hy + y * T * g * 0.7, lean: lean * DEG * g, tilt: tilt * DEG, sl: sl * T, sr: sr * T, ...c.extra };
  arms.forEach(([theta, reach, bend, ear, crown], i) => {
    const side = i ? 1 : -1, th = theta * DEG, R = reach * REF.arm;
    const hand = [side * REF.shoulder[0] + side * R * Math.sin(th), REF.shoulder[1] + R * Math.cos(th)];
    const [kx, ky, ku, ke, kc] = i ? ['arx', 'ary', 'ur', 'er', 'cr'] : ['alx', 'aly', 'ul', 'el', 'cl'];
    p[kx] = hand[0]; p[ky] = hand[1]; p[ku] = side * bend; p[ke] = ear; p[kc] = crown;
  });
  p.kl = p.kr = knee || 1;      // which way both knees bend, with the hip that is thrown
  return p;
}

/** a move function (of the beat) for a trace of js/movedata.js */
export function moveOf(trace, rest) { const c = compile(trace); return (b) => playTrace(c, b, rest); }
