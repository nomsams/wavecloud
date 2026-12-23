// node tools/test-skeleton.mjs - the skeleton trace (tools/trace-skeleton.mjs) and its player (js/movefmt.js): joints in, a model-free
// trace out that any body can play, whatever its proportions, with the optional channels (skirt, hair, props)
import assert from 'node:assert/strict';
import { armOf, buildTrace, fit, fromMediaPipe, measure } from './trace-skeleton.mjs';
import { compile, playTrace, moveOf, REF } from '../js/movefmt.js';
import { TRACES } from '../js/movedata.js';
import { idlePose, MOVES, mirror, poseOf } from '../js/dancemoves.js';
import { skeleton } from '../js/dancerig.js';
import { CHAN } from '../js/dancechan.js';
import { CLASSIC } from '../js/dancefig.js';

let ok = 0;
const near = (a, b, e, m) => { assert.ok(Math.abs(a - b) <= e, `${m}: ${a} vs ${b}`); ok++; };
const TAU = Math.PI * 2, DEG = Math.PI / 180;

// ---- the fit finds a wave and its size, and survives gaps (a joint the model lost)
{
  const times = Array.from({ length: 60 }, (_, i) => i * 0.1), vals = times.map((t) => 2 + 0.7 * Math.cos((TAU * t) / 0.8 - 1) + 0.2 * Math.sin((TAU * 2 * t) / 0.8));
  const f = fit(times, vals, [{ period: 0.8, h: 1 }], 2);
  near(f.mean, 2, 1e-4, 'the fit finds the mean'); near(f.resid, 0, 1e-4, 'a wave and its second harmonic fit exactly');
  const holes = vals.map((v, i) => (i % 3 === 1 ? NaN : v)), g = fit(times, holes, [{ period: 0.8, h: 1 }], 2);
  near(g.at(0.3), f.at(0.3), 1e-4, 'a third of the pictures without the joint gives the same wave');
  near(g.at(0.3 + 1), g.at(0.3), 1e-9, 'one cycle is one turn of the phase');
  assert.equal(fit([0, 0.1], [1, 2], [{ period: 1, h: 1 }], 2), null, 'two pictures are not enough for a wave'); ok++;
}

