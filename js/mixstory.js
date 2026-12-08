// A mix told in words: why the planner chose it, which stages it has, what happens at which bar, and what is moving right now. Everything about
// the movements is read from the knob curves themselves, so it is just as true for a mix you drew. DOM-free.
import { camelotOf, fmtTime } from './util.js';

const amp = (d) => (d == null ? 1 : d <= -40 ? 0 : Math.pow(10, d / 20));
const pct = (v) => Math.round(v * 100);

/** what is heard of one deck: volume and the level of its bass / mids / highs (1 = as in the song), from the knob state of mixCurves() */
export function heardOf(c = {}, isB = false, trimB = 1) {
  const vol = (c.cf ?? 1) * (c.vol ?? 1) * (isB ? (c.trim ?? trimB) / trimB : 1), hp = c.hp ?? 20, lp = c.lp ?? 20000;
  const through = (f) => 1 / Math.sqrt((1 + Math.pow(hp / f, 4)) * (1 + Math.pow(f / lp, 4)));
  return { vol, bass: vol * amp(c.lo) * through(70), mid: vol * amp(c.mi) * through(900), high: vol * amp(c.hi) * through(7000), hp, lp };
}

/** the state of both decks at x bars: { a, b, echo, moving: [{ deck, what, up }] } */
export function momentAt(curves, x, trimB = 1) {
  const at = (y) => { const c = curves(y); return { a: heardOf(c.o, false, trimB), b: heardOf(c.n, true, trimB), echo: !!c.echo }; };
  const now = at(x), next = at(x + 0.5), prev = at(x - 0.25), moving = [];
  for (const deck of ['a', 'b']) {
    for (const [key, what] of [['vol', 'volume'], ['bass', 'bass']]) {
      const d = next[deck][key] - prev[deck][key];
      if (Math.abs(d) > 0.035) moving.push({ deck, what, up: d > 0 });
    }
    if (now[deck].hp > 40 && Math.abs(Math.log(next[deck].hp / prev[deck].hp)) > 0.15) moving.push({ deck, what: 'high-pass', up: next[deck].hp > prev[deck].hp });
    if (now[deck].lp < 18000 && Math.abs(Math.log(next[deck].lp / prev[deck].lp)) > 0.08) moving.push({ deck, what: 'low-pass', up: next[deck].lp > prev[deck].lp });
  }
  return { ...now, moving };
}

// ---- what the analysis found in a song. One set of colours for the song maps, the waveforms, the "now" strip and the legend.
export const PARTS = { i: { name: 'intro', color: '#5b7f95' }, d: { name: 'main / drop', color: '#cf3c55' }, m: { name: 'melody', color: '#3f9e5a' }, b: { name: 'break', color: '#8a67d4' }, o: { name: 'outro', color: '#857a64' } };
export const VOICE = '#ff6fd0';
export function partsOf(m, dur) {
  const secs = m.secs || [];
  return secs.map((s, i) => ({ from: s[0], to: i + 1 < secs.length ? secs[i + 1][0] : dur, id: s[1], ...(PARTS[s[1]] || { name: s[1], color: '#555d6b' }) }));
}
export const partAt = (m, t, dur) => partsOf(m, dur).find((p) => t >= p.from - 0.05 && t < p.to - 0.05) || null;
export const singing = (m, t) => !!m.vx && t >= 0 && t < m.vx.length && m.vx.charCodeAt(Math.floor(t)) - 48 >= 4;

const STAGE = {
  glide: ['Tempo glide', '#7f9a3c'], sneak: ['B comes in without bass', '#2c7a9b'], step: ['A steps back', '#7a6bb8'], hand: ['Bass moves to B', '#b58a24'],
  both: ['Both play, bass changing', '#b58a24'], lead: ['B leads, A leaves', '#b4542c'], alone: ['Only B', '#2c6f8f'], solo: ['Only A', '#9b5a2c'],
  fade: ['Fade from A to B', '#b58a24'], out: ['A winds down', '#b4542c'], hit: ['B hits', '#2c7a9b'],
};
const stage = (id, from, to) => ({ id, from, to, name: STAGE[id][0], color: STAGE[id][1] });

