// DJ mode: two decks, beat-matched transitions, EQ / filter / crossfader automation, a master level tracker and Auto-DJ ordering.
//
//   Deck chain   <audio> -> high-pass -> low shelf -> mid -> high shelf -> low-pass -> trim -> channel volume -> crossfader gain -> mix bus
//   Mix bus      -> leveler (tracks the loudness of the mix so two songs never add up to a jump) -> limiter -> the player's own chain
//                (equalizer, Bass Boost, Disco analyser), so those keep working on the mix.
//
// Everything that needs thinking about is worked out beforehand: tools/build-manifest.mjs stores "mix" data for every song (fitted beat
// grid, downbeat, intro / outro, drops, breaks, energy, loudness, key; see mixinfo.js). Here a transition is a short list of numbers
// (plan) that is turned into knob movements while the first song plays.
//
// How a transition is kept in time (the maths):
//   * Both songs have a beat grid  t = bar0 + n * 60/bpm.  Song A's grid near its end (bar0 + dOut) and song B's near its start
//     (bar0 + dIn) are used, so a drifting tempo does not matter. The mix clock is A's own beat position: x = bars since the mix began.
//   * One shared tempo T (beats per minute, in A's counting) drives both decks:  rate A = T / bpmA,  rate B = T / bpmB'  (bpmB' is B's
//     tempo doubled or halved to sit next to A's). T glides from A's tempo to B's own tempo along a smooth S curve over the whole mix,
//     so B arrives at its natural speed (rate 1.000) and nothing has to be sped back up afterwards.
//   * B's wanted position follows from A's beat position:  beatB = cue + (beatA - beatA0) * 2^-k.  The difference to where B really is
//     is the phase error; a PI controller trims B's rate by at most 2 % to remove it (a hard seek only when it is far off, early on).
//   * Bass swap and drop swap land on phrase boundaries: A's outro start is the swap point, B's intro end (or its drop) is cued to it.
//
// Modes: 'smooth' = tempo-matched crossfade with the beats lined up; 'full' = DJ transitions (bass swap, drop swap, short blend)
// chosen per pair of songs, with Auto-DJ planning the order of the queue along the Camelot wheel (circle of fifths) while shaping energy.
import { Prefs } from './store.js';
import { camelotOf, clamp, toast } from './util.js';

const KILL = -40;                                   // dB: a "killed" band
const db = (x) => Math.pow(10, x / 20);
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);   // smootherstep: zero speed AND zero acceleration at both ends
const ramp = (x, a, b) => ease(clamp((x - a) / (b - a), 0, 1));
const lerp = (a, b, t) => a + (b - a) * t;
const logLerp = (a, b, t) => a * Math.pow(b / a, t);
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const MAX_RATE_GAP = 0.1;                           // tempo-matching works up to +-10 % (time-stretching beyond that sounds bad)

/** Neutral settings of a deck; lo / mi / hi are dB. */
const neutral = () => ({ vol: 1, lo: 0, mi: 0, hi: 0, hp: 20, lp: 20000, trim: 1, cf: 1 });

/** A clock that keeps running when the page is hidden or the screen is off (timers of a hidden page are throttled, a worker's are not). */
class Ticker {
  constructor(fn, ms) {
    this.fn = fn;
    try {
      this.worker = new Worker(URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' })));
      this.worker.onmessage = () => this.fn();
      this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.timer = setInterval(fn, ms); };
    } catch { this.timer = setInterval(fn, ms); }
  }
  stop() { this.worker?.terminate(); this.worker = null; clearInterval(this.timer); this.timer = null; }
}

class Deck {
  constructor(ctx, el, src, bus, idx) {
    this.ctx = ctx; this.el = el; this.idx = idx;
    const bq = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    this.hp = bq('highpass', 20); this.lo = bq('lowshelf', 180); this.mi = bq('peaking', 1100, 0.8); this.hi = bq('highshelf', 4200); this.lp = bq('lowpass', 20000);
    this.trim = ctx.createGain(); this.vol = ctx.createGain(); this.cf = ctx.createGain();
    const chain = [src, this.hp, this.lo, this.mi, this.hi, this.lp, this.trim, this.vol, this.cf, bus];
    for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    this.p = neutral(); this.manual = new Set(); this.rateManual = false;
    try { el.preservesPitch = true; el.webkitPreservesPitch = true; el.mozPreservesPitch = true; } catch { /* old browsers */ }
  }
  /** Move the audio nodes to the values in `p` (smoothed, so there are no clicks). */
  apply(tc = 0.04) {
    const t = this.ctx.currentTime, p = this.p, set = (prm, v) => prm.setTargetAtTime(v, t, tc);
    set(this.hp.frequency, p.hp); set(this.lp.frequency, p.lp);
    set(this.lo.gain, p.lo); set(this.mi.gain, p.mi); set(this.hi.gain, p.hi);
    set(this.trim.gain, p.trim); set(this.vol.gain, p.vol); set(this.cf.gain, p.cf);
  }
  reset(cf) { this.p = { ...neutral(), cf }; this.manual.clear(); this.apply(0.05); }
}