// ---- a figure that moves in a known way (hips, lean, a waving arm, a stepping foot) is read back
const T = 100, fps = 20, DUR = 4, frames = [];
for (let i = 0; i < fps * DUR; i++) {
  const t = i / fps, w = Math.sin((TAU * t) / 1.0), hx = 300 + 0.05 * T * w, lean = 6 * w * DEG, hy = 400;
  const neck = [hx + Math.sin(lean) * T, hy - Math.cos(lean) * T], sho = (s) => [hx + Math.sin(lean) * 0.8 * T + s * 0.25 * T * Math.cos(lean), hy - Math.cos(lean) * 0.8 * T + s * 0.25 * T * Math.sin(lean)];
  const lsho = sho(-1), rsho = sho(1), lift = Math.max(0, w) * 0.15 * 190;                 // legs 190 long, the right foot steps up
  frames.push({ t, j: { lear: [neck[0] - 20, neck[1] - 50], rear: [neck[0] + 20, neck[1] - 50], nose: [neck[0], neck[1] - 45], lsho, rsho,
    lelb: [lsho[0] - 40, lsho[1] + 30], relb: [rsho[0] + 20, rsho[1] + 40 - 30 * w], lwri: [lsho[0] - 60, lsho[1] + 90], rwri: [rsho[0] + 20 + 30 * w, rsho[1] + 90 - 40 * w],
    lhip: [hx - 13, hy], rhip: [hx + 13, hy], lknee: [hx - 20, hy + 95], rknee: [hx + 20, hy + 95 - lift / 2], lank: [hx - 20, hy + 190], rank: [hx + 20, hy + 190 - lift] } });
}
const tr = buildTrace({ fps, frames }, { name: 'synthetic', title: 'x', cycle: 2, waves: [{ period: 1.0, h: 2 }], harm: 2, samples: 16 });
{
  const xs = tr.keys.map((k) => k.x), leans = tr.keys.map((k) => k.lean);
  near((Math.max(...xs) - Math.min(...xs)) / 2, 0.05, 0.005, 'the hips travel 0.05 torso lengths each way');
  near((Math.max(...leans) - Math.min(...leans)) / 2, 6, 0.6, 'the torso leans 6 degrees each way');
  near(tr.rig.shoulderHalf, 0.25 / 0.8 * 0.8 / 1, 0.12, 'the shoulders are a quarter of the torso out');
  near(tr.rig.thigh + tr.rig.shin, 1.9, 0.05, 'the legs are 1.9 torso lengths');
  assert.ok(tr.legs, 'legs were seen'); ok++;
  const ups = tr.keys.map((k) => k.rl[1]), lefts = tr.keys.map((k) => k.ll[1]);
  near(Math.max(...ups), 0.15, 0.02, 'the right foot lifts 0.15 leg lengths'); near(Math.max(...lefts), 0, 0.01, 'the left foot stays on the floor');
  near(Math.max(...tr.keys.map((k) => k.ra[0])) - Math.min(...tr.keys.map((k) => k.ra[0])) > 20 ? 1 : 0, 1, 0, 'the right arm waves');
  near(tr.keys[0].t, 0, 1e-9, 'the keys run from 0'); near(tr.keys.at(-1).t, 2 - 2 / 16, 1e-9, 'to just before the end of the cycle (it is a loop)');
  for (const arm of ['la', 'ra']) for (let i = 0; i < tr.keys.length; i++) {
    const a = tr.keys[i][arm][0], b = tr.keys[(i + 1) % tr.keys.length][arm][0];
    assert.ok(Math.abs(a - b) < 180, 'the angle of an arm never jumps by a turn between keys, even round the loop'); ok++;
  }
  const bigger = buildTrace({ fps, frames }, { name: 's', title: 'x', cycle: 2, waves: [{ period: 1.0, h: 2 }], harm: 2, samples: 16, amp: { x: 0.2 } });
  near(Math.max(...bigger.keys.map((k) => Math.abs(k.x))), 0.2, 1e-3, '--amp sets the largest swing of a channel');
}

// ---- the same dance at twice the size is the same numbers (torso lengths, not pixels)
{
  const big = frames.map((f) => ({ t: f.t, j: Object.fromEntries(Object.entries(f.j).map(([k, p]) => [k, [p[0] * 2 + 50, p[1] * 2 + 10]])) }));
  const t2 = buildTrace({ fps, frames: big }, { name: 's', title: 'x', cycle: 2, waves: [{ period: 1.0, h: 2 }], harm: 2, samples: 16 });
  tr.keys.forEach((k, i) => { near(k.x, t2.keys[i].x, 1e-3, 'x'); near(k.lean, t2.keys[i].lean, 1e-2, 'lean'); near(k.ra[0], t2.keys[i].ra[0], 0.05, 'theta'); near(k.rl[1], t2.keys[i].rl[1], 1e-3, 'foot lift'); });
}

// ---- MediaPipe's points: a joint the model is unsure of is left out, a leg that is not in the picture too
{
  const lm = Array.from({ length: 33 }, () => [0.5, 0.5, 0, 0.9]);
  lm[13] = [0.4, 0.4, 0, 0.05]; lm[27] = [0.5, 1.2, 0, 0.9]; lm[25] = [0.5, 0.8, 0, 0.9];
  const j = fromMediaPipe([{ lm, w: 100, h: 200 }], 10)[0].j;
  assert.ok(!j.relb, 'an elbow at 5% is not used'); assert.ok(!j.rank, 'an ankle below the picture is not used'); assert.ok(j.rknee, 'a knee in the picture is'); near(j.rknee[1], 160, 1e-9, 'x and y are in the picture\'s pixels'); ok += 3;
  assert.ok(fromMediaPipe([{ lm: null, w: 1, h: 1 }], 10)[0].j && !Object.keys(fromMediaPipe([{ lm: null, w: 1, h: 1 }], 10)[0].j).length, 'a picture without a pose gives no joints'); ok++;
  const m = measure(frames); near(m.T, T, 0.5, 'the torso length is measured from the hips to the neck'); near(m.legLen, 190, 1, 'and the legs');
}

