// node tools/test-drops.mjs - when a song is at its drop (js/drops.js), what the drop does to Light fall, and the Night tunnel's road, width and particles (js/nighttunnel.js)
import assert from 'node:assert/strict';
import { inDrop, easeDrop } from '../js/drops.js';
import { profileFor, makeTrails, stepTrails, SAMPLES } from '../js/lightfall.js';
import { ringAt, walk, bend, move, viewOf, flakes, feelMelody, newMelody, widthFor, swell, MOVE, RINGS, rideAt, things, lightsOf, newWay, goOn, stretch, follow, lookFor, RIDES, RIDE } from '../js/nighttunnel.js';
import { kinship, kindOf } from '../js/scenes.js'; import { BODY, JOURNEY } from '../js/planets.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };

const mix = { secs: [[0, 'i'], [15, 'm'], [30, 'd'], [60, 'd'], [75, 'b'], [90, 'd'], [120, 'o']], drops: [30, 90] };

await test('the drop lasts from where the bass crashes back to the end of its full part', () => {
  for (const t of [30, 45, 74.9, 90, 119]) assert.ok(inDrop(mix, t), 'in at ' + t);
  for (const t of [0, 20, 29.9, 75, 89, 120, 500]) assert.ok(!inDrop(mix, t), 'out at ' + t);
});

await test('a full part with no marked drop before it is not one, unless the song has none marked: then one that follows a quiet or melodic part is', () => {
  assert.ok(!inDrop({ secs: [[0, 'd'], [30, 'm'], [45, 'd']], drops: [45] }, 10));
  const plain = { secs: [[0, 'i'], [15, 'd'], [40, 'm'], [55, 'd']] };
  assert.ok(!inDrop(plain, 20) && inDrop(plain, 60));
  assert.ok(!inDrop(null, 1) && !inDrop({}, 1) && !inDrop(mix, -1) && !inDrop(mix, NaN));
});

await test('the change is smooth: quick going in, slower coming back, never past the ends', () => {
  let v = 0;
  for (let i = 0; i < 30; i++) { const n = easeDrop(v, true, 1 / 60); assert.ok(n > v && n - v < 0.07 && n <= 1); v = n; }
  assert.ok(v > 0.75);
  for (let i = 0; i < 30; i++) v = easeDrop(v, false, 1 / 60);
  assert.ok(v > 0.35, 'still on the way back after half a second: ' + v);
  for (let i = 0; i < 300; i++) v = easeDrop(v, false, 1 / 60);
  assert.ok(v >= 0 && v < 0.01);
});

await test('on a drop the path of Light fall has a sharp corner and the unlit trails turn from blue to crimson', () => {
  const soft = profileFor(375, 812), sharp = profileFor(375, 812, true);
  const bend = (p) => { let most = 0; for (let i = 2; i < SAMPLES; i++) { const a = (p.spread[i] - p.spread[i - 1]) / (p.y[i] - p.y[i - 1]), b = (p.spread[i - 1] - p.spread[i - 2]) / (p.y[i - 1] - p.y[i - 2]); most = Math.max(most, a - b); } return most; };
  assert.ok(bend(sharp) > bend(soft) * 2, `${bend(sharp)} ${bend(soft)}`);
  const colour = (drop) => { const t = makeTrails(10), out = new Float32Array(80); stepTrails(t, { bands: new Float32Array(48), kickSharp: 0, drop }, { dt: 0.016, turn: 0, colours: 'mixed', accent: [255, 85, 0], out }); return [...out.subarray(4, 7)]; };
  const [quiet, hot] = [colour(0), colour(1)];
  assert.ok(quiet[2] > quiet[0] * 3 && hot[0] > hot[2] * 1.5, `${quiet} ${hot}`);
});

await test('the tunnel: two rings a beat on the song\'s own grid, or at the tempo heard', () => {
  assert.ok(Math.abs(ringAt({ bpm: 120, grid: { bpm: 128, offset: 0.5 }, songTime: 0.5 + 60 / 128 }, 999) - 2) < 1e-9);
  assert.equal(ringAt({ bpm: 120 }, 10), 40);
});

await test('the road goes left, right, up and down: each once in every four moves, and it always does the same at the same place of the song', () => {
  for (let i = -8; i < 80; i += 4) {
    const four = [0, 1, 2, 3].map((k) => move(i + k)), main = four.map((m) => (Math.abs(m.yaw) === 1 ? (m.yaw < 0 ? 'left' : 'right') : m.pitch > 0 ? 'up' : 'down'));
    assert.deepEqual([...main].sort(), ['down', 'left', 'right', 'up']); assert.deepEqual(four, [0, 1, 2, 3].map((k) => move(i + k)));
  }
  for (let i = 0; i < 40; i++) {                                           // and you see it: the far end lies on that side
    const m = move(i), end = walk((i + 0.3) * MOVE).find((q) => q.s >= (i + 0.3) * MOVE + 8).c, side = Math.abs(m.yaw) === 1 ? end[0] * m.yaw : end[1] * Math.sign(m.pitch);
    assert.ok(side > 2, `move ${i}: ${JSON.stringify(m)} ends at ${end}`);
  }
});

