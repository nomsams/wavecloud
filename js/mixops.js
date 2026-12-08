// Everything that can be done to a whole mix in one go: move it, make it longer, move the bass swap, take another part of the new song,
// shift one knob, change the style, and try variations to find a better one. The Mix lab's buttons, dragging, keys and typed requests all
// end up here. DOM-free. An edit is { layout, lanes } (see mixedit.js); every function returns a new one and leaves the old alone.
//
//   x        bars from the point where the planner started the mix
//   info     { durA, durB, a, b, plan }: song lengths, the mix info of both songs, the planner's result
import { LANES, isFlat, evalPts, editCurves, lanesFrom } from './mixedit.js';
import { mixCurves, recipeFor } from './automix.js';
import { simulate, PROBLEMS } from './mixsim.js';
import { clamp } from './util.js';

export const timeA = (l, x) => (l.synced ? l.gA.o + (l.nA0 + x * l.U) * l.gA.P : l.startA + x * l.bar);
export const timeB = (l, x) => (l.synced ? l.gB.o + (l.nB0 + (x * l.U) / l.f2) * l.gB.P : l.cueB + (x * l.bar - l.delay) * l.rB);
export const barOfA = (l, t) => (t - timeA(l, 0)) / (timeA(l, 1) - timeA(l, 0));
export const barOfB = (l, t) => (t - timeB(l, 0)) / (timeB(l, 1) - timeB(l, 0));
export const barSecOf = (l) => (l.synced ? l.U * l.gA.P : l.bar);

/** first and last bar of the mix: where the knob lanes begin and end */
export function extentOf(lanes) {
  let lo = Infinity, hi = -Infinity;
  for (const l of LANES) { const p = lanes[l.id]; if (l.k === 'tempo' || !p || isFlat(p)) continue; lo = Math.min(lo, p[0].x); hi = Math.max(hi, p[p.length - 1].x); }
  return lo === Infinity ? [0, 1] : [lo, Math.max(hi, lo + 1)];
}

const copy = (v) => JSON.parse(JSON.stringify(v));
const round = (v) => Math.round(v * 1000) / 1000;
const bars = (n) => `${Math.round(Math.abs(n) * 100) / 100} ${Math.abs(n) === 1 ? 'bar' : 'bars'}`;
const fail = (say) => ({ edit: null, done: 0, say });
/** the layout's own notes of where the songs start, after the beat numbers changed */
const restamp = (l) => { if (l.synced) { l.startA = timeA(l, 0); l.cueB = timeB(l, 0); } return l; };
/** a wished amount held to what is possible (and to whole beats), or 0 */
function held(want, min, max, beat) {
  const v = want > 0 ? Math.min(want, Math.max(0, max)) : Math.max(want, Math.min(0, min));
  return Math.trunc(v / beat + Math.sign(v) * 1e-6) * beat;
}

/**
 * One song d bars earlier or later against the other one. what: 'all' = the song together with its knobs, 'knobs' = only the knobs,
 * 'song' = only the audio under them. The swap goes with B's knobs.
 */
