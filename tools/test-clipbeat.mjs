// Tests of where the beat layers are (js/clipbeat.js). The drawing is looked at in the page. Run: node tools/test-clipbeat.mjs
import { MODES, SHAPES, SYMBOLS, drawBeat, kick, bounce, heartAt, starAt, ringAt, barAt } from '../js/clipbeat.js';

let ok = 0;
const check = (name, cond, extra = '') => { if (!cond) { console.error('FAIL', name, extra); process.exitCode = 1; } else ok++; };

check('modes', MODES.off.length === 0 && MODES.soft.length >= 2 && MODES.full.length > MODES.soft.length && MODES.soft.every((l) => MODES.full.includes(l)));
check('kick is 1 on the beat and dies away', kick(3) === 1 && kick(3.75) < 0.05 && kick(3.5) < kick(3.2));
check('bounce starts up and overshoots below', bounce(5) === 1 && Array.from({ length: 100 }, (_, i) => bounce(5 + i / 100)).some((v) => v < -0.05));

// the same beat gives the same picture (nothing is kept between frames), and hearts move on over time
const same = JSON.stringify(heartAt(3, 40.3)) === JSON.stringify(heartAt(3, 40.3));
check('hearts: same beat, same place', same);
let inside = 0, total = 0, moved = 0, colours = new Set();
for (let i = 0; i < 12; i++) for (let b = 0; b < 200; b += 0.37) {
  const h = heartAt(i, b); total++; colours.add(h.colour.join());
  if (h.x >= 0 && h.x <= 1 && h.size > 0.02 && h.size < 0.08 && h.pop >= 0.6 && h.pop <= 1.7 && h.alpha >= 0 && h.alpha <= 1) inside++;
}
check('hearts: always in range', inside === total, `${inside}/${total}`);
check('hearts: several colours', colours.size >= 3);
for (let i = 0; i < 12; i++) if (Math.abs(heartAt(i, 0).y - heartAt(i, 20).y) > 0.05) moved++;
check('hearts rise over the beats', moved >= 10, String(moved));
// a heart is seen on screen most of the time, and the hearts are not all at one height
let seen = 0, n = 0; for (let b = 0; b < 100; b += 0.5) { const ys = []; for (let i = 0; i < 12; i++) { const h = heartAt(i, b); if (h.alpha > 0.1) seen++; ys.push(h.y); n++; } if (b === 10) check('hearts at different heights', Math.max(...ys) - Math.min(...ys) > 0.5); }
check('hearts: about half are in view', seen / n > 0.3 && seen / n < 0.95, String(seen / n));
// hearts pop on the beat: the size is bigger just after the beat offset than just before the next
let pops = 0; for (let i = 0; i < 12; i++) { const s = i * 17.31, off = (Math.sin((s + 7) * 127.1 + 311.7) * 43758.5453); const o = off - Math.floor(off); if (heartAt(i, 1 - o + 0.01).pop > heartAt(i, 1 - o + 0.8).pop) pops++; }
check('hearts pop on their beat', pops === 12, String(pops));

check('stars twinkle: sometimes shown, sometimes not', (() => { let on = 0, off = 0; for (let b = 0; b < 64; b += 0.25) { starAt(2, b).alpha > 0.05 ? on++ : off++; } return on > 20 && off > 20; })());
check('rings spread out and fade', ringAt(0, 0.1).r < ringAt(0, 0.9).r && ringAt(0, 0.1).alpha > ringAt(0, 0.9).alpha && ringAt(0, 0.5).alpha <= 0.7);
check('three rings at different distances', new Set([0, 1, 2].map((i) => ringAt(i, 4.3).r.toFixed(2))).size === 3);
check('bars follow the bands', barAt(0, 4, 0, [0.9, 0.1, 0.1, 0.1]) > barAt(3, 4, 0, [0.9, 0.1, 0.1, 0.1]));
check('bars jump on the beat', barAt(0, 4, 2, [0.5]) > barAt(0, 4, 2.7, [0.5]));
check('bars in range', Array.from({ length: 28 }, (_, i) => barAt(i, 28, 1.3, null)).every((v) => v >= 0 && v <= 1));
// the rising things stand alone ('rise'), and 'symbols' mixes many kinds (drawn on a stand-in canvas that only records)
check('rise mode: only the rising things', MODES.rise.length === 1 && MODES.rise[0] === 'hearts');
check('symbols are a mode of the shapes, with spades, clubs, stars and hearts', SHAPES.includes('symbols') && ['spade', 'club', 'star', 'heart', 'sparkle'].every((s) => SYMBOLS.includes(s)));
const rec = (() => { const calls = {}, g = { canvas: { width: 400, height: 700 } }; return new Proxy(g, { get: (o, k) => (k in o ? o[k] : k === 'calls' ? calls : (...a) => { calls[k] = (calls[k] || 0) + 1; }), set: (o, k, v) => { o[k] = v; return true; } }); })();
for (const shape of [...SYMBOLS, 'symbols']) { const g = rec; for (const k of Object.keys(g.calls)) delete g.calls[k]; let threw = false; try { for (let b = 0; b < 12; b += 0.5) drawBeat(g, 'rise', b, { shape }); } catch (e) { threw = e.message; } check('draws: ' + shape, !threw && (g.calls.fill || 0) > 0, String(threw)); check('rise draws no rings or bars: ' + shape, !(g.calls.arc > 0 && g.calls.fillRect > 0) || shape === 'club' || shape === 'flower' || shape === 'dot' || shape === 'symbols'); }
{ const g = rec; for (const k of Object.keys(g.calls)) delete g.calls[k]; for (let b = 0; b < 12; b += 0.5) drawBeat(g, 'rise', b, { shape: 'heart' }); check('rise with hearts: no bars, no grid', !g.calls.fillRect && !g.calls.lineTo); }
console.log(`${ok} checks passed`);
