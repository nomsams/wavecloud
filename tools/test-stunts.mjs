// the stunts: the ninja run off the screen and the portal blaster. Each leaves her as it found her, only changes sides where nobody
// can see it, and Auto gives each a stretch of the song long enough for its story.
import assert from 'node:assert/strict';
import { STUNTS, MOVES, POOLS, SPECIALS, INTENSITY } from '../js/dancemoves.js';
import { phrases } from '../js/dancemood.js';
import { lapped, portalsOn } from '../js/dancefx.js';
import { skeleton } from '../js/dancerig.js';
import { CHAN } from '../js/dancechan.js';

let ok = 0;
for (const [name, stunt] of Object.entries(STUNTS)) {
  assert.ok(MOVES.some(([v]) => v === name), name + ' can be picked'); ok++;
  for (const length of [stunt.min, 16, 20, 24, 32, 48]) {
    if (length < stunt.min) continue;
    let before = null, joints = null;
    for (let i = 0; i <= length * 60; i++) {
      const t = Math.min(i / 60, length - 0.001), p = stunt.play(t, length), at = `${name} (${length} beats) at ${t.toFixed(2)}`;
      for (const v of Object.values(p)) assert.ok(Number.isFinite(v), 'not a number: ' + at);
      assert.ok(p.lap === 0 || (p.gl === 1 && p.gr === 1 && p.melt === 0), 'between portals that are not both open: ' + at);
      if (before) {
        if (Math.abs(p.go - before.go) > 0.5) assert.ok(Math.abs(p.go) > 0.95 && Math.abs(before.go) > 0.95, 'she changes sides in view: ' + at);
        else assert.ok(Math.abs(p.go - before.go) < 0.08, 'she jumps across the screen: ' + at);
        const step = p.lap - before.lap;
        assert.ok(Math.abs(step - Math.round(step)) < 0.05, 'she jumps between the portals: ' + at);
      }
      const rig = skeleton(p, CHAN.body), now = [...rig.legs.flatMap((l) => [l.knee, l.foot]), ...rig.arms.map((a) => a.hand)];
      if (joints) now.forEach((q, n) => assert.ok(Math.hypot(q.x - joints[n].x, q.y - joints[n].y) < 16, 'a joint jumps: ' + at));
      joints = now.map((q) => ({ x: q.x, y: q.y })); before = p;
    }
    for (const t of [0, length - 0.001]) {                                             // at home, nothing left over
      const p = stunt.play(t, length);
      for (const k of ['go', 'lap', 'gl', 'gr', 'melt', 'gun', 'bolt']) assert.ok(Math.abs(p[k]) < 0.01, `${name} (${length}): ${k} is ${p[k]} at ${t}`);
    }
    ok++;
  }
}

// between the portals she is always between them
const P = portalsOn(1200, 600, 300);
for (let lap = -3; lap <= 3; lap += 0.07) { const x = lapped(600, lap, P, 60); assert.ok(x >= P.left && x <= P.right); }
assert.ok(Math.abs(lapped(600, 1, P, 60) - 600) < 0.001); ok++;

// Auto: with two drops each gets one of the stunts, whole, and the old showpieces still come
const song = (segs) => phrases({ start: 0, bar: 2, segs, drive: 0.8 }, { pools: POOLS, rare: SPECIALS, level: INTENSITY, stunts: STUNTS, seed: 11 });
const list = song([{ from: 0, to: 8, mood: 'groove' }, { from: 8, to: 32, mood: 'high' }, { from: 32, to: 40, mood: 'melody' }, { from: 40, to: 64, mood: 'high' }]);
const stunts = list.filter((p) => p.stunt);
assert.deepEqual(stunts.map((p) => p.move).sort(), ['ninjarun', 'portals']); ok++;
for (const p of stunts) assert.equal((p.until - p.when) / 2, STUNTS[p.move].beats / 4, p.move + ' has its whole length'); ok++;
for (let i = 1; i < list.length; i++) assert.ok(list[i].when >= list[i - 1].until - 0.001, 'phrases overlap'); ok++;
assert.ok(list.some((p) => !p.stunt && SPECIALS.flat().includes(p.move)), 'the showpieces still come'); ok++;
// a short drop has no room for the portals
for (let seed = 1; seed < 8; seed++) {
  const short = phrases({ start: 0, bar: 2, segs: [{ from: 0, to: 3, mood: 'high' }, { from: 3, to: 12, mood: 'groove' }], drive: 0.8 }, { pools: POOLS, stunts: STUNTS, seed });
  assert.ok(!short.some((p) => p.move === 'portals'), 'portals in three bars');
}
ok++;
console.log(ok + ' checks passed');
