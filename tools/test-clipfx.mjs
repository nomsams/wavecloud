// Tests of the choice and timing of the transition effects (js/clipfx.js). The drawing is looked at in the page. Run: node tools/test-clipfx.mjs
import { EFFECTS, pickFx, fxProgress, fxBeats, floatFilter } from '../js/clipfx.js';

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

// choice: the same for the same cut, and every effect can come up; hard clips get glitch more, calm ones scan / blinds / pulse
check('same cut, same effect', pickFx(42, 0.5) === pickFx(42, 0.5));
const names = Object.keys(EFFECTS), count = (hard) => { const c = Object.fromEntries(names.map((n) => [n, 0])); for (let i = 0; i < 4000; i++) c[pickFx(i, hard)]++; return c; };
const calm = count(0), hard = count(1);
check('every effect comes up', names.every((n) => calm[n] + hard[n] > 0), JSON.stringify([calm, hard]));
check('hard clips: more glitch than calm', hard.glitch > 3 * calm.glitch);
check('calm clips: more scan than hard', calm.scan > 2 * hard.scan);
check('calm clips: blinds and pulse', calm.blinds > hard.blinds && calm.pulse > hard.pulse);
const soft = calm.scan + calm.blinds + calm.pulse;
check('calm clips mostly get the soft ones', soft > 0.55 * 4000, String(soft / 4000));
check('avoid the one just used', Array.from({ length: 500 }, (_, i) => pickFx(i, 0.5, 'glitch')).every((n) => n !== 'glitch'));
// distribution over a clip's cuts: not the same effect over and over
const seq = Array.from({ length: 12 }, (_, i) => pickFx(i * 977 + 5, 0.5));
check('variety in a row of cuts', new Set(seq).size >= 4, seq.join());

// the filter of the floating picture is a CSS string for every effect
for (const n of names) check(`float filter ${n}`, typeof floatFilter(n, 0.2) === 'string' && floatFilter(n, 0.2).length > 5);
check('float filter fades out', floatFilter('flash', 0.99).includes('brightness(1.00)'));
console.log(`${ok} checks passed`);