/**
 * The Camelot wheel is the circle of fifths: +1 = a fifth up (clockwise), the letter is minor (A) / major (B).
 * Relation of key b to key a: score > 0 mixes well; up = a step that raises the energy (clockwise) or lowers it (counter-clockwise).
 */
export function camelotRelation(a, b) {
  if (!a || !b) return null;
  const na = parseInt(a, 10), nb = parseInt(b, 10), la = a.slice(-1), lb = b.slice(-1);
  const steps = ((nb - na + 18) % 12) - 6;                     // -6..5, + = clockwise
  if (la === lb) {
    if (steps === 0) return { score: 3, up: 0, steps, label: 'same key' };
    if (steps === 1) return { score: 3.4, up: 1, steps, label: '+1 (a fifth up: energy up)' };
    if (steps === -1) return { score: 2.8, up: -1, steps, label: '−1 (a fifth down: relax)' };
    if (steps === 2) return { score: 1.7, up: 1, steps, label: '+2 (energy boost)' };
    if (steps === -2) return { score: 1.1, up: -1, steps, label: '−2' };
    if (steps === -5) return { score: 1.0, up: 1, steps, label: '+7 (a semitone higher)' };
    return { score: -2.5, up: 0, steps, label: 'clashing keys' };
  }
  if (steps === 0) return { score: 2.8, up: 0, steps, label: 'relative key' };
  if (Math.abs(steps) === 1) return { score: 1.2, up: steps, steps, label: 'diagonal' };
  return { score: -2.5, up: 0, steps, label: 'clashing keys' };
}

/** Beat grid of a song near its end ('out') or near its start ('in'): beats are o + n * P. */
const gridOf = (m, role) => ({ P: 60 / m.bpm, o: m.bar0 + (role === 'out' ? m.dOut || 0 : m.dIn || 0) });

export class DJ extends EventTarget {
  constructor(player, loader) {
    super();
    this.player = player; this.loader = loader;
    this.mode = Prefs.get('dj') || 'off';             // 'off' | 'smooth' | 'full'
    this.order = Prefs.get('djOrder') !== false;      // Auto-DJ plans the order of the queue (any DJ mode)
    this.ready = false; this.decks = []; this.plan = null; this.tx = null; this.ticker = null;
    this.library = () => [];                          // set by the app: all tracks (to rescale the energy values)
    this.rms = 0; this.ref = 0; this.lev = 1; this.arc = 1; this.lastOrderFor = null; this.failFor = null;
    this.set = []; this.ramp = null; this.lastTick = 0; this.sync = { err: 0, T: 0, x: 0 };
    player.dj = this;
    player.addEventListener('state', () => { if (this.mode !== 'off' && !this.ready && player.playing && this.ensure()) this.start(); });
  }

  emitChange() { this.dispatchEvent(new Event('change')); }
  get enabled() { return this.mode !== 'off' && this.ready; }
  get curIdx() { return Math.max(0, this.player.decks.indexOf(this.player.audio)); }
  get cur() { return this.decks[this.curIdx]; }
  get idle() { return this.decks[1 - this.curIdx]; }

  // ---------------------------------------------------------------- set-up
  /** Build the two-deck mixer inside the player's Web Audio graph (needs a user gesture the first time on iPhone). */
  ensure() {
    if (this.ready) return true;
    const p = this.player;
    if (!p.ensureGraph() || !p.fx?.src) return false;
    const ctx = p.ctx;
    const bus = ctx.createGain(), lev = ctx.createGain(), lim = ctx.createDynamicsCompressor(), tap = ctx.createAnalyser();
    lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
    tap.fftSize = 2048; tap.smoothingTimeConstant = 0;
    bus.connect(lev); lev.connect(lim); lim.connect(p.fx.pre); lev.connect(tap);
    p.fx.src.disconnect();
    const el0 = p.decks[0], el1 = p.decks[1] || p.makeDeckElement();
    this.decks = [new Deck(ctx, el0, p.fx.src, bus, 0), new Deck(ctx, el1, ctx.createMediaElementSource(el1), bus, 1)];
    this.bus = bus; this.levNode = lev; this.tap = tap; this.buf = new Float32Array(tap.fftSize);
    // an <audio> element may only be started later (without a tap) once it has been started inside a gesture once
    try { el1.src = SILENT; el1.play().then(() => { el1.pause(); el1.removeAttribute('src'); el1.load(); }).catch(() => {}); } catch { /* ignore */ }
    this.neutralize();
    this.ready = true;
    return true;
  }
  /** Called inside a tap (Player.load / toggle): builds the two decks while the browser still lets audio start (iPhone is strict). */
  prime() { if (this.mode !== 'off' && !this.ready && this.ensure()) this.start(); }

