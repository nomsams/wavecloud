// A recording of the DJ controller (REC) turned into mix examples to learn from: where the next song came in, where the bass changed
// hands, when the old one was gone, and what every knob did on the way. A recording holds events [ms, deck, key, value, song position,
// speed, playing, by hand]; this replays them on paper, without audio.
import { KEYS, eqDb, volGain } from './ctl-engine.js';

const STEP = 100;            // ms between two looks at the decks
const HOLD = 4000;           // a song is gone when it has not been heard for this long (shorter gaps are fader play)
const QUIET = 0.05;          // channel gain under this counts as silent (about -26 dB)
const FLAT = { gain: 0.5, hi: 0.5, mi: 0.5, lo: 0.5, filt: 0.5, vol: 1, tempo: 0 };

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const mod = (v, m) => ((v % m) + m) % m;

/** the state of both decks and the crossfader every STEP ms */
export function replay(s) {
  const decks = s.init.decks.map((d) => ({ tid: d.tid, p: { ...FLAT, ...d.p }, playing: !!d.playing, at: 0, pos: d.pos || 0, rate: 1 + (d.p?.tempo || 0) * (d.range || 0.08), sync: !!d.sync, loop: d.loop || 0 }));
  let xf = s.init.xf ?? 0.5, auto = s.init.auto ?? null, k = 0;
  const out = [];
  for (let t = 0; t <= s.dur; t += STEP) {
    let hand = 0;
    for (; k < s.ev.length && s.ev[k][0] <= t; k++) {
      const [at, i, key, v, pos, rate, playing, by] = s.ev[k];
      if (by) hand++;
      if (key === 'auto') { auto = !!v; continue; }
      if (i < 0) { if (key === 'xf') xf = v; continue; }
      const d = decks[i];
      if (key === 'load') { d.tid = v; d.p = { ...FLAT, vol: d.p.vol }; d.loop = 0; d.sync = false; }       // (a new song: the knobs go back, the fader stays)
      else if (KEYS.includes(key)) d.p[key] = v;
      else if (key === 'sync') d.sync = !!v;
      else if (key === 'loop') d.loop = v;
      d.at = at; d.pos = key === 'seek' ? v : pos; d.rate = rate || 1;
      d.playing = key === 'play' ? true : key === 'pause' || key === 'load' ? false : !!playing;
    }
    const side = [Math.min(1, 2 * (1 - xf)), Math.min(1, 2 * xf)];
    out.push({
      t, auto, hand,
      d: decks.map((d, i) => {
        const fader = d.tid && d.playing ? volGain(d.p.vol) * side[i] : 0;
        const level = fader * Math.pow(10, ((d.p.gain - 0.5) * 24) / 20);
        const hp = d.p.filt > 0.52 ? 20 * Math.pow(300, (d.p.filt - 0.52) / 0.48) : 20;                      // the FILTER knob takes the bass away too
        return {
          tid: d.tid, on: fader > QUIET, level, bass: level * Math.pow(10, eqDb(d.p.lo) / 20) * Math.min(1, (120 / hp) ** 2),
          pos: d.playing ? d.pos + ((t - d.at) / 1000) * d.rate : d.pos, rate: d.rate, p: { ...d.p }, sync: d.sync, loop: d.loop,
        };
      }),
    });
  }
  return out;
}

/** the places where one song handed over to another: { from, to, a (deck), s, e } as indexes into the frames */
function handovers(f) {
  const hold = HOLD / STEP, found = [], on = (k, i) => !!f[k]?.d[i].on;
  const heard = (k, i) => { for (let j = k; j < Math.min(f.length, k + hold); j++) if (on(j, i)) return true; return false; };   // still heard (or again within HOLD)
  let own = -1, s = -1, gone = -1;                      // the deck that is playing the song, where the other one joined, when the first fell silent
  for (let k = 0; k < f.length; k++) {
    if (own < 0) { if (on(k, 0) !== on(k, 1)) own = on(k, 0) ? 0 : 1; continue; }
    const a = own, b = 1 - a;
    if (on(k, a)) gone = -1; else if (gone < 0) gone = k;
    if (s < 0) {
      if (on(k, b)) s = k;                                                                   // the next song joins (or lands, after a cut)
      else if (gone >= 0 && k - gone > hold) { own = -1; gone = -1; }                          // it just stopped
      continue;
    }
    if (!on(k, b) && !heard(k, b)) { s = -1; continue; }                                       // the other one left again: no mix
    if (!on(k, a) && !heard(k, a) && on(k, b)) {
      const e = gone < 0 ? k : gone;
      found.push({ a, s: Math.min(s, e), e });
      own = b; s = -1; gone = -1;
    }
  }
  return found;
}