export function moveTrack(edit, side, d, what, { durA, durB }) {
  const A = side === 'A', l = copy(edit.layout), beat = 1 / (l.U || 4), v = Math.round(d / beat) * beat;
  const name = what === 'knobs' ? `${side}’s knobs` : what === 'song' ? `${side}’s audio` : `${side} (audio and knobs)`;
  if (!v) return fail('Move by at least one beat.');
  const lanes = copy(edit.lanes);
  if (what !== 'song') {
    for (const lane of LANES) if (lane.deck === (A ? 'o' : 'n')) lanes[lane.id] = lanes[lane.id].map((p) => ({ ...p, x: round(p.x + v) }));
    // B that comes in later is silent until then (without this it would be heard faintly from the old start)
    if (!A && !isFlat(lanes.volB)) {
      const [lo] = extentOf(edit.lanes);
      while (lanes.volB.length > 2 && lanes.volB[0].v === 0 && lanes.volB[0].s === 'h') lanes.volB.shift();
      if (lanes.volB[0].v <= 0.1 && lanes.volB[0].x > lo + 1e-3) lanes.volB.unshift({ x: lo, v: 0, c: 0, s: 'h' });
    }
    if (!A) l.sw = round(l.sw + v);
  }
  if (what !== 'knobs') {
    if (l.synced) { if (A) l.nA0 -= v * l.U; else l.nB0 -= (v * l.U) / l.f2; }
    else if (A) l.startA -= v * l.bar;
    else l.cueB -= v * l.bar * l.rB;
  }
  restamp(l);
  // the songs have to be there for it
  const [lo, hi] = extentOf(lanes);
  const ok = barOfA(l, 0) <= lo + 0.01 && barOfA(l, durA) >= l.sw && barOfB(l, 0) <= l.sw + 0.01 && barOfB(l, durB) >= hi - 0.01 && l.sw >= lo - 0.01 && l.sw <= hi + 0.01;
  if (!ok) return fail(`There is no room to move ${name} ${bars(v)} ${v < 0 ? 'earlier' : 'later'}: a song would run out.`);
  return { edit: { layout: l, lanes }, done: v, say: `Moved ${name} ${bars(v)} ${v < 0 ? 'earlier' : 'later'}.` };
}

/** the whole mix earlier (d < 0) or later in song A. The new song still starts at the same point of itself. */
export function shiftMix(edit, d, { durA }) {
  const l = copy(edit.layout), [lo, hi] = extentOf(edit.lanes), beat = 1 / (l.U || 4);
  const v = held(Math.round(d / beat) * beat, barOfA(l, 0) - lo, barOfA(l, durA - 0.3) - hi, beat);
  if (!v) return fail(`Song A has no room to move the mix ${d < 0 ? 'earlier' : 'later'}.`);
  if (l.synced) l.nA0 += v * l.U; else l.startA += v * l.bar;
  restamp(l);
  return { edit: { layout: l, lanes: copy(edit.lanes) }, done: v, say: `Moved the mix ${bars(v)} ${v < 0 ? 'earlier' : 'later'}.${Math.abs(v - d) > beat / 2 ? ' That is as far as song A goes.' : ''}` };
}

/** another part of the new song under the same knobs: d > 0 = further into B */
export function shiftB(edit, d, { durB }) {
  const l = copy(edit.layout), [, hi] = extentOf(edit.lanes), beat = 1 / (l.U || 4);
  const v = held(Math.round(d / beat) * beat, barOfB(l, 0) - l.sw, barOfB(l, durB - 20) - hi, beat);
  if (!v) return fail(`Song B has no room to start ${d < 0 ? 'earlier' : 'later'}.`);
  if (l.synced) l.nB0 += (v * l.U) / l.f2; else l.cueB += v * l.bar * l.rB;
  restamp(l);
  return { edit: { layout: l, lanes: copy(edit.lanes) }, done: v, say: `B now comes in from ${bars(v)} ${v < 0 ? 'earlier' : 'later'} in the song.` };
}

/** B started so that this moment of it (a drop, the beginning of a part) falls on the swap, or on the first bar of the mix */
export function bAt(edit, time, at, info) {
  const l = edit.layout, [lo] = extentOf(edit.lanes), x = at === 'start' ? lo : l.sw;
  const per = l.synced ? 1 : l.bar;                                             // (whole bars of B when the beats are matched)
  const d = Math.round((barOfB(l, time) - x) / per) * per;
  if (!d) return fail('B is already there.');
  return shiftB(edit, d, info);
}

/** remap the points of every knob lane with f; the tempo glide before the mix keeps its length */
function remap(lanes, f, lo, newLo) {
  const out = {};
  for (const lane of LANES) {
    out[lane.id] = (lanes[lane.id] || []).map((p) => ({ ...p, x: round(lane.k === 'tempo' && p.x < lo - 1e-6 ? newLo - (lo - p.x) : f(p.x)) }));
  }
  return out;
}

