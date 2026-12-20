// node tools/test-dancecloth.mjs - the swinging skirt: the hem lags behind hips thrown sideways, stays inside its limits, settles when
// they stop, is dead still when switched off, and costs next to nothing
import assert from 'node:assert/strict';
import { Cloth } from '../js/dancecloth.js';
import { CHAN } from '../js/dancechan.js';
import { CLASSIC } from '../js/dancefig.js';
import { drawDancer, skeleton, legCover } from '../js/dancerig.js';
import { poseOf, MOVES } from '../js/dancemoves.js';

let ok = 0;
const run = (cloth, secs, hip, fps = 60) => { const out = []; for (let i = 0; i < secs * fps; i++) { const t = i / fps; cloth.step(1 / fps, hip(t)[0], hip(t)[1]); out.push([t, hip(t)[0], cloth.at(1).dx, cloth.at(-1).dx, cloth.at(0).dx]); } return out; };

// the hips go from side to side once a second: the hem follows them late, and a bit against them at the start of each throw
let c = new Cloth();
let trace = run(c, 6, (t) => [14 * Math.sin(2 * Math.PI * t), 0]);
const tail = trace.filter(([t]) => t > 3);
const corr = (k) => tail.reduce((s, r) => s + r[1] * r[k], 0);
assert.ok(Math.abs(corr(2)) > 0, 'it moves'); ok++;
const amp = Math.max(...tail.map((r) => Math.abs(r[2])));
assert.ok(amp > 3 && amp <= 24, `the hem swings by ${amp.toFixed(1)} units`); ok++;
// find the lag: the hem crosses zero after the hips do
const lagAt = (k) => { let best = 0, bestScore = -Infinity; for (let lag = 0; lag < 60; lag++) { let s = 0; for (let i = 200; i + lag < trace.length; i++) s += trace[i][1] * trace[i + lag][k]; if (s > bestScore) { bestScore = s; best = lag; } } return best; };
const lagCorner = lagAt(2), lagMiddle = lagAt(4);
assert.ok(lagCorner !== 0 || lagMiddle !== 0, 'the hem is not rigidly glued to the hips'); ok++;
const swingMiddle = Math.max(...tail.map((r) => Math.abs(r[4])));
assert.ok(amp > swingMiddle, `the corners swing more (${amp.toFixed(1)}) than the middle (${swingMiddle.toFixed(1)})`); ok++;
assert.ok(c.at(1).dy <= 0 || c.swing < 0.5, 'the hem lifts as it flares'); ok++;

// it settles
trace = run(c, 4, () => [0, 0]);
assert.ok(c.swing < 0.05, `settled after the hips stop: ${c.swing}`); ok++;

// nothing is jerked by a jump to another place, and the limits hold
c = new Cloth(); c.step(1 / 60, 0, 0); c.step(1 / 60, 500, 0);
assert.ok(c.swing <= 24.0001 && Number.isFinite(c.swing), 'a cut to elsewhere is no explosion'); ok++;
c = new Cloth(); run(c, 3, (t) => [60 * Math.sin(2 * Math.PI * 6 * t), 30 * Math.sin(2 * Math.PI * 5 * t)]);
assert.ok(c.swing <= 24.0001 && Math.abs(c.rise) <= 14.0001, 'a wild shake stays in bounds'); ok++;
c = new Cloth(); run(c, 1, (t) => [0, t < 0.5 ? 0 : -80 * (t - 0.5) * 2]);   // dropping fast: the hem floats up
assert.ok(c.at(1).dy < 0 || Math.abs(c.rise) > 0.01, 'falling lifts the hem'); ok++;

// switched off: still and free
c = new Cloth(); run(c, 1, (t) => [10 * Math.sin(8 * t), 0]); c.on = false; c.step(1 / 60, 30, 0);
assert.equal(c.swing, 0); assert.equal(c.at(0.3).dx, 0); ok++;
assert.equal(c.step(1 / 60, 40, 0), false); ok++;

// slow frames (a phone at 20 a second) behave as well as fast ones
const amps = [30, 60, 144].map((fps) => { const k = new Cloth(); const t = run(k, 5, (s) => [14 * Math.sin(2 * Math.PI * s), 0], fps).filter(([s]) => s > 2); return Math.max(...t.map((r) => Math.abs(r[2]))); });
assert.ok(Math.max(...amps) - Math.min(...amps) < 0.35 * Math.max(...amps), 'the same swing at any frame rate: ' + amps.map((v) => v.toFixed(1))); ok++;

// cost: a frame of cloth is microseconds
c = new Cloth(); const t0 = performance.now(); for (let i = 0; i < 20000; i++) c.step(1 / 60, 12 * Math.sin(i / 9), 0); const per = (performance.now() - t0) / 20000;
assert.ok(per < 0.05, `a step costs ${(per * 1000).toFixed(1)} microseconds`); ok++;

// both characters draw with it (a recording context that only counts)
const ctx = () => { const calls = { n: 0 }; return new Proxy({}, { get: (t, k) => (k === 'calls' ? calls : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => { calls.n++; }), set: () => true }); };
c = new Cloth(); run(c, 2, (t) => [14 * Math.sin(4 * t), 0]);
for (const ch of [CHAN, CLASSIC]) { assert.equal(ch.skirt, true, ch.name + ' wears a skirt'); for (const cloth of [null, c]) { const g = ctx(); drawDancer(g, ch, poseOf('zerotwo', 1.3), [200, 60, 90], { cloth, beat: 1 }); assert.ok(g.calls.n > 40, 'draws'); } }
ok++;