// ---- any body plays it: the same reach on long limbs and short ones, a smaller head, feet lifted in leg lengths
const rest = idlePose(0);
const bodies = { chan: CHAN.body, classic: CLASSIC.body,
  long: { ...CHAN.body, stand: 136, thigh: 66, shin: 62, upper: 46, fore: 44, reach: 1.4, shoulderHalf: 22.4, shoulderAt: 38.6, head: 40 },
  small: { ...CHAN.body, stand: 75, thigh: 34, shin: 33, upper: 24, fore: 22, reach: 0.7, shoulderHalf: 11.2, shoulderAt: 46.3, head: 36, ear: [32, 8], crown: [14, 28] } };
{
  const trace = { cycle: 2, gain: 1, extra: {}, keys: [0, 1, 2, 3].map((i) => ({ t: i * 0.5, x: 0, y: 0, lean: 0, tilt: 0, sl: 0, sr: 0, roll: 0, turn: 0, la: [60, 0.8, 1, 0, 0], ra: [150, 0.5, -1, 0, 0], k: 0, ll: [-0.05, 0.2, 1], rl: [0.05, 0, 1] })) };
  const c = compile(trace);
  for (const [name, body] of Object.entries(bodies)) {
    const pose = playTrace(c, 0, { ...rest }, body), rig = skeleton(pose, body), armLen = body.upper + body.fore, legLen = body.thigh + body.shin;
    // the left hand (the screen's left) sits 60 degrees out from its shoulder at 0.8 of the arm
    const sh = rig.arms[0].shoulder, h = rig.arms[0].hand, d = Math.hypot(h.x - sh.x, h.y - sh.y);
    near(d / armLen, 0.8, 0.03, name + ': the hand reaches 0.8 of this body\'s arm');
    near(Math.atan2((sh.x - h.x), h.y - sh.y) / DEG, 60, 2, name + ': at 60 degrees from straight down');
    // the foot of the lifted leg is 0.2 of this body's leg off the floor
    const floor = skeleton(playTrace(c, 0, { ...rest }, body), body).legs[1].foot.y, lifted = rig.legs[0].foot.y;
    near((floor - lifted) / legLen, 0.2, 0.02, name + ': the foot is lifted by a fifth of this body\'s leg');
  }
  // the older way (no body given) is the hand-made figure: unchanged for traces without legs
  const noLegs = { ...trace, keys: trace.keys.map(({ ll, rl, ...k }) => ({ ...k, k: 1 })) }, p0 = playTrace(compile(noLegs), 0, { ...rest });
  near(p0.kl, 1, 0, 'a trace without legs bends both knees the way k says'); near(p0.kr, 1, 0, ''); near(p0.flx, rest.flx, 0, 'and keeps the feet of the rest pose');
}

// ---- hands on the head follow this head: the ear weight puts the hand on this body's ear
{
  const trace = { cycle: 2, gain: 1, extra: {}, keys: [0, 1].map((i) => ({ t: i, x: 0, y: 0, lean: 0, tilt: 0, sl: 0, sr: 0, la: [170, 0.3, 1, 1, 0], ra: [170, 0.3, 1, 1, 0], k: 0 })) };
  for (const body of [CHAN.body, CLASSIC.body, bodies.small, { ...CHAN.body, head: 36, ear: [38, 10] }]) {
    const rig = skeleton(playTrace(compile(trace), 0, { ...rest }, body), body), ear = rig.arms[0].hand;
    const [out, down] = body.ear; near(Math.hypot(ear.x - (rig.head.x - out), ear.y - (rig.head.y + down)), 0, 0.6, 'the hand is on the ear of a head of its own size');
  }
}

