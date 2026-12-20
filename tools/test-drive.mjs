// Drive: the road made from a song's notes is always fair (a free lane in every row, one lane over at most from row to row, orbs never
// in a blocked lane), and a driver who follows the free lane never crashes and takes every orb, while one who sits still does crash.
import assert from 'node:assert/strict';
import { makeDrive, DriveGame, DRIVES, driveLaneAtX } from '../js/drive.js';
let ok = 0;
// a made-up song: a kick every half second, a snare on the offbeats, a melody note every 0.3 s; strengths vary
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const lv = () => 1 + Math.floor(rnd() * 3);
const song = { per: 100, lanes: [[], [], [], [], []], env: [new Float32Array(6000)] };
for (let t = 1; t < 60; t += 0.5) song.lanes[0].push({ t, len: 0, s: 1, lv: lv() });
for (let t = 1.25; t < 60; t += 1) song.lanes[1].push({ t, len: 0, s: 1, lv: lv() });
for (let t = 1.1; t < 60; t += 0.3) song.lanes[(Math.floor(t * 10) % 2) ? 3 : 4].push({ t, len: 0, s: 1, lv: lv() });

for (const diff of Object.keys(DRIVES)) {
  const { rows, orbs } = makeDrive(song, diff), D = DRIVES[diff];
  assert.ok(rows.length > 20 && orbs.length > 20, `${diff}: a road (${rows.length} rows, ${orbs.length} orbs)`);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]; assert.equal(r.blocked.length, D.block, 'blocked lanes'); assert.ok(!r.blocked.includes(r.safe), 'the free lane is free');
    if (i) { assert.ok(Math.abs(r.safe - rows[i - 1].safe) <= 1, 'the free lane moves one lane at most'); assert.ok(r.t - rows[i - 1].t >= D.gap - 1e-9, 'rows keep their distance'); }
  }
  for (const o of orbs) for (const r of rows) if (Math.abs(r.t - o.t) < 0.3) assert.ok(!r.blocked.includes(o.lane), 'an orb is never in a blocked lane near a row');
  assert.deepEqual(makeDrive(song, diff), { rows, orbs }, 'the same song gives the same road'); ok++;
}
assert.ok(makeDrive(song, 'drivehard').rows.length > makeDrive(song, 'drive').rows.length, 'hard has more blocks'); ok++;
// the autopilot drives the whole road by itself: no crash, every orb; a driver who sits still (the wheel taken and left) crashes
for (const diff of Object.keys(DRIVES)) {
  const gm = new DriveGame(); gm.start(diff, 0); const plan = gm.planFor(song);
  for (let t = 0; t < 60; t += 1 / 60) gm.update(song, t, 1 / 60, t * 1000 + 1e6);
  assert.equal(gm.crashed, 0, `${diff}: the autopilot never crashes (${gm.crashed})`); assert.equal(gm.cleared, plan.rows.length); assert.equal(gm.taken, plan.orbs.length, `${diff}: the autopilot takes every orb (${gm.taken}/${plan.orbs.length})`); assert.equal(gm.accuracy, 1); ok++;
}
// touching the road takes the wheel for 3 s, then the autopilot is back
{ const gm = new DriveGame(); gm.start('drive', 0); gm.steer(0, 1000); assert.equal(gm.isAuto(1500), false); assert.equal(gm.isAuto(4100), true); ok++; }
// a driver
const play = (diff, steer) => {
  const gm = new DriveGame(); gm.start(diff, 0); const plan = gm.planFor(song); const ev = [...plan.rows.map((r) => ({ t: r.t, lane: r.safe })), ...plan.orbs.map((o) => ({ t: o.t, lane: o.lane }))].sort((a, b) => a.t - b.t);
  for (let t = 0; t < 60; t += 1 / 60) { const next = ev.find((e) => e.t >= t - 0.03); if (steer) gm.steer(next ? next.lane : 1, t * 1000); else gm.steer(1, t * 1000 + 1e6); gm.update(song, t, 1 / 60, t * 1000); }
  return { gm, plan };
};
for (const diff of Object.keys(DRIVES)) {
  const { gm, plan } = play(diff, true);
  assert.equal(gm.crashed, 0, `${diff}: a driver who follows the free lane never crashes (crashed ${gm.crashed})`);
  assert.ok(gm.cleared === plan.rows.length, 'every row is cleared');
  assert.ok(gm.taken >= plan.orbs.length * 0.97, `${diff}: takes the orbs (${gm.taken}/${plan.orbs.length})`);
  const idle = play(diff, false).gm; assert.ok(idle.crashed > 3 && idle.accuracy < 0.9, `${diff}: sitting still crashes (${idle.crashed})`); ok++;
}
// a seek forgets what is behind it
{ const gm = new DriveGame(); gm.start('drive', 0); gm.update(song, 5, 0.016, 0); const was = gm.cleared + gm.crashed; gm.update(song, 40, 0.016, 100); assert.ok(gm.cleared + gm.crashed === was, 'rows skipped by a jump do not count'); assert.equal(gm.combo, 0); ok++; }
// lanes under a finger
assert.equal(driveLaneAtX(10, 400, 300), 0); assert.equal(driveLaneAtX(200, 400, 300), 1); assert.equal(driveLaneAtX(390, 400, 300), 2); ok++;
console.log(ok + ' checks passed');
