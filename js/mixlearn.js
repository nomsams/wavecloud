// Learning from your example: the knob lanes of a mix you made are kept as a shape that is counted from its bass swap (0 = start, 1 = swap,
// 2 = end), and the Auto-DJ stretches that shape over the outro-into-intro mixes it plans for other songs. Your lengths before and after the
// swap are taken over where the songs have room. One example at a time; teaching it again replaces it. DOM-free.
import { LANES, isFlat, editCurves, read, write } from './mixedit.js';

const round = (v) => Math.round(v * 10000) / 10000;

export const myStyle = () => { const s = read('mystyle'); return s && s.lanes && s.pre > 0 ? s : null; };
export const forgetStyle = () => write('mystyle', null);

/** where bar x of a mix lies on the shape: 0 at the start, 1 at the swap, 2 at the end */
const along = (x, lo, sw, hi) => (x <= sw ? (x - lo) / Math.max(1e-6, sw - lo) : 1 + (x - sw) / Math.max(1e-6, hi - sw));

/**
 * edit: { layout, lanes }, extent: [first bar, last bar] of the knobs, from: what it was made on.
 * Returns { style } or { say: why not }.
 */
export function styleFrom(edit, [lo, hi], from = '') {
  const l = edit.layout, sw = l.sw;
  if (!l.synced) return { say: 'Only a beat-matched mix can be learned: pick two songs the Auto-DJ can line up.' };
  if (sw - lo < 4) return { say: 'The example needs at least 4 bars before the bass swap.' };
  if (hi - sw < 0.25) return { say: 'The example needs something after the bass swap (A leaving).' };
  const lanes = {};
  for (const lane of LANES) {
    if (lane.k === 'tempo') continue;
    const pts = edit.lanes[lane.id];
    lanes[lane.id] = isFlat(pts) ? [{ x: 0, v: pts[0].v, c: 0, s: 'c' }, { x: 2, v: pts[0].v, c: 0, s: 'c' }]
      : pts.map((p) => ({ x: round(along(p.x, lo, sw, hi)), v: p.v, c: p.c, s: p.s }));
  }
  return { style: { v: 1, at: Date.now(), from, pre: round(sw - lo), post: round(hi - sw), lanes } };
}

export function learn(edit, extent, from) {
  const r = styleFrom(edit, extent, from);
  if (r.style) write('mystyle', r.style);
  return r;
}

/** the knobs at bar x of a planned mix with its swap at sw and its end at L, in the shape mixCurves() returns */
export function styleCurves(style, x, sw, L, trimB = 1) {
  return editCurves({ layout: { trimB }, lanes: style.lanes }, along(x, 0, sw, L));
}