  setMode(mode) {
    if (mode === 'off') { this.stop(); this.mode = 'off'; Prefs.set('dj', 'off'); this.emitChange(); return true; }
    this.mode = mode; Prefs.set('dj', mode);
    if (!this.ensure()) { this.mode = 'off'; Prefs.set('dj', 'off'); toast('DJ mode needs Web Audio, which this browser does not offer'); this.emitChange(); return false; }
    this.player.ctx?.resume?.();
    this.lastOrderFor = null;
    this.start();
    this.emitChange();
    return true;
  }
  setOrder(on) { this.order = !!on; Prefs.set('djOrder', this.order); this.lastOrderFor = null; if (!this.order) this.set = []; this.emitChange(); }
  start() { if (!this.ticker) this.ticker = new Ticker(() => this.tick(), 50); }
  stop() {
    this.cancel();
    if (this.ready) {
      const c = this.cur; if (c && !c.rateManual && Math.abs(c.el.playbackRate - 1) > 0.0015) this.startRamp(c.el);   // a tempo-matched song glides back to its own speed
      this.neutralize(); this.levNode.gain.setTargetAtTime(1, this.player.ctx.currentTime, 0.1); this.lev = 1;
    }
    if (!this.ramp) { this.ticker?.stop(); this.ticker = null; }                    // (the clock keeps running while that glide is under way)
  }
  /** Both decks to their resting state: the playing one open, the other silent. */
  neutralize() { this.decks.forEach((d, i) => d.reset(i === this.curIdx ? 1 : 0)); }

  // ---------------------------------------------------------------- queue order: Camelot wheel (circle of fifths), tempo, energy arc
  /** 0..1 energy of a song relative to the rest of the library. */
  energyOf(t) {
    const e = t?.mix?.energy;
    if (e == null) return 0.5;
    const ts = this.library();
    if (this._er?.n !== ts.length) {
      const v = ts.map((x) => x.mix?.energy).filter((x) => x != null);
      this._er = { n: ts.length, min: Math.min(...v, e), max: Math.max(...v, e) };
    }
    return clamp((e - this._er.min) / (this._er.max - this._er.min || 1), 0, 1);
  }
  /** What the planner needs to know about a song. */
  info(t) {
    const m = t.mix;
    return { t, m, bpm: m?.bpm || 0, cam: m && m.keyConf >= 0.5 ? camelotOf(m.key) : '', kc: m?.keyConf || 0, e: this.energyOf(t), art: (t.artist || '').toLowerCase() };
  }
  /** How well does B follow A? (higher = better). dir: +1 while the set builds energy, -1 while it relaxes. target: the energy wanted next. */
  pairScore(a, b, dir, target) {
    let s = 0;
    if (a.m && b.m) {
      const k = Math.round(Math.log2(a.bpm / b.bpm)), gap = Math.abs(a.bpm / (b.bpm * Math.pow(2, k)) - 1);     // half / double time counts as the same tempo
      s += gap <= 0.015 ? 2.5 : gap <= 0.06 ? 2.5 * (1 - (gap - 0.015) / 0.045) : gap <= MAX_RATE_GAP ? -3 * ((gap - 0.06) / 0.04) : -4 - Math.min(6, (gap - MAX_RATE_GAP) * 20);   // beyond +-10 % there is only a plain fade: avoid
      const rel = a.cam && b.cam ? camelotRelation(a.cam, b.cam) : null;
      if (rel) { const conf = Math.min(1, Math.min(a.kc, b.kc) / 0.7); s += rel.score * conf + (rel.up === dir && rel.score > 0 ? 0.8 : 0); }
      else s += 0.4;                                                                                                  // unknown key: neither good nor bad
    } else s -= 1.5;                                                                                                  // no beat data: only a plain crossfade
    s += 2 - Math.abs(b.e - target) * 6;
    if (a.art && a.art === b.art) s -= 0.4;                                                                           // not the same artist twice in a row
    return s;
  }
  /**
   * Plan the next songs of the queue as one path through the circle of fifths: a beam search over the songs that are queued after
   * the current one. Each step is scored on key (Camelot), tempo and an energy arc that builds up and then comes back down.
   * Returns queue indices in the order they should be played.
   */
  planSet(A, idxs, H) {
    const q = this.player.queue, W = 8;
    const cand = idxs.map((qi) => ({ qi, i: this.info(q[qi]) }));
    const a0 = this.info(A);
    let dir0 = this.arc;
    if (a0.e >= 0.78) dir0 = -1; else if (a0.e <= 0.3) dir0 = 1;
    let beams = [{ path: [], used: new Set(), last: a0, dir: dir0, score: 0 }];
    for (let step = 0; step < H; step++) {
      const next = [];
      for (const bm of beams) {
        const target = clamp(bm.last.e + bm.dir * 0.1, 0.08, 0.95);
        const scored = [];
        for (const c of cand) if (!bm.used.has(c.qi)) scored.push({ c, s: this.pairScore(bm.last, c.i, bm.dir, target) });
        scored.sort((x, y) => y.s - x.s);
        for (const { c, s } of scored.slice(0, 6)) {
          let dir = bm.dir;
          if (c.i.e >= 0.78) dir = -1; else if (c.i.e <= 0.3) dir = 1;
          next.push({ path: [...bm.path, c.qi], used: new Set([...bm.used, c.qi]), last: c.i, dir, score: bm.score + s * (1 - step * 0.04) });   // near steps count a little more
        }
      }
      if (!next.length) break;
      next.sort((x, y) => y.score - x.score);
      beams = next.slice(0, W);
    }
    this.arc = beams[0].dir;
    return beams[0].path;
  }
  /** Re-order what is queued after the current song (once per song): the best path through key / tempo / energy. */
  autoOrder(A) {
    const p = this.player;
    if (!this.order || p.repeat === 'one' || !A || this.lastOrderFor === A.id) return;
    this.lastOrderFor = A.id;
    const ahead = p.order.slice(p.pos + 1, p.pos + 37);
    if (ahead.length < 2) { this.set = ahead.map((qi) => p.queue[qi]); return; }
    const path = this.planSet(A, ahead, Math.min(8, ahead.length));
    const inPath = new Set(path), merged = [...path, ...ahead.filter((qi) => !inPath.has(qi))];
    if (merged.some((qi, i) => qi !== ahead[i])) {
      p.order.splice(p.pos + 1, ahead.length, ...merged);
      p.emit('queue');
    }
    this.set = path.map((qi) => p.queue[qi]);
    this.emitChange();
  }
  /** For the console: the next songs in order with key and tempo. */
  setList(n = 6) {
    const p = this.player;
    return p.order.slice(p.pos + 1, p.pos + 1 + n).map((qi) => { const t = p.queue[qi], m = t.mix; return { t, cam: m && m.keyConf >= 0.5 ? camelotOf(m.key) : '', bpm: m ? Math.round(m.bpm) : 0 }; });
  }

