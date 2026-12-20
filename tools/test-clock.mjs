// SmoothClock: a media clock that moves in coarse steps gives a steady, never-backward, accurate time; seeks are followed at once.
import assert from 'node:assert/strict';
import { SmoothClock } from '../js/clock.js';
let ok = 0;
// a phone: currentTime moves in steps, and each new value arrives some milliseconds late (a different number each time)
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const feed = (stepMs, seconds) => { const arrive = []; for (let k = 0; k * stepMs < seconds * 1000 + 1000; k++) arrive.push(k * stepMs + rnd() * 60); return (ms) => { let k = 0; while (k + 1 < arrive.length && arrive[k + 1] <= ms) k++; return (k * stepMs) / 1000; }; };
const run = (stepMs, seconds = 20) => {
  const c = new SmoothClock(), media = feed(stepMs, seconds); let prev = -1, worstBack = 0, worstErr = 0, jitter = 0, last = null;
  for (let ms = 0; ms < seconds * 1000; ms += 16.7) {
    const trueT = ms / 1000, t = c.read(ms, media(ms), true, 1);
    if (ms > 2000) { worstBack = Math.max(worstBack, prev - t); worstErr = Math.max(worstErr, Math.abs(t - trueT)); if (last != null) jitter = Math.max(jitter, Math.abs((t - last) - 0.0167)); }
    prev = t; last = t;
  }
  return { worstBack, worstErr, jitter };
};
for (const step of [16, 50, 120, 250]) {
  const r = run(step);
  assert.ok(r.worstBack <= 1e-9, `never backwards at a ${step} ms step (went back ${r.worstBack})`);
  assert.ok(r.worstErr < step / 1000 + 0.09, `close to the true time at a ${step} ms step (off by ${r.worstErr})`);
  assert.ok(r.jitter < 0.012, `each frame moves by one frame's time at a ${step} ms step (off by ${r.jitter})`); ok++;
}
// the old guess (media time plus time since it last changed) jumps when a value arrives later than the last one did: this is what made the notes shake
{ const media = feed(120, 10); let ct = NaN, at = 0, worst = 0, prev = 0; for (let ms = 0; ms < 10000; ms += 16.7) { const raw = media(ms); if (raw !== ct) { ct = raw; at = ms; } const g = raw + (ms - at) / 1000; if (ms > 500) worst = Math.max(worst, Math.abs(g - prev - 0.0167)); prev = g; } assert.ok(worst > 0.03, 'the old guess jumps (' + worst + ')'); ok++; }
// a seek and a pause
{ const c = new SmoothClock(); for (let ms = 0; ms < 1000; ms += 16.7) c.read(ms, ms / 1000, true); const t = c.read(1010, 60, true); assert.ok(Math.abs(t - 60.0) < 0.3, 'a seek is followed at once'); assert.equal(c.read(1030, 60.5, false), 60.5, 'paused: exactly the media time'); ok++; }
console.log(ok + ' checks passed');
