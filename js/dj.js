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
import { read, write } from './mixedit.js';
import { shiftOf, loopBuffer } from './mixloop.js';
import { camelotOf, clamp, toast } from './util.js';
import { planMix, mixCurves, harmonyRel, camelotRelation, tempoAt, ramp, logLerp, MAX_RATE_GAP, liveDrift } from './automix.js';
import { FlyDJ, FLIES } from './flydj.js';
export { camelotRelation, harmonyRel, FLIES };

const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/** Neutral settings of a deck; lo / mi / hi are dB. */
const neutral = () => ({ vol: 1, lo: 0, mi: 0, hi: 0, hp: 20, lp: 20000, trim: 1, cf: 1 });

/** A clock that keeps running when the page is hidden or the screen is off (timers of a hidden page are throttled, a worker's are not). */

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

export const KEYLOCK_DELAY = 0.036;                     // how much later (s) the sound leaves a deck with the pitch lock (the D of the worklet)
export const keylockNode = (ctx) => new AudioWorkletNode(ctx, 'keylock', { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2] });
/** the pitch lock (keylock-worklet.js), loaded once per audio context; false where the browser cannot run it */
const keylocks = new WeakMap();
export function keylockFor(ctx) {
  if (!keylocks.has(ctx)) keylocks.set(ctx, ctx.audioWorklet ? ctx.audioWorklet.addModule(new URL('./keylock-worklet.js', import.meta.url)).then(() => true, () => false) : Promise.resolve(false));
  return keylocks.get(ctx);
}

export class Deck {
  constructor(ctx, el, src, bus, idx) {
    this.ctx = ctx; this.el = el; this.idx = idx;
    const bq = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    this.hp = bq('highpass', 20); this.lo = bq('lowshelf', 180); this.mi = bq('peaking', 1100, 0.8); this.hi = bq('highshelf', 4200); this.lp = bq('lowpass', 20000);
    this.trim = ctx.createGain(); this.vol = ctx.createGain(); this.cf = ctx.createGain();
    this.srcG = ctx.createGain(); this.lpG = ctx.createGain(); this.lpG.gain.value = 0; this.lpG.connect(this.hp); this.lsrc = null;   // the loop (a decoded snippet) joins in front of the EQ
    // the volume and mute of the player act on the <audio> element only: a loop has to be turned down by hand, or it comes in at full blast
    this.lvol = ctx.createGain(); this.lvol.connect(this.lpG);
    el.addEventListener('volumechange', () => this.lvol.gain.setTargetAtTime(this.elVolume(), ctx.currentTime, 0.015));
    const chain = [src, this.srcG, this.hp, this.lo, this.mi, this.hi, this.lp, this.trim, this.vol, this.cf, bus];
    for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    // echo unit (echo-out): a darkening feedback delay fed after the EQ and returned straight to the bus, so the echoes carry on after the song has left
    const snd = this.snd = ctx.createGain(), dl = this.dl = ctx.createDelay(2), fb = ctx.createGain(), tone = bq('lowpass', 3000, 0.5), ret = ctx.createGain();
    snd.gain.value = 0; fb.gain.value = 0.56; ret.gain.value = 0.85; dl.delayTime.value = 0.4;
    this.hi.connect(snd); snd.connect(dl); dl.connect(tone); tone.connect(fb); fb.connect(dl); tone.connect(ret); ret.connect(bus);
    this.p = neutral(); this.manual = new Set(); this.rateManual = false;
    this.kl = null; this.free = false;
    this.preserve(true);                                              // until our own pitch lock is there, the browser keeps the pitch
    el.addEventListener('ratechange', () => this.follow());
    keylockFor(ctx).then((ok) => { if (ok) this.lockPitch(); }).catch(() => {});
  }
  elVolume() { return this.el.muted ? 0 : this.el.volume; }
  preserve(on) { try { this.el.preservesPitch = on; this.el.webkitPreservesPitch = on; this.el.mozPreservesPitch = on; } catch { /* old browsers */ } }
  /**
   * Keep the pitch with keylock-worklet.js instead of the browser's own time stretch, which smears chords and bass into something that
   * sounds out of tune. The element then plays like a record and the worklet turns the pitch back.
   */
  lockPitch() {
    let node;
    try { node = keylockNode(this.ctx); } catch { return; }
    this.srcG.disconnect(this.hp); this.srcG.connect(node);
    this.lpG.disconnect(this.hp); this.lpG.connect(node);            // a loop gets the same pitch lock (and the same short delay) as the song
    node.connect(this.hp);
    this.kl = node;
    this.preserve(false);
    this.follow();
  }
  follow() { if (this.kl) this.kl.parameters.get('rate').value = this.free ? 1 : Math.min(2, Math.max(0.5, this.el.playbackRate || 1)); }
  /** a tape stop: the pitch goes down with the speed */
  pitchFollows(on) { this.free = on; if (this.kl) this.follow(); else this.preserve(!on); }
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
  reset(cf) { this.endLoop(true); this.echo(false); this.p = { ...neutral(), cf }; this.manual.clear(); this.apply(0.05); }
  /** Play a snippet in a gapless loop INSTEAD of the song: the song goes on running (it is the clock of the mix) but is not heard. phase = where in the snippet (s) to begin. */
  startLoop(buf, phase, rate, repeat = true) {
    this.endLoop(true);
    const ctx = this.ctx, t = ctx.currentTime, when = t + 0.03, s = ctx.createBufferSource();
    s.buffer = buf; s.loop = repeat; s.playbackRate.value = rate; s.connect(this.lvol);
    this.lvol.gain.cancelScheduledValues(t); this.lvol.gain.setValueAtTime(this.elVolume(), t);
    s.start(when, repeat ? phase % buf.duration : Math.max(0, phase));
    this.lsrc = s;
    this.srcG.gain.setTargetAtTime(0, when - 0.004, 0.004); this.lpG.gain.setTargetAtTime(1, when - 0.004, 0.004);
  }
  /** The loop is over. back = the song itself is heard again (not while a mix is dropping the loop: the song stays silent until it is stopped). */
  endLoop(back = false) {
    const s = this.lsrc;
    if (!s) { if (back) this.srcG.gain.setTargetAtTime(1, this.ctx.currentTime, 0.01); return; }
    this.lsrc = null;
    const t = this.ctx.currentTime;
    try { s.stop(t + 0.08); } catch { /* already stopped */ }
    setTimeout(() => { try { s.disconnect(); } catch { /* gone */ } }, 300);
    this.lpG.gain.setTargetAtTime(0, t, 0.02);
    if (back) this.srcG.gain.setTargetAtTime(1, t, 0.01);
  }
}