/** the stages of a mix along the timeline (bars). pl is the planner's result, or null for a mix you edited */
export function stagesOf({ curves, from, to, sw, pre = 0, rec = null, synced = true, brake = false, trimB = 1 }) {
  const out = [];
  if (!synced) return brake ? [stage('out', from, sw), stage('hit', sw, to)] : [stage('fade', from, to)];
  if (pre > 0.5) out.push(stage('glide', from - pre, from));
  if (rec) {
    out.push(stage('sneak', from, from + rec.X), stage('step', from + rec.X, from + rec.X + rec.S2), stage('hand', from + rec.X + rec.S2, sw));
  } else {
    let first = sw;                                                   // where B's bass starts to be heard
    for (let x = from; x < sw; x += 0.25) if (heardOf(curves(x).n, true, trimB).bass > 0.15 && heardOf(curves(x + 0.5).n, true, trimB).bass > 0.15) { first = x; break; }
    if (first - from >= 0.5) out.push(stage('sneak', from, first));
    if (sw - first >= 0.5) out.push(stage('both', first, sw));
  }
  if (to - sw >= 0.25) out.push(stage('lead', sw, to));
  return out;
}

/** what happens when: [{ x, text, deck: 'a' | 'b' | '', key }] in bars, sorted */
export function eventsOf({ curves, from, to, sw, pre = 0, tempo, synced = true, trimB = 1, cueB = 0 }) {
  const step = 0.125, ev = [], xs = [];
  for (let x = from; x <= to + 1e-6; x += step) xs.push(x);
  const states = xs.map((x) => { const c = curves(x); return { a: heardOf(c.o, false, trimB), b: heardOf(c.n, true, trimB), echo: !!c.echo }; });
  // the first moment a value crosses a line and stays there for half a bar (the jerks of a mix move things for a beat only)
  const crossing = (deck, group, rank, test, text, needBefore) => {
    let seen = !needBefore;
    for (let i = 0; i < xs.length; i++) {
      const v = states[i][deck];
      if (!seen) { if (needBefore(v)) seen = true; continue; }
      let held = 0;
      while (i + held < xs.length && test(states[i + held][deck]) && held < 4) held++;
      if (held >= 4 || (held > 0 && i + held === xs.length)) { if (i > 0) ev.push({ x: xs[i], deck, text, group: deck + group, rank }); return; }
    }
  };
  crossing('b', 'v', 1, (v) => v.vol > 0.25, 'B can be clearly heard');
  crossing('b', 'v', 2, (v) => v.vol > 0.92, 'B at full volume');
  crossing('b', 'l', 1, (v) => v.bass > 0.12, 'B’s bass starts to come in', (v) => v.bass <= 0.12);
  crossing('b', 'l', 2, (v) => v.bass > 0.45, 'B’s bass is at half');
  crossing('b', 'l', 3, (v) => v.bass > 0.9, 'B has all of its bass');
  crossing('b', 'f', 1, (v) => v.hp < 60, 'B’s filter is fully open', (v) => v.hp > 150);
  crossing('a', 'l', 1, (v) => v.bass < 0.7, 'A’s bass steps back');
  crossing('a', 'l', 2, (v) => v.bass < 0.2, 'A’s bass is out');
  crossing('a', 'v', 1, (v) => v.vol < 0.75, 'A starts to fade');
  crossing('a', 'v', 2, (v) => v.vol < 0.35, 'A is in the background');
  crossing('a', 'v', 3, (v) => v.vol < 0.03, 'A is gone');
  crossing('a', 'h', 1, (v) => v.hp > 200, 'A is thinned out (high-pass)');
  crossing('a', 'p', 1, (v) => v.lp < 8000, 'A gets muffled (low-pass)');
  for (let i = 1; i < xs.length; i++) if (states[i].echo && !states[i - 1].echo) ev.push({ x: xs[i], deck: 'a', text: 'Echo-out on A' });
  if (synced && tempo && pre > 0.5) {
    const t0 = tempo(from - pre), t1 = tempo(to);
    if (Math.abs(t1 - t0) > 0.3) ev.push({ x: from - pre, deck: '', text: `A starts to glide from ${t0.toFixed(1)} to ${t1.toFixed(1)} BPM` });
  }
  ev.push({ x: from, deck: 'b', text: `B starts (from ${fmtTime(Math.max(0, cueB))})`, key: true });
  ev.push({ x: sw, deck: '', text: synced ? 'Bass swap: B takes over' : 'B takes over', key: true });
  ev.push({ x: to, deck: '', text: 'Done: only B plays', key: true });
  // things that happen in one go are told once: "B has all of its bass" says that it started to come in, too
  return ev.filter((e) => !ev.some((o) => o.group && o.group === e.group && o.rank > e.rank && Math.abs(o.x - e.x) < 0.3))
    .sort((p, q) => p.x - q.x || (q.key ? 1 : 0) - (p.key ? 1 : 0));
}

