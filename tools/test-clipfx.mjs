// Tests of the choice and timing of the transition effects (js/clipfx.js). The drawing is looked at in the page. Run: node tools/test-clipfx.mjs
import { EFFECTS, pickFx, fxProgress, fxBeats, floatFilter, reededStrips, reededLook } from '../js/clipfx.js';

let ok = 0;
const check = (name, cond, extra = '') => { if (!cond) { console.error('FAIL', name, extra); process.exitCode = 1; } else ok++; };

// timing: 3/4 of a beat, between 220 and 520 ms
for (const [bpm, lo, hi] of [[60, 519, 521], [120, 374, 376], [180, 249, 251], [240, 219, 221]]) {
  const P = 60 / bpm, ms = fxBeats(P) * P * 1000;
  check(`length at ${bpm} BPM`, ms >= lo && ms <= hi, String(ms));
}
check('progress at the cut is 0', fxProgress(0, 0.5) === 0);
check('progress half way', Math.abs(fxProgress(fxBeats(0.5) / 2, 0.5) - 0.5) < 1e-9);
check('over after the end', fxProgress(fxBeats(0.5) + 0.01, 0.5) === null);
check('no cut, no effect', fxProgress(null, 0.5) === null && fxProgress(-1, 0.5) === null);

// choice: the same for the same cut, and every effect can come up; hard clips get glitch more, calm ones scan / pulse
check('same cut, same effect', pickFx(42, 0.5) === pickFx(42, 0.5));
const names = Object.keys(EFFECTS), count = (hard) => { const c = Object.fromEntries(names.map((n) => [n, 0])); for (let i = 0; i < 4000; i++) c[pickFx(i, hard)]++; return c; };
const calm = count(0), hard = count(1);
check('every effect comes up', names.every((n) => calm[n] + hard[n] > 0), JSON.stringify([calm, hard]));
check('hard clips: more glitch than calm', hard.glitch > 3 * calm.glitch);
check('calm clips: more scan than hard', calm.scan > 2 * hard.scan);
check('no blinds any more', !('blinds' in EFFECTS));
check('calm clips: more pulse than hard', calm.pulse > hard.pulse);
const soft = calm.scan + calm.pulse;
check('calm clips mostly get the soft ones', soft > 0.55 * 4000, String(soft / 4000));
check('avoid the one just used', Array.from({ length: 500 }, (_, i) => pickFx(i, 0.5, 'glitch')).every((n) => n !== 'glitch'));
// distribution over a clip's cuts: not the same effect over and over
const seq = Array.from({ length: 12 }, (_, i) => pickFx(i * 977 + 5, 0.5));
check('variety in a row of cuts', new Set(seq).size >= 4, seq.join());

// the filter of the floating picture is a CSS string for every effect
for (const n of names) check(`float filter ${n}`, typeof floatFilter(n, 0.2) === 'string' && floatFilter(n, 0.2).length > 5);
check('float filter fades out', floatFilter('flash', 0.99).includes('brightness(1.00)'));
// reeded glass: the same strip bends the same way, the shifts stay small and no two strips are alike
{
  const a = reededStrips(40, 1.5, 0.5), b = reededStrips(40, 1.5, 0.5);
  check('glass: same input, same strips', JSON.stringify(a) === JSON.stringify(b));
  check('glass: very subtle (a strip moves its picture by under one strip height)', a.every((s) => Math.abs(s.shift) < 0.5 && Math.abs(s.dx) <= 0.2));
  check('glass: the strips differ', new Set(a.map((s) => s.shift.toFixed(3))).size > 30);
  check('glass: strength 0 is a plain picture', reededStrips(10, 3, 0).every((s) => s.shift === 0 && s.dx === 0));
  check('glass: stronger bends more', Math.max(...reededStrips(40, 1, 1).map((s) => Math.abs(s.shift))) > Math.max(...reededStrips(40, 1, 0.3).map((s) => Math.abs(s.shift))));
  const L = reededLook(1200, true), F = reededLook(1200, false);
  check('glass: many thin strips (40 to 110), fewer in light mode', L.n < F.n && L.n >= 40 && F.n <= 110 && reededLook(300).n >= 27 && L.mag < 1 && L.mag > 0.7, JSON.stringify([L, F]));
  check('glass: the drift is slow', JSON.stringify(reededStrips(20, 0, 0.5)) !== JSON.stringify(reededStrips(20, 5, 0.5)));
}
console.log(`${ok} checks passed`);