await test('the ride is smooth: a small step along the song moves the picture a little, also where a new ring or a new move begins, and backwards in time (a seek) works', () => {
  const eye = (q, p) => { const v = viewOf(q, p), c = q.find((x) => x.s === Math.floor(p) + 9).c; return v.map((r) => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]); };
  for (const p of [-20.004, 7.999, 15.998, 31.999, 32.4999, 100.2, 479.999]) for (const drop of [0, 1]) {
    const far = Math.floor(p) + 9, at = (x) => { const q = walk(x, drop), v = viewOf(q, x), c = q.find((y) => y.s === far).c; return v.map((r) => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]); }, A = at(p), B = at(p + 0.004);
    assert.ok(Math.hypot(...A.map((v, i) => v - B[i])) < 0.05, `${p}: ${A} ${B}`); assert.ok(eye(walk(p, drop), p).every(Number.isFinite));
  }
  for (const s of [0, 16, 32, 160]) for (let i = 0; i < 3; i++) assert.ok(Math.abs(bend(s - 1e-6)[i] - bend(s + 1e-6)[i]) < 1e-4);
});

await test('the slices of the tunnel are square to the road and evenly spaced, from just behind you to the far end', () => {
  const q = walk(50.3, 1), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  assert.ok(q[0].s <= 49 && q.at(-1).s >= 50.3 + RINGS - 0.5);
  q.forEach((x, i) => { assert.ok(Math.abs(dot(x.r, x.r) - 1) < 1e-6 && Math.abs(dot(x.u, x.u) - 1) < 1e-6 && Math.abs(dot(x.r, x.u)) < 1e-6); if (i) { assert.ok(Math.abs(x.s - q[i - 1].s - 0.5) < 1e-9); const d = Math.hypot(...x.c.map((v, k) => v - q[i - 1].c[k])); assert.ok(Math.abs(d / (0.625 * 1.55) - 1) < 0.05, String(d)); } });
});

await test('at the drop the rings still come two a beat, but further apart: the road goes by half as fast again', () => {
  const way = (drop) => { const q = walk(50, drop); let d = 0; for (let i = 1; i < q.length; i++) d += Math.hypot(...q[i].c.map((v, k) => v - q[i - 1].c[k])); return d / (q.at(-1).s - q[0].s); };
  assert.ok(way(1) / way(0) > 1.5 && way(1) / way(0) < 1.6 && way(0.5) > way(0) * 1.2, `${way(0)} ${way(1)}`);
});

await test('the width follows the melody: long held notes open the tunnel, quick ones draw it tight, a high melody makes it narrower than a low one, silence leaves it alone', () => {
  const play = (parts) => { const m = newMelody(), N = 48, eng = { bands: new Float32Array(N), prev: new Float32Array(N) }, out = []; let t = 0;
    for (const { every, at, secs } of parts) { for (let k = 0; k < secs * 60; k++, t += 1 / 60) { eng.prev.set(eng.bands); const hit = t % every < 1 / 60; for (let i = 16; i < 40; i++) eng.bands[i] = Math.abs(i - at) < 4 ? (hit ? 1 : eng.bands[i] * (1 - 0.35 / 60 / every)) : eng.bands[i] * 0.8; feelMelody(m, eng, 1 / 60); } out.push(widthFor(m)); } return out; };
  const [, held, , quick] = play([{ every: 0.4, at: 26, secs: 12 }, { every: 2.4, at: 26, secs: 4 }, { every: 0.4, at: 26, secs: 12 }, { every: 0.1, at: 26, secs: 4 }]);
  assert.ok(held > 1.03 && quick < 0.97, `held ${held} quick ${quick}`);
  const [, high, , low] = play([{ every: 0.4, at: 26, secs: 12 }, { every: 0.4, at: 34, secs: 3 }, { every: 0.4, at: 26, secs: 12 }, { every: 0.4, at: 19, secs: 3 }]);
  assert.ok(high < low - 0.05, `high ${high} low ${low}`);
  const m = newMelody(); for (let k = 0; k < 600; k++) feelMelody(m, { bands: new Float32Array(48), prev: new Float32Array(48) }, 1 / 60); assert.equal(widthFor(m), 1);
});

await test('and the beat: the tunnel is wider at the rings of the beat than between them, and a kick opens it where you are', () => {
  assert.ok(swell(10, 10) > swell(11, 10) + 0.05 && swell(16, 10) > swell(10, 10)); assert.ok(swell(10, 10, 1) > swell(10, 10, 0) + 0.07 && swell(10, 10, 1) < 1.25);
});