  // ---------------------------------------------------------------- planning (pure maths on the precomputed mix data)
  nextTrack() { const n = this.player.nextTrack(); return n && n.track !== this.player.track ? n.track : null; }

  /**
   * @returns a plan. Times of song A are media times of the outgoing deck, beats are counted on each song's own grid (see the top).
   *   x = 0 at the start of the mix (a bar line of A); the bass / drop swap is at x = sw; the mix is over at x = L (bars).
   */
  makePlan(A, B, { quick = false } = {}) {
    const p = this.player, a = A.mix, b = B.mix, el = p.audio, now = el.currentTime, dur = p.duration || A.duration || 0, rA = el.playbackRate || 1;
    const full = this.mode === 'full';
    const base = { A, B, at: performance.now(), quick, synced: false, type: 'fade', harm: null, L: 0, sw: 0 };
    const trimB = () => { const la = (a?.loud ?? null) + 20 * Math.log10(this.cur?.p.trim || 1), lb = b?.loud ?? null; return a?.loud != null && lb != null ? clamp(db(la - lb), 0.5, 2) : 1; };

    const plain = (note) => {                                      // no beat grid to rely on: an equal-power fade with a gentle filter
      const D = quick ? 3.5 : clamp(full ? 12 : 9, 3, Math.max(3, dur - now - 1.5));
      const startA = quick ? now + 0.2 : Math.max(now + 1.5, dur - D - 0.8);
      return { ...base, type: 'fade', note, D, startA, cueB: 0, rB: 1, lead: 0.2, trimB: trimB() };
    };
    if (!a || !b || !a.bpm || !b.bpm) return plain('no beat data');
    const tempoA = a.bpm * rA, k = Math.round(Math.log2(tempoA / b.bpm)), f2 = Math.pow(2, k), be = b.bpm * f2, ratio = tempoA / be;
    if (Math.abs(ratio - 1) > MAX_RATE_GAP) return plain('tempos too far apart');
    const gA = gridOf(a, 'out'), gB = gridOf(b, 'in'), barA = 4 * gA.P;
    const ca = a.keyConf >= 0.5 ? camelotOf(a.key) : '', cb = b.keyConf >= 0.5 ? camelotOf(b.key) : '';
    const harm = ca && cb ? { ...camelotRelation(ca, cb), from: ca, to: cb } : null;
    const clash = !!harm && harm.score < 0;
    const pos = (g, t) => (t - g.o) / g.P;                         // beats since the grid anchor
    const common = { synced: true, k, f2, harm, glide: Math.abs(ratio - 1) > 0.004, T0: tempoA, T1: be, gA, gB, trimB: trimB(), note: harm ? harm.label : '', rB: tempoA / be, barA };
    const firstB = Math.ceil(pos(gB, 0) / 4 - 1e-6) * 4;           // B's first bar line (in B's own beats)

    if (quick) {                                                   // "Next": a short beat-synced blend that starts on the next beat
      const n0 = Math.ceil(pos(gA, now + 0.4)), startA = gA.o + n0 * gA.P, phase = ((n0 % 4) + 4) % 4;
      const nB0 = firstB + phase / f2;                                                  // B's first bar line, plus the same place in the bar
      const cueB = gB.o + nB0 * gB.P;
      return { ...base, ...common, type: 'quick', glide: false, L: 2, sw: 1, startA, nA0: n0, nB0, cueB, lead: clamp(cueB, 0, 0.8), D: (2 * barA) / rA };
    }

    // ---- where does the mix start? The swap lands where A's outro starts; B's intro (or its drop) ends at the same moment.
    let type = full ? 'blend' : 'smooth', sw = full ? 16 : 8, nSwapB = Math.round(pos(gB, b.intro ?? gB.o) / 4) * 4;
    if (full && clash) sw = 8;                                                          // clashing keys: a shorter blend
    if (full && !clash) {
      const dropAt = (b.drops || []).find((d) => d > 12 * (240 / be));
      if (dropAt != null && this.energyOf(B) >= this.energyOf(A) - 0.15) {              // switch drops: the drop of B lands on the swap
        const nDrop = Math.round(pos(gB, dropAt) / 4) * 4;
        for (const s of [16, 8]) if (nDrop - (s * 4) / f2 >= firstB) { type = 'drop'; sw = s; nSwapB = nDrop; break; }
      }
    }
    const wallBar = barA / rA;
    if (sw * wallBar * 2 > 75) sw = 8;                                                  // very slow songs: keep the whole mix near a minute
    const nOut = Math.round(pos(gA, a.out) / 4) * 4;                                    // A's outro start, on A's own grid (beats)
    const tmin = now + 3.5, endT = dur - 1.0;                                           // time to line the next song up; A must still play when the mix ends
    let startN, R;
    for (;;) {
      startN = nOut - sw * 4;
      while (gA.o + startN * gA.P < tmin) startN += 4;                                  // too late for the ideal start: swap a bit later in the outro
      R = Math.min(16, Math.floor((endT - (gA.o + (startN + sw * 4) * gA.P)) / barA / 4) * 4);
      if (R >= 4 || sw <= 4) break;
      sw -= 4;
    }
    if (R < 4) return plain('song too short to mix');
    if (type === 'smooth') R = Math.min(R, 8);
    const L = sw + R, startA = gA.o + startN * gA.P;
    const nB0 = Math.max(nSwapB - (sw * 4) / f2, firstB);                               // B is cued so that its intro / pre-drop ends at the swap
    const cueB = gB.o + nB0 * gB.P;
    return { ...base, ...common, type, L, sw, startA, nA0: startN, nB0, cueB, lead: clamp(cueB / (tempoA / be), 0, 1.5), D: L * barA };
  }