/** Beat grid of a song near its end ('out') or near its start ('in'): beats are o + n * P. */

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
    this.mixer = Prefs.get('djMixer') ?? FLIES[0].id;  // who mixes: one of the flies (flydj.js), or '' for the Auto-DJ
    this.fly = new FlyDJ((t) => this.loader.srcOf(t));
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
  // your habit of mixing in earlier / later: shared with the Mix lab, which may be open in another tab, so it is read each time
  shift() { return read('habit')?.shift ?? 0; }
  setShift(v) { write('habit', { shift: v }); this.plan = null; this.emitChange(); }
  setMixer(v) { this.mixer = v; Prefs.set('djMixer', v); this.plan = null; this.emitChange(); }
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
    const ok = m ? (m.wp && m.wp.length >= 3 ? Math.max(m.ok ?? 0, 0.7) : m.ok ?? (m.res == null ? 0.7 : m.res <= 40 ? 0.8 : 0.5)) : 0;                    // how much the beat grid can be trusted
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
      const rel = a.cam && b.cam ? harmonyRel(a.m, b.m) : null;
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

  /** A transition from the playing song A to the next song B: the shared planner (js/automix.js) fed with the state of the player. */
  makePlan(A, B, { quick = false } = {}) {
    const p = this.player, el = p.audio, pg = this.pg && this.pg.A === A.id && this.pg.B === B.id ? this.pg : null;
    const base = planMix({ now: el.currentTime, dur: p.duration || A.duration || 0, rA: el.playbackRate || 1, mode: this.mode, length: this.length, energyOf: (t) => this.energyOf(t), pg, trimA: this.cur?.p.trim || 1, quick, loops: true, slam: true, savedLoops: true,
      detA: this.loader.wantDetail?.(A), detB: this.loader.wantDetail?.(B) }, A, B);     // both waveforms: the planner checks its own mix
    return quick ? base : this.flyPlan(base, A, B);
  }
  /** With a fly chosen its transition replaces the planner's. A mix you drew in the Mix lab stays, and so does the planner's while the fly is still listening. */
  flyPlan(base, A, B) {
    if (!this.mixer || base.edit || !A.mix || !B.mix) return base;
    this.fly.want(A, B);
    const own = this.fly.plan(base, A, B, { which: this.mixer, now: this.player.audio.currentTime, rA: this.player.audio.playbackRate || 1 });
    if (own) return own;
    base.flyState = this.fly.state(A, B);
    return base;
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
    if (p.repeat === 'one' || p.sleepMode === 'track') { if (this.plan) { this.plan = null; this.emitChange(); } this.ticker?.setPeriod(400); return; }      // the song is to end by itself
    if (!p.playing || p.loading) { this.ticker?.setPeriod(400); return; }
    this.autoOrder(A);
    const B = this.nextTrack();
    if (!B || this.failFor === B.id) { this.plan = null; this.ticker?.setPeriod(400); return; }
    const ta = p.audio.currentTime;
    if (!this.plan || this.plan.B !== B || this.plan.A !== A || (!this.plan.quick && nowMs - this.plan.at > 1500 && this.plan.startA - ta > 8)) {
      const was = this.plan, keepQuick = !!(was && was.quick && was.A === A && was.B === B);
      this.plan = this.makePlan(A, B, { quick: keepQuick });
      if (keepQuick) this.plan.at = was.at;
      if (!was || was.B !== B || was.type !== this.plan.type || was.flyState !== this.plan.flyState) this.emitChange();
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
      const xp = ((ta - pl.gA.o) / pl.gA.P - pl.nA0) / (pl.U || 4);
      if (xp >= -pl.pre && xp < 0) {
        if (!this.pg || this.pg.A !== A.id || this.pg.B !== B.id) this.pg = { A: A.id, B: B.id, T0: pl.T0, pre: pl.pre, ge: pl.ge };
        p.audio.playbackRate = Math.round((tempoAt(pl, xp) / A.mix.bpm) * 10000) / 10000;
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
    el.src = this.loader.srcOf(B); el.defaultPlaybackRate = pl.rB; el.preload = 'auto'; el.load(); el.playbackRate = pl.rB;
    this.loader.preload(B);
    if (pl.loop) this.loopBufFor(pl);
    if (pl.myA) this.myLoopBuf(pl, 'A');
    if (pl.myB) this.myLoopBuf(pl, 'B');
  }

  /** The snippet of A that a loop transition repeats (decoded from the song file; null until it is ready, or when it cannot be had). */
  loopBufFor(pl) {
    const L = pl.loop, key = `${pl.A.id}|${L.t0.toFixed(3)}|${L.len.toFixed(3)}`, c = this.loopCache;
    if (c && c.key === key) return c.buf;
    this.loopCache = { key, buf: null };
    const ctx = this.player.ctx;
    (async () => {
      try {
        const ab = await (await fetch(this.loader.srcOf(pl.A))).arrayBuffer();
        const buf = await ctx.decodeAudioData(ab);
        const sr = buf.sampleRate, i0 = Math.round(L.t0 * sr), n = Math.round(L.len * sr);
        if (i0 < 0 || i0 + n > buf.length) return;
        const out = ctx.createBuffer(buf.numberOfChannels, n, sr);
        for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(i0, i0 + n), ch);
        if (this.loopCache && this.loopCache.key === key) this.loopCache.buf = out;
      } catch { /* no loop: the mix then goes on as a blend */ }
    })();
    return null;
  }

  /**
   * The audio of a loop you set in the Mix lab, with its passes and what comes after them (until the mix is over for the song that leaves,
   * a few seconds for the one that comes). null until it is decoded; side = 'A' or 'B'.
   */
  myLoopBuf(pl, side) {
    const loop = side === 'A' ? pl.myA : pl.myB, track = side === 'A' ? pl.A : pl.B;
    const key = [track.id, loop.from, loop.len, loop.n, side].join('|');
    this.myLoops = this.myLoops || new Map();
    if (this.myLoops.has(key)) return this.myLoops.get(key).buf;
    const entry = { buf: null };
    this.myLoops.set(key, entry);
    if (this.myLoops.size > 4) this.myLoops.delete(this.myLoops.keys().next().value);
    const ctx = this.player.ctx;
    (async () => {
      try {
        const buf = await ctx.decodeAudioData(await (await fetch(this.loader.srcOf(track))).arrayBuffer());
        const mixEnd = pl.startA + (pl.L + 1) * pl.barA, end = side === 'A' ? Math.max(mixEnd, loop.from + loop.len * loop.n) : loop.from + loop.len * loop.n + 5;
        entry.buf = loopBuffer((c, n, r) => ctx.createBuffer(c, n, r), buf, loop, loop.from, Math.min(end, buf.duration + shiftOf(loop)));
      } catch { /* no loop: the mix goes on without it */ }
    })();
    return null;
  }

  /**
   * Your loop of the song that leaves. The passes (and what follows them) come from a buffer; from then on the audio clock tells where the
   * mix is, and the muted song is held inside the loop so that it does not run out. Returns the time of A on the looped time line.
   */
  clockA(tx, pl, playing) {
    const { o } = tx, loop = pl.myA, ta = o.el.currentTime;
    if (!loop) return ta;
    const now = this.player.ctx.currentTime, rate = o.el.playbackRate || 1, la = tx.la;
    if (!la) {
      const buf = this.myLoopBuf(pl, 'A');
      if (!playing || !buf || ta < loop.from - 0.04 * rate || ta > loop.from + loop.len) return ta;
      tx.la = { buf, at: ta, t: now, r: rate, on: true };
      o.startLoop(buf, ta + 0.03 * rate - loop.from, rate, false);
      return ta;
    }
    if (la.on) la.at += (now - la.t) * la.r;                                   // step by step: the tempo may be moving
    la.t = now; la.r = rate;
    if (!playing && la.on) { o.endLoop(false); la.on = false; }
    else if (playing && !la.on) { o.startLoop(la.buf, la.at + 0.03 * rate - loop.from, rate, false); la.on = true; }
    o.lsrc?.playbackRate.setValueAtTime(rate, now);
    if (ta > loop.from + loop.len + 0.2 || o.el.ended) { try { o.el.currentTime = Math.max(0, loop.from); } catch { /* ignore */ } }
    return la.at;
  }

  /**
   * Your loop of the song that comes: its passes come from a buffer that keeps its own place against A. During the last pass the muted song
   * is moved to where it has to be afterwards. want = where B is on its looped time line, rate = its speed, lock = keep it on A's beats.
   * Returns where the song itself should be.
   */
  runLoopB(tx, pl, want, rate, lock) {
    const loop = pl.myB, n = tx.n;
    if (!loop) return want;
    const after = want - shiftOf(loop);
    if (tx.lbDone) return after;
    if (want < loop.from - 0.04 * rate) return want;
    if (want >= loop.from + loop.len * loop.n + 1.5) {                         // the passes are over: the song itself again
      if (!tx.lbSeen) return want;                                             // (the buffer never came: the song just played on)
      if (tx.lb) { n.endLoop(true); tx.lb = null; }
      tx.lbDone = true;
      return after;
    }
    const now = this.player.ctx.currentTime;
    if (!tx.lb) {
      const buf = this.myLoopBuf(pl, 'B');
      if (!buf) return want;
      n.startLoop(buf, want + 0.03 * rate - loop.from, rate, false);
      tx.lb = { at: want, t: now, r: rate, e: 0 }; tx.lbSeen = true;
    } else {
      const lb = tx.lb;
      lb.at += (now - lb.t) * lb.r; lb.t = now;
      lb.e += (lb.at - want - lb.e) * 0.12;
      lb.r = rate * (lock && Math.abs(lb.e) > 0.006 ? 1 - clamp(0.5 * lb.e, -0.012, 0.012) : 1);
      n.lsrc?.playbackRate.setValueAtTime(lb.r, now);
    }
    const el = n.el;
    if (want >= loop.from + loop.len * (loop.n - 1) && !el.seeking && Math.abs(el.currentTime - after) > 0.03 && performance.now() - tx.lastSeek > 500) {
      try { el.currentTime = Math.max(0, after + 0.03); } catch { /* ignore */ }
      tx.lastSeek = performance.now();
    }
    return after;
  }

  /** The loop of a loop transition: it starts on the first bar line, is dropped at the bass swap, and a pause takes it away (it comes back with the music). */
  runLoop(tx, pl, x, ta, playing) {
    const o = tx.o, ctx = this.player.ctx;
    if (!playing) { if (tx.loopOn) { o.endLoop(true); tx.loopOn = false; } return; }
    if (!tx.loopOn && !tx.loopOver && x >= 0 && x < pl.sw) {
      const buf = this.loopBufFor(pl);
      if (buf && (tx.loopStarted || x < 0.5)) {
        const r = o.el.playbackRate || 1, per = buf.duration, phase = ((ta + 0.03 * r - pl.loop.t0) % per + per) % per;
        o.startLoop(buf, phase, r); tx.loopOn = true; tx.loopStarted = true;
      }
    }
    if (tx.loopOn) {
      o.lsrc?.playbackRate.setTargetAtTime(o.el.playbackRate || 1, ctx.currentTime, 0.1);       // it follows the tempo glide
      if (x >= pl.sw + 0.7) { o.endLoop(); tx.loopOn = false; tx.loopOver = true; }             // gone for good (A is faded out by now)
    }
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
    el.volume = p.audio.volume; el.muted = p.audio.muted;
    const tx = this.tx = { pl, o, n, handed: false, t0: performance.now(), forceFinish: false, I: 0, ef: 0, lastSeek: 0, T0: pl.synced ? pl.A.mix.bpm * rA : 0, brake: pl.type === 'brake' ? { t0: 0, r0: 1, bOn: false } : null };
    if (pl.type !== 'brake') {                                                 // (a tape stop starts the next song only when A has stopped)
      try { el.currentTime = Math.max(0, tb + 0.05); } catch { /* not seekable yet */ }     // +50 ms: the time a deck needs to start
      const started = el.play();
      started?.catch((e) => { if (this.tx !== tx || e.name === 'AbortError') return;       // (paused, or the mix was called off in the meantime)
        this.abort(); this.failFor = pl.B.id; toast(e.name === 'NotAllowedError' ? 'The browser blocked the second deck: tap play once more' : 'Could not start the next deck', 3000); });
    }
    this.plan = pl;
    this.sync = { err: 0, T: tx.T0, x: 0 };
    if (pl.quick) this.handover();                                          // "Next": the screen and the lock screen switch at once
    this.emitChange();
  }

  /** Media time (s) where song B should be, given where A is: it follows from the beats, whatever the speeds are. */
  wantB(pl, ta) {
    if (pl.fly) return pl.fly.want(ta);
    const beatsA = (ta - liveDrift(pl.A.mix, pl.gA, 'out', ta, pl.A.duration) - pl.gA.o) / pl.gA.P, nB = pl.nB0 + (beatsA - pl.nA0) / pl.f2;
    const tb = pl.gB.o + nB * pl.gB.P;
    return tb + liveDrift(pl.B.mix, pl.gB, 'in', tb, pl.B.duration);
  }

  /** Bars since a beat-matched mix began, at second `ta` of A. */
  barsAt(pl, ta) { return pl.fly ? pl.fly.bars(ta) : ((ta - pl.gA.o) / pl.gA.P - pl.nA0) / (pl.U || 4); }

  /** One step of a running transition (every 50 ms). */
  runTx(dt) {
    const tx = this.tx, { pl, o, n } = tx, p = this.player;
    const playing = p.playing;
    const ta = this.clockA(tx, pl, playing);                                                       // the outgoing deck is the clock
    // the outgoing song ran out during the mix (a drawn mix may do that): finish first, or its end would count as "paused" and stop the next song too
    if (tx.forceFinish || (o.el.ended && !tx.la)) { if (tx.brake && !tx.brake.bOn) this.hit(tx); this.finish(); return; }      // (the next song of a tape stop has not been started yet)
    for (const d of [o, n]) {                                                                      // pause / resume both decks together
      if (d === n && tx.brake && !tx.brake.bOn) continue;                                          // (the next song of a tape stop is still waiting)
      if (!playing && !d.el.paused) d.el.pause();
      else if (playing && d.el.paused && !d.el.ended && d.el.hasAttribute('src')) d.el.play().catch(() => {});
    }
    if (pl.loop) { const xl = ((ta - pl.gA.o) / pl.gA.P - pl.nA0) / (pl.U || 4); this.runLoop(tx, pl, xl, ta, playing); }
    if (!playing && tx.lb) { n.endLoop(true); tx.lb = null; }
    if (!playing) return;
    if (tx.forceFinish) { this.finish(); return; }
    if (tx.brake) { this.runBrake(tx, ta); return; }
    let x = 0, pr;
    if (pl.synced) { x = this.barsAt(pl, ta); pr = clamp(x / pl.L, 0, 1); }
    else pr = clamp((ta - pl.startA) / pl.D, 0, 1);
    if (ta < pl.startA - pl.lead - 0.8) { this.abort(); return; }                                  // the user seeked back
    if (pl.synced) this.control(pl, tx, x, ta, dt);
    this.automate(pl, x, pr, o, n);
    if (!tx.handed && (pl.synced ? x >= pl.sw + (pl.type === 'cut' ? 0.3 : 1) : pr >= 0.6)) this.handover();
    const looping = pl.myB && tx.lbSeen && !tx.lbDone;                                            // (B's loop is heard out)
    if ((pr >= 1 && !looping) || ta >= (o.el.duration || 1e9) + shiftOf(pl.myA) - 0.05) this.finish();
  }

  /**
   * Tape stop: A slows down like a record whose motor is switched off (the pitch falls with the speed, so pitch preservation is off for the
   * moment), its filter closes, and when it has nearly stopped B hits from its first bar. Used for songs that cannot be beat-matched.
   */
  runBrake(tx, ta) {
    const { pl, o } = tx, b = tx.brake, now = performance.now();
    if (!b.t0) {
      if (ta < pl.startA) return;
      b.t0 = now; b.r0 = o.el.playbackRate || 1;
      if (!pl.slam) {
        o.rateManual = true;
        o.pitchFollows(true);
      }
    }
    const t = (now - b.t0) / 1000, u = clamp(t / pl.brakeT, 0, 1);
    if (pl.slam) {                                                                                // slam: A's last bar goes out in an echo and a closing filter, then it is cut dead
      if (!b.echoOn && t >= pl.brakeT * 0.45) { b.echoOn = true; o.echo(true, (0.75 * 60) / Math.max(60, pl.A.mix.bpm * (o.el.playbackRate || 1))); }
      if (!o.manual.has('lp')) o.p.lp = logLerp(20000, 1600, ramp(u, 0.25, 1));
      if (t >= pl.brakeT - 0.04) o.p.vol = 1 - ramp(t, pl.brakeT - 0.04, pl.brakeT + 0.03);
    } else {
      o.el.playbackRate = Math.max(0.0625, b.r0 * Math.pow(1 - u, 1.6));
      if (!o.manual.has('lp')) o.p.lp = logLerp(20000, 2200, ramp(u, 0, 1));
      if (t >= pl.brakeT - 0.2) o.p.vol = 1 - ramp(t, pl.brakeT - 0.2, pl.brakeT + 0.3);
    }
    if (!b.bOn && t >= pl.brakeT - (pl.slam ? 0.06 : 0.1)) {                                      // the next song hits
      this.hit(tx);
    }
    o.apply(0.03);
    if (b.bOn && t >= pl.brakeT + (pl.slam ? 0.7 : 0.45)) this.finish();
  }

  /** The song after a tape stop comes in, on its first bar. */
  hit(tx) {
    const { pl, n } = tx, el = n.el;
    tx.brake.bOn = true;
    n.p = { ...neutral(), cf: 1, trim: pl.trimB }; n.manual.clear(); n.apply(0.01);
    el.playbackRate = 1;
    try { el.currentTime = Math.max(0, pl.cueB + (pl.slam ? 0.05 : 0)); } catch { /* not seekable yet */ }       // (+50 ms: the time a deck needs to start)
    el.play()?.catch(() => { this.failFor = pl.B.id; });
    this.handover();
  }

  /** Shared tempo glide (both decks) and the phase lock of B onto A's beats. */
  control(pl, tx, x, ta, dt) {
    const { o, n } = tx;
    const bpmA = pl.A.mix.bpm, rNow = o.el.playbackRate, rWant = pl.fly ? rNow : tempoAt(pl, x) / bpmA;         // (a fly leaves A at its speed and rides B)
    const rA = o.rateManual ? rNow : rNow + clamp(rWant - rNow, -0.015 * dt, 0.015 * dt);          // never a sudden speed jump: at most 1.5 % per second
    const T = rA * bpmA;
    if (!o.rateManual) o.el.playbackRate = Math.round(rA * 10000) / 10000;                         // A follows the shared tempo (pitch is kept)
    const nel = n.el, lockOn = pl.fly ? o.p.vol > 0.05 : x < pl.sw + 0.5;                   // after the swap only B is heard: leave its speed alone
    const rB = pl.fly ? rA * pl.fly.rate(ta) : T / pl.T1;                                          // (a fly: from this beat of both songs)
    const want = this.runLoopB(tx, pl, this.wantB(pl, ta), rB, lockOn), settled = !nel.seeking && nel.readyState >= 3 && !nel.paused;
    let corr = 0;
    if (tx.lb) this.sync = { err: tx.lb.e, T, x };                                                 // B is heard from its loop, which keeps its own place
    else if (settled && !n.rateManual) {
      const e = nel.currentTime - want;                                                            // seconds B is ahead (+) or behind (-)
      const now = performance.now();
      this.sync = { err: e, T, x };
      if (Math.abs(e) > 0.35 || (Math.abs(e) > 0.1 && n.p.cf < 0.2 && now - tx.lastSeek > 1500)) {
        try { nel.currentTime = Math.max(0, want + 0.03); } catch { /* ignore */ }
        tx.lastSeek = now; tx.I = 0; tx.ef = 0;
      } else {
        tx.ef += (e - tx.ef) * Math.min(1, dt / 0.4);                                              // the clock readings are a little jittery: smooth them
        if (x < 1 && n.p.cf * n.p.vol < 0.25) {                                                     // B is still hardly heard: put it on the beat quickly
          tx.I = 0;
          corr = Math.abs(tx.ef) < 0.004 ? 0 : clamp(1.2 * tx.ef, -0.05, 0.05);
        } else {
          tx.I = clamp(tx.I + tx.ef * dt, -0.12, 0.12);
          corr = !lockOn || Math.abs(tx.ef) < 0.006 ? 0 : clamp(0.6 * tx.ef + 0.12 * tx.I, -0.012, 0.012);   // P + I; at most 1.2 % speed change, none for errors under 6 ms
        }
      }
    } else this.sync = { err: this.sync.err, T, x };
    if (!n.rateManual) nel.playbackRate = Math.round(rB * (1 - corr) * 10000) / 10000;            // B's speed: T / (B's tempo next to A's)
    this.sync.corr = n.rateManual ? 0 : corr;                                                      // (the fly's page shows the nudge on a wing)
  }

  /** The knob movements of a transition (the numbers come from the shared mixCurves). x = bars since the start, pr = 0..1 over the whole mix. */
  automate(pl, x, pr, o, n) {
    const cv = pl.fly ? pl.fly.curves(x) : mixCurves(pl, x, pr);
    for (const [d, c] of [[o, cv.o], [n, cv.n]]) for (const k in c) if (!d.manual.has(k)) d.p[k] = c[k];     // (a knob you hold stays yours)
    if (pl.echo && pl.synced && cv.echo !== !!pl._es) { pl._es = cv.echo; o.echo(cv.echo, (0.75 * 60) / Math.max(60, pl.A.mix.bpm * (o.el.playbackRate || 1))); }      // echo-out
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
    o.pitchFollows(false);
    n.endLoop(true);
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
    const c = this.cur;
    if (c && tx.brake) c.pitchFollows(false);   // a tape stop that is cut short must not leave the pitch following the speed
    if (c && !c.rateManual && Math.abs(c.el.playbackRate - 1) > 0.0015) this.startRamp(c.el);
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
    if (!this.tx && (p.repeat === 'one' || p.sleepMode === 'track')) return false;      // no mixes then (tick): a plain Next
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
    const t = { smooth: 'synced crossfade', blend: 'bass-swap blend', cut: 'cut after the drop', drop: 'drop swap', quick: 'quick synced blend', fade: 'crossfade', loop: 'loop and drop', brake: pl.slam ? 'echo out and slam' : 'tape stop' }[pl.type];
    bits.push(`${pl.fly ? pl.fly.name : pl.tpl ? 'your style' : t}${pl.melodic ? ' (melody over the outro)' : ''}${pl.L ? `, ${pl.L} bars` : ''}`);
    if (pl.synced && pl.B.mix && pl.A.mix) bits.push(`${Math.round(pl.T0)} → ${Math.round(pl.T1)} BPM${pl.glide ? ' (tempo glides)' : ''}`);
    if (pl.harm) bits.push(`${pl.harm.from} → ${pl.harm.to} ${pl.harm.label}`);
    if (pl.note && !pl.harm) bits.push(pl.note);
    if (pl.flyState && !tx) bits.push(pl.flyState);
    if (pl.why?.check?.did) bits.push(`self-check: ${pl.why.check.did}`);
    if (tx) bits.push(`mixing now · sync ${Math.abs(this.sync.err * 1000).toFixed(0)} ms`);
    return bits.join(' · ');
  }
}