/** how many bars the mix can have before and after the swap: both songs must be there for it */
function roomFor(edit, { durA, durB }) {
  const l = edit.layout, [lo, hi] = extentOf(edit.lanes), sw = clamp(l.sw, lo, hi);
  return { left: sw - Math.max(barOfA(l, 0), l.synced ? barOfB(l, 0) : -Infinity), right: Math.min(barOfA(l, durA - 0.3), barOfB(l, durB - 1)) - sw };
}

/**
 * Make the mix `left` bars long before the swap and `right` bars after it. The swap stays on the same moment of both songs,
 * so the mix grows or shrinks around it.
 */
export function setSides(edit, left, right, info) {
  const l = copy(edit.layout), [lo, hi] = extentOf(edit.lanes), sw = clamp(l.sw, lo, hi), was = { left: sw - lo, right: hi - sw };
  const { left: maxLeft, right: maxRight } = roomFor(edit, info);
  const nl = was.left > 0.01 ? clamp(Math.round(left), 1, Math.max(1, Math.floor(maxLeft))) : 0;
  const nr = was.right > 0.01 ? clamp(Math.round(right * 2) / 2, 0.5, Math.max(0.5, Math.floor(maxRight * 2) / 2)) : 0;
  if (Math.abs(nl - was.left) < 0.01 && Math.abs(nr - was.right) < 0.01) return fail(left > was.left || right > was.right ? 'The songs have no room for a longer mix here.' : 'It cannot get any shorter.');
  const newLo = sw - nl;
  const lanes = remap(edit.lanes, (x) => (x <= sw ? sw - (sw - x) * (was.left ? nl / was.left : 1) : sw + (x - sw) * (was.right ? nr / was.right : 1)), lo, newLo);
  l.sw = sw;
  l.L = Math.ceil(nl + nr);
  const now = nl + nr, before = was.left + was.right, short = left + right - now > 1;
  return { edit: { layout: l, lanes }, done: now - before, say: `The mix is now ${bars(now)} long (was ${Math.round(before * 10) / 10}).${short ? ' That is as long as these two songs allow here.' : ' The swap stays on the same beat of both songs.'}` };
}

/** the whole mix made `total` bars long, shared before and after the swap as it was */
export function setLength(edit, total, info) {
  const [lo, hi] = extentOf(edit.lanes), sw = clamp(edit.layout.sw, lo, hi), k = total / (hi - lo), room = roomFor(edit, info);
  let left = Math.round((sw - lo) * k), right = total - left;                  // (so that the sum is what was asked for)
  // when one side of the swap is out of room, the other side takes the rest
  if (left > room.left) { right += left - Math.max(0, Math.floor(room.left)); left = Math.max(0, Math.floor(room.left)); }
  else if (right > room.right) { left += right - Math.max(0, Math.floor(room.right)); right = Math.max(0, Math.floor(room.right)); }
  return setSides(edit, left, right, info);
}

/** the bass swap d bars later (d < 0: sooner); the knobs move with it, the mix keeps its start and end */
export function moveSwap(edit, d) {
  const l = copy(edit.layout), [lo, hi] = extentOf(edit.lanes), sw = clamp(l.sw, lo, hi);
  const to = clamp(sw + d, Math.min(sw, lo + 0.5), Math.max(sw, hi - 0.5));
  if (Math.abs(to - sw) < 0.01) return fail(`The swap cannot go any ${d < 0 ? 'sooner' : 'later'}: make the mix longer first.`);
  const f = (x) => (x <= sw ? lo + (x - lo) * ((to - lo) / (sw - lo || 1)) : to + (x - sw) * ((hi - to) / (hi - sw || 1)));
  const lanes = copy(edit.lanes);
  for (const lane of LANES) if (lane.k !== 'tempo') lanes[lane.id] = (lanes[lane.id] || []).map((p) => ({ ...p, x: round(p.x < lo || p.x > hi ? p.x : f(p.x)) }));
  l.sw = round(to);
  return { edit: { layout: l, lanes }, done: to - sw, say: `The bass swap is ${bars(to - sw)} ${to < sw ? 'sooner' : 'later'}.` };
}