  // ---------------------------------------------------------------- the clock
  tick() {
    if (!this.ready) return;
    const p = this.player, A = p.track, nowMs = performance.now(), dt = clamp((nowMs - (this.lastTick || nowMs)) / 1000, 0, 0.5);
    this.lastTick = nowMs;
    if (this.mode === 'off') {                                                 // only a slow tempo glide to finish
      this.easeBack(dt);
      if (!this.ramp) { this.ticker?.stop(); this.ticker = null; }
      return;
    }
    if (!A) return;
    this.level();
    if (this.tx) { this.runTx(dt); return; }
    this.easeBack(dt);
    if (!p.playing || p.loading || p.repeat === 'one') return;
    this.autoOrder(A);
    const B = this.nextTrack();
    if (!B || this.failFor === B.id) { this.plan = null; return; }
    const ta = p.audio.currentTime;
    if (!this.plan || this.plan.B !== B || this.plan.A !== A || (!this.plan.quick && nowMs - this.plan.at > 1500 && this.plan.startA - ta > 8)) {
      const was = this.plan, keepQuick = !!(was && was.quick && was.A === A && was.B === B);
      this.plan = this.makePlan(A, B, { quick: keepQuick });
      if (keepQuick) this.plan.at = was.at;
      if (!was || was.B !== B || was.type !== this.plan.type) this.emitChange();
    }
    const pl = this.plan;
    if (pl.quick && nowMs - pl.at > 4500) {                                    // the quick mix could not start (second deck stuck): just go to the next song
      this.plan = null; this.failFor = B.id;
      toast('Could not mix, switching normally', 2200);
      p.next();
      return;
    }
    if (pl.startA - ta < 40) this.prepare(pl);
    if (ta >= pl.startA - pl.lead) this.begin(pl);
  }

  /** Load the incoming song into the idle deck ahead of time. */
  prepare(pl) {
    const n = this.idle, el = n.el, B = pl.B;
    if (el.dataset.tid === B.id) return;
    el.dataset.tid = B.id; el.dataset.since = String(performance.now());
    try { el.crossOrigin = new URL(B.url, location.href).origin === location.origin ? null : 'anonymous'; } catch { /* ignore */ }
    el.src = B.url; el.defaultPlaybackRate = pl.rB; el.preload = 'auto'; el.load(); el.playbackRate = pl.rB;
    this.loader.preload(B);
  }

