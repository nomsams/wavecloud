// node tools/test-pace.mjs - js/pace.js: how fast a slow device gets a coarser picture, and that a fast one keeps the fine one
import assert from 'node:assert/strict';
import { Pace, LEVELS } from '../js/pace.js';
let ok = 0; const test = (name, f) => { f(); ok++; console.log('ok   ' + name); };
/** plays secs seconds; cost(level) = ms a picture takes there; answers the levels it went through, with the time */
const play = (p, secs, cost, from = 0, screen = 1000 / 60) => { let t = from; const seen = [[0, p.level]]; while (t < from + secs * 1000) { t += Math.max(screen, Math.ceil(cost(p.level) / screen - 1e-6) * screen); if (p.frame(t)) seen.push([(t - from) / 1000, p.level]); } return { seen, t }; };
const share = (l) => LEVELS[l].most / LEVELS[0].most;
test('every level is coarser than the one before', () => { for (let i = 1; i < LEVELS.length; i++) assert.ok(LEVELS[i].most < LEVELS[i - 1].most * 0.8); });
test('a fast device keeps the finest picture', () => { const p = new Pace(); play(p, 60, () => 5); assert.equal(p.level, 0); });
test('a phone at 2 pictures a second is helped within four seconds (before, never)', () => { const p = new Pace({ level: 2, best: 1 }), { seen } = play(p, 8, () => 500); assert.equal(p.level, LEVELS.length - 1); assert.ok(seen.at(-1)[0] < 4, String(seen)); });
test('far behind: several steps at once, at the right level in two seconds', () => { const p = new Pace(), { seen } = play(p, 10, (l) => 110 * share(l)); assert.ok(110 * share(p.level) < 34, String(seen)); assert.ok(seen[1][0] < 1.2 && seen[1][1] >= 2, String(seen)); assert.ok(seen.find(([, l]) => 110 * share(l) < 34)[0] < 3.5, String(seen)); });
test('one long gap (another app, a jump) is not slowness', () => { const p = new Pace({ level: 1 }); let t = 0; for (let k = 0; k < 20; k++) { t = play(p, 0.9, () => 5, t).t + 1500; } assert.ok(p.level <= 1); });
test('paused: a picture now and then is not slowness either', () => { const p = new Pace({ level: 1 }); let t = 0; for (let k = 0; k < 40; k++) { p.rest(); p.frame(t += 700); } assert.equal(p.level, 1); });
test('time to spare on a phone: one step finer, never finer than allowed', () => { const p = new Pace({ level: 2, best: 1 }); play(p, 30, () => 6); assert.equal(p.level, 1); });
test('a step up that was too much is taken back, once and for all', () => { const p = new Pace({ level: 3, best: 1 }), { seen } = play(p, 90, (l) => (l <= 2 ? 24 : 10)); assert.equal(p.level, 3); assert.ok(seen.length <= 3, String(seen)); });
test('a phone that saves its battery shows 30 a second whatever is drawn: it does not end at the coarsest', () => { const p = new Pace({ level: 2, best: 1 }); play(p, 15, () => 5, 0, 1000 / 30); assert.equal(p.level, 2); });
test('the level is told for the next visit', () => { let kept = null; const p = new Pace({ save: (l) => { kept = l; } }); play(p, 5, () => 60); assert.equal(kept, p.level); });
test('30 a second after a stumble at the start: it finds out also when it got to the coarsest, and goes back to where it was', () => {
  for (const [slow, secs] of [[45, 1.2], [60, 0.6], [110, 0.6], [38, 0.7]]) { const p = new Pace({ level: 2, best: 1 }), a = play(p, secs, () => slow), b = play(p, 12, () => 5, a.t, 1000 / 30); assert.ok(p.level <= 3, slow + ': ' + a.seen + ' | ' + b.seen); assert.ok(b.seen.length <= 6, String(b.seen)); play(p, 40, () => 5, b.t); assert.equal(p.level, 1, 'and 60 again: the finest it may'); }
  const q = new Pace({ level: 1, best: 1 }), r = play(q, 60, (l) => 230 * share(l)); assert.equal(q.level, LEVELS.length - 1, 'one that really is slow stays at the coarsest'); assert.ok(r.seen.length <= 6, String(r.seen));
});
console.log(ok + ' checks passed');
