// The Auto-DJ looks over its own plan before playing it: how will the two waveforms sound together with these knobs (mixsim.js)? When the bass
// goes missing, the level sags or two voices meet, it tries small changes a DJ would make (another phrase of either song, the swap a little
// later, a bit more of the quiet intro) and takes one only when it is clearly better. DOM-free.
import { simulate, PROBLEMS } from './mixsim.js';
import { clamp } from './util.js';

const weight = (p) => (p.to - p.from) * (p.kind === 'voices' ? 3 : PROBLEMS[p.kind].by === 'knobs' ? 2 : 1);
const decided = new Map();                              // the player plans again every second or two: the choice is made once per layout

/** the plan with one change applied, or null when it does not fit the songs */
function changed(pl, c, { env, b, durB, recipeFor }) {
  const U = pl.U || b.mt || 4, p = { ...pl };
  if (c.dA) {
    p.nA0 += c.dA * U; p.startA += c.dA * pl.barA;
    p.pre = Math.min(pl.pre || 0, Math.max(0, (p.startA - env.now - 1) / pl.barA)); if (p.pre < (pl.pre || 0)) p.ge = Math.max(pl.ge, 4 - p.pre);
  }
  if (c.ds) { p.sw += c.ds; p.L += c.ds; p.D = p.L * pl.barA; if (p.ge > 0) p.ge += 0.5 * c.ds; }
  if (c.dB) {
    p.nB0 += (c.dB * U) / pl.f2; p.cueB = pl.gB.o + p.nB0 * pl.gB.P;
    p.lead = clamp(p.cueB / (pl.rB || 1), 0, 1.5);
  }
  if (pl.rec) {
    if (c.dA || c.dB || c.ds) p.rec = recipeFor(b, p.sw, { gB: pl.gB, nB0: p.nB0, U, f2: pl.f2 });
    if (!p.rec) return null;
    if (c.keep) p.rec = { ...p.rec, aF: 0 };
  }
  if (c.lift) p.secTrim = Math.round(clamp((pl.secTrim || 0) + c.lift, -3, 5) * 10) / 10;
  const inB = (x) => pl.gB.o + (p.nB0 + (x * U) / pl.f2) * pl.gB.P;
  const fits = p.sw >= 2 && p.startA >= env.now + 3.5 && p.startA + (p.L - 0.5) * pl.barA <= env.dur - 0.3 && inB(0) > -0.05 && inB(p.sw) < durB - 30;
  return fits ? p : null;
}

/** the changes worth trying for this kind of mix, each { what changes, cost: how much it departs from the plan } */
function moves(pl, a, b) {
  const out = [], add = (c, cost) => out.push({ c, cost });
  const blend = pl.type === 'blend' || pl.type === 'smooth';
  if (!a.cued && !pl.atEnd) for (const d of [-4, 4, -8, 8]) add({ dA: d }, 0.6 + Math.abs(d) * 0.08 + (d < 0 ? 0.3 : 0));   // (earlier cuts A short)
  if (blend && !b.cued) for (const d of [4, -4, 8, -8]) add({ dB: d }, 0.6 + Math.abs(d) * 0.08);
  if (blend && !pl.atEnd) for (const d of [4, -4]) add({ ds: d }, 0.4 + Math.abs(d) * 0.12);
  if (!pl.tpl && (pl.type === 'blend' || pl.type === 'drop')) for (const d of [2, 4]) add({ lift: d }, 0.2 + d * 0.1);
  if (pl.rec && pl.rec.aF < 0) add({ keep: true }, 0.3);
  return out;
}

const SAID = {
  dA: (v) => `moved the mix ${Math.abs(v)} bars ${v < 0 ? 'earlier' : 'later'} in A`,
  dB: (v) => `took B from ${Math.abs(v)} bars ${v < 0 ? 'earlier' : 'further in'}`,
  ds: (v) => `put the bass swap ${Math.abs(v)} bars ${v < 0 ? 'sooner' : 'later'}`,
  lift: (v) => `played B’s quiet intro ${v} dB louder`,
  keep: () => 'let A keep its bass until the swap',
};

/**
 * pl: a planned, beat-matched mix. env: { now, dur, detA, detB }. tools: { a, b, durB, curvesOf (mixCurves), recipeFor, key }.
 * Returns the plan, changed when that is clearly better; plan.why.check says what was found and done.
 */
export function selfCheck(pl, env, tools) {
  const { a, b, curvesOf, key } = tools;
  if (!env.detA || !env.detB || !pl.synced || pl.edit || pl.type === 'loop' || pl.type === 'quick') return pl;
  const U = pl.U || a.mt || 4;
  const judge = (p) => {
    const sim = simulate({
      detA: env.detA, detB: env.detB, from: 0, to: p.L, sw: p.sw, trimB: p.trimB || 1, vxA: a.vx, vxB: b.vx, step: 0.5,
      timeA: (x) => p.gA.o + (p.nA0 + x * U) * p.gA.P, timeB: (x) => p.gB.o + (p.nB0 + (x * U) / p.f2) * p.gB.P,
      curves: (x) => curvesOf(p, x, clamp(x / p.L, 0, 1)),
    });
    return { score: sim.problems.reduce((n, q) => n + weight(q), 0), problems: sim.problems };
  };
  const id = [key, pl.type, pl.nA0, pl.nB0, pl.sw, pl.L, !!pl.rec, pl.tpl?.at || 0].join('|');
  const done = (p, why) => ({ ...p, why: { ...pl.why, check: why } });
  const known = decided.get(id);
  if (known) {
    const p = known.c ? changed(pl, known.c, tools.make) : pl;
    return p ? done(p, known.why) : pl;
  }
  const base = judge(pl);
  let best = null;
  if (base.score > 1) {
    const tried = [], list = moves(pl, a, b);
    const attempt = (c, cost) => {
      const p = changed(pl, c, tools.make);
      if (!p) return null;
      const r = { c, cost, p, ...judge(p) };
      if (r.score + cost < base.score - 1 && (!best || r.score + cost < best.score + best.cost)) best = r;
      return r;
    };
    for (const m of list) { const r = attempt(m.c, m.cost); if (r) tried.push(r); }
    // two changes together: the most promising single ones with every change of another kind
    tried.sort((p, q) => p.score + p.cost - (q.score + q.cost));
    if (!best || best.score > 1) for (const first of tried.slice(0, 4)) for (const m of list) if (!Object.keys(m.c).some((k) => k in first.c)) attempt({ ...first.c, ...m.c }, first.cost + m.cost);
  }
  const kinds = [...new Set(base.problems.map((q) => PROBLEMS[q.kind].text.toLowerCase()))].slice(0, 2).join(' and ');
  const why = best ? { found: kinds, did: Object.entries(best.c).map(([k, v]) => SAID[k](v)).join(' and '), left: best.score > 1 }
    : base.score > 1 ? { found: kinds, did: '', left: true } : { found: '', did: '', left: false };
  decided.set(id, { c: best?.c || null, why });
  if (decided.size > 200) decided.delete(decided.keys().next().value);
  return done(best ? best.p : pl, why);
}