/**
 * grids = { songId: { bpm, bar0 } } (your own grid where you set one). Returns the mixes of the recording; positions are in bars of 4,
 * `x` in the lanes counts bars of the old song from the bass swap.
 */
export function mixesIn(s, grids) {
  const f = replay(s), sec = STEP / 1000;
  return handovers(f).map(({ a, s: from, e }) => {
    const b = 1 - a, A = f[e > 0 ? e - 1 : 0].d[a].tid, B = f[e].d[b].tid, gA = grids[A], gB = grids[B];
    if (!A || !B || !gA?.bpm || !gB?.bpm) return null;
    // the bass changes hands: the first moment the new song has more of it, and keeps it for 2 s
    const takes = (k) => { for (let j = k; j < Math.min(f.length, k + 20, e + 1); j++) if (!(f[j].d[b].bass > f[j].d[a].bass)) return false; return true; };
    let sw = from; while (sw < e && !takes(sw)) sw++;
    const barSec = 240 / (gA.bpm * f[sw].d[a].rate), beats = (d, g) => (d.pos - g.bar0) / (60 / g.bpm);
    const bar = (k, i, g) => r2(beats(f[k].d[i], g) / 4);
    const atA = Math.min(sw, Math.max(0, e - 1));                                             // (a cut: A has stopped at the swap itself)
    // knobs of both songs once per beat, from 4 bars before the new song until 1 bar after the old one is gone
    const first = Math.max(0, from - Math.round((4 * barSec) / sec)), last = Math.min(f.length - 1, e + Math.round(barSec / sec));
    const lanes = { x: [] }, col = (name, v) => (lanes[name] ||= []).push(v);
    for (let u = first * sec; u <= last * sec + 1e-9; u += barSec / 4) {
      const F = f[Math.min(last, Math.round(u / sec))];
      lanes.x.push(r3((u - sw * sec) / barSec));
      for (const [n, d] of [['A', F.d[a]], ['B', F.d[b]]]) {
        col(n + '.level', r3(d.tid ? d.level : 0)); col(n + '.lo', r3(d.p.lo)); col(n + '.mi', r3(d.p.mi)); col(n + '.hi', r3(d.p.hi));
        col(n + '.filt', r3(d.p.filt)); col(n + '.rate', r3(d.rate));
      }
    }
    const span = f.slice(first, last + 1), hand = span.reduce((n, F) => n + F.hand, 0), auto = f[sw].auto;
    return {
      at: r2(from * sec), A, B,
      by: auto === null ? 'unknown' : !auto ? 'you' : hand ? 'auto+you' : 'auto',
      kind: (e - from) * sec < barSec ? 'cut' : 'blend',
      joinBars: r2(((from - sw) * sec) / barSec),                                              // B comes in this many bars before the swap (<= 0)
      goneBars: r2(((e - sw) * sec) / barSec),                                                 // A is gone this many bars after it
      swapA: bar(atA, a, gA), swapB: bar(sw, b, gB), joinB: bar(from, b, gB),                  // bars counted from beat 1 of each song
      phase: r2(mod(beats(f[sw].d[b], gB) - beats(f[atA].d[a], gA) + 2, 4) - 2),               // beats B's bar sits off A's at the swap (0 = bar on bar)
      rateA: r3(f[atA].d[a].rate), rateB: r3(f[sw].d[b].rate), sync: f[from].d[b].sync,
      loopA: f.slice(from, e + 1).reduce((m, F) => m || F.d[a].loop, 0),
      lanes,
    };
  }).filter(Boolean);
}
