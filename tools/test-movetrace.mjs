// node tools/test-movetrace.mjs - the traced dances: the trace tool reads angles right, js/movedata.js is what the tool makes, and
// any body can play the format (the same reach on a long arm and a short one, loops that close, every joint a number)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { armOf, readTraces, render, traceToKeys } from './trace-moves.mjs';
import { compile, playTrace, REF } from '../js/movefmt.js';
import { TRACES } from '../js/movedata.js';
import { MOVES, INTENSITY, POOLS, poseOf } from '../js/dancemoves.js';
import { skeleton } from '../js/dancerig.js';
import { CHAN } from '../js/dancechan.js';
import { CLASSIC } from '../js/dancefig.js';

const here = dirname(fileURLToPath(import.meta.url));
let ok = 0;
const near = (a, b, e, m) => { assert.ok(Math.abs(a - b) <= e, `${m}: ${a} vs ${b}`); ok++; };

// ---- angles out of landmarks
const head = [0, -50, 40];
let a = armOf([-16, 0], [-16, 30], [-16, 60], -1, head);                     // the left arm straight down
near(a.theta, 0, 1e-9, 'straight down is 0 degrees'); near(a.reach, 1, 1e-9, 'a straight arm has full reach');
a = armOf([-16, 0], [-60, 0], [-100, 0], -1, head);                          // the left arm straight out to the left
near(a.theta, 90, 1e-9, 'out to the side is 90'); near(a.reach, 1, 1e-9, 'straight out is full reach');
a = armOf([16, 0], [16, -30], [16, -60], 1, head);
near(Math.abs(a.theta), 180, 1e-9, 'straight up is 180');
a = armOf([-16, 0], [-60, 20], [-30, 40], -1, head);                         // elbow out, hand in: bent
assert.ok(a.reach < 0.7 && a.bend === 1, 'a bent arm with the elbow out has a short reach and bends outwards'); ok++;
a = armOf([-16, 0], [10, 20], [-30, 40], -1, head);
assert.equal(a.bend, -1, 'an elbow across the body bends inwards'); ok++;
a = armOf([-16, 0], [-30, 20], [-40, -40], -1, [-2, -50, 40]);
assert.ok(a.ear > 0.9, 'a hand on the head is a hand on the head'); ok++;

// ---- the made file is what the tool makes from the traces
const made = readTraces(join(here, 'traces'));
assert.equal(render(made), readFileSync(join(here, '..', 'js', 'movedata.js'), 'utf8').replace(/\r\n/g, '\n'), 'js/movedata.js is up to date: run node tools/trace-moves.mjs'); ok++;
for (const name of ['zerotwo', 'mwa', 'hipsway', 'hipshake', 'shoulderflick']) assert.ok(TRACES[name]?.keys.length >= 8, name + ' is traced'); ok++;

// ---- a trace is torso lengths and degrees, never pixels: the same dance at twice the size is the same numbers
const base = JSON.parse(readFileSync(join(here, 'traces', 'zerotwo.json'), 'utf8'));
const big = structuredClone(base);
const grow = (p) => [p[0] * 2, p[1] * 2];
big.stance = { head: [...grow(base.stance.head), base.stance.head[2] * 2, base.stance.head[3]], neck: grow(base.stance.neck), hip: grow(base.stance.hip), sho: base.stance.sho.map(grow), elb: base.stance.elb.map(grow), wri: base.stance.wri.map(grow) };
big.waves = base.waves.map((w) => (['hipx', 'neckx', 'headx', 'hipdy', 'shl', 'shr'].includes(w.ch) ? { ...w, amp: w.amp * 2 } : w));
const k1 = traceToKeys(base).keys, k2 = traceToKeys(big).keys;
for (let i = 0; i < k1.length; i++) for (const f of ['x', 'y', 'lean', 'tilt']) near(k1[i][f], k2[i][f], 0.01, `${f} does not depend on the size of the picture`);
near(k1[0].la[1], k2[0].la[1], 0.002, 'reach does not depend on the size either');

// ---- playing: loops close, every number is finite, and it is a pose that every body can use
for (const [name, trace] of Object.entries(TRACES)) {
  const c = compile(trace);
  for (let b = 0; b < trace.cycle * 2; b += 0.173) {
    const p = playTrace(c, b, poseOf('bounce', 0)), q = playTrace(c, b + trace.cycle, poseOf('bounce', 0));
    for (const key of Object.keys(p)) { if (typeof p[key] === 'number') { assert.ok(Number.isFinite(p[key]), `${name}.${key} at ${b}`); assert.ok(Math.abs(p[key] - q[key]) < 1e-9, `${name}.${key} loops`); } }
    for (const body of [CHAN.body, CLASSIC.body]) {
      const rig = skeleton(p, body);
      for (const j of [rig.hip, rig.neck, rig.head, ...rig.legs.flatMap((l) => [l.knee, l.foot]), ...rig.arms.flatMap((m) => [m.elbow, m.hand])]) assert.ok(Number.isFinite(j.x) && Number.isFinite(j.y), `${name} joints`);
    }
  }
  ok++;
  const swayed = Math.max(...trace.keys.map((k) => Math.abs(k.x))); assert.ok(swayed > 0.03 && swayed < 0.4, `${name} sways by a believable amount (${swayed})`); ok++;
}

// ---- retargeting: a hand that reaches 60 % of the arm does so on any body, long arm or short
const test = { title: 't', cycle: 1, gain: 1, extra: {}, keys: Array.from({ length: 8 }, (_, i) => ({ t: i / 8, x: 0, y: 0, lean: 0, tilt: 0, sl: 0, sr: 0, la: [90, 0.6, 1, 0, 0], ra: [90, 0.6, 1, 0, 0], k: 1 })) };
const longArms = { ...CHAN.body, upper: 50, fore: 48, reach: 1.5, shoulderHalf: 24, shoulderAt: 37.5 }, shortArms = { ...CHAN.body, upper: 24, fore: 22, reach: 0.7, shoulderHalf: 11.2, shoulderAt: 46.3 };   // a body scales its shoulders with `reach` too
for (const body of [CHAN.body, CLASSIC.body, longArms, shortArms]) {
  const rig = skeleton(playTrace(compile(test), 0, poseOf('bounce', 0)), body), arm = rig.arms[1];
  const ratio = Math.hypot(arm.hand.x - arm.shoulder.x, arm.hand.y - arm.shoulder.y) / ((body.upper + body.fore));
  near(ratio, 0.6, 0.08, `a 0.6 reach is ${ratio.toFixed(2)} of the arm of ${body.upper + body.fore}`);
  assert.ok(arm.hand.x > arm.shoulder.x, 'and it points outwards'); ok++;
}
assert.ok(REF.torso > 0 && REF.arm > 0); ok++;

// ---- they are in the moves list, with a level, and Auto can pick them
for (const name of ['zerotwo', 'mwa', 'hipsway', 'hipshake', 'shoulderflick']) {
  assert.ok(MOVES.some(([v]) => v === name), name + ' is in MOVES');
  assert.ok(INTENSITY[name] >= 2 && INTENSITY[name] <= 4, name + ' has a level');
  assert.ok(Object.values(POOLS).some((l) => l.includes(name)), name + ' is in a pool');
}
ok++;
console.log(ok + ' checks passed');