  begin(pl) {
    const p = this.player, o = this.cur, n = this.idle, el = n.el, ta = p.audio.currentTime;
    // Phones often load only the metadata of an audio element that has not been played ("preload" is a hint, not a promise), so the
    // song is started as soon as its length is known: it joins at the right place in the bar even if it begins a little late.
    if (el.dataset.tid !== pl.B.id || el.readyState < 1) {
      if (performance.now() - Number(el.dataset.since || performance.now()) > 20000) { this.failFor = pl.B.id; toast('Could not line up the next song, switching normally', 3000); this.plan = null; }
      return;
    }
    const rA = p.audio.playbackRate || 1;
    const tb = pl.synced ? this.wantB(pl, ta) : pl.cueB + ((ta - pl.startA) / rA) * pl.rB;
    if (tb < -0.05) return;                                                 // too early for a song that cannot be pre-rolled
    n.p = { ...neutral(), cf: 0, trim: pl.trimB }; n.manual.clear(); n.apply(0.01);
    o.manual.clear();
    el.playbackRate = pl.rB;
    try { el.currentTime = Math.max(0, tb + 0.05); } catch { /* not seekable yet */ }     // +50 ms: the time a deck needs to start
    el.volume = p.audio.volume; el.muted = p.audio.muted;
    const started = el.play();
    started?.catch((e) => { if (this.tx) this.abort(); this.failFor = pl.B.id; toast(e.name === 'NotAllowedError' ? 'The browser blocked the second deck: tap play once more' : 'Could not start the next deck', 3000); });
    const T0 = pl.synced ? pl.A.mix.bpm * rA : 0;
    this.tx = { pl, o, n, handed: false, t0: performance.now(), forceFinish: false, I: 0, ef: 0, lastSeek: 0, T0 };
    this.plan = pl;
    this.sync = { err: 0, T: T0, x: 0 };
    if (pl.quick) this.handover();                                          // "Next": the screen and the lock screen switch at once
    this.emitChange();
  }

  /** Media time (s) where song B should be, given where A is: it follows from the beats, whatever the speeds are. */
  wantB(pl, ta) {
    const beatsA = (ta - pl.gA.o) / pl.gA.P, nB = pl.nB0 + (beatsA - pl.nA0) / pl.f2;
    return pl.gB.o + nB * pl.gB.P;
  }

  /** One step of a running transition (every 50 ms). */
  runTx(dt) {
    const tx = this.tx, { pl, o, n } = tx, p = this.player;
    const ta = o.el.currentTime;                                                                   // the outgoing deck is the clock
    const playing = p.playing;
    for (const d of [o, n]) {                                                                      // pause / resume both decks together
      if (!playing && !d.el.paused) d.el.pause();
      else if (playing && d.el.paused && !d.el.ended && d.el.hasAttribute('src')) d.el.play().catch(() => {});
    }
    if (!playing) return;
    if (tx.forceFinish) { this.finish(); return; }
    let x = 0, pr;
    if (pl.synced) { x = ((ta - pl.gA.o) / pl.gA.P - pl.nA0) / 4; pr = clamp(x / pl.L, 0, 1); }
    else pr = clamp((ta - pl.startA) / pl.D, 0, 1);
    if (ta < pl.startA - pl.lead - 0.8) { this.abort(); return; }                                  // the user seeked back
    if (pl.synced) this.control(pl, tx, x, ta, dt);
    this.automate(pl, x, pr, o, n);
    if (!tx.handed && (pl.synced ? x >= pl.sw + 1 : pr >= 0.6)) this.handover();
    if (pr >= 1 || ta >= (o.el.duration || 1e9) - 0.05) this.finish();
  }

  /** Shared tempo glide (both decks) and the phase lock of B onto A's beats. */
  control(pl, tx, x, ta, dt) {
    const { o, n } = tx;
    const g = pl.glide ? ease(clamp((x - 0.1 * pl.L) / (0.8 * pl.L), 0, 1)) : 0;
    const T = lerp(tx.T0, pl.T1, g);
    if (!o.rateManual) o.el.playbackRate = Math.round((T / pl.A.mix.bpm) * 10000) / 10000;       // A follows the shared tempo (pitch is kept)
    const nel = n.el, want = this.wantB(pl, ta), settled = !nel.seeking && nel.readyState >= 3 && !nel.paused;
    let corr = 0;
    if (settled && !n.rateManual) {
      const e = nel.currentTime - want;                                                            // seconds B is ahead (+) or behind (-)
      const now = performance.now();
      this.sync = { err: e, T, x };
      if (Math.abs(e) > 0.35 || (Math.abs(e) > 0.1 && n.p.cf < 0.2 && now - tx.lastSeek > 1500)) {
        try { nel.currentTime = Math.max(0, want + 0.03); } catch { /* ignore */ }
        tx.lastSeek = now; tx.I = 0; tx.ef = 0;
      } else {
        tx.ef += (e - tx.ef) * Math.min(1, dt / 0.4);                                              // the clock readings are a little jittery: smooth them
        tx.I = clamp(tx.I + tx.ef * dt, -0.12, 0.12);
        corr = Math.abs(tx.ef) < 0.0015 ? 0 : clamp(0.6 * tx.ef + 0.12 * tx.I, -0.02, 0.02);       // P + I; at most 2 % speed change
      }
    } else this.sync = { err: this.sync.err, T, x };
    if (!n.rateManual) nel.playbackRate = Math.round((T / pl.T1) * (1 - corr) * 10000) / 10000;    // B's speed: T / (B's tempo next to A's)
  }