const KIND = { o: 'an outro', m: 'a melodic ending', e: 'an abrupt end', d: 'its beat from the first bar' };

/**
 * Why the planner did what it did, as [{ topic, text, tone: 'good' | 'warn' | 'info' }]. pl = the plan (with the notes in pl.why), a / b = the mix
 * info of the two songs, barSec = seconds per bar of the mix, settings = { length, style }.
 */
export function reasonsOf(pl, a, b, { barSec = 2, settings = {} } = {}) {
  const w = pl.why || {}, out = [], add = (topic, text, tone = 'info') => out.push({ topic, text, tone });
  const cam = (m) => (m.keyConf >= 0.5 ? camelotOf(m.key) : '') || 'unclear';
  const gap = w.ratio != null ? Math.abs(w.ratio) : null;

  if (gap != null) {
    if (gap > 0.1) add('Tempo', `${a.bpm.toFixed(1)} and ${b.bpm.toFixed(1)} BPM are ${pct(gap)} % apart. More than 10 % cannot be stretched cleanly, so the beats are not overlapped.`, 'warn');
    else add('Tempo', `${a.bpm.toFixed(1)} → ${b.bpm.toFixed(1)} BPM (${(gap * 100).toFixed(1)} % apart)${pl.f2 && pl.f2 !== 1 ? ', counted in double / half time' : ''}. ${gap <= 0.004 ? 'No glide needed.' : w.tempo ? 'A changes to B’s tempo ' + (w.tempo.from < 0 ? Math.round(-w.tempo.from) + ' bars before the mix' : 'as the mix starts') + ', where it sings or plays melody: a change of speed is hardly noticed there.' : 'A glides to B’s tempo before B is heard.'}`, gap > 0.05 ? 'warn' : 'good');
  }
  if (w.trust != null) add('Beat grid', w.trust >= 0.7 ? 'Both grids can be trusted: the beats are lined up.' : w.trust >= 0.35 ? 'One grid is shaky. Check it with the click test.' : 'No grid to rely on, so only a plain fade.', w.trust >= 0.7 ? 'good' : 'warn');
  if (pl.harm) add('Key', `${cam(a)} → ${cam(b)}: ${pl.harm.label}.${!pl.synced ? '' : pl.harm.score < 0 ? ' The melodies must not lie on top of each other, so the overlap is kept short.' : pl.harm.score < 2.5 ? ' Not a perfect match: the mix is kept to 24 bars at most.' : ''}`, pl.harm.score < 0 ? 'warn' : pl.harm.score >= 2.5 ? 'good' : 'info');
  if (a.tk || b.ik) add('Shape', `A has ${w.late != null ? 'a loud part up to ' + fmtTime(w.late) + ' (its marked outro is earlier)' : KIND[a.tk || 'o'] + (a.out ? ' (from ' + fmtTime(a.out) + ')' : '')}. B has ${b.ik === 'm' ? 'a melodic intro' : KIND.d}${b.intro > 1 ? ', its bass from ' + fmtTime(b.intro) : ''}.`);

  const name = pl.tpl ? 'Your style' : pl.rec ? 'Staged bass hand-over' : pl.slam ? 'Slam' : { blend: 'Blend', drop: 'Drop swap', cut: 'Clean cut', smooth: 'Smooth crossfade', fade: 'Plain fade', brake: 'Tape stop', loop: 'Loop mix' }[pl.type] || pl.type;
  const because = pl.tpl ? `The knobs move as in your example${pl.tpl.from ? ' (' + pl.tpl.from + ')' : ''}, stretched to ${pl.sw} bars before the swap and ${pl.L - pl.sw} after it. Yours had ${Math.round(pl.tpl.pre)} and ${Math.round(pl.tpl.post)}.`
    : pl.slam ? 'No shared beat to ride: A is cut off with an echo and B comes straight in on a strong point.'
    : pl.type === 'brake' ? 'No shared beat to ride: A slows to a halt like a stopped record, then B starts.'
    : pl.type === 'fade' ? 'The beats cannot be lined up (' + (pl.note || 'no shared beat') + '), so the songs are simply crossfaded.'
    : pl.rec ? 'A has an outro and B enough intro: B sneaks in, A steps back, the bass moves over, A leaves.'
    : pl.type === 'drop' ? 'B has a drop and enough energy: the drop lands exactly on the swap.'
      : pl.type === 'cut' ? (w.cut === 'clash' ? 'The keys clash hard: B builds up filtered and then takes over on one bar line.' : w.cut === 'voices' ? 'Any overlap would put voice on voice: a clean cut keeps them apart.' : 'A has no outro to blend into: a clean cut on the bar line.')
        : pl.type === 'smooth' ? (w.melt ? 'Melody into melody: a soft crossfade.' : w.mism ? 'The songs count in different metres: a soft crossfade.' : 'Smooth mode: a soft crossfade.')
          : pl.type === 'blend' ? 'B is filtered in under A and the bass is swapped on a bar line.' + (w.recWanted && !pl.rec ? ' (Not the staged hand-over: B’s intro is too short for it.)' : '')
            : pl.note || '';
  add('Technique', `${name}. ${because}`, pl.synced ? 'good' : 'warn');
  if (pl.synced && pl.type !== 'cut' && pl.L) {
    add('Length', `${pl.L} bars (${Math.round(pl.L * barSec)} s). ${pl.rec && w.introBars >= 8 ? `B has ${w.introBars} bars of intro, and that sets the length.` : `Set by the length setting (${settings.length || 'normal'}) and what both songs have room for.`}`);
    add('Timing', pl.atEnd ? `A’s last loud part ends later than its marked outro. The swap (bar ${pl.sw}) sits there, and A is gone about a bar after it.` : pl.type !== 'smooth' ? `The swap (bar ${pl.sw}) is where A’s outro begins and B’s bass arrives, counted back from there to find the start.` : `The mix starts a few bars before A’s outro and ends with the song.`);
  }
  if (w.lateBass) add('Bass', `The swap moved ${w.lateBass} bar${w.lateBass > 1 ? 's' : ''} later: B’s bass really comes in there.`, 'good');
  if (pl.rec && pl.rec.give < 0.3) add('Bass', 'B’s intro has hardly any bass, so A keeps its bass until the swap.', 'info');
  if (w.voiceLater) add('Voices', 'The mix-in point of B moved to a later part without singing.', 'good');
  if (w.voiceMoved) add('Voices', 'The start was shifted so that two voices do not meet.', 'good');
  if (pl.vo != null && pl.vo > 1.2) add('Voices', `About ${pl.vo} s of voice over voice could not be avoided.`, 'warn');
  else if (pl.vo > 0.3) add('Voices', `Only a moment of voice over voice (about ${pl.vo} s).`);
  else if (pl.vo != null) add('Voices', pl.sexes ? 'A male and a female voice are kept apart.' : 'No voice over voice expected.', 'good');
  if (w.check?.did) add('Self-check', `The first plan: ${w.check.found}. So it ${w.check.did}.${w.check.left ? ' Not everything could be fixed.' : ''}`, w.check.left ? 'info' : 'good');
  else if (w.check?.left) add('Self-check', `Found: ${w.check.found}. No small change made it clearly better, so the plan stays.`, 'warn');
  else if (w.check) add('Self-check', 'Looked at both waveforms: bass, level and voices are fine as planned.', 'good');
  if (w.habit) add('Your habit', `Moved ${Math.abs(w.habit)} bars ${w.habit < 0 ? 'earlier' : 'later'} than planned, because you want every mix that way. Where the swap and the voices fall was planned for the original spot.`, 'warn');
  const extras = [];
  if (pl.jerk) extras.push('bass jerks around the swap');
  if (pl.echo === 'end') extras.push('echo on A at the end');
  if (pl.echo === 'cut') extras.push('echo-out on the cut');
  if (pl.carve > 0.2) extras.push('A’s mids are turned down to make room');
  if (pl.secTrim) extras.push(`B starts ${Math.abs(pl.secTrim)} dB ${pl.secTrim > 0 ? 'louder' : 'quieter'} to match the level of the part it plays over`);
  if (extras.length) add('Extras', extras.join('; ') + '.');
  return out;
}
