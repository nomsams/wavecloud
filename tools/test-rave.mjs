// the hardstyle and techno rave dances: listed, chosen for fast drops, and clean on both looks (no jumps, no crossed legs, feet on the floor)
import assert from 'node:assert/strict';
import { MOVES, INTENSITY, POOLS, poseOf } from '../js/dancemoves.js';
import { phrases } from '../js/dancemood.js';
import { skeleton } from '../js/dancerig.js';
import { CHAN } from '../js/dancechan.js';
import { CLASSIC } from '../js/dancefig.js';

let ok = 0;
const RAVE = ['jumpstyle', 'hakken', 'tstep', 'fistsky', 'glowsticks', 'bigfish', 'warehouse'];
for (const name of RAVE) {
  assert.ok(MOVES.some(([v]) => v === name), name + ' is in MOVES');
  assert.ok(INTENSITY[name] >= 3, name + ' has a level');
  assert.ok(Object.values(POOLS).some((l) => l.includes(name)), name + ' is in a pool'); ok++;
}

// a drop at 150 beats a minute is danced from the hard pool, one at 128 is not
const drop = (bpm) => phrases({ start: 0, bar: 240 / bpm, segs: [{ from: 0, to: 64, mood: 'high' }], drive: 0.3 }, { pools: POOLS, level: INTENSITY, seed: 5 });
assert.ok(drop(150).every((p) => POOLS.hard.includes(p.move))); ok++;
assert.ok(drop(140).every((p) => POOLS.hard.includes(p.move))); ok++;
assert.ok(drop(128).every((p) => POOLS.highEasy.includes(p.move))); ok++;

for (const ch of [CHAN, CLASSIC]) for (const name of RAVE) {
  let before = null;
  for (let i = 0; i <= 16 * 60; i++) {
    const p = poseOf(name, i / 60, ch.body), rig = skeleton(p, ch.body), [l, r] = rig.legs, at = `${name} on ${ch.name} at beat ${(i / 60).toFixed(2)}`;
    assert.ok(l.foot.x < r.foot.x, 'feet cross: ' + at);
    assert.ok(Math.max(l.foot.y, r.foot.y) <= 0.5, 'a foot goes through the floor: ' + at);
    const points = [...rig.legs.flatMap((s) => [s.knee, s.foot]), ...rig.arms.map((a) => a.hand)];
    if (before) points.forEach((q, n) => assert.ok(Math.hypot(q.x - before[n].x, q.y - before[n].y) < 14, 'a joint jumps: ' + at));
    before = points.map((q) => ({ x: q.x, y: q.y }));
  }
  ok++;
}
// the chill groove never takes a foot off the ground or moves it, and the knees do bend
for (const ch of [CHAN, CLASSIC]) {
  const feet = new Set(), hips = [];
  for (let b = 0; b < 16; b += 0.05) {
    const rig = skeleton(poseOf('chill', b, ch.body), ch.body);
    for (const leg of rig.legs) feet.add(`${leg.side} ${leg.foot.x.toFixed(2)} ${leg.foot.y.toFixed(2)}`);
    hips.push(rig.hip.y);
  }
  assert.equal(feet.size, 2, 'the chill groove keeps both feet planted on ' + ch.name);
  assert.ok(Math.max(...hips) - Math.min(...hips) > 4, 'the knees bend'); ok++;
}
console.log(ok + ' checks passed');