/** one curve d bars later (d < 0: sooner), held at its end values; the mix keeps its length */
function slid(pts, d, lo, hi) {
  if (!pts || isFlat(pts)) return pts;
  const first = pts[0], last = pts[pts.length - 1];
  const out = pts.map((p, i) => ({ ...p, x: round(d < 0 ? (i ? clamp(p.x + d, lo, hi) : p.x) : (i < pts.length - 1 ? clamp(p.x + d, lo, hi) : p.x)) }));
  if (d < 0 && out[out.length - 1].x < last.x) out.push({ ...last });
  if (d > 0 && out[0].x > first.x) out.unshift({ ...first, s: 'c', c: 0 });
  return out;
}

const KNOB = { loB: 'B’s bass', loA: 'A’s bass', volA: 'A’s fade', volB: 'B’s volume', hpB: 'B’s filter' };
export function moveKnob(edit, id, d) {
  const [lo, hi] = extentOf(edit.lanes), lanes = copy(edit.lanes);
  const name = KNOB[id] || LANES.find((l) => l.id === id)?.label || id;
  if (isFlat(lanes[id])) return fail(`${name} does not move in this mix.`);
  lanes[id] = slid(lanes[id], d, lo, hi);
  if (JSON.stringify(lanes[id]) === JSON.stringify(edit.lanes[id])) return fail(`${name} cannot go any ${d < 0 ? 'sooner' : 'later'}.`);
  return { edit: { layout: copy(edit.layout), lanes }, done: d, say: `${name} now comes ${bars(d)} ${d < 0 ? 'sooner' : 'later'}.` };
}

export const levelDb = (edit, base) => Math.round(200 * Math.log10((edit.layout.trimB || 1) / (base || 1))) / 10;
/** B louder (d > 0) or quieter for the whole mix and afterwards */
export function level(edit, d) {
  const l = copy(edit.layout), was = l.trimB || 1;
  l.trimB = clamp(was * Math.pow(10, d / 20), 0.25, 2.5);
  if (Math.abs(l.trimB - was) < 1e-4) return fail('B is at the limit of its volume.');
  return { edit: { layout: l, lanes: copy(edit.lanes) }, done: d, say: `B is ${Math.abs(Math.round(d * 10) / 10)} dB ${d > 0 ? 'louder' : 'quieter'}.` };
}

export const STYLES = [
  { id: 'handover', name: 'Bass hand-over', hint: 'B sneaks in without bass, A steps back, the bass moves over, A leaves' },
  { id: 'blend', name: 'Blend', hint: 'B is filtered in under A, one clean bass swap' },
  { id: 'stabs', name: 'Bass stabs', hint: 'A blend where B grabs the bass for a beat before the swap' },
  { id: 'smooth', name: 'Smooth fade', hint: 'A soft crossfade, bass changes hands in the middle' },
  { id: 'cut', name: 'Cut', hint: 'B builds up filtered, then takes over on one bar line' },
  { id: 'echo', name: 'Echo out', hint: 'A cut where A leaves in an echo' },
];

/** the knobs of another style on the same start, swap and end */
export function restyle(edit, id, { b, plan }) {
  const l = copy(edit.layout);
  if (!l.synced) return fail('The beats are not matched here, so only the plain version fits.');
  const [lo, hi] = extentOf(edit.lanes), L = hi - lo, sw = clamp(l.sw - lo, 0.5, L - 0.5);
  const rec = id === 'handover' ? recipeFor(b, sw, { gB: l.gB, nB0: l.nB0 + (lo * l.U) / l.f2, U: l.U, f2: l.f2 }) : null;
  if (id === 'handover' && !rec) return fail('The hand-over needs at least 6 bars before the swap: make the mix longer first.');
  const type = id === 'cut' || id === 'echo' ? 'cut' : id === 'smooth' ? 'smooth' : 'blend';
  const p = {
    synced: true, type, L, sw, rec, trimB: l.trimB, melodic: b.ik === 'm' && type === 'blend', jerk: id === 'stabs', pat: 1,
    echo: id === 'echo' ? 'cut' : 0, carve: plan?.carve || 0, carveH: plan?.carveH || 0, secTrim: 0, U: l.U,
  };
  const made = lanesFrom({ to: L, sample: (x) => mixCurves(p, x, clamp(x / L, 0, 1)), tempo: () => 0, trimB: l.trimB || 1, keep: rec ? [rec.X, rec.X + rec.S2, sw] : [sw] });
  const lanes = copy(edit.lanes);
  for (const lane of LANES) if (lane.k !== 'tempo') lanes[lane.id] = made[lane.id].map((q) => ({ ...q, x: round(q.x + lo) }));
  l.type = type; l.sw = round(lo + sw);
  const name = STYLES.find((s) => s.id === id).name;
  return { edit: { layout: l, lanes }, done: 1, say: `Now mixed as “${name}” with the same start, swap and end.` };
}