// ---- hip roll and head turn
{
  const base = { ...rest, roll: 0 }, rolled = { ...rest, roll: 10 * DEG }, a = skeleton(base, CHAN.body), b = skeleton(rolled, CHAN.body);
  assert.ok(b.legs[1].root.y > a.legs[1].root.y && b.legs[0].root.y < a.legs[0].root.y, 'a positive roll drops the right hip and lifts the left'); ok++;
  near(b.legs[1].root.y - b.legs[0].root.y, 2 * Math.sin(10 * DEG) * CHAN.body.hipHalf, 1e-9, 'by the hip width');
  const pose = playTrace(compile({ cycle: 1, gain: 1, extra: {}, keys: [{ t: 0, x: 0, y: 0, lean: 0, tilt: 0, sl: 0, sr: 0, roll: 5, turn: -0.5, la: [0, 1, 1, 0, 0], ra: [0, 1, 1, 0, 0], k: 0 }] }), 0, { ...rest });
  near(pose.roll, 5 * DEG, 1e-9, 'roll is played in degrees'); near(pose.face, -0.5, 1e-9, 'and the head turns');
}

// ---- a mirrored pose swaps the sides: the hip roll and the hair swing turn round too, the skirt's kick does not
{
  const p = { ...rest, roll: 0.1, hair: 0.2, skirt: 3, hx: 5 }, m = mirror(p);
  near(m.roll, -0.1, 1e-12, 'the hip roll'); near(m.hair, -0.2, 1e-12, 'the hair swing'); near(m.skirt, 3, 1e-12, 'a kick in the skirt is the same on both sides'); near(m.hx, -5, 1e-12, 'and the hips');
}

// ---- hands that rest on a wide hip land on the hip of this body (--hands-out moves them out)
{
  const mk = (out) => buildTrace({ fps, frames }, { name: 's', title: 'x', cycle: 2, waves: [{ period: 1.0, h: 2 }], harm: 2, samples: 16, handsOut: out });
  const a = mk(0), b = mk(0.15);
  assert.ok(a.keys.every((k, i) => b.keys[i].la[0] > k.la[0] - 0.01), 'the left hand (outwards is positive) moves out'); ok++;
  assert.ok(b.keys[0].la[0] > a.keys[0].la[0] + 3, 'by a few degrees at least'); ok++;
}

// ---- the optional channels: skirt and hair kicks, props
{
  const keys = [0, 1, 2, 3].map((i) => ({ t: i / 2, x: 0, y: 0, lean: 0, tilt: 0, sl: 0, sr: 0, la: [0, 1, 1, 0, 0], ra: [0, 1, 1, 0, 0], k: 0 }));
  const c = compile({ cycle: 2, gain: 1, extra: {}, fx: { skirt: [0, 4, 0, -4], hair: 0.2, piano: 1, play: [0, 1, 2, 3] }, keys });
  near(playTrace(c, 0.5, { ...rest }).skirt, 4, 1e-9, 'a list of kicks is one number per key'); near(playTrace(c, 1.5, { ...rest }).skirt, -4, 1e-9, 'round the loop');
  near(playTrace(c, 1.25, { ...rest }).hair, 0.2, 1e-9, 'a single number is for the whole dance'); near(playTrace(c, 0, { ...rest }).piano, 1, 1e-9, 'a prop is a pose field of the move');
  near(playTrace(c, 2.5, { ...rest }).skirt, playTrace(c, 0.5, { ...rest }).skirt, 1e-9, 'the cycle repeats');
  assert.equal(playTrace(compile({ cycle: 2, gain: 1, extra: {}, keys }), 0, { ...rest }).skirt, 0, 'a trace without them keeps the rest pose'); ok++;
}

