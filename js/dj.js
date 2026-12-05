// DJ mode: two decks, beat-matched transitions, EQ / filter / crossfader automation, a master level tracker and Auto-DJ ordering.
//
//   Deck chain   <audio> -> high-pass -> low shelf -> mid -> high shelf -> low-pass -> trim -> channel volume -> crossfader gain -> mix bus
//   Mix bus      -> leveler (tracks the loudness of the mix so two songs never add up to a jump) -> limiter -> the player's own chain
//                (equalizer, Bass Boost, Disco analyser), so those keep working on the mix.
//
// Everything that needs thinking about is worked out beforehand: tools/build-manifest.mjs stores "mix" data for every song (beat grid,
// downbeat, intro / outro, drops, breaks, energy, loudness, key; see mixinfo.js). Here a transition is a short list of numbers
// (plan) that is turned into knob movements while the first song plays.
//
// Modes: 'smooth' = tempo-matched crossfade with the beats lined up; 'full' = DJ transitions (bass swap, drop swap, quick cut)
// chosen per pair of songs, with Auto-DJ picking what comes next along the Camelot wheel (keys) while building energy.
import { Prefs } from './store.js';
import { camelotOf, clamp, toast } from './util.js';

const KILL = -40;                                   // dB: a "killed" band
const db = (x) => Math.pow(10, x / 20);
const smooth = (t) => t * t * (3 - 2 * t);
const ramp = (x, a, b) => smooth(clamp((x - a) / (b - a), 0, 1));
const lerp = (a, b, t) => a + (b - a) * t;
const logLerp = (a, b, t) => a * Math.pow(b / a, t);
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/** Neutral settings of a deck; lo / mi / hi are dB. */
const neutral = () => ({ vol: 1, lo: 0, mi: 0, hi: 0, hp: 20, lp: 20000, trim: 1, cf: 1 });