await test('the particles are all through the tunnel, not in one point, and pass at the speed of the walls or a little faster', () => {
  const at = (p, long = 0.05) => flakes(walk(p), p, 3, 1, long), A = at(100.2), B = new Map(at(100.3).map((f) => [f.i, f])), q = walk(100.2);
  const dist = (f) => { let best = 9, s = 0; for (const x of q) { const d = Math.hypot(...x.c.map((v, i) => v - f.a[i])); if (d < best) { best = d; s = x.s; } } return [best, s - 100.2]; }, far = A.map(dist);
  assert.ok(far.every(([d]) => d < 1.05), 'inside the tunnel'); for (const [from, to] of [[0, 4], [4, 8], [8, 12]]) assert.ok(far.filter(([, s]) => s >= from && s < to).length > 60, `${from}..${to}`);
  let n = 0; for (const f of A) { const g = B.get(f.i); if (!g || f.a[2] > 4 || f.a[2] < 0.6) continue; const came = f.a[2] - g.a[2]; assert.ok(came > 0.09 && came < 0.2, String(came)); n++; } assert.ok(n > 30);      // a tenth of a ring is 0.125 radii
  const length = (list) => list.reduce((s, f) => s + Math.hypot(...f.a.map((v, i) => v - f.b[i])), 0) / list.length; assert.ok(length(at(100.2, 1.5)) > 10 * length(A), 'long lines at the drop');
});
await test('the rides: each has its 64 beats, all come round, also before the song begins; or the one picked, all the time', () => {
  assert.equal(RIDE, 128); assert.deepEqual([0, 1, 2, 3, 4, RIDES.length].map((k) => RIDES[rideAt(k * RIDE + 5)]), ['tokyo', 'sakura', 'sea', 'peak', 'warp', 'tokyo']); assert.equal(RIDES[rideAt(-5)], RIDES.at(-1));
  assert.equal(rideAt(RIDE - 1e-6), 0); assert.equal(rideAt(RIDE), 1); for (const r of RIDES) assert.ok(kindOf(r), r + ' has a kind');
  for (const r of RIDES) for (const p of [-300, 0, 127, 128, 5000]) assert.equal(RIDES[rideAt(p, r)], r); assert.equal(rideAt(130, 'nonsense'), 1);
  for (let i = 0; i < RIDES.length; i++) for (const c of ['synth', 'mixed', 'theme']) { const l = lightsOf(i, c, [255, 85, 0], 40, 0.5); assert.ok(l.length >= 4 && l.slice(0, 4).every((q) => q.length === 3 && q.every((v) => v >= 0 && v <= 255)), RIDES[i] + c); }
});