// ---- the traces that ship: every key complete, legs and fx the right size, loops close, every joint a number on every body
for (const [name, t] of Object.entries(TRACES)) {
  t.keys.forEach((k) => {
    assert.equal(k.la.length, 5, name + ': an arm has five numbers'); assert.equal(k.ra.length, 5);
    if (k.ll) { assert.equal(k.ll.length, 3, name + ': a leg has three numbers'); assert.equal(k.rl.length, 3); }
    for (const v of [k.t, k.x, k.y, k.lean, k.tilt, ...k.la, ...k.ra, ...(k.ll || []), ...(k.rl || []), k.roll || 0, k.turn || 0]) assert.ok(Number.isFinite(v), name + ': numbers only');
    ok++;
  });
  if (t.rig) for (const v of Object.values(t.rig)) assert.ok(v === null || (v > 0 && v < 3), name + ': a proportion in torso lengths');
  for (const [f, v] of Object.entries(t.fx || {})) if (Array.isArray(v)) assert.equal(v.length, t.keys.length, name + ': ' + f + ' has a number per key');
  const c = compile(t);
  for (const body of Object.values(bodies)) for (let b = 0; b < t.cycle * 2; b += 0.05) {
    const pose = playTrace(c, b, { ...rest }, body), rig = skeleton(pose, body);
    for (const leg of rig.legs) for (const p of [leg.knee, leg.foot, leg.root]) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), name + ': legs are numbers');
    for (const arm of rig.arms) for (const p of [arm.elbow, arm.hand]) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), name + ': arms are numbers');
  }
  ok++;
  const first = playTrace(c, 0, { ...rest }), again = playTrace(c, t.cycle, { ...rest });
  for (const f of ['hx', 'hy', 'lean', 'alx', 'aly', 'arx', 'ary', 'flx', 'frx']) near(first[f], again[f], 1e-9, name + ': a loop closes (' + f + ')');
}

// ---- nothing pops: a knee never jumps between pictures (60 a beat), and the lowest foot of a dance is on the floor
for (const [name, t] of Object.entries(TRACES)) for (const body of [CHAN.body, CLASSIC.body]) {
  const c = compile(t); let prev = null, low = Infinity;
  for (let i = 0; i <= 120 * t.cycle; i++) {
    const rig = skeleton(playTrace(c, i / 60, { ...rest }, body), body), pts = [rig.legs[0].knee, rig.legs[1].knee, rig.arms[0].elbow, rig.arms[1].elbow];
    if (prev) pts.forEach((p, k) => assert.ok(Math.hypot(p.x - prev[k].x, p.y - prev[k].y) < 8, name + ': a knee or an elbow jumped ' + Math.hypot(p.x - prev[k].x, p.y - prev[k].y).toFixed(1) + ' at beat ' + (i / 60).toFixed(2)));
    prev = pts; low = Math.min(low, rig.legs[0].foot.y, rig.legs[1].foot.y);
    ok++;
  }
  if (c.legs) near(Math.max(...[0, 1].map(() => 0), -low), body.ankle, 2.5, name + ': the lowest foot stands on the floor (it is ' + (-low - body.ankle).toFixed(1) + ' off)');
}

// ---- the app plays the traced moves on the dancing character's own body: poseOf(move, b, body)
for (const name of ['zerotwo', 'mwa', 'hipsway', 'shoulderflick']) {
  const reachOf = (body, b) => { const rig = skeleton(poseOf(name, b, body), body); return rig.arms.map((a) => Math.hypot(a.hand.x - a.shoulder.x, a.hand.y - a.shoulder.y) / (body.upper + body.fore)); };
  if (name === 'hipsway' || name === 'shoulderflick') for (let b = 0; b < 2; b += 0.25) { const r = reachOf(bodies.chan, b), l = reachOf(bodies.long, b); near(r[0], l[0], 0.03, name + ': the long body reaches as far, of its own arm'); near(r[1], l[1], 0.03, name + ': (right arm)'); }
  const plain = poseOf(name, 0.3), explicit = poseOf(name, 0.3, undefined);
  for (const k in plain) assert.equal(plain[k], explicit[k], name + ': without a body it is the hand-made figure\'s'); ok++;
  assert.ok(poseOf(name, 0.3, bodies.long).flx !== undefined && Number.isFinite(poseOf(name, 0.3, bodies.long).hx), name + ': a body gives numbers'); ok++;
}
assert.deepEqual(poseOf('bounce', 0.3, bodies.long), poseOf('bounce', 0.3), 'the hand-made moves ignore the body'); ok++;

// ---- they are dances of the app
for (const name of ['zerotwo', 'mwa', 'hipsway', 'shoulderflick']) assert.ok(MOVES.some((m) => m[0] === name), name + ' is a move'); ok++;
console.log(`${ok} checks passed`);