// ---------------------------------------------------------------- variations
/** how bad the estimate finds a mix: bars with a fault, the knobs' own faults counting double */
export function judge(edit, { a, b, detA, detB }) {
  const l = edit.layout, [lo, hi] = extentOf(edit.lanes);
  const sim = simulate({ detA, detB, timeA: (x) => timeA(l, x), timeB: (x) => timeB(l, x), curves: (x) => editCurves(edit, x), from: lo, to: hi, sw: l.sw, trimB: l.trimB || 1, vxA: a.vx, vxB: b.vx });
  let score = 0;
  for (const p of sim.problems) score += (p.to - p.from) * (p.kind === 'voices' ? 3 : PROBLEMS[p.kind].by === 'knobs' ? 2 : 1);
  return { score, problems: sim.problems };
}

const faulty = (problems) => Math.round(problems.reduce((n, p) => n + (p.to - p.from), 0) * 2) / 2;

/**
 * Try the mix moved, stretched, with another swap, part of B or style, and return the ones the estimate likes clearly better:
 * [{ label, edit, score, problems, faulty, wasFaulty }] (bars with a warning, with the change and without).
 */
export function betterOptions(edit, info, max = 4) {
  const now = judge(edit, info);
  const tries = [];
  const add = (label, cost, make) => { const r = make(); if (r.edit) tries.push({ label, cost, edit: r.edit }); };
  const [lo, hi] = extentOf(edit.lanes), len = Math.round(hi - lo);
  for (const d of [-4, 4, -8, 8, -16, 16]) add(`Move the mix ${bars(d)} ${d < 0 ? 'earlier' : 'later'}`, Math.abs(d) * 0.08, () => shiftMix(edit, d, info));
  for (const d of [-4, 4, -8, 8]) add(`B from ${bars(d)} ${d < 0 ? 'earlier' : 'later'}`, Math.abs(d) * 0.08, () => shiftB(edit, d, info));
  for (const d of [-2, 2, -4, 4]) add(`Bass swap ${bars(d)} ${d < 0 ? 'sooner' : 'later'}`, Math.abs(d) * 0.15, () => moveSwap(edit, d));
  for (const n of [Math.max(4, len - 8), len + 8]) if (n !== len) add(`Make it ${n} bars long`, 0.5, () => setLength(edit, n, info));
  if (edit.layout.synced) for (const s of STYLES) if (s.id !== 'stabs' && s.id !== 'echo') add(`Mix it as “${s.name}”`, 1, () => restyle(edit, s.id, info));
  const out = [];
  for (const t of tries) {
    const r = judge(t.edit, info);
    if (r.score + t.cost < now.score - 0.75) out.push({ ...t, ...r, faulty: faulty(r.problems), wasFaulty: faulty(now.problems) });
  }
  out.sort((p, q) => p.score + p.cost - (q.score + q.cost));
  return out.slice(0, max);
}

/** value of a lane at the first and last bar, for tests and for telling what a mix does */
export const ends = (edit, id) => { const [lo, hi] = extentOf(edit.lanes); return [evalPts(edit.lanes[id], lo), evalPts(edit.lanes[id], hi)]; };