await test('what stands along an open ride: only there, the far things first, beside the road and never on it, at the same place in the next picture', () => {
  for (const r of RIDES) for (const p of [40.2, 77.9, 300.5]) {
    const q = walk(p), list = things(q, p, r, 3, 1); if (r === 'tokyo' || r === 'warp' || r === 'fractal') { assert.equal(list.length, 0); continue; }
    assert.ok(list.length > (r === 'planets' ? 4 : 40) && list.length < 800, r + ' ' + list.length); for (let i = 1; i < list.length; i++) assert.ok(list[i].j <= list[i - 1].j);
    for (const o of list) { assert.ok([o.x, o.y, o.w, o.h, ...o.tint].every(Number.isFinite)); if (o.y - o.h < -0.3 && ![16, 17, 47].includes(o.kind) && o.kind < 96) assert.ok(Math.abs(o.x) > 0.9, r + ': on the road ' + o.kind); }
    const still = (o) => o.kind < 96 && ![75, 91, 93, 10, 11, 14, 20, 21, 22, 30, 32, 39, 64, 65, 66, 67, 68, 69, 71].includes(o.kind), key = (l, w) => new Set(l.filter(still).map((o) => (w[o.j].s).toFixed(1) + ':' + o.kind + ':' + o.x.toFixed(3))), a = key(list, q), w2 = walk(p + 0.05), b = key(things(w2, p + 0.05, r, 3.02, 0), w2); let same = 0; for (const k of a) if (b.has(k)) same++; if (r !== 'planets') assert.ok(a.size > 3 && same > a.size * 0.8, r + ': they stay where they are');
  }
  const q = walk(120), mix = things(q, 120, 'all'); assert.ok(mix.length > 0 && mix.every((o) => q[o.j].s >= 128), 'the trees begin where the ride begins');
});
await test('what swims looks the way it goes: on the screen it moves to the side its head is on, all the way until you have passed it', () => {
  const SWIM = [11, 14, 30, 65, 66, 68, 69]; let seen = 0;      // drawn with the head to the right, so a positive width looks right
  for (const r of ['sea', 'abyss', 'amazon', 'maya']) for (const p of [40.2, 77.9, 300.5, 411.1]) { const at = (q0, t) => { const q = walk(q0); return new Map(things(q, q0, r, t, 0).filter((o) => SWIM.includes(o.kind)).map((o, i, all) => { const s = q[o.j].s; return [s.toFixed(1) + ':' + o.kind + ':' + Math.sign(o.w) + ':' + all.slice(0, i).filter((x) => x.j === o.j && x.kind === o.kind).length, { side: o.x / (s - q0), w: o.w, ahead: s - q0 }]; })); };
    const a = at(p, 3), b = at(p + 0.1, 3.02); for (const [k, o] of a) { const n = b.get(k); if (!n || n.ahead < 0.5) continue; seen++; assert.ok((n.side - o.side) * o.w > 0, r + ' ' + k + ' goes tail first'); } }
  assert.ok(seen > 60, String(seen));
});
await test('the journey: it begins anywhere, a new ride every 64 beats, never the same twice in a row, mostly one that goes with the last; the ride picked stays', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, first = new Set(); let close = 0, n = 0;
  for (let k = 0; k < 60; k++) { const way = newWay(rnd), names = []; let last = null; for (let pos = 800; pos < 800 + 20 * RIDE; pos += 3.7) { goOn(way, pos); assert.ok(way.list.length < 5); const q = stretch(way, pos), far = stretch(way, pos + RINGS + 4); assert.ok(q && far && q.s <= pos && far.s >= q.s); if (q !== last) { if (last) { assert.notEqual(q.id, last.id); assert.equal(q.s % 8, 0); if (kinship(RIDES[last.id], RIDES[q.id]) >= 0.5) close++; n++; } names.push(q.id); last = q; } } first.add(names[0]); assert.ok(names.length >= 20 && new Set(names).size > 14, 'others all the time'); }
  assert.ok(first.size > 15, 'not always the same one first'); assert.ok(close / n > 0.45, String(close / n)); const way = newWay(rnd); goOn(way, 100, 'planets'); for (let pos = 100; pos < 1000; pos += 5) { goOn(way, pos, 'planets'); assert.equal(RIDES[stretch(way, pos).id], 'planets'); } goOn(way, 1000, 'neon'); let s = 1000; while (RIDES[stretch(way, s).id] !== 'neon') s++; assert.ok(s > 1000 + RINGS && s < 1000 + RINGS + 20, 'another pick comes into sight at once: ' + (s - 1000));
});
await test('another song, or another place in this one: the tunnel goes on where it is, without a jump and never backwards, and its rings come on the beat again soon', () => {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 40; k++) { const st = {}, way = newWay(rnd), song = (bpm) => ({ grid: { bpm, offset: rnd() * 0.4 }, bpm }); let eng = song(90 + 80 * rnd()), t = 100 * rnd(), last = null; const go = (secs) => { for (let i = 0; i < secs * 60; i++) { t += 1 / 60; const pos = follow(st, eng, t), rate = (eng.grid.bpm * 2) / 60 / 60; if (last != null) assert.ok(pos - last > 0 && pos - last < rate * 1.05 + 0.15, `${pos - last} of ${rate}`); const before = stretch(goOn(way, pos), pos); goOn(way, pos, 'all', st.fresh); assert.equal(stretch(way, pos), before, 'the ride you are in stays'); last = pos; } };
    go(3); { const a = last; t += 1.4; const pos = follow(st, eng, t); assert.ok(!st.fresh && Math.abs(pos - a - (1.4 * eng.grid.bpm * 2) / 60) < 0.2, 'a picture that comes late is no other place in the song'); last = pos; } eng = song(90 + 80 * rnd()); t = 60 * rnd(); st.ringT = t; go(0.02); let next = way.list.find((q) => q.s > last); assert.ok(next && next.s > last + RINGS, 'out of sight'); assert.ok(next.s < last + RINGS + 80, 'but soon'); go(6); const off = (last - ringAt(eng, t)) / 8; assert.ok(Math.abs(off - Math.round(off)) < 0.02, 'on the beat: ' + off); }
});
await test('the glass tube: the sun, then the eight planets in their order, each once', () => {
  const way = { list: [{ s: 1024, id: RIDES.indexOf('planets'), look: null, o: 1024 }], next: 1152 }, met = []; for (let p = 1020; p < 1152; p += 0.5) { const q = walk(p); for (const o of things(q, p, 'all', 1, 0, way).reverse()) { const b = JOURNEY.find((x) => BODY[x.name] === o.kind); if (b && q[o.j].s - p < 3 && !met.includes(b.name)) met.push(b.name); } } assert.deepEqual(met, JOURNEY.map((q) => q.name));
});
console.log(`${ran} checks passed`);