  /** The knob movements of a transition. x = bars since the start, pr = 0..1 over the whole mix. */
  automate(pl, x, pr, o, n) {
    const set = (d, k, v) => { if (!d.manual.has(k)) d.p[k] = v; };
    if (!pl.synced || pl.type === 'smooth') {                                           // equal-power crossfade, mild filter movement
      const u = ease(pr);
      set(o, 'cf', Math.cos(u * Math.PI / 2)); set(n, 'cf', Math.sin(u * Math.PI / 2));
      if (!pl.synced) { set(o, 'lp', logLerp(20000, 5000, ramp(pr, 0.4, 1))); set(n, 'hp', logLerp(500, 20, ramp(pr, 0, 0.5))); }
      else {
        set(n, 'lo', lerp(-14, 0, ramp(x, pl.L * 0.35, pl.L * 0.6))); set(o, 'lo', lerp(0, -14, ramp(x, pl.L * 0.4, pl.L * 0.65)));    // bass handed over in the middle
        set(n, 'hp', logLerp(250, 20, ramp(pr, 0, 0.4)));
      }
    } else if (pl.type === 'quick') {
      const u = ramp(x, 0, 1.7);
      set(o, 'cf', Math.cos(u * Math.PI / 2)); set(n, 'cf', Math.sin(u * Math.PI / 2));
      const s = ramp(x, 0.3, 0.9);
      set(n, 'lo', lerp(-24, 0, s)); set(o, 'lo', lerp(0, -24, s));
      set(n, 'hp', logLerp(400, 20, ramp(x, 0, 0.9)));
    } else {
      const L = pl.L, sw = pl.sw, e = 0.14;
      // crossfader: B comes up until the swap (full at the half way point of the fader), then A is faded out
      const u = x < sw ? 0.5 * ramp(x, 0, sw) : 0.5 + 0.5 * ramp(x, sw, L);
      set(o, 'cf', Math.min(1, 2 * (1 - u))); set(n, 'cf', Math.min(1, 2 * u));
      set(o, 'vol', 1 - 0.18 * ramp(x, 0, sw));                                          // A slightly down while B comes in
      const s = ramp(x, sw - e, sw + e);                                                 // the bass swap
      set(n, 'lo', lerp(KILL, 0, s)); set(o, 'lo', lerp(0, KILL, s));
      set(n, 'mi', lerp(-9, 0, ramp(x, 0, sw))); set(o, 'mi', lerp(0, -5, ramp(x, sw, L)));
      set(n, 'hp', logLerp(1000, 20, ramp(x, sw * 0.25, sw)));                           // B comes in on the highs and opens downwards
      set(o, 'lp', logLerp(20000, 4000, ramp(x, sw, L)));                                // A washes out
      set(o, 'hi', lerp(0, -6, ramp(x, sw, L)));
    }
    o.apply(0.05); n.apply(0.05);
  }

  handover() {
    const tx = this.tx;
    if (tx.handed) return;
    tx.handed = true;
    this.player.handover(tx.n.el, tx.pl.B);
    this.lastOrderFor = null;
    this.emitChange();
  }
  /** The mix is over: the outgoing deck stops, the incoming one is the only one left. If it is not at its own speed yet it glides there slowly. */
  finish() {
    const tx = this.tx;
    if (!tx) return;
    if (!tx.handed) this.handover();
    const { o, n } = tx;
    o.el.pause(); o.el.removeAttribute('src'); delete o.el.dataset.tid; o.el.defaultPlaybackRate = 1; o.el.load();   // (a new song loaded into it later must start at normal speed)
    o.reset(0); o.rateManual = false; n.rateManual = false; n.el.defaultPlaybackRate = 1;
    n.p = { ...neutral(), trim: n.p.trim }; n.manual.clear(); n.apply(0.2);
    if (Math.abs(n.el.playbackRate - 1) < 0.0015) n.el.playbackRate = 1; else this.startRamp(n.el);
    this.tx = null; this.plan = null; this.ref = this.rms || this.ref;
    this.emitChange();
  }
  /** The user changed song or seeked away: stop the incoming deck and put everything back. */
  abort() {
    const tx = this.tx;
    if (!tx) return;
    tx.n.el.pause(); tx.n.el.removeAttribute('src'); delete tx.n.el.dataset.tid; tx.n.el.defaultPlaybackRate = 1; tx.n.el.load();
    const c = this.cur; if (c && !c.rateManual && Math.abs(c.el.playbackRate - 1) > 0.0015) this.startRamp(c.el);
    this.tx = null; this.plan = null;
    this.neutralize();
    this.emitChange();
  }
  cancel() {
    for (const d of this.decks) d.rateManual = false;
    this.ramp = null;
    if (this.tx && !this.tx.handed) this.abort(); else if (this.tx) this.finish();
    this.ramp = null;                                                        // (a new song is being loaded: it starts at normal speed)
    this.plan = null; this.lastOrderFor = null; this.failFor = null;
    if (this.ready) { const n = this.idle; if (n && !n.el.paused) n.el.pause(); }
  }