// the legs stay under the skirt: on every move, with the skirt swinging as it would, the hem reaches past the outer edge of both legs
// (checked on what is really drawn: the points of the skirt's path, read through a recording context)
const recorder = () => {
  let path = [], quads = 0, fill = null; const shapes = [];
  const g = new Proxy({}, { get: (t, k) => {
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (k === 'beginPath') return () => { path = []; quads = 0; };
    if (k === 'moveTo' || k === 'lineTo') return (x, y) => path.push([x, y]);
    if (k === 'quadraticCurveTo') return (cx, cy, x, y) => { quads++; path.push([cx, cy], [x, y]); };
    if (k === 'fill') return () => shapes.push({ fill, path: path.slice(), quads });
    return () => {};
  }, set: (t, k, v) => { if (k === 'fillStyle') fill = v; return true; } });
  return { g, shapes };
};
const SKIRTS = [[CLASSIC, (s) => s.fill === '#37323f', 24, 11], [CHAN, (s) => s.fill === '#fffafc' && s.quads >= 6, 17, 9]];
let worst = 0, checked = 0;
for (const [ch, find, depth, radius] of SKIRTS) for (const [move] of MOVES) {
  const cl = new Cloth();
  for (let i = 0; i < 60 * 12; i++) {
    const b = (i / 60) * 2, p = poseOf(move, b); cl.step(1 / 60, p.hx + p.dx, -p.hy + p.lift);
    if (i < 60 * 6 || i % 7) continue;
    const { g, shapes } = recorder(); drawDancer(g, ch, p, [200, 60, 90], { cloth: cl });
    const skirt = shapes.find(find); assert.ok(skirt, ch.name + ' draws a skirt');
    if (ch === CLASSIC) {                                                                          // its skirt is a plain polygon: the hem reaches past the outer edge of both legs
      const rig = skeleton(p, ch.body), cover = legCover(rig, rig.at(-depth, 0).y, radius);
      if (!cover) continue;
      const low = skirt.path.filter(([, y]) => Math.abs(y - rig.at(-depth, 0).y) < 14), xs = low.map(([x]) => x);
      worst = Math.max(worst, cover.right - Math.max(...xs), Math.min(...xs) - cover.left); checked++; continue;
    }
    // the part of each leg that is level with the skirt (not its lowest 12 units, where the hem is scalloped and the leg comes out from under it)
    // has to lie inside the drawn outline of the skirt, its centre line and its outer edge: no thigh beside the skirt at any height
    const rig = skeleton(p, ch.body), ys = skirt.path.map(([, y]) => y), top = Math.min(...ys) + 3, bottom = Math.max(...ys) - 12;
    const inside = (x, y) => { let c = false; const P = skirt.path; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
    for (const { side, root, knee, foot } of rig.legs) if (knee.y > root.y + 15) for (const [a, b] of [[root, knee], [knee, foot]]) if (Math.abs(b.x - a.x) <= 1.2 * Math.abs(b.y - a.y)) for (let t = 0; t <= 1; t += 0.1) {     // (a knee lifted sideways comes out in front of the skirt, that is not a leg through it)
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; if (y < top || y > bottom) continue;
      for (const xx of [x, x + side * radius * 0.8]) {
        const near = skirt.path.filter(([px]) => Math.abs(px - xx) < 14).map(([, py]) => py);          // a leaning skirt is lower on one side: above its hem where this leg is
        if (!near.length || y > Math.max(...near) - 11) continue;
        let d = 0; while (!inside(xx - side * d, y) && d < 40) d += 0.5;                         // how far in from the outline the point is
        worst = Math.max(worst, d); checked++;
      }
    }
  }
}
assert.ok(checked > 1000, 'checked ' + checked + ' frames');
assert.ok(worst < 1, 'a leg sticks out of the skirt by ' + worst.toFixed(1) + ' units'); ok++;

// from the move review: no move ever puts the knees through each other, the small pumps keep the forearm upright, and the finger snaps
// change hands below the chin (not over the face)
{
  let crossed = 0, frames = 0;
  for (const [move] of MOVES) for (let b = 0; b < 16; b += 0.05) {
    const [l, r] = skeleton(poseOf(move, b), CHAN.body).legs; frames++;
    if (Math.abs(l.knee.y - r.knee.y) < 12 && l.knee.x > r.knee.x - 5.9) crossed++;
  }
  assert.equal(crossed, 0, crossed + ' of ' + frames + ' frames have crossed knees'); ok++;
  for (const move of ['pumpsmall', 'pump2small']) {
    let worstAngle = 0;
    for (let b = 0; b < 8; b += 0.025) for (const a of skeleton(poseOf(move, b), CHAN.body).arms.slice(move === 'pumpsmall' ? 1 : 0)) worstAngle = Math.max(worstAngle, Math.abs(Math.atan2(a.hand.x - a.elbow.x, -(a.hand.y - a.elbow.y)) * 180 / Math.PI));
    assert.ok(worstAngle < 14, move + ': the forearm leans ' + worstAngle.toFixed(0) + ' degrees'); ok++;
  }
  let highest = Infinity; const rig0 = skeleton(poseOf('snap', 0), CHAN.body);
  for (let b = 0; b < 8; b += 0.025) { const r = skeleton(poseOf('snap', b), CHAN.body); for (const a of r.arms) highest = Math.min(highest, a.hand.y - r.head.y); }
  assert.ok(highest > -10, 'the snapping hand goes ' + (-highest).toFixed(0) + ' units above the head'); ok++;
}
console.log(ok + ' checks passed');
