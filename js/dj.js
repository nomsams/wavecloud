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
import { wantsJerk, jerkState } from './jerks.js';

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
/**
 * The shared tempo glide. x = bars since the start of the mix (negative: before it). A (the song that is leaving) is stretched from its own
 * tempo to the tempo of the next song, starting `pre` bars BEFORE the mix and ending `ge` bars into it, i.e. before the kicks of the next song
 * are heard. Time stretching smears kicks, so a song must never play on at a changed speed: the next song arrives at exactly its own speed.
 */
const glideG = (pl, x) => (pl.glide ? ease(clamp((x + pl.pre) / Math.max(0.25, pl.pre + pl.ge), 0, 1)) : 0);

class Ticker {
  constructor(fn, ms) {
    this.fn = fn; this.ms = ms;
    try {
      const src = `let id=setInterval(()=>postMessage(0),${ms});onmessage=(e)=>{clearInterval(id);id=setInterval(()=>postMessage(0),e.data)}`;
      this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      this.worker.onmessage = () => this.fn();
      this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; this.timer = setInterval(fn, this.ms); };
    } catch { this.timer = setInterval(fn, ms); }
  }
  /** Slow down while nothing is about to happen (saves battery), speed up for a mix. */
  setPeriod(ms) {
    if (ms === this.ms) return;
    this.ms = ms;
    if (this.worker) this.worker.postMessage(ms); else { clearInterval(this.timer); this.timer = setInterval(this.fn, ms); }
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
    // echo unit (echo-out): a darkening feedback delay fed after the EQ and returned straight to the bus, so the echoes carry on after the song has left
    const snd = this.snd = ctx.createGain(), dl = this.dl = ctx.createDelay(2), fb = ctx.createGain(), tone = bq('lowpass', 3000, 0.5), ret = ctx.createGain();
    snd.gain.value = 0; fb.gain.value = 0.56; ret.gain.value = 0.85; dl.delayTime.value = 0.4;
    this.hi.connect(snd); snd.connect(dl); dl.connect(tone); tone.connect(fb); fb.connect(dl); tone.connect(ret); ret.connect(bus);
    this.p = neutral(); this.manual = new Set(); this.rateManual = false;
    try { el.preservesPitch = true; el.webkitPreservesPitch = true; el.mozPreservesPitch = true; } catch { /* old browsers */ }
  }
  /** Move the audio nodes to the values in `p` (smoothed, so there are no clicks). */
  apply(tc = 0.04) {
    const t = this.ctx.currentTime, p = this.p, set = (prm, v) => prm.setTargetAtTime(v, t, tc);
    set(this.hp.frequency, p.hp); set(this.lp.frequency, p.lp);
    // resonance builds up towards the ends of a filter sweep (the Q of these filters is in dB: up to +3 dB)
    set(this.hp.Q, 0.7 + 2.3 * Math.min(1, Math.max(0, (Math.log(Math.max(20, p.hp) / 20) / Math.log(300) - 0.45) / 0.4)));
    set(this.lp.Q, 0.7 + 2.3 * Math.min(1, Math.max(0, (Math.log(20000 / Math.max(300, p.lp)) / Math.log(50) - 0.45) / 0.4)));
    set(this.lo.gain, p.lo); set(this.mi.gain, p.mi); set(this.hi.gain, p.hi);
    set(this.trim.gain, p.trim); set(this.vol.gain, p.vol); set(this.cf.gain, p.cf);
  }
  /** echo-out: open / close the send; sec = time between the echoes (set while closed) */
  echo(on, sec) { const t = this.ctx.currentTime; if (on) this.dl.delayTime.setValueAtTime(Math.min(1.9, Math.max(0.05, sec)), t); this.snd.gain.setTargetAtTime(on ? 1 : 0, t, 0.004); }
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
    this.style = Prefs.get('djStyle') || 'wave'; this.length = Prefs.get('djLength') || 'normal'; this.endless = Prefs.get('djEndless') !== false;
    this.set = []; this.ramp = null; this.lastLev = 1; this.lastTick = 0; this.sync = { err: 0, T: 0, x: 0 };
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
  setStyle(v) { this.style = v; Prefs.set('djStyle', v); this.lastOrderFor = null; this.plan = null; this.emitChange(); }
  setLength(v) { this.length = v; Prefs.set('djLength', v); this.plan = null; this.emitChange(); }
  setEndless(on) { this.endless = !!on; Prefs.set('djEndless', this.endless); this.lastOrderFor = null; this.emitChange(); }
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
    const m = t.mix, tt = this.taste || {};
    const ok = m ? (m.ok ?? (m.res == null ? 0.7 : m.res <= 40 ? 0.8 : 0.5)) : 0;                    // how much the beat grid can be trusted
    return {
      t, m, bpm: m?.bpm || 0, cam: m && m.keyConf >= 0.5 ? camelotOf(m.key) : '', kc: m?.keyConf || 0, e: this.energyOf(t), art: (t.artist || '').toLowerCase(),
      ok, tail: m && t.duration ? t.duration - m.out : 30, fav: !!tt.likes?.has(t.id), skip: this.skipScore(t.id), rec: tt.recent?.get(t.id) ?? -1,
    };
  }
  /** Quick skips of a song (Next within 25 s) count against it; the effect halves every 3 days. */
  skipScore(id) {
    const e = Prefs.get('taste')?.[id];
    return e ? e.s * Math.pow(0.5, (Date.now() - e.t) / (3 * 864e5)) : 0;
  }
  noteSkip(track) {
    if (!track || track.local) return;
    const all = { ...(Prefs.get('taste') || {}) };
    all[track.id] = { s: this.skipScore(track.id) + 1, t: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > 300) for (const k of keys.sort((x, y) => all[x].t - all[y].t).slice(0, keys.length - 300)) delete all[k];
    Prefs.set('taste', all);
  }
  /** Things about you that steer the order: liked songs, what played recently (the app already keeps that list). */
  loadTaste() { this.taste = { likes: new Set(Prefs.get('likes') || []), recent: new Map((Prefs.get('recent') || []).map((id, i) => [id, i])) }; }
  /** How well does B follow A? (higher = better). dir: +1 while the set builds energy, -1 while it relaxes. target: the energy wanted next. */
  pairScore(a, b, dir, target) {
    let s = 0;
    if (a.m && b.m) {
      const k = Math.round(Math.log2(a.bpm / b.bpm)), gap = Math.abs(a.bpm / (b.bpm * Math.pow(2, k)) - 1);     // half / double time counts as the same tempo
      const trend = (b.bpm * Math.pow(2, k)) / a.bpm - 1;
      if (dir && Math.abs(trend) > 0.015 && Math.abs(trend) < 0.1) s += Math.sign(trend) === dir ? 0.4 : -0.2;    // tempo follows the energy: faster while it builds
      const trust = Math.min(a.ok, b.ok);
      s += trust >= 0.6 ? 0.5 : trust >= 0.4 ? 0 : -1.8;                                                        // an unsure beat grid only gets a plain fade
      if (a.tail < 12 && a.m.tk !== 'm') s -= 1;                                                                                  // no outro to mix in
      s += gap <= 0.015 ? 2.5 : gap <= 0.06 ? 2.5 * (1 - (gap - 0.015) / 0.045) : gap <= MAX_RATE_GAP ? -3 * ((gap - 0.06) / 0.04) : -4 - Math.min(6, (gap - MAX_RATE_GAP) * 20);   // beyond +-10 % there is only a plain fade: avoid
      const rel = a.cam && b.cam ? camelotRelation(a.cam, b.cam) : null;
      if (rel) { const conf = Math.min(1, Math.min(a.kc, b.kc) / 0.7); s += rel.score * conf + (rel.up === dir && rel.score > 0 ? 0.8 : 0); }
      else s += 0.4;                                                                                                  // unknown key: neither good nor bad
    } else s -= 1.5;                                                                                                  // no beat data: only a plain crossfade
    s += 2 - Math.abs(b.e - target) * 6;
    s += (b.fav ? 0.7 : 0) - Math.min(3, b.skip) * 1.2 - (b.rec >= 0 ? 1.5 * (1 - b.rec / 20) : 0);                    // taste: likes, quick skips, just played
    if (a.art && a.art === b.art) s -= 0.4;                                                                           // not the same artist twice in a row
    return s;
  }
  /**
   * Plan the next songs of the queue as one path through the circle of fifths: a beam search over the songs that are queued after
   * the current one. Each step is scored on key (Camelot), tempo and an energy arc that builds up and then comes back down.
   * Returns queue indices in the order they should be played.
   */
  planSet(A, idxs, H) {
    const q = this.player.queue;
    return this.planPath(this.info(A), idxs.map((qi) => ({ qi, i: this.info(q[qi]) })), H);
  }
  /** Energy direction after a song: 'wave' builds up and comes back down, 'rising' keeps building, 'steady' stays level. */
  nextDir(dir, e) {
    if (this.style === 'steady') return 0;
    if (this.style === 'rising') return 1;
    return e >= 0.78 ? -1 : e <= 0.3 ? 1 : dir || 1;
  }
  /** Beam search for the best order of H songs out of cand = [{ qi: id, i: info }], starting after the song a0. */
  planPath(a0, cand, H) {
    const W = 8;
    let beams = [{ path: [], used: new Set(), last: a0, dir: this.nextDir(this.arc, a0.e), score: 0 }];
    for (let step = 0; step < H; step++) {
      const next = [];
      for (const bm of beams) {
        const target = clamp(bm.last.e + bm.dir * 0.1, 0.08, 0.95);
        const scored = [];
        for (const c of cand) if (!bm.used.has(c.qi)) scored.push({ c, s: this.pairScore(bm.last, c.i, bm.dir, target) });
        scored.sort((x, y) => y.s - x.s);
        for (const { c, s } of scored.slice(0, 6)) {
          const dir = this.nextDir(bm.dir, c.i.e);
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
    this.loadTaste();
    if (p.pinned === A) p.pinned = null;
    const all = p.order.slice(p.pos + 1, p.pos + 37);
    const pin = p.pinned && all.length && p.queue[all[0]] === p.pinned;                        // "Play next" stays next
    const head = pin ? [all[0]] : [], ahead = pin ? all.slice(1) : all, start = pin ? p.pinned : A;
    if (ahead.length >= 2) {
      const path = this.planSet(start, ahead, Math.min(8, ahead.length));
      const inPath = new Set(path), merged = [...head, ...path, ...ahead.filter((qi) => !inPath.has(qi))];
      if (merged.some((qi, i) => qi !== all[i])) { p.order.splice(p.pos + 1, all.length, ...merged); p.emit('queue'); }
    }
    if (this.endless && p.repeat === 'off' && all.length < 4) this.fillFromLibrary(A);
    this.set = p.order.slice(p.pos + 1, p.pos + 9).map((qi) => p.queue[qi]);
    this.emitChange();
  }
  /** The queue is running out: add songs from the library that follow on well (key, tempo, energy) and were not played recently. */
  fillFromLibrary(A) {
    const p = this.player, tt = this.taste;
    const queued = new Set(p.order.slice(p.pos).map((qi) => p.queue[qi].id));
    const lastQi = p.order.length > p.pos + 1 ? p.order[p.order.length - 1] : -1, last = lastQi >= 0 ? p.queue[lastQi] : A;
    const li = this.info(last), pool = [];
    for (const t of this.library()) {
      if (!t.mix || t.local || queued.has(t.id) || (tt.recent.get(t.id) ?? 99) < 10) continue;
      const i = this.info(t);
      pool.push({ qi: t.id, i, s: this.pairScore(li, i, this.arc, clamp(li.e + this.arc * 0.1, 0.08, 0.95)), t });
    }
    if (!pool.length) return;
    pool.sort((x, y) => y.s - x.s);
    const path = this.planPath(li, pool.slice(0, 60), 6), byId = new Map(pool.map((c) => [c.qi, c.t]));
    for (const id of path) { p.queue.push(byId.get(id)); p.order.push(p.queue.length - 1); }
    if (path.length) p.emit('queue');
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
      const D = quick ? 3.5 : clamp(full ? 14 : 10, 3, Math.max(3, dur - now - 1.5));
      const startA = quick ? now + 0.2 : Math.max(now + 1.5, dur - D - 0.8);
      return { ...base, type: 'fade', note, D, startA, cueB: 0, rB: 1, lead: 0.2, trimB: trimB() };
    };
    if (!a || !b || !a.bpm || !b.bpm) return plain('no beat data');
    const pg = this.pg && this.pg.A === A.id && this.pg.B === B.id ? this.pg : null;       // the tempo glide before the mix has started: keep its start tempo
    const tempoA = pg ? pg.T0 : a.bpm * rA, k = Math.round(Math.log2(tempoA / b.bpm)), f2 = Math.pow(2, k), be = b.bpm * f2, ratio = tempoA / be;
    if (Math.abs(ratio - 1) > MAX_RATE_GAP) return plain('tempos too far apart');
    const gA = gridOf(a, 'out'), gB = gridOf(b, 'in'), barA = 4 * gA.P;
    const ca = a.keyConf >= 0.5 ? camelotOf(a.key) : '', cb = b.keyConf >= 0.5 ? camelotOf(b.key) : '';
    const harm = ca && cb ? { ...camelotRelation(ca, cb), from: ca, to: cb } : null;
    const clash = !!harm && harm.score < 0;
    const pos = (g, t) => (t - g.o) / g.P;                         // beats since the grid anchor
    const common = { synced: true, k, f2, harm, glide: Math.abs(ratio - 1) > 0.004, T0: tempoA, T1: be, gA, gB, trimB: trimB(), note: harm ? harm.label : '', rB: tempoA / be, barA };
    const firstB = Math.ceil(pos(gB, 0) / 4 - 1e-6) * 4;           // B's first bar line (in B's own beats)
    const trust = Math.min(a.ok ?? 0.7, b.ok ?? 0.7);
    if (trust < 0.35) return plain('beat grid unsure: plain fade');

    if (quick) {                                                   // "Next": a short beat-synced blend that starts on the next beat
      const n0 = Math.ceil(pos(gA, now + 0.4)), startA = gA.o + n0 * gA.P, phase = ((n0 % 4) + 4) % 4;
      const nB0 = firstB + phase / f2;                                                  // B's first bar line, plus the same place in the bar
      const cueB = gB.o + nB0 * gB.P;
      return { ...base, ...common, type: 'quick', pre: 0, ge: 1.5, L: 2, sw: 1, startA, nA0: n0, nB0, cueB, lead: clamp(cueB, 0, 0.8), D: (2 * barA) / rA };
    }

    // ---- the structure of both songs decides the technique
    const aTail = a.tk || 'o', bIk = b.ik || 'd', melt = aTail === 'm' && bIk === 'm';
    const preFor = (startA, n) => (pg ? pg.pre : Math.max(0, Math.min(n, (startA - now) / barA - 0.5)));
    if (aTail !== 'o' && !melt) {                                  // the last drop ends in a melodic part (or the song just ends): there are no bars to blend into -> CUT
      const dropB = (b.drops || []).find((d) => d > 12 * (240 / be)), dropOk = dropB != null && this.energyOf(B) >= this.energyOf(A) - 0.2;
      const swc = dropOk ? 2 : 1, nSw = dropOk ? Math.round(pos(gB, dropB) / 4) * 4 : firstB + 4 / f2;       // B's drop (or its first bar) lands on the cut
      let sN = Math.round(pos(gA, a.out) / 4) * 4 - swc * 4;
      while (gA.o + sN * gA.P < now + 3.5) sN += 4;
      if (sN + swc * 4 + 4 <= (dur - 1.0 - gA.o) / gA.P) {
        const nB0c = Math.max(nSw - (swc * 4) / f2, firstB), cueBc = gB.o + nB0c * gB.P, sA = gA.o + sN * gA.P;
        return { ...base, ...common, type: 'cut', L: swc + 1, sw: swc, startA: sA, nA0: sN, nB0: nB0c, cueB: cueBc, lead: clamp(cueBc / (tempoA / be), 0, 1.5), D: (swc + 1) * barA, pre: preFor(sA, 12), ge: 0, echo: (Prefs.get('autoStyle') || 'varied') === 'smooth' ? 0 : 'cut' };
      }
    }

    // ---- where does the mix start? The swap lands where A's outro starts; B's intro (or its drop) ends at the same moment.
    const swMax = { short: 8, normal: 16, long: 24 }[this.length] || 16;               // the mix length setting
    let Rmax = this.length === 'short' ? 8 : 16;
    let type = full ? 'blend' : 'smooth', sw = full ? swMax : Math.min(8, swMax), nSwapB = Math.round(pos(gB, b.intro ?? gB.o) / 4) * 4;
    if (clash) { sw = 4; Rmax = 4; }                                                    // clashing keys: only a short blend
    else if (harm && harm.score < 2.5) { sw = Math.min(sw, 8); Rmax = Math.min(Rmax, 8); }   // so-so keys: keep the overlap short
    if (full && !clash) {
      const dropAt = (b.drops || []).find((d) => d > 12 * (240 / be));
      if (dropAt != null && this.energyOf(B) >= this.energyOf(A) - 0.15) {              // switch drops: the drop of B lands on the swap
        const nDrop = Math.round(pos(gB, dropAt) / 4) * 4;
        for (const s of [24, 16, 8]) if (s <= sw && nDrop - (s * 4) / f2 >= firstB) { type = 'drop'; sw = s; nSwapB = nDrop; break; }
      }
    }
    if (melt) { type = 'smooth'; sw = Math.min(sw, 4); }                                // melody into melody: a soft crossfade
    else if (type === 'blend') {
      if (bIk === 'd') sw = Math.min(sw, 8);                                            // two drum parts at once: keep the overlap short
      else { const mx = Math.floor(((nSwapB - firstB) * f2) / 16) * 4; if (mx >= 4) sw = Math.min(sw, mx); }   // B starts with a melody: it plays over A's outro, up to where its intro ends
    }
    const wallBar = barA / rA;
    if (sw * wallBar * 2 > 75) sw = 8;                                                  // very slow songs: keep the whole mix near a minute
    const nOut = Math.round(pos(gA, a.out) / 4) * 4;                                    // A's outro start, on A's own grid (beats)
    const tmin = now + 3.5, endT = dur - 1.0;                                           // time to line the next song up; A must still play when the mix ends
    let startN, R;
    for (;;) {
      startN = nOut - sw * 4;
      while (gA.o + startN * gA.P < tmin) startN += 4;                                  // too late for the ideal start: swap a bit later in the outro
      R = Math.min(Rmax, Math.floor((endT - (gA.o + (startN + sw * 4) * gA.P)) / barA / 4) * 4);
      if (R >= 4 || sw <= 4) break;
      sw -= 4;
    }
    if (R < 4) return plain('song too short to mix');
    if (type === 'smooth') R = Math.min(R, melt ? 4 : 8);
    const L = sw + R, startA = gA.o + startN * gA.P;
    const nB0 = Math.max(nSwapB - (sw * 4) / f2, firstB);                               // B is cued so that its intro / pre-drop ends at the swap
    const cueB = gB.o + nB0 * gB.P;
    return { ...base, ...common, type, L, sw, startA, nA0: startN, nB0, cueB, lead: clamp(cueB / (tempoA / be), 0, 1.5), D: L * barA, melodic: bIk === 'm' && type === 'blend', pre: preFor(startA, 6), ge: 0.5 * sw,
      jerk: wantsJerk(Prefs.get('autoStyle') || 'varied', type, sw, clash || bIk === 'm'), pat: Math.floor(Math.random() * 3), echo: type === 'blend' && (Prefs.get('autoStyle') || 'varied') !== 'smooth' && Math.random() < 0.4 ? 'end' : 0 };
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
    this.level(dt);
    if (this.tx) { this.ticker?.setPeriod(50); this.runTx(dt); return; }
    if (!this.preOn) this.easeBack(dt);
    this.preOn = false;
    if (!p.playing || p.loading || p.repeat === 'one') { this.ticker?.setPeriod(400); return; }
    this.autoOrder(A);
    const B = this.nextTrack();
    if (!B || this.failFor === B.id) { this.plan = null; this.ticker?.setPeriod(400); return; }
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
    const far = pl.startA - ta;
    let period = pl.quick || far < 12 ? 50 : far < 45 ? 200 : 400;                        // nothing to do for a while: wake up less often
    if (pl.synced && pl.glide && !pl.quick && pl.pre > 0 && this.cur && !this.cur.rateManual) {      // the tempo glide starts BEFORE the mix, while A plays alone
      const xp = ((ta - pl.gA.o) / pl.gA.P - pl.nA0) / 4;
      if (xp >= -pl.pre && xp < 0) {
        if (!this.pg || this.pg.A !== A.id || this.pg.B !== B.id) this.pg = { A: A.id, B: B.id, T0: pl.T0, pre: pl.pre };
        p.audio.playbackRate = Math.round((lerp(pl.T0, pl.T1, glideG(pl, xp)) / A.mix.bpm) * 10000) / 10000;
        this.ramp = null; this.preOn = true; period = Math.min(period, 100);
      }
    }
    this.ticker?.setPeriod(period);
    if (far < 40) this.prepare(pl);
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
    if (!tx.handed && (pl.synced ? x >= pl.sw + (pl.type === 'cut' ? 0.3 : 1) : pr >= 0.6)) this.handover();
    if (pr >= 1 || ta >= (o.el.duration || 1e9) - 0.05) this.finish();
  }

  /** Shared tempo glide (both decks) and the phase lock of B onto A's beats. */
  control(pl, tx, x, ta, dt) {
    const { o, n } = tx;
    const bpmA = pl.A.mix.bpm, rNow = o.el.playbackRate, rWant = lerp(pl.T0, pl.T1, glideG(pl, x)) / bpmA;
    const rA = o.rateManual ? rNow : rNow + clamp(rWant - rNow, -0.015 * dt, 0.015 * dt);          // never a sudden speed jump: at most 1.5 % per second
    const T = rA * bpmA;
    if (!o.rateManual) o.el.playbackRate = Math.round(rA * 10000) / 10000;                         // A follows the shared tempo (pitch is kept)
    const nel = n.el, want = this.wantB(pl, ta), settled = !nel.seeking && nel.readyState >= 3 && !nel.paused;
    let corr = 0;
    if (settled && !n.rateManual) {
      const e = nel.currentTime - want;                                                            // seconds B is ahead (+) or behind (-)
      const now = performance.now();
      this.sync = { err: e, T, x };
      const lockOn = x < pl.sw + 0.5;                                                              // after the swap only B is heard: leave its speed alone
      if (Math.abs(e) > 0.35 || (Math.abs(e) > 0.1 && n.p.cf < 0.2 && now - tx.lastSeek > 1500)) {
        try { nel.currentTime = Math.max(0, want + 0.03); } catch { /* ignore */ }
        tx.lastSeek = now; tx.I = 0; tx.ef = 0;
      } else {
        tx.ef += (e - tx.ef) * Math.min(1, dt / 0.4);                                              // the clock readings are a little jittery: smooth them
        tx.I = clamp(tx.I + tx.ef * dt, -0.12, 0.12);
        corr = !lockOn || Math.abs(tx.ef) < 0.006 ? 0 : clamp(0.6 * tx.ef + 0.12 * tx.I, -0.012, 0.012);   // P + I; at most 1.2 % speed change, none for errors under 6 ms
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
      if (!pl.synced) {
        set(o, 'lp', logLerp(20000, 3500, ramp(pr, 0.35, 1))); set(o, 'hp', logLerp(20, 260, ramp(pr, 0.5, 1)));
        set(n, 'hp', logLerp(700, 20, ramp(pr, 0, 0.55))); set(n, 'lp', logLerp(5000, 20000, ramp(pr, 0, 0.7)));
        set(o, 'lo', lerp(0, -16, ramp(pr, 0.3, 0.7))); set(n, 'lo', lerp(-16, 0, ramp(pr, 0.35, 0.8)));            // the bass changes hands, never two at once
      }
      else {
        set(n, 'lo', lerp(-14, 0, ramp(x, pl.L * 0.35, pl.L * 0.6))); set(o, 'lo', lerp(0, -14, ramp(x, pl.L * 0.4, pl.L * 0.65)));    // bass handed over in the middle
        set(n, 'hp', logLerp(250, 20, ramp(pr, 0, 0.4)));
      }
    } else if (pl.type === 'cut') {                                                     // drop -> melodic part: B builds up filtered, then a clean cut on the bar line
      const sw = pl.sw, h = 0.12, cut = ramp(x, sw - h / 2, sw + h / 2);
      set(n, 'cf', lerp(0.8 * ramp(x, 0, sw), 1, cut)); set(o, 'cf', Math.cos(ramp(x, sw, sw + 0.7) * Math.PI / 2));
      set(n, 'hp', logLerp(1500, 20, cut)); set(n, 'lo', lerp(KILL, 0, cut)); set(o, 'lo', lerp(0, KILL, cut));
      set(o, 'lp', logLerp(20000, 1500, ramp(x, sw, sw + 0.6)));
    } else if (pl.type === 'quick') {
      const u = ramp(x, 0, 1.7);
      set(o, 'cf', Math.cos(u * Math.PI / 2)); set(n, 'cf', Math.sin(u * Math.PI / 2));
      const s = ramp(x, 0.3, 0.9);
      set(n, 'lo', lerp(-24, 0, s)); set(o, 'lo', lerp(0, -24, s));
      set(n, 'hp', logLerp(400, 20, ramp(x, 0, 0.9)));
    } else {
      const L = pl.L, sw = pl.sw, e = 0.14;
      // crossfader: B comes up until the swap (full at the half way point of the fader), then A is faded out
      let u = x < sw ? 0.5 * ramp(x, 0, sw) : 0.5 + 0.5 * ramp(x, sw, L);
      const jk = pl.jerk ? jerkState(x * 4, sw * 4, L * 4, pl.pat) : null;                // bass swap with jerks (js/jerks.js)
      if (jk) u = clamp(u + (jk.stab ? 0.12 : 0) - (jk.back ? 0.1 : 0), 0, 1);
      set(o, 'cf', Math.min(1, 2 * (1 - u))); set(n, 'cf', Math.min(1, 2 * u));
      set(o, 'vol', 1 - 0.18 * ramp(x, 0, sw));                                          // A slightly down while B comes in
      const s = jk ? ramp(x, sw - 0.02, sw + 0.02) : ramp(x, sw - e, sw + e);            // the bass swap (sudden when it comes with jerks)
      let loN = lerp(KILL, 0, s), loO = lerp(0, KILL, s);
      if (jk && jk.stab) { loN = 1; loO = -30; }                                         // B grabs the bass for a moment
      if (jk && jk.back) { loO = 0; loN = -30; }                                         // A takes it back after the drop
      set(n, 'lo', loN); set(o, 'lo', loO);
      set(n, 'mi', lerp(pl.melodic ? -3 : -9, 0, ramp(x, 0, sw)));
      set(o, 'mi', pl.melodic ? lerp(0, -4, ramp(x, 0, sw * 0.5)) - 2 * ramp(x, sw, L) : lerp(0, -5, ramp(x, sw, L)));        // B's melody gets room over A's outro
      set(n, 'hp', jk && (jk.stab || x >= sw) ? 20 : logLerp(pl.melodic ? 260 : 1000, 20, ramp(x, sw * 0.25, sw)));   // B comes in on the highs and opens downwards (fully open on a jerk)
      set(o, 'lp', logLerp(20000, 4000, ramp(x, sw, L)));                                // A washes out
      set(o, 'hi', lerp(0, -6, ramp(x, sw, L)));
    }
    if (pl.echo && pl.synced) {                                                         // echo-out: dotted eighth echoes of the song that leaves
      const open = pl.echo === 'cut' ? x >= pl.sw - 0.03 && x < pl.sw + 0.3 : x >= pl.L - 0.5 && x < pl.L - 0.02;
      if (open !== !!pl._es) { pl._es = open; o.echo(open, (0.75 * 60) / Math.max(60, pl.A.mix.bpm * (o.el.playbackRate || 1))); }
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
    o.reset(0); o.echo(false); o.rateManual = false; n.rateManual = false; n.el.defaultPlaybackRate = 1;
    n.p = { ...neutral(), trim: n.p.trim }; n.manual.clear(); n.apply(0.2);
    if (Math.abs(n.el.playbackRate - 1) < 0.0015) n.el.playbackRate = 1; else this.startRamp(n.el);
    this.tx = null; this.plan = null; this.pg = null; this.ref = this.rms || this.ref;
    this.emitChange();
  }
  /** The user changed song or seeked away: stop the incoming deck and put everything back. */
  abort() {
    const tx = this.tx;
    if (!tx) return;
    tx.n.el.pause(); tx.n.el.removeAttribute('src'); delete tx.n.el.dataset.tid; tx.n.el.defaultPlaybackRate = 1; tx.n.el.load();
    const c = this.cur; if (c && !c.rateManual && Math.abs(c.el.playbackRate - 1) > 0.0015) this.startRamp(c.el);
    this.tx = null; this.plan = null; this.pg = null;
    this.neutralize();
    this.emitChange();
  }
  cancel() {
    for (const d of this.decks) d.rateManual = false;
    this.ramp = null;
    if (this.tx && !this.tx.handed) this.abort(); else if (this.tx) this.finish();
    this.ramp = null;                                                        // (a new song is being loaded: it starts at normal speed)
    this.plan = null; this.pg = null; this.lastOrderFor = null; this.failFor = null;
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
   * within a few seconds (a cosine glide of 2.5-7 s): time stretching smears kicks, so a stretched song must not play on for long.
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
      const dur = clamp(Math.abs(r.from - 1) * 300, 2.5, 7);
      r.u = Math.min(1, r.u + dt / dur);
      el.playbackRate = r.u >= 1 ? 1 : 1 + (r.from - 1) * (0.5 + 0.5 * Math.cos(Math.PI * r.u));
      if (r.u >= 1) this.ramp = null;
    }
    if (Math.abs(cur.p.trim - 1) > 0.01) { cur.p.trim += (1 - cur.p.trim) * 0.01; cur.apply(0.1); }
  }

  /** The master level tracker: remembers how loud the music was before a mix and keeps the sum at that level. */
  level(dt = 0.05) {
    const tap = this.tap, ctx = this.player.ctx;
    if (!tap || !ctx) return;
    tap.getFloatTimeDomainData(this.buf);
    let s = 0; for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    const r = Math.sqrt(s / this.buf.length), k = (tau) => 1 - Math.exp(-dt / tau);   // (time constants, so the result does not depend on how often this runs)
    this.rms += (r - this.rms) * k(0.4);
    if (this.tx) {                                                           // mixing: pull the sum back to the reference level
      if (this.ref > 0.004 && this.rms > 0.004) this.lev = clamp(this.lev * Math.pow(this.ref / this.rms, 0.08 * (dt / 0.05)), 0.45, 1.1);
    } else {
      if (this.player.playing && this.rms > 0.01) this.ref = this.ref ? this.ref + (this.rms - this.ref) * k(1.6) : this.rms;
      this.lev += (1 - this.lev) * k(3.3);                                  // after the mix the leveler relaxes
    }
    if (Math.abs(this.lev - this.lastLev) > 0.002) { this.lastLev = this.lev; this.levNode.gain.setTargetAtTime(this.lev, ctx.currentTime, 0.2); }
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
    const t = { smooth: 'synced crossfade', blend: 'bass-swap blend', cut: 'cut after the drop', drop: 'drop swap', quick: 'quick synced blend', fade: 'crossfade' }[pl.type];
    bits.push(`${t}${pl.melodic ? ' (melody over the outro)' : ''}${pl.L ? `, ${pl.L} bars` : ''}`);
    if (pl.synced && pl.B.mix && pl.A.mix) bits.push(`${Math.round(pl.T0)} → ${Math.round(pl.T1)} BPM${pl.glide ? ' (tempo glides)' : ''}`);
    if (pl.harm) bits.push(`${pl.harm.from} → ${pl.harm.to} ${pl.harm.label}`);
    if (pl.note && !pl.harm) bits.push(pl.note);
    if (tx) bits.push(`mixing now · sync ${Math.abs(this.sync.err * 1000).toFixed(0)} ms`);
    return bits.join(' · ');
  }
}