  /** "Next" while DJ mode is on: a short beat-synced transition on the next beat. Pressing it again during the mix finishes it. */
  mixNext() {
    if (!this.enabled) return false;
    const p = this.player;
    if (!p.track || !p.playing) return false;
    if (this.tx) { this.tx.forceFinish = true; return true; }
    const B = this.nextTrack();
    if (!B) return false;
    this.failFor = null;
    this.plan = this.makePlan(p.track, B, { quick: true });
    this.prepare(this.plan);
    toast(`Mixing into “${B.title}”`, 1800);
    this.emitChange();
    return true;
  }
  /** The playing song ran out while a mix was still going (very short songs): finish it. */
  endedEarly() { if (!this.tx) return false; this.tx.forceFinish = true; return true; }

  // ---------------------------------------------------------------- housekeeping while nothing is mixed
  startRamp(el) { this.ramp = { el, from: el.playbackRate, u: 0 }; }
  /**
   * A song that is still faster / slower than its own speed (after a quick mix, or when DJ mode is turned off) returns to normal
   * slowly: a cosine glide of 15-60 s depending on how far off it is, so the tempo change is not noticeable.
   */
  easeBack(dt) {
    const cur = this.cur, el = this.player.audio;
    if (!cur) return;
    if (cur.rateManual) { this.ramp = null; return; }
    if (!this.ramp || this.ramp.el !== el) {
      if (Math.abs(el.playbackRate - 1) <= 0.0015) { if (el.playbackRate !== 1) el.playbackRate = 1; this.ramp = null; }
      else this.startRamp(el);
    }
    const r = this.ramp;
    if (r && this.player.playing) {
      const dur = clamp(Math.abs(r.from - 1) * 1500, 15, 60);
      r.u = Math.min(1, r.u + dt / dur);
      el.playbackRate = r.u >= 1 ? 1 : 1 + (r.from - 1) * (0.5 + 0.5 * Math.cos(Math.PI * r.u));
      if (r.u >= 1) this.ramp = null;
    }
    if (Math.abs(cur.p.trim - 1) > 0.01) { cur.p.trim += (1 - cur.p.trim) * 0.01; cur.apply(0.1); }
  }

  /** The master level tracker: remembers how loud the music was before a mix and keeps the sum at that level. */
  level() {
    const tap = this.tap, ctx = this.player.ctx;
    if (!tap || !ctx) return;
    tap.getFloatTimeDomainData(this.buf);
    let s = 0; for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    const r = Math.sqrt(s / this.buf.length);
    this.rms += (r - this.rms) * 0.12;
    if (this.tx) {                                                           // mixing: pull the sum back to the reference level
      if (this.ref > 0.004 && this.rms > 0.004) this.lev = clamp(this.lev * Math.pow(this.ref / this.rms, 0.08), 0.45, 1.1);
    } else {
      if (this.player.playing && this.rms > 0.01) this.ref = this.ref ? this.ref + (this.rms - this.ref) * 0.03 : this.rms;
      this.lev += (1 - this.lev) * 0.015;                                   // after the mix the leveler relaxes
    }
    this.levNode.gain.setTargetAtTime(this.lev, ctx.currentTime, 0.2);
  }

  // ---------------------------------------------------------------- manual controls (the DJ console)
  setParam(idx, key, value) {
    const d = this.decks[idx];
    if (!d) return;
    d.p[key] = value;
    if (this.tx) d.manual.add(key);                                          // the user takes over that knob for the rest of this mix
    d.apply(0.03);
  }
  setRate(idx, rate) {
    const d = this.decks[idx];
    if (!d) return;
    d.rateManual = Math.abs(rate - 1) > 0.001;
    d.el.playbackRate = rate;
  }
  /** Crossfader between the two decks: 0 = deck A only, 1 = deck B only (DJ "overlap" curve). */
  setCrossfader(x) {
    this.setParam(0, 'cf', Math.min(1, 2 * (1 - x)));
    this.setParam(1, 'cf', Math.min(1, 2 * x));
  }
  get crossfader() {
    const [a, b] = this.decks;
    if (!a || !b) return 0;
    const s = a.p.cf + b.p.cf;
    return s > 0 ? b.p.cf / s : 0;
  }
  /** What the console shows about the next transition. */
  describe() {
    const pl = this.plan, tx = this.tx;
    if (!pl) return '';
    const bits = [`Next: ${pl.B.title}`];
    const t = { smooth: 'synced crossfade', blend: 'bass-swap blend', drop: 'drop swap', quick: 'quick synced blend', fade: 'crossfade' }[pl.type];
    bits.push(`${t}${pl.L ? `, ${pl.L} bars` : ''}`);
    if (pl.synced && pl.B.mix && pl.A.mix) bits.push(`${Math.round(pl.T0)} → ${Math.round(pl.T1)} BPM${pl.glide ? ' (tempo glides)' : ''}`);
    if (pl.harm) bits.push(`${pl.harm.from} → ${pl.harm.to} ${pl.harm.label}`);
    if (pl.note && !pl.harm) bits.push(pl.note);
    if (tx) bits.push(`mixing now · sync ${Math.abs(this.sync.err * 1000).toFixed(0)} ms`);
    return bits.join(' · ');
  }
}