class Deck {
  constructor(ctx, el, src, bus, idx) {
    this.ctx = ctx; this.el = el; this.idx = idx;
    const bq = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    this.hp = bq('highpass', 20); this.lo = bq('lowshelf', 180); this.mi = bq('peaking', 1100, 0.8); this.hi = bq('highshelf', 4200); this.lp = bq('lowpass', 20000);
    this.trim = ctx.createGain(); this.vol = ctx.createGain(); this.cf = ctx.createGain();
    const chain = [src, this.hp, this.lo, this.mi, this.hi, this.lp, this.trim, this.vol, this.cf, bus];
    for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    this.p = neutral(); this.manual = new Set();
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

/** Camelot wheel: relation of key b to key a. score > 0 mixes well; up = a step that raises the energy. */
export function camelotRelation(a, b) {
  if (!a || !b) return null;
  const na = parseInt(a, 10), nb = parseInt(b, 10), la = a.slice(-1), lb = b.slice(-1);
  const steps = ((nb - na + 18) % 12) - 6;                     // -6..5, + = clockwise
  if (la === lb) {
    if (steps === 0) return { score: 3, up: 0, label: 'same key' };
    if (steps === 1) return { score: 3.5, up: 1, label: '+1 (energy up)' };
    if (steps === -1) return { score: 2.5, up: -1, label: '−1 (relax)' };
    if (steps === 2) return { score: 2, up: 1, label: '+2 (energy boost)' };
    if (steps === -2) return { score: 1, up: -1, label: '−2' };
    if (Math.abs(steps) === 5) return { score: 0.5, up: steps > 0 ? 1 : -1, label: 'a fifth away' };
    return { score: -2, up: 0, label: 'clashing keys' };
  }
  if (steps === 0) return { score: 2.5, up: 0, label: 'relative key' };
  if (Math.abs(steps) === 1) return { score: 0.5, up: steps, label: 'diagonal' };
  return { score: -2, up: 0, label: 'clashing keys' };
}

export class DJ extends EventTarget {
  constructor(player, loader) {
    super();
    this.player = player; this.loader = loader;
    this.mode = Prefs.get('dj') || 'off';             // 'off' | 'smooth' | 'full'
    this.order = Prefs.get('djOrder') !== false;      // Auto-DJ picks the next song (full mode)
    this.ready = false; this.decks = []; this.plan = null; this.tx = null; this.timer = null;
    this.library = () => [];                          // set by the app: all tracks (to rescale the energy values)
    this.rms = 0; this.ref = 0; this.lev = 1; this.arc = 1; this.lastOrderFor = null; this.failFor = null;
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
    this.start();
    this.emitChange();
    return true;
  }
  setOrder(on) { this.order = !!on; Prefs.set('djOrder', this.order); this.lastOrderFor = null; this.emitChange(); }
  start() { if (!this.timer) this.timer = setInterval(() => this.tick(), 50); }
  stop() {
    clearInterval(this.timer); this.timer = null;
    this.cancel();
    if (this.ready) {
      const c = this.cur; if (c && !c.rateManual) { c.el.defaultPlaybackRate = 1; c.el.playbackRate = 1; }   // a song that was tempo-matched goes back to its own speed
      this.neutralize(); this.levNode.gain.setTargetAtTime(1, this.player.ctx.currentTime, 0.1); this.lev = 1; }
  }
  /** Both decks to their resting state: the playing one open, the other silent. */
  neutralize() { this.decks.forEach((d, i) => d.reset(i === this.curIdx ? 1 : 0)); }

  // ---------------------------------------------------------------- queue order: Camelot wheel + rising energy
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
  /** Choose the next song from what is already in the queue: compatible key, close tempo, energy following an arc. */
  autoOrder(A) {
    const p = this.player;
    if (this.mode !== 'full' || !this.order || p.repeat === 'one' || !A || this.lastOrderFor === A.id) return;
    this.lastOrderFor = A.id;
    const ahead = p.order.slice(p.pos + 1, p.pos + 13);
    if (ahead.length < 2) return;
    const a = A.mix, ea = this.energyOf(A);
    if (ea >= 0.78) this.arc = -1; else if (ea <= 0.3) this.arc = 1;                  // build up, come back down, build again
    const target = clamp(ea + this.arc * 0.08, 0.1, 0.95);
    const ca = a && a.keyConf >= 0.5 ? camelotOf(a.key) : '';
    const score = (qi) => {
      const t = p.queue[qi], m = t.mix;
      let s = 0;
      if (a && m) {
        const d = Math.abs(Math.log2((m.bpm * Math.pow(2, Math.round(Math.log2(a.bpm / m.bpm)))) / a.bpm));
        s += clamp(3 - (Math.pow(2, d) - 1) * 30, -3, 3);                              // 10 % apart = 0 points
        const cb = m.keyConf >= 0.5 ? camelotOf(m.key) : '';
        const rel = ca && cb ? camelotRelation(ca, cb) : null;
        if (rel) s += rel.score + (rel.up === this.arc ? 0.7 : 0);
      }
      s += 2 - Math.abs(this.energyOf(t) - target) * 6;
      return s;
    };
    const first = ahead[0];
    let best = first, bs = score(first) + 0.75;                                       // the queue order wins unless something is clearly better
    for (const qi of ahead.slice(1)) { const s = score(qi); if (s > bs) { bs = s; best = qi; } }
    if (best !== first) {
      p.order.splice(p.order.indexOf(best), 1);
      p.order.splice(p.pos + 1, 0, best);
      p.emit('queue');
    }
  }

  // ---------------------------------------------------------------- planning (pure maths on the precomputed mix data)
  nextTrack() { const n = this.player.nextTrack(); return n && n.track !== this.player.track ? n.track : null; }

  /** @returns a plan: where to start the incoming song, at which speed, and what kind of transition to do. */
  makePlan(A, B, { quick = false } = {}) {
    const p = this.player, a = A.mix, b = B.mix, now = p.audio.currentTime, dur = p.duration || A.duration || 0, rA = p.audio.playbackRate || 1;
    const full = this.mode === 'full';
    const base = { A, B, at: performance.now(), quick, synced: false, type: 'fade', harm: null };
    const trimB = () => { const la = (a?.loud ?? null) + 20 * Math.log10(this.cur?.p.trim || 1), lb = b?.loud ?? null; return a?.loud != null && lb != null ? clamp(db(la - lb), 0.5, 2) : 1; };

    const plain = (note) => {
      const D = quick ? 4 : Math.min(full ? 10 : 8, Math.max(3, dur - now - 1));
      const startA = quick ? now + 0.3 : Math.max(now + 1.5, dur - D - 0.6);
      return { ...base, type: 'fade', note, L: 0, swap: 0, D, startA, cueB: Math.max(0, b ? this.firstBar(b, 240 / (b.bpm || 120)) : 0), rB: 1, lead: 0.2, trimB: trimB(), barA: 0 };
    };
    if (!a || !b || !a.bpm || !b.bpm) return plain('no beat data');
    const tempoA = a.bpm * rA, k = Math.round(Math.log2(tempoA / b.bpm)), be = b.bpm * Math.pow(2, k), rB = tempoA / be;
    if (rB < 0.88 || rB > 1.12) return plain('tempos too far apart');
    const barA = 240 / a.bpm, barB = 240 / be, wallBarA = barA / rA;
    const ca = a.keyConf >= 0.5 ? camelotOf(a.key) : '', cb = b.keyConf >= 0.5 ? camelotOf(b.key) : '';
    const harm = ca && cb ? { ...camelotRelation(ca, cb), from: ca, to: cb } : null;
    const clash = !!harm && harm.score < 0;

    let type = full ? 'blend' : 'smooth', L = full ? clamp(4 * Math.round(30 / wallBarA / 4), 8, 28) : 8, swap = Math.round(L / 2);
    let cueB = this.firstBar(b, barB), lead;
    // B's intro decides how long B plays under A before its bass takes over
    const introBars = Math.max(4, Math.round(((b.intro || 0) - cueB) / barB / 4) * 4);
    if (full) {
      swap = clamp(introBars, 4, Math.max(4, L - 4));
      if (clash) { type = 'cut'; L = 8; swap = 4; }
      else {
        const dropAt = (b.drops || []).find((d) => d - 8 * barB > 1);
        if (dropAt && this.energyOf(B) >= this.energyOf(A) - 0.15) {
          const sw = dropAt - 16 * barB > 1 ? 16 : 8;                       // switch drops: B's pre-drop plays under A, the drop lands on the swap
          type = 'drop'; swap = sw; L = sw + 4; cueB = dropAt - sw * barB;
        }
      }
    }
    if (quick) { type = 'cut'; L = 4; swap = 2; cueB = this.firstBar(b, barB); }

    // when to start: so that the bass swap lands where A's outro starts (full) / the fade ends near the end of A (smooth)
    const tmin = now + 1.2 + 1.5;
    let startA;
    if (quick) startA = this.barAfter(a, barA, now + 1.0);
    else if (type === 'smooth') startA = this.barAfter(a, barA, dur - 1.2 - L * barA - 0.01, true);
    else startA = a.out - swap * barA;
    if (!quick) while (startA < tmin) startA += barA;
    while (L > 4 && startA + L * barA > dur - 0.8) { L -= 4; swap = Math.min(swap, L - 2); }
    if (startA + L * barA > dur - 0.5) return plain('song too short to mix');
    lead = Math.min(1.5, Math.max(0, cueB / rB));
    return { ...base, synced: true, type, L, swap, startA, D: L * barA, cueB, rB, barA, barB, lead, k, harm, trimB: trimB(), note: harm ? harm.label : '' };
  }
  firstBar(m, bar) { return m.bar0 + Math.ceil(-m.bar0 / bar - 1e-6) * bar; }
  /** first bar line of `m` at / after time t (or at / before it when `floor`) */
  barAfter(m, bar, t, floor = false) { const n = (t - m.bar0) / bar; return m.bar0 + (floor ? Math.floor(n) : Math.ceil(n)) * bar; }

  // ---------------------------------------------------------------- the clock
  tick() {
    if (!this.ready || this.mode === 'off') return;
    const p = this.player, A = p.track;
    if (!A) return;
    this.level();
    if (this.tx) { this.runTx(); return; }
    this.easeBack();
    if (!p.playing || p.loading || p.repeat === 'one') return;
    this.autoOrder(A);
    const B = this.nextTrack();
    if (!B || this.failFor === B.id) { this.plan = null; return; }
    if (!this.plan || this.plan.B !== B || this.plan.A !== A || (!this.plan.quick && performance.now() - this.plan.at > 1500 && this.plan.startA - p.audio.currentTime > 8)) {
      const was = this.plan;
      this.plan = this.makePlan(A, B, { quick: !!(was && was.quick && was.A === A && was.B === B) });
      if (!was || was.B !== B || was.type !== this.plan.type) this.emitChange();
    }
    const pl = this.plan, ta = p.audio.currentTime;
    if (pl.startA - ta < 40) this.prepare(pl);
    if (ta >= pl.startA - pl.lead) this.begin(pl);
  }

  /** Load the incoming song into the idle deck ahead of time. */
  prepare(pl) {
    const n = this.idle, el = n.el, B = pl.B;
    if (el.dataset.tid === B.id) { try { el.playbackRate = pl.rB; } catch { /* ignore */ } return; }
    el.dataset.tid = B.id; el.dataset.since = String(performance.now());
    try { el.crossOrigin = new URL(B.url, location.href).origin === location.origin ? null : 'anonymous'; } catch { /* ignore */ }
    el.src = B.url; el.defaultPlaybackRate = pl.rB; el.preload = 'auto'; el.load(); el.playbackRate = pl.rB;
    this.loader.preload(B);
  }

  begin(pl) {
    const p = this.player, o = this.cur, n = this.idle, el = n.el, ta = p.audio.currentTime;
    if (el.dataset.tid !== pl.B.id || el.readyState < 2) {                 // not loaded yet: wait (and give up after a while)
      if (performance.now() - Number(el.dataset.since || performance.now()) > 20000) { this.failFor = pl.B.id; toast('Could not line up the next song, switching normally', 3000); this.plan = null; }
      return;
    }
    const tb = pl.cueB + ((ta - pl.startA) / (p.audio.playbackRate || 1)) * pl.rB;
    if (tb < -0.05) return;                                                 // too early for a song that cannot be pre-rolled
    n.p = { ...neutral(), cf: 0, trim: pl.trimB }; n.manual.clear(); n.apply(0.01);
    o.manual.clear();
    el.playbackRate = pl.rB;
    try { el.currentTime = Math.max(0, tb); } catch { /* not seekable yet */ }
    el.volume = p.audio.volume; el.muted = p.audio.muted;
    const started = el.play();
    started?.catch((e) => { if (this.tx) this.abort(); this.failFor = pl.B.id; toast(e.name === 'NotAllowedError' ? 'The browser blocked the second deck: tap play once more' : 'Could not start the next deck', 3000); });
    this.tx = { pl, o, n, handed: false, t0: performance.now(), forceFinish: false, rateBefore: p.audio.playbackRate };
    this.plan = pl;
    this.emitChange();
  }

  /** One step of a running transition (every 50 ms). */
  runTx() {
    const tx = this.tx, { pl, o, n } = tx, p = this.player;
    const ta = o.el.currentTime, rA = o.el.playbackRate || 1;                                      // the outgoing deck is the clock
    const playing = p.playing;
    for (const d of [o, n]) {                                                                      // pause / resume both decks together
      if (!playing && !d.el.paused) d.el.pause();
      else if (playing && d.el.paused && !d.el.ended && d.el.hasAttribute('src')) d.el.play().catch(() => {});
    }
    if (!playing) return;
    if (tx.forceFinish) { this.finishNow(); return; }
    const x = (ta - pl.startA) / (pl.barA || 1);                                                   // bars since the mix started
    const pr = clamp((ta - pl.startA) / pl.D, 0, 1);
    if (ta < pl.startA - pl.lead - 0.8) { this.abort(); return; }                                  // the user seeked back
    // phase lock: B should be exactly where A's beat grid says (tempo-matched, pitch preserved)
    const want = pl.cueB + ((ta - pl.startA) / rA) * pl.rB, err = n.el.currentTime - want;
    if (Math.abs(err) > 0.4) { try { n.el.currentTime = Math.max(0, want); } catch { /* ignore */ } }
    else n.el.playbackRate = pl.rB * (1 - clamp(err * 0.8, -0.04, 0.04) * (Math.abs(err) < 0.004 ? 0 : 1));
    this.automate(pl, x, pr, o, n);
    if (!tx.handed && (pl.synced ? x >= pl.swap + 1 : pr >= 0.6)) this.handover();
    if (pr >= 1 || ta >= (o.el.duration || 1e9) - 0.05) this.finish();
  }

  /** The knob movements of a transition. x = bars since the start, pr = 0..1 over the whole mix. */
  automate(pl, x, pr, o, n) {
    const set = (d, k, v) => { if (!d.manual.has(k)) d.p[k] = v; };
    if (!pl.synced || pl.type === 'smooth' || pl.type === 'fade') {                     // equal-power crossfade, nothing else touched
      const u = smooth(pr);
      set(o, 'cf', Math.cos(u * Math.PI / 2)); set(n, 'cf', Math.sin(u * Math.PI / 2));
      if (!pl.synced) { set(o, 'lp', logLerp(20000, 5000, ramp(pr, 0.4, 1))); set(n, 'hp', logLerp(500, 20, ramp(pr, 0, 0.5))); }
    } else {
      const L = pl.L, sw = pl.swap, e = 0.12;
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
  /** The mix is over: the outgoing deck stops, the incoming one is the only one left and returns to normal speed. */
  finish() {
    const tx = this.tx;
    if (!tx) return;
    if (!tx.handed) this.handover();
    const { o, n } = tx;
    o.el.pause(); o.el.removeAttribute('src'); delete o.el.dataset.tid; o.el.defaultPlaybackRate = 1; o.el.load();   // (a new song loaded into it later must start at normal speed)
    o.reset(0); o.rateManual = false; n.rateManual = false; n.el.defaultPlaybackRate = 1;
    n.p = { ...neutral(), trim: n.p.trim }; n.manual.clear(); n.apply(0.2);
    this.tx = null; this.plan = null; this.ref = this.rms || this.ref;
    this.emitChange();
  }
  finishNow() { if (this.tx) this.finish(); }
  /** The user changed song or seeked away: stop the incoming deck and put everything back. */
  abort() {
    const tx = this.tx;
    if (!tx) return;
    tx.n.el.pause(); tx.n.el.removeAttribute('src'); delete tx.n.el.dataset.tid; tx.n.el.defaultPlaybackRate = 1; tx.n.el.load();
    this.tx = null; this.plan = null;
    this.neutralize();
    this.emitChange();
  }
  cancel() { for (const d of this.decks) d.rateManual = false; if (this.tx && !this.tx.handed) this.abort(); else if (this.tx) this.finish(); this.plan = null; this.lastOrderFor = null; this.failFor = null; if (this.ready) { const n = this.idle; if (n && !n.el.paused) { n.el.pause(); } } }

  /** "Next" while DJ mode is on: a short beat-synced transition at the next bar line. Pressing it again during the mix finishes it. */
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
  /** Songs that were sped up / slowed down to match go back to their natural tempo, and level trims relax to 1. */
  easeBack() {
    const cur = this.cur, el = this.player.audio;
    if (!cur) return;
    if (!cur.rateManual && Math.abs(el.playbackRate - 1) > 0.002) el.playbackRate += (1 - el.playbackRate) * 0.012;
    else if (!cur.rateManual && el.playbackRate !== 1) el.playbackRate = 1;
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
    if (this.tx) this.tx.pl.rB = rate;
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
    const t = { smooth: 'synced crossfade', blend: 'bass-swap blend', drop: 'drop swap', cut: 'quick cut', fade: 'crossfade' }[pl.type];
    bits.push(`${t}${pl.L ? `, ${pl.L} bars` : ''}`);
    if (pl.synced && pl.B.mix && pl.A.mix) bits.push(`${Math.round(pl.A.mix.bpm * (this.player.audio.playbackRate || 1))} → ${Math.round(pl.B.mix.bpm * Math.pow(2, pl.k) * pl.rB)} BPM`);
    if (pl.harm) bits.push(`${pl.harm.from} → ${pl.harm.to} ${pl.harm.label}`);
    if (pl.note) bits.push(pl.note);
    if (tx) bits.push('mixing now');
    return bits.join(' · ');
  }
}
