// The manual DJ controller: two decks, a mixer, tempo / sync / jog / cues / loops, a recorder, a sequencer that plays recordings back,
// and an autopilot ("Auto") that performs a mix on the same controls.
//
//   Deck chain   <audio> -> trim (gain knob) -> high-pass / low-pass (one filter knob) -> low shelf -> mid -> high shelf
//                -> channel fader -> crossfader gain -> master -> limiter -> speakers
//   Split cue    the same chain tapped before the channel fader (pre-fader listen) -> cue bus -> LEFT ear; with SPLIT on the main mix goes to the RIGHT ear
//
// Everything a hand can do goes through set() / the transport methods, so the recorder sees it, the sequencer can replay it and the
// autopilot can do it. All knob values are normalised: knobs 0..1 (0.5 = centre), faders 0..1, tempo -1..1 (times the range of the fader).
import { Prefs } from './store.js';
import { clamp, toast } from './util.js';
import { planMix, mixCurves, tempoAt, liveDrift } from './automix.js';
import { cuedMix, savedStart, myGrid, saveGrid, gridMix, analysedMix, applyMyGrid, tapGrid } from './mixedit.js';
import { gridAt as gridAtMap } from './gridmap.js';
import { keylockFor, keylockNode, KEYLOCK_DELAY } from './dj.js';

const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const db = (x) => Math.pow(10, x / 20);
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (x) => x - Math.round(x);                                        // -0.5 .. 0.5

export const RANGES = [0.08, 0.16];                                          // tempo fader range: +-8 % / +-16 %
export const KEYS = ['gain', 'hi', 'mi', 'lo', 'filt', 'vol', 'tempo'];       // per deck
export const REV_SEC = 1.8;                                                  // seconds of music per turn of the jog wheel (33 rpm)

/** knob 0..1 -> dB: 0 kills, 0.5 is flat, 1 is +6 dB */
export const eqDb = (v) => (v >= 0.5 ? (v - 0.5) * 12 : -40 * Math.pow(1 - v / 0.5, 1.6));
export const dbToV = (d) => (d >= 0 ? 0.5 + d / 12 : 0.5 * (1 - Math.pow(Math.min(1, -d / 40), 1 / 1.6)));
export const volGain = (v) => Math.pow(v, 1.8);
const DEFAULTS = () => ({ gain: 0.5, hi: 0.5, mi: 0.5, lo: 0.5, filt: 0.5, vol: 1, tempo: 0 });

const gridAt = (m, t, dur) => gridAtMap(m, t, dur);
/** a loop of the Mix lab ({ from, len, beats, n passes }) as a beat loop of a deck */
const myLoop = (l) => ({ a: l.from, b: l.from + l.len, beats: l.beats, n: 0, times: l.n - 1, auto: true });

class CDeck {
  constructor(eng, i) {
    const ctx = eng.ctx;
    this.eng = eng; this.i = i;
    const el = this.el = new Audio();
    el.preload = 'auto'; el.setAttribute('playsinline', ''); el.style.display = 'none';
    try { (document.body || document.documentElement).appendChild(el); } catch { /* ignore */ }
    this.kl = null; this.free = false;
    this.preserve(true);                                              // until our own pitch lock is there, the browser keeps the pitch
    el.addEventListener('ratechange', () => this.follow());
    const bq = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    this.trim = ctx.createGain(); this.hpF = bq('highpass', 20, 0.8); this.lpF = bq('lowpass', 20000, 0.8);
    this.lo = bq('lowshelf', 180); this.mi = bq('peaking', 1100, 0.8); this.hi = bq('highshelf', 4200);
    this.vol = ctx.createGain(); this.xf = ctx.createGain(); this.tap = ctx.createAnalyser(); this.pf = ctx.createGain(); this.pf.gain.value = 0; this.pfl = false;
    this.tap.fftSize = 512; this.tap.smoothingTimeConstant = 0; this.buf = new Float32Array(512);
    const src = ctx.createMediaElementSource(el);
    const chain = [src, this.trim, this.hpF, this.lpF, this.lo, this.mi, this.hi, this.vol, this.xf, eng.bus];
    for (let k = 0; k < chain.length - 1; k++) chain[k].connect(chain[k + 1]);
    this.vol.connect(this.tap);
    this.hi.connect(this.pf); this.pf.connect(eng.cueBus);
    // echo unit: a darkening feedback delay fed after the EQ and returned straight to the bus, so the echoes carry on after the fader or crossfader has closed the deck
    const snd = this.echoSnd = ctx.createGain(), dl = this.echoDl = ctx.createDelay(2), fb = ctx.createGain(), tone = bq('lowpass', 3000, 0.5), ret = ctx.createGain();
    snd.gain.value = 0; fb.gain.value = 0.56; ret.gain.value = 0.85; dl.delayTime.value = 0.4;
    this.hi.connect(snd); snd.connect(dl); dl.connect(tone); tone.connect(fb); fb.connect(dl); tone.connect(ret); ret.connect(eng.bus);
    this.p = DEFAULTS(); this.range = Prefs.get('ctlRange') || RANGES[0];
    this.empty();
    keylockFor(ctx).then((ok) => { if (ok) this.lockPitch(src); }).catch(() => {});
  }
  preserve(on) { try { this.el.preservesPitch = on; this.el.webkitPreservesPitch = on; this.el.mozPreservesPitch = on; } catch { /* old browsers */ } }
  /** the same pitch lock as the player's decks (keylock-worklet.js), between the song and the mixer */
  lockPitch(src) {
    let node;
    try { node = keylockNode(this.eng.ctx); } catch { return; }
    src.disconnect(this.trim); src.connect(node); node.connect(this.trim);
    this.kl = node;
    this.preserve(false);
    this.follow();
  }
  follow() { if (this.kl) this.kl.parameters.get('rate').value = this.free ? 1 : clamp(this.el.playbackRate || 1, 0.5, 2); }
  /** a tape stop or a scratch: the pitch goes with the speed, like a record */
  pitchFollows(on) { this.free = on; if (this.kl) this.follow(); else this.preserve(!on); }
  empty() {
    clearTimeout(this._ls);                                            // a start that was waiting for the beat belongs to the old song
    this.track = null; this.mix = null; this.ready = false; this.cue = 0; this.hot = [null, null, null, null]; this.loop = null;
    this.braking = false; this.glide = null; this.wantPlay = false; this.taps = null; this.gridShift = 0; this.leadP = null; this._ls = null; this.sync = false; this.goal = null; this.handMoved = false; this.lockRate = 1; this.lockTrim = 0; this.ef = 0; this.bend = 0; this.touch = null; this.hold = 0; this._ct = 0; this._at = 0;
  }
  get dur() { const d = this.el.duration; return Number.isFinite(d) && d > 0 ? d : this.track?.duration || 0; }
  get playing() { return !!this.track && !this.el.paused && !this.el.ended; }
  /** media time with the coarse clock of phones smoothed out */
  get pos() {
    const el = this.el, ct = el.currentTime, now = performance.now();
    if (ct !== this._ct) { this._ct = ct; this._at = now; }
    return el.paused ? ct : Math.min(this.dur || 1e9, ct + Math.min(0.1, ((now - this._at) / 1000) * el.playbackRate));
  }
  get baseRate() { return this.sync ? this.lockRate * (1 + this.lockTrim) : 1 + this.p.tempo * this.range; }
  get tempo() { return this.mix ? this.mix.bpm * this.el.playbackRate : 0; }
  grid(t = this.pos) { return this.mix ? gridAt(this.mix, t, this.dur) : null; }
  beat(t = this.pos) { const g = this.grid(t); return g ? (t - g.o) / g.P : 0; }
  updateRate() {
    const r = Math.round(clamp(this.baseRate * (1 + this.bend), 0.0625, 4) * 10000) / 10000;
    if (this.braking || (this.touch && this.touch.zone === 'scratch')) return;
    if (this.el.playbackRate !== r) this.el.playbackRate = r;
  }
  /** smooth the audio nodes to the knob values */
  apply(k) {
    const p = this.p, t = this.eng.ctx.currentTime, set = (prm, v, tc = 0.03) => prm.setTargetAtTime(v, t, tc);
    if (k === 'gain') set(this.trim.gain, db((p.gain - 0.5) * 24));
    else if (k === 'hi') set(this.hi.gain, eqDb(p.hi));
    else if (k === 'mi') set(this.mi.gain, eqDb(p.mi));
    else if (k === 'lo') set(this.lo.gain, eqDb(p.lo));
    else if (k === 'vol') set(this.vol.gain, volGain(p.vol), 0.015);
    else if (k === 'filt') {
      const v = p.filt, lp = v < 0.48 ? 20000 * Math.pow(150 / 20000, (0.48 - v) / 0.48) : 20000, hp = v > 0.52 ? 20 * Math.pow(6000 / 20, (v - 0.52) / 0.48) : 20;
      set(this.lpF.frequency, lp); set(this.hpF.frequency, hp);
      const q = 0.8 + 2.7 * clamp((Math.abs(v - 0.5) - 0.15) / 0.35, 0, 1);                                    // resonance builds up towards the ends of the sweep
      set(this.lpF.Q, q); set(this.hpF.Q, q);
    } else if (k === 'tempo') this.updateRate();
  }
  applyAll() { for (const k of KEYS) this.apply(k); }
  /** echo: time in seconds between the repeats (set before opening the send, not while it is open) */
  echoTime(sec) { this.echoDl.delayTime.setValueAtTime(clamp(sec, 0.05, 1.9), this.eng.ctx.currentTime); }
  echoSend(v) { this.echoSnd.gain.setTargetAtTime(v, this.eng.ctx.currentTime, 0.004); }
  /** tape stop: the pitch falls with the speed */
  brakeOn(on) {
    this.braking = on;
    this.pitchFollows(on);
    if (!on) this.updateRate();
  }
  level() {
    this.tap.getFloatTimeDomainData(this.buf);
    let s = 0; for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    return Math.sqrt(s / this.buf.length);
  }
}

export class Controller extends EventTarget {
  constructor(player, loader) {
    super();
    this.player = player; this.loader = loader;
    this.library = () => []; this.dj = null;
    this.ready = false; this.decks = []; this.xf = 0.5; this.master = Prefs.get('ctlMaster') ?? 0.75; this.hp = Prefs.get('ctlHp') ?? 0.8; this.split = false; this._live = 0;
    this.rec = { on: false }; this.seq = { playing: false, session: null, base: 0, idx: 0 };
    this.auto = { on: false, state: 'idle', plan: null, used: new Set(), manual: new Set() };
    this.sessions = []; this.loadSessions();
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  // ---------------------------------------------------------------- set-up
  open() {
    const p = this.player;
    if (!this.ready) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { toast('The DJ controller needs Web Audio, which this browser does not offer'); return false; }
      const ctx = this.ctx = new AC({ latencyHint: 'interactive' });             // (its own context: low latency for the jog wheel and the cues)
      const bus = this.bus = ctx.createGain(), mg = this.mg = ctx.createGain(), lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
      this.tapM = ctx.createAnalyser(); this.tapM.fftSize = 512; this.tapM.smoothingTimeConstant = 0; this.bufM = new Float32Array(512);
      bus.connect(mg); mg.connect(lim); mg.connect(this.tapM);
      // output: normal = stereo main mix; split = cue bus on the left ear, main mix (mono) on the right ear
      const nG = this.nGain = ctx.createGain(), sG = this.sGain = ctx.createGain(), mer = ctx.createChannelMerger(2);
      const cueBus = this.cueBus = ctx.createGain(), cueG = this.cueGain = ctx.createGain(), cueL = ctx.createDynamicsCompressor();
      cueL.threshold.value = -3; cueL.knee.value = 3; cueL.ratio.value = 20; cueL.attack.value = 0.002; cueL.release.value = 0.12;
      sG.gain.value = 0; cueG.gain.value = 0;
      lim.connect(nG); nG.connect(ctx.destination);
      lim.connect(sG); sG.connect(mer, 0, 1);
      cueBus.connect(cueG); cueG.connect(cueL); cueL.connect(mer, 0, 0); mer.connect(ctx.destination);
      this.decks = [new CDeck(this, 0), new CDeck(this, 1)];
      for (const d of this.decks) d.applyAll();
      this.applyXf(); this.applyMaster();
      for (const d of this.decks) {                                    // iPhones only let an element start later once it has been started inside a tap
        try { d.el.src = SILENT; d.el.play().then(() => { if (d.track) return; d.el.pause(); d.el.removeAttribute('src'); d.el.load(); }).catch(() => {}); } catch { /* ignore */ }
      }
      this.timer = null; this.lastTick = performance.now();
      this.ready = true;
    }
    p.pause?.();
    this.ctx.resume?.();
    this.library = this.library || (() => []);
    if (!this.timer) this.timer = setInterval(() => this.tick(), 20);
    return true;
  }
  /** Leave the controller: everything stops (a recording is saved). */
  close() {
    if (this.rec.on) this.stopRec();
    this.stopSeq();
    this.setAuto(false);
    this.setSplit(false);
    for (const d of this.decks) { clearTimeout(d._ls); d._ls = null; d.el.pause(); d.glide = null; d.wantPlay = false; d.touch = null; d.bend = 0; }
    clearInterval(this.timer); this.timer = null;
    this.emit('state');
  }

  // ---------------------------------------------------------------- the knobs
  other(d) { return this.decks[1 - d.i]; }
  /** key: gain hi mi lo filt vol tempo (deck i), or 'xf' / 'master' (i = -1) */
  set(i, key, v, { src = 'user', quiet = false } = {}) {
    if (!this.ready) return;
    if (src === 'user' && this.auto.state === 'mix') this.auto.manual.add(i + '.' + key);   // the hand takes over that knob for the rest of the mix
    if (key === 'hp') { this.setHp(v); this.emit('param', { i, key, v: this.hp }); return; }
    if (key === 'tempo' && src === 'user' && this.decks[i]) this.decks[i].glide = null;                  // a hand on the fader cancels MATCH
    if (key === 'xf') { this.xf = clamp(v, 0, 1); this.applyXf(); }
    else if (key === 'master') { this.master = clamp(v, 0, 1); Prefs.set('ctlMaster', this.master); this.applyMaster(); }
    else {
      const d = this.decks[i];
      if (!d) return;
      d.p[key] = key === 'tempo' ? clamp(v, -1, 1) : clamp(v, 0, 1);
      if (key === 'tempo' && src !== 'sync' && d.sync && src !== 'auto') d.sync = false;       // moving the tempo fader yourself ends the sync
      d.apply(key);
    }
    if (!quiet) this.emit('param', { i, key, v });
    if (src !== 'sync') this.record(i, key, key === 'xf' ? this.xf : key === 'master' ? this.master : this.decks[i].p[key], src === 'user');
  }
  get(i, key) { return key === 'xf' ? this.xf : key === 'master' ? this.master : key === 'hp' ? this.hp : this.decks[i].p[key]; }
  applyXf() {
    const t = this.ctx.currentTime, x = this.xf;
    this.decks[0].xf.gain.setTargetAtTime(Math.min(1, 2 * (1 - x)), t, 0.015);
    this.decks[1].xf.gain.setTargetAtTime(Math.min(1, 2 * x), t, 0.015);
  }
  applyMaster() { this.mg.gain.setTargetAtTime(Math.pow(this.master, 1.6) * 1.6, this.ctx.currentTime, 0.02); }
  setRange(i, r) {
    const d = this.decks[i], rate = d.baseRate;
    d.range = r; Prefs.set('ctlRange', r);
    d.p.tempo = clamp((rate - 1) / r, -1, 1); d.apply('tempo');
    this.emit('param', { i, key: 'range', v: r });
  }
  // ---------------------------------------------------------------- split cue (headphones: left = preview, right = main)
  setHp(v) { this.hp = clamp(v, 0, 1); Prefs.set('ctlHp', this.hp); this.applyCue(); }
  applyCue() { if (this.ready) this.cueGain.gain.setTargetAtTime(this.split ? Math.pow(this.hp, 1.6) * 1.6 : 0, this.ctx.currentTime, 0.03); }
  setSplit(on) {
    if (!this.ready || this.split === !!on) return;
    this.split = !!on;
    const t = this.ctx.currentTime;
    this.nGain.gain.setTargetAtTime(this.split ? 0 : 1, t, 0.02); this.sGain.gain.setTargetAtTime(this.split ? 1 : 0, t, 0.02);
    this.applyCue(); this.updateCue(true);
    if (!this.split) for (const d of this.decks) d.pf.gain.setTargetAtTime(0, t, 0.03);
    this.emit('state');
  }
  /** HEAD button of a deck: listen to that deck in the left ear (no button lit = the deck that is not playing live) */
  togglePfl(i) { const d = this.decks[i]; if (!d) return; d.pfl = !d.pfl; if (d.pfl && !this.split) this.setSplit(true); this.updateCue(true); this.emit('state'); }
  /** is this deck in the preview ear right now? */
  cueOn(i) {
    if (!this.split) return false;
    const ds = this.decks;
    if (ds[0].pfl || ds[1].pfl) return ds[i].pfl;
    const aud = ds.map((d) => Math.pow(d.p.vol, 1.8) * Math.min(1, 2 * (d.i ? this.xf : 1 - this.xf)) * (d.playing ? 1 : 0.25));
    let live = this._live;
    if (aud[1 - live] > aud[live] * 1.15 + 0.02) live = 1 - live;
    this._live = live;
    return i !== live;
  }
  updateCue(force = false) {
    if (!this.split) return;
    const t = this.ctx.currentTime;
    for (const d of this.decks) { const on = this.cueOn(d.i); if (force || d._pfOn !== on) { d._pfOn = on; d.pf.gain.setTargetAtTime(on ? 1 : 0, t, 0.03); } }
  }
  masterLevel() { this.tapM.getFloatTimeDomainData(this.bufM); let s = 0; for (let k = 0; k < this.bufM.length; k++) s += this.bufM[k] * this.bufM[k]; return Math.sqrt(s / this.bufM.length); }

  // ---------------------------------------------------------------- loading and transport
  load(i, track, { src = 'user' } = {}) {
    const d = this.decks[i];
    if (!d || !track) return Promise.resolve(false);
    d.el.pause();
    d.empty();
    const tok = d.tok = (d.tok || 0) + 1;
    d.track = track; d.mix = track.mix || null;
    const ov = myGrid(track.id);                                                          // a tempo you tapped or typed earlier
    if (ov) d.mix = gridMix(analysedMix(track), ov);
    d.p = { ...DEFAULTS(), vol: d.p.vol };                                               // knobs go back to the middle, the fader stays where it is
    d.applyAll();
    const el = d.el;
    try { el.crossOrigin = new URL(track.url, location.href).origin === location.origin ? null : 'anonymous'; } catch { /* ignore */ }
    d.brakeOn(false);
    el.src = this.loader.srcOf ? this.loader.srcOf(track) : track.url; el.playbackRate = 1; el.load();
    const m = d.mix;
    if (m) { const P = 60 / m.bpm, U = (m.mt || 4) * P, c = gridAt(m, 0, d.dur || 1e9).o % U; d.cue = c < 0 ? c + U : c; }
    d.hot = (Prefs.get('ctlCues') || {})[track.id]?.slice(0, 4) || [null, null, null, null];
    while (d.hot.length < 4) d.hot.push(null);
    this.loader.precomputed?.(track);                                                       // peaks, and the detailed waveform
    this.emit('load', { i });
    this.record(i, 'load', track.id);
    return new Promise((res) => {
      const done = (ok) => {
        el.removeEventListener('loadedmetadata', onOk); el.removeEventListener('error', onErr);
        if (d.tok !== tok) return res(false);                                                  // another song was chosen meanwhile
        d.ready = ok;
        if (ok && d.cue > 0.01) { try { el.currentTime = d.cue; } catch { /* ignore */ } }
        if (!ok) toast('Could not load ' + track.title);
        this.emit('load', { i }); res(ok);
        if (ok && d.wantPlay) { d.wantPlay = false; this.play(i); }
      };
      const onOk = () => done(true), onErr = () => done(false);
      el.addEventListener('loadedmetadata', onOk); el.addEventListener('error', onErr);
      if (el.readyState >= 1) done(true);
    });
  }
  unload(i) {
    const d = this.decks[i];
    d.tok = (d.tok || 0) + 1; d.el.pause(); d.el.removeAttribute('src'); d.el.load(); d.empty(); d.p = { ...DEFAULTS(), vol: d.p.vol }; d.applyAll();
    this.emit('load', { i });
  }
  play(i, { src = 'user', from = null } = {}) {
    const d = this.decks[i];
    if (!d?.track) return;
    if (!d.ready) { d.wantPlay = true; toast('Loading… it starts as soon as it is ready', 1600); return; }   // pressed while still loading
    this.ctx.resume?.();
    if (from != null) this.seek(i, from, { quiet: true });
    else if (d.sync && !d.playing) this.alignTo(d, this.other(d), true);                // a synced deck starts in phase
    d.updateRate();
    d.el.play().catch(() => { toast('Tap play once more: the browser blocked it'); });
    this.emit('state');
    this.record(i, 'play', 1);
  }
  pause(i) {
    const d = this.decks[i];
    if (!d?.track) return;
    d.wantPlay = false; clearTimeout(d._ls); d._ls = null;                                    // (also cancels a pre-roll start that is waiting for the beat)
    d.el.pause();
    this.emit('state');
    this.record(i, 'pause', 0);
  }
  toggle(i) { const d = this.decks[i]; if (!d?.track) return; d.playing ? this.pause(i) : this.play(i); }
  seek(i, t, { quiet = false } = {}) {
    const d = this.decks[i];
    if (!d?.track) return;
    const to = clamp(t, 0, Math.max(0, (d.dur || 1e9) - 0.05));
    try { d.el.currentTime = to; } catch { /* not seekable yet */ }
    d._ct = to; d._at = performance.now();
    if (!quiet) { this.record(i, 'seek', to); d.handMoved = true; d.goal = null; }       // (a jump of your own: SYNC keeps the beat, wherever you went)
    this.emit('state');
  }
  /** CUE: playing -> back to the cue point and stop; paused on the cue point -> preview while held; elsewhere -> set the cue point here */
  cueDown(i) {
    const d = this.decks[i];
    if (!d?.track) return;
    if (d.playing) { this.pause(i); this.seek(i, d.cue); return; }
    if (Math.abs(d.el.currentTime - d.cue) < 0.06) { d.preview = true; this.play(i); return; }
    d.cue = this.quant(d, d.el.currentTime);
    this.record(i, 'cue', d.cue);
    this.emit('state');
  }
  cueUp(i) {
    const d = this.decks[i];
    if (d?.preview) { d.preview = false; this.pause(i); this.seek(i, d.cue); }
  }
  /** snap a time to the nearest beat (when the song has a beat grid) */
  quant(d, t) { const g = d.grid(t); return g ? Math.max(0, g.o + Math.round((t - g.o) / g.P) * g.P) : t; }
  /** hot cue pad: empty -> store here; set -> jump there (and play while held when paused) */
  hotDown(i, n) {
    const d = this.decks[i];
    if (!d?.track) return;
    if (d.hot[n] == null) { d.hot[n] = this.quant(d, d.pos); this.saveCues(d); this.record(i, 'hotset', n); }
    else { this.seek(i, d.hot[n]); if (!d.playing) { d.preview = true; this.play(i); } this.record(i, 'hot', n); }
    this.emit('state');
  }
  hotUp(i) { const d = this.decks[i]; if (d?.preview) { d.preview = false; this.pause(i); } }
  hotClear(i, n) { const d = this.decks[i]; if (d?.track) { d.hot[n] = null; this.saveCues(d); this.emit('state'); } }
  saveCues(d) { const all = { ...(Prefs.get('ctlCues') || {}) }; all[d.track.id] = d.hot; Prefs.set('ctlCues', all); }
  /** beat loop of n beats starting at the current beat; the same pad again (or n = 0) ends it */
  setLoop(i, beats) {
    const d = this.decks[i];
    if (!d?.track) return;
    const g = d.grid();
    if (!g || !beats || (d.loop && d.loop.beats === beats)) { d.loop = null; this.record(i, 'loop', 0); this.emit('state'); return; }
    const a = g.o + Math.floor((d.pos - g.o) / g.P + 0.15) * g.P;                              // the beat we are on (a little early counts as the next one)
    d.loop = { a, b: a + beats * g.P, beats };
    this.record(i, 'loop', beats);
    this.emit('state');
  }

  // ---------------------------------------------------------------- tap tempo and BPM fine tuning
  /** keep the grid line next to the playhead where it is, change the tempo, and remember it for this song */
  setGrid(d, bpm, bar0 = null, from = d.mix) {
    const m = from, t = d.pos;
    if (bar0 == null) {
      if (m) { const g = gridAt(m, t, d.dur), k0 = Math.round((t - g.o) / g.P), line = g.o + k0 * g.P; bar0 = line - k0 * (60 / bpm); }
      else bar0 = t;
    }
    d.mix = gridMix(analysedMix(d.track) || d.mix || m, { bpm, bar0 });
    saveGrid(d.track.id, { bpm, bar0 });
    applyMyGrid(d.track);                                                                      // (the player's Auto-DJ follows the same grid)
    this.emit('state');
  }
  /**
   * TAP: tap on the beat while the song plays. 4 or more taps give the tempo (line fit through the taps), snapped to a round number when it is
   * close to one. The beat position comes from the taps too unless the analysis already had a grid at that tempo (then its kick-fitted phase is kept).
   * Returns { n, bpm } (bpm once there are enough taps).
   */
  tapTempo(i) {
    const d = this.decks[i];
    if (!d?.track) return null;
    if (!d.playing) { toast('Play the song and tap on the beat (4 taps or more)', 2200); return null; }
    const now = performance.now();
    let t = d.taps;
    if (!t || now - t.last > 2000) t = d.taps = { ts: [], ps: [], last: now };
    t.ts.push(now); t.ps.push(d.pos - (d.kl ? KEYLOCK_DELAY * d.el.playbackRate : 0)); t.last = now;     // (what you hear is a moment behind)
    if (t.ts.length > 12) { t.ts.shift(); t.ps.shift(); }
    const n = t.ts.length;
    if (n < 4) return { n };
    const g = tapGrid(t.ts, t.ps, d.el.playbackRate, analysedMix(d.track), d.mix);
    if (!g) return { n };
    const { bpm, bar0 } = g;
    this.setGrid(d, bpm, bar0);
    return { n, bpm };
  }
  /** move the beat grid earlier (dt < 0) or later by dt seconds (the grid arrows next to the waveform); remembered per song */
  shiftGrid(i, dt) {
    const d = this.decks[i];
    if (!d?.track || !d.mix) { if (d?.track) toast('No beat grid yet: tap the tempo first (TAP)', 2000); return null; }
    const g = gridAt(d.mix, d.pos, d.dur);                                                   // (the local start / end shifts are folded into one grid)
    d.gridShift = (d.gridShift || 0) + dt;
    this.setGrid(d, d.mix.bpm, g.o + dt);
    return d.gridShift;
  }
  /** ÷2 / ×2: the grid is twice as slow / fast (a song read as 88 that is really 176); the bar lines stay where they are */
  scaleBpm(i, k) {
    const d = this.decks[i];
    if (!d?.track || !d.mix) { if (d?.track) toast('Tap the tempo first (TAP) or load a song with beat data', 2000); return null; }
    const bpm = Math.round(d.mix.bpm * k * 100) / 100;
    if (bpm < 40 || bpm > 260) { toast('That tempo is out of range', 1400); return null; }
    this.setGrid(d, bpm, gridAt(d.mix, d.pos, d.dur).o);
    return bpm;
  }
  /** BPM - / +: change the tempo of the grid by a tenth of a BPM, keeping the beat under the playhead */
  adjustBpm(i, delta) {
    const d = this.decks[i];
    if (!d?.track || !d.mix) { if (d?.track) toast('Tap the tempo first (TAP) or load a song with beat data', 2000); return null; }
    const bpm = Math.round((d.mix.bpm + delta) * 10) / 10;
    if (bpm < 40 || bpm > 260) return null;
    this.setGrid(d, bpm);
    return bpm;
  }

  // ---------------------------------------------------------------- pre-roll: jump back N beats from a point
  /**
   * Take a point (where the deck is now, snapped to the beat grid; pressing again keeps the same point) and jump to N beats before it, on the grid,
   * so the song reaches that point after exactly N beats. Typical use: find the drop with a hot cue, then press 8: the song starts 8 beats before
   * the drop and, when the other deck plays, on the other deck's next beat (or in phase with it when SYNC is on), so the drop lands on the beat.
   */
  leadIn(i, beats) {
    const d = this.decks[i];
    if (!d?.track || !d.ready) return false;
    const g = d.grid();
    if (!g) { toast('No beat grid on this song: tap the tempo first (TAP)', 2000); return false; }
    let P = d.leadP;
    if (P == null || d.pos > P + 0.5 * g.P || d.pos < P - 70 * g.P) P = this.quant(d, d.pos);          // a new point (the same one while we are still lead-in for it)
    let n = beats;
    if (P - n * g.P < 0) { n = Math.floor((P - g.o) / g.P); if (n < 1) { toast('Not enough song before this point', 1600); return false; } }
    d.leadP = P;
    const target = P - n * g.P, m = this.other(d);
    d.preview = false; d.loop = null;
    clearTimeout(d._ls); d._ls = null;
    this.seek(i, target);
    if (d.playing) { this.emit('state'); return true; }
    if (d.sync && m.playing) { this.play(i); return true; }                                         // synced: play() puts it in phase with the other deck
    if (m.playing && m.grid()) {                                                                    // start on the other deck's next beat
      const gm = m.grid(), frac = m.beat() % 1, wait = ((1 - (frac < 0 ? frac + 1 : frac)) * gm.P) / (m.el.playbackRate || 1) - 0.035;
      d._ls = setTimeout(() => { d._ls = null; if (!d.playing) this.play(i); }, Math.max(0, wait * 1000));
      return true;
    }
    this.play(i);
    return true;
  }

  // ---------------------------------------------------------------- sync
  /** start of a synced deck: the same place in the beat as the other deck */
  alignTo(d, m, force = false) {
    const gd = d.grid(), gm = m.grid();
    if (!gd || !gm) return false;
    const k = Math.round(Math.log2(m.tempo / (d.mix.bpm * 1))), q = Math.pow(2, k);
    const fm = m.beat() % 1, bd = d.beat();
    const fd = (bd * q) % 1;
    const e = wrap(fd - fm) / q;                                                             // beats (of d) ahead
    if (!force && Math.abs(e * gd.P) < 0.012) return true;
    this.seek(d.i, d.pos - e * gd.P + (d.playing ? 0.04 : 0), { quiet: true });
    return true;
  }
  /** SYNC: match the tempo of the other deck and stay in phase with it */
  setSync(i, on) {
    const d = this.decks[i], m = this.other(d);
    if (!d?.track) return false;
    if (!on) { d.sync = false; d.lockTrim = 0; d.updateRate(); this.record(i, 'sync', 0); this.emit('state'); return true; }
    if (!d.mix || !m.track || !m.mix) { toast('SYNC needs a song with beat data on both decks'); return false; }
    d.sync = true; m.sync = false; m.lockTrim = 0; d.ef = 0;
    this.lockRate(d, m);
    if (d.playing && m.playing) this.alignTo(d, m, true);
    d.updateRate();
    this.record(i, 'sync', 1);
    this.emit('state');
    return true;
  }
  /** MATCH: glide this deck's tempo fader to the other deck's tempo (no beat lock: that is SYNC) */
  matchTempo(i) {
    const d = this.decks[i], m = this.other(d);
    if (!d?.track) return false;
    if (!d.mix || !m.track || !m.mix) { toast('MATCH needs a song with beat data on both decks'); return false; }
    if (d.sync) { toast('Already locked to the other deck by SYNC'); return false; }
    const tm = m.mix.bpm * m.baseRate, k = Math.round(Math.log2(tm / d.mix.bpm)), rate = tm / (d.mix.bpm * Math.pow(2, k));
    if (Math.abs(rate - 1) > RANGES[RANGES.length - 1] + 1e-6) { toast('The tempos are too far apart to match'); return false; }
    if (Math.abs(rate - 1) > d.range) this.setRange(i, RANGES[RANGES.length - 1]);
    d.glide = { from: d.p.tempo, to: clamp((rate - 1) / d.range, -1, 1), t0: performance.now(), dur: 900 };
    return true;
  }
  lockRate(d, m) {
    const tm = m.mix.bpm * m.baseRate, k = Math.round(Math.log2(tm / d.mix.bpm));
    d.lockRate = clamp(tm / (d.mix.bpm * Math.pow(2, k)), 0.5, 2);
    const t = clamp((d.lockRate - 1) / d.range, -1, 1);
    if (Math.abs(t - d.p.tempo) > 0.0005) { d.p.tempo = t; this.emit('param', { i: d.i, key: 'tempo', v: t }); }
  }

  // ---------------------------------------------------------------- jog wheel
  jogStart(i, zone) {
    const d = this.decks[i];
    if (!d?.track) return;
    d.touch = { zone, wasPlaying: d.playing, v: 0, lastSeek: 0, rate: d.baseRate };
    d.hold = performance.now() + 1e9;
    if (zone === 'scratch') { d.pitchFollows(true); if (d.playing) d.el.playbackRate = 1; }
  }
  /** dTheta: radians turned (+ = clockwise = forward), dt seconds */
  jogMove(i, dTheta, dt) {
    const d = this.decks[i], tc = d?.touch;
    if (!tc) return;
    const sec = (dTheta / (2 * Math.PI)) * REV_SEC;
    if (tc.zone === 'bend') {
      d.bend = clamp(d.bend + (sec / Math.max(dt, 0.008)) * 0.012 - d.bend * 0.1, -0.08, 0.08);
      d.updateRate();
      this.record(i, 'bend', d.bend);
      return;
    }
    tc.v = tc.v * 0.6 + (sec / Math.max(dt, 0.008)) * 0.4;
    const now = performance.now();
    if (tc.v > 0.08) {                                                                      // pushed forward: the music plays at the speed of the hand
      if (d.el.paused) d.el.play().catch(() => {});
      d.el.playbackRate = clamp(tc.v, 0.0625, 4);
    } else {
      if (!d.el.paused) d.el.pause();
      if (now - tc.lastSeek > 60) { tc.lastSeek = now; this.seek(i, d.el.currentTime + sec * 1.0, { quiet: true }); this.record(i, 'seek', d.el.currentTime); }
    }
  }
  jogEnd(i) {
    const d = this.decks[i], tc = d?.touch;
    if (!tc) return;
    d.touch = null; d.hold = performance.now() + 700;
    if (tc.zone === 'scratch') {
      d.handMoved = true; d.goal = null;
      if (!d.braking) d.pitchFollows(false);
      d.updateRate();
      if (tc.wasPlaying) d.el.play().catch(() => {}); else d.el.pause();
      this.record(i, 'seek', d.el.currentTime);
      this.record(i, tc.wasPlaying ? 'play' : 'pause', tc.wasPlaying ? 1 : 0);
    }
    this.emit('state');
  }
  /** pitch bend by buttons: v -1..1 (x 4 %) */
  nudge(i, v) { const d = this.decks[i]; if (!d) return; d.holdBend = v !== 0; d.bend = v * 0.04; d.updateRate(); this.record(i, 'bend', d.bend); }

  // ---------------------------------------------------------------- the clock
  tick() {
    if (!this.ready) return;
    const now = performance.now(), dt = clamp((now - this.lastTick) / 1000, 0, 0.2);
    this.lastTick = now;
    if (this.seq.playing) this.seqTick(now);
    if (this.rec.on && now - (this.rec.beat || 0) > 1000) {                                  // where the songs are, once a second: SYNC and loops move them without a knob
      this.rec.beat = now;
      for (const d of this.decks) if (d.playing) this.record(d.i, 'pos', 0);
    }
    this.updateCue();
    for (const d of this.decks) {
      if (d.glide) { const g = d.glide, x = clamp((now - g.t0) / g.dur, 0, 1); this.set(d.i, 'tempo', lerp(g.from, g.to, ease(x)), { src: 'auto' }); if (x >= 1) d.glide = null; }
      if (!d.track) continue;
      if (!d.touch && d.bend !== 0 && !d.holdBend) { d.bend = Math.abs(d.bend) < 0.0005 ? 0 : d.bend * (1 - Math.min(1, dt / 0.25)); d.updateRate(); }
      const lp = d.loop;
      if (lp && d.playing) {                                                                // loops: jump back a hair before the end (the seek takes a moment)
        const p = d.el.currentTime, look = 0.02 * d.el.playbackRate;
        if (p + look >= lp.b) {
          if (lp.times != null && (lp.n || 0) >= lp.times) { d.loop = null; this.emit('state'); }             // all its passes are played: the song goes on
          else { try { d.el.currentTime = lp.a + (p + look - lp.b); lp.n = (lp.n || 0) + 1; if (lp.auto) this.record(d.i, 'seek', d.el.currentTime); } catch { /* ignore */ } }
        }
      }
      if (d.sync) this.syncTick(d, this.other(d), dt, now);
    }
    if (this.auto.on) this.autoTick().catch(() => { this.auto.busy = false; });
  }
  syncTick(d, m, dt, now) {
    if (!m.track || !m.mix || !d.mix) return;
    this.lockRate(d, m);
    if (d.playing && m.playing && !d.touch && now > d.hold) {
      const gd = d.grid(), k = Math.round(Math.log2(m.tempo / d.mix.bpm)), q = Math.pow(2, k);
      // seconds d is ahead: during an AUTO mix of the exact place in the song (never just any beat: that can be a beat late), else of the nearest beat
      const goal = d.goal, e = goal ? goal.e : (wrap((d.beat() * q) % 1 - (m.beat() % 1)) / q) * gd.P, soft = !!goal && goal.quiet;
      d.ef += (e - d.ef) * Math.min(1, dt / 0.35);
      if (goal && Math.abs(e) > (soft ? 0.09 : 0.2)) {
        if (!d.el.seeking && now - (d.jumpedAt || 0) > 800) { d.jumpedAt = now; d.ef = 0; this.seek(d.i, d.pos - e + 0.04, { quiet: true }); }
        d.lockTrim = 0;
      } else if (!goal && Math.abs(e) > 0.2 && !d.preview) this.alignTo(d, m, true);
      else d.lockTrim = Math.abs(d.ef) < 0.005 ? 0 : soft ? clamp(-1.2 * d.ef, -0.05, 0.05) : clamp(-0.55 * d.ef, -0.012, 0.012);
    } else d.lockTrim = 0;
    d.updateRate();
  }

  // ---------------------------------------------------------------- recorder
  snapshot() {
    return {
      xf: this.xf, master: this.master, auto: this.auto.on,
      decks: this.decks.map((d) => ({ tid: d.track?.id || null, pos: d.pos, playing: d.playing, p: { ...d.p }, sync: d.sync, range: d.range, cue: d.cue, loop: d.loop ? d.loop.beats : 0 })),
    };
  }
  startRec() {
    if (this.rec.on) return;
    this.rec = { on: true, t0: performance.now(), ev: [], last: new Map(), init: this.snapshot(), name: '' };
    this.emit('rec');
  }
  stopRec() {
    const r = this.rec;
    if (!r.on) return null;
    this.rec = { on: false };
    const dur = Math.round(performance.now() - r.t0);
    this.emit('rec');
    if (r.ev.length < 1 && !r.init.decks.some((x) => x.playing)) return null;
    const s = { id: 'r' + Date.now().toString(36), name: 'Set ' + new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), date: Date.now(), dur, init: r.init, ev: r.ev };
    this.sessions = [s, ...this.sessions].slice(0, 12);
    this.saveSessions();
    this.emit('sessions');
    toast('Recording saved: ' + s.name, 2200);
    return s;
  }
  saveSessions() {
    try { localStorage.setItem('wavecloud.ctlrecs', JSON.stringify(this.sessions)); } catch { try { this.sessions = this.sessions.slice(0, 4); localStorage.setItem('wavecloud.ctlrecs', JSON.stringify(this.sessions)); } catch { toast('Not enough space to keep this recording'); } }
  }
  loadSessions() { try { const s = JSON.parse(localStorage.getItem('wavecloud.ctlrecs') || '[]'); if (Array.isArray(s)) this.sessions = s; } catch { /* ignore */ } return this.sessions; }
  deleteSession(id) { this.sessions = this.sessions.filter((s) => s.id !== id); if (this.seq.session?.id === id) this.stopSeq(); this.saveSessions(); this.emit('sessions'); }
  renameSession(id, name) { const s = this.sessions.find((x) => x.id === id); if (s) { s.name = name; this.saveSessions(); this.emit('sessions'); } }
  /** one event: [ms, deck, key, value, song position, speed, playing, 1 if a knob was moved by hand] */
  record(i, key, v, hand = false) {
    const r = this.rec;
    if (!r.on || this.seq.playing && this._replaying) return;
    const t = Math.round(performance.now() - r.t0), d = i >= 0 ? this.decks[i] : null, id = i + key;
    const last = r.last.get(id);
    const stream = KEYS.includes(key) || key === 'xf' || key === 'master' || key === 'bend';
    if (stream && last && last.v === v) return;
    if (stream && last && t - last.t < 40 && Math.abs(v - last.v) < 0.01) return;                    // thin out knob streams
    r.last.set(id, { t, v });
    r.ev.push([t, i, key, typeof v === 'number' ? Math.round(v * 10000) / 10000 : v, d ? Math.round(d.pos * 100) / 100 : 0, d ? Math.round(d.el.playbackRate * 10000) / 10000 : 1, d?.playing ? 1 : 0, ...(hand ? [1] : [])]);
    if (key !== 'pos') this.emit('recev');
  }

  // ---------------------------------------------------------------- sequencer: play a recording back on the controller
  async playSession(s, from = 0) {
    this.stopSeq();
    const mine = this.seq = { playing: false, session: s, base: 0, idx: 0, busy: true };
    this.emit('seq');
    const st = await this.restoreAt(s, from);
    if (this.seq !== mine) return;                                                            // stopped, closed or another one started while the songs were loading
    const ev = s.ev;
    let idx = 0; while (idx < ev.length && ev[idx][0] < from * 1000) idx++;
    this.seq = { playing: true, session: s, base: performance.now() - from * 1000, idx, busy: false };
    for (let i = 0; i < 2; i++) { const d = this.decks[i]; if (d.track && st.decks[i].playing) d.el.play().catch(() => {}); }
    this.emit('seq');
  }
  stopSeq() {
    if (this.seq.playing || this.seq.busy) for (const d of this.decks || []) if (d.track) d.el.pause();
    this.seq = { playing: false, session: this.seq.session, base: 0, idx: 0 };
    this.emit('seq');
  }
  get seqTime() { return this.seq.playing ? (performance.now() - this.seq.base) / 1000 : this.seq.at || 0; }
  seqTick(now) {
    const s = this.seq, ev = s.session.ev, t = now - s.base;
    this._replaying = true;
    while (s.idx < ev.length && ev[s.idx][0] <= t) this.applyEvent(ev[s.idx++]);
    this._replaying = false;
    if (t > s.session.dur + 400) { this.seq.at = 0; this.stopSeq(); }
  }
  applyEvent(e) {
    const [, i, key, v, pos] = e, d = i >= 0 ? this.decks[i] : null, o = { src: 'replay' };
    if (key === 'pos' || key === 'auto') return;                                              // notes for the mix examples (js/recmix.js)
    if (key === 'load') { const tr = this.library().find((x) => x.id === v); if (tr && d.track?.id !== v) this.load(i, tr, o); }
    else if (key === 'play') { if (d.track && !d.playing) { if (Math.abs(d.el.currentTime - pos) > 0.1) this.seek(i, pos, { quiet: true }); this.play(i, o); } }
    else if (key === 'pause') { if (d.track) { d.el.pause(); this.emit('state'); } }
    else if (key === 'seek') { if (d.track) this.seek(i, v, { quiet: true }); }
    else if (key === 'cue') { if (d.track) { d.cue = v; this.emit('state'); } }
    else if (key === 'sync') this.setSync(i, !!v);
    else if (key === 'hot') { if (d.track && d.hot[v] != null) this.seek(i, d.hot[v], { quiet: true }); }
    else if (key === 'hotset') { if (d.track) { d.hot[v] = this.quant(d, pos); this.emit('state'); } }
    else if (key === 'loop') this.setLoop(i, v);
    else if (key === 'bend') { if (d) { d.bend = v; d.updateRate(); } }
    else this.set(i, key, v, o);
  }
  async restoreAt(s, sec) {
    const ms = sec * 1000, lib = this.library(), state = JSON.parse(JSON.stringify(s.init));
    for (const e of s.ev) {                                                                  // the last known value of everything before `sec`
      if (e[0] > ms) break;
      const [, i, key, v, pos, rate, pl] = e;
      if (i < 0) { state[key] = v; continue; }
      const dd = state.decks[i];
      if (key === 'load') { dd.tid = v; dd.pos = 0; dd.playing = false; dd.p = { ...dd.p, tempo: 0 }; }
      else if (KEYS.includes(key)) dd.p[key] = v;
      else if (key === 'sync') dd.sync = !!v;
      else if (key === 'loop') dd.loop = v;
      dd.at = e[0]; dd.pos = pos; dd.playing = !!pl; dd.rate = rate;
    }
    for (let i = 0; i < 2; i++) {
      const dd = state.decks[i], d = this.decks[i];
      d.el.pause();
      if (dd.tid && d.track?.id !== dd.tid) { const tr = lib.find((x) => x.id === dd.tid); if (tr) await this.load(i, tr, { src: 'replay' }); }
      else if (!dd.tid && d.track) this.unload(i);
      if (!d.track) continue;
      d.p = { ...d.p, ...dd.p }; d.range = dd.range || d.range; d.cue = dd.cue ?? d.cue; d.applyAll();
      const adv = dd.playing && dd.at != null ? Math.max(0, ms - dd.at) / 1000 * (dd.rate || 1) : 0;
      this.seek(i, dd.pos + adv, { quiet: true });
      d.sync = false; d.loop = null;
    }
    this.xf = state.xf ?? 0.5; this.master = state.master ?? this.master; this.applyXf(); this.applyMaster();
    for (let i = 0; i < 2; i++) { const dd = state.decks[i]; if (dd.sync) this.setSync(i, true); if (dd.loop) this.setLoop(i, dd.loop); }
    this.emit('state'); this.emit('param', { i: -1, key: 'xf', v: this.xf });
    return state;
  }
  async seqSeek(sec) {
    const s = this.seq.session;
    if (!s) return;
    const was = this.seq.playing;
    if (was) this.seq.playing = false;
    this.seq.at = sec;
    if (was) await this.playSession(s, sec); else { await this.restoreAt(s, sec); this.emit('seq'); }
  }

  // ---------------------------------------------------------------- Auto: the controller plays itself
  setAuto(on) {
    const a = this.auto;
    a.on = !!on && this.ready;
    if (!a.on) { a.state = 'idle'; a.plan = null; for (const d of this.decks || []) { d.holdBend = false; if (d.braking) d.brakeOn(false); d.echoSend?.(0); } }
    this.record(-1, 'auto', a.on ? 1 : 0);
    this.emit('auto');
    return a.on;
  }
  /** the deck that is heard now: the one that is playing on the louder side of the crossfader */
  live() {
    const [a, b] = this.decks;
    const ga = a.playing ? a.xf.gain.value : -1, gb = b.playing ? b.xf.gain.value : -1;
    if (ga < 0 && gb < 0) return null;
    return ga >= gb ? a : b;
  }
  pickNext(from) {
    const dj = this.dj, a = this.auto;
    dj.loadTaste();
    let pool = this.library().filter((t) => t.mix && !t.local && !a.used.has(t.id) && t.id !== from?.track?.id);
    if (!pool.length) { a.used.clear(); pool = this.library().filter((t) => t.mix && !t.local && t.id !== from?.track?.id); }
    if (!pool.length) return null;
    if (!from?.track) return pool[Math.floor(Math.random() * pool.length)];
    const cand = pool.map((t) => ({ qi: t.id, i: dj.info(t), t })), prev = dj.info(from.track);
    const path = dj.planPath(prev, cand, 1);
    return path.length ? pool.find((t) => t.id === path[0]) : pool[0];
  }
  async autoTick() {
    const a = this.auto;
    if (a.busy) return;
    if ((a.state === 'cued' || a.state === 'mix') && a.plan) {                                  // a mix keeps its two decks, even when the crossfader makes the other one the louder
      const A = this.decks[a.plan.Ai], B = this.decks[a.plan.Bi];
      if (A.track && B.track) { this.autoRun(A, B, a.plan); return; }
      a.state = 'idle'; a.plan = null;
    }
    const lv = this.live();
    if (!lv) {
      if (a.state === 'mix' || a.state === 'cued') { /* playing deck stopped by hand */ a.state = 'idle'; }
      if (!this.decks.some((d) => d.playing) && a.state === 'idle' && performance.now() - (a.lastStart || 0) > 2500) {     // nothing is playing: start
        a.lastStart = performance.now(); a.busy = true;
        try {
          let d = this.decks.find((x) => x.track && x.ready && x.el.currentTime < 1) || null;
          if (!d) { const t = this.pickNext(null); if (!t) { a.busy = false; return; } a.used.add(t.id); await this.load(0, t, { src: 'auto' }); d = this.decks[0]; this.set(-1, 'xf', 0, { src: 'auto' }); }
          this.set(-1, 'xf', d.i === 0 ? 0 : 1, { src: 'auto' });
          this.set(d.i, 'vol', 1, { src: 'auto' });
          this.play(d.i, { from: d.cue });
        } finally { a.busy = false; }
      }
      return;
    }
    const idle = this.other(lv), m = lv.mix;
    if (a.state === 'idle' && m) {
      const out = lv.track ? cuedMix({ id: lv.track.id, mix: m }).out : m.out;                    // your OUT cue counts, and a saved mix that starts early
      const left = Math.min(out || lv.dur, lv.track ? savedStart(lv.track) : Infinity) - lv.pos;
      if (left < 55 && !idle.playing) {                                                    // line up the next song
        a.busy = true;
        try {
          const t = this.pickNext(lv);
          if (!t) { a.busy = false; return; }
          a.used.add(t.id);
          const ok = await this.load(idle.i, t, { src: 'auto' });
          if (ok) { this.set(idle.i, 'vol', 1, { src: 'auto' }); this.matchGain(lv, idle); a.state = 'cued'; a.plan = { ...this.autoPlan(lv, idle), Ai: lv.i, Bi: idle.i }; a.manual = new Set(); }
        } finally { a.busy = false; }
      }
    } else if (a.state === 'idle' && !m && lv.dur && lv.dur - lv.pos < 14 && !idle.playing) {          // no beat data: a plain fade at the end
      a.busy = true;
      try { const t = this.pickNext(lv); if (t) { a.used.add(t.id); if (await this.load(idle.i, t, { src: 'auto' })) { this.matchGain(lv, idle); a.state = 'cued'; a.plan = { ...this.autoPlan(lv, idle), Ai: lv.i, Bi: idle.i }; a.manual = new Set(); } } } finally { a.busy = false; }
    }
  }
  /** trim the incoming song's GAIN knob so both songs are equally loud (the analysis stores the loudness of every song) */
  matchGain(A, B) {
    const la = A.mix?.loud, lb = B.mix?.loud;
    if (la == null || lb == null) return;
    const want = la + (A.p.gain - 0.5) * 24 - lb;                                              // dB B needs to sound like A
    this.set(B.i, 'gain', clamp(0.5 + clamp(want, -9, 9) / 24, 0, 1), { src: 'auto' });
  }
  /**
   * One mix, planned by the same planner as the player's DJ mode (js/automix.js), fed with the state of the decks (their own beat grids: a grid
   * set by tapping counts). The planner also decides on the tape stop (plain fades only); everything else (blend, drop swap, cut, jerks, echo-out) is the planner's.
   */
  autoPlan(A, B) {
    const dj = this.dj;
    const tr = (d) => ({ ...d.track, mix: d.mix, duration: d.dur });
    const pl = planMix({ now: A.pos, dur: A.dur, rA: A.el.playbackRate || 1, mode: 'full', length: Prefs.get('djLength') || 'normal', energyOf: (t) => (dj ? dj.energyOf(t) : 0.5), pg: null, trimA: db((A.p.gain - 0.5) * 24), quick: false, loops: true, savedLoops: true, detA: this.loader.wantDetail?.(A.track), detB: this.loader.wantDetail?.(B.track) }, tr(A), tr(B));
    return pl;
  }
  /** the knobs of a mix: the shared curves (dB, Hz, gains) turned into the positions of this controller's knobs and faders */
  autoCurves(A, B, pl, x, pr) {
    const a = this.auto, put = (i, key, v) => { if (!a.manual.has(i + '.' + key)) this.set(i, key, v, { src: 'auto' }); };
    const cv = mixCurves(pl, x, pr);
    for (const [d, c] of [[A, cv.o], [B, cv.n]]) {
      for (const k of ['lo', 'mi', 'hi']) if (c[k] != null) put(d.i, k, dbToV(c[k]));
      if (c.hp != null || c.lp != null) {                                                    // one FILTER knob: high-pass to the right of the middle, low-pass to the left
        const ha = clamp(Math.log((c.hp ?? 20) / 20) / Math.log(300), 0, 1), la = clamp(Math.log(20000 / (c.lp ?? 20000)) / Math.log(20000 / 150), 0, 1);
        put(d.i, 'filt', ha < 0.005 && la < 0.005 ? 0.5 : ha >= la ? 0.52 + 0.48 * ha : 0.48 - 0.48 * la);
      }
      if (c.vol != null) put(d.i, 'vol', Math.pow(c.vol, 1 / 1.8));
    }
    if (cv.o.cf != null && cv.n.cf != null) { const u = clamp((cv.n.cf + 1 - cv.o.cf) / 2, 0, 1); put(-1, 'xf', B.i === 1 ? u : 1 - u); }      // the channel gains of the player -> one crossfader position
    if (cv.echo !== !!pl._es) { pl._es = cv.echo; if (cv.echo) A.echoTime((0.75 * 60) / Math.max(60, A.tempo)); A.echoSend(cv.echo ? 1 : 0); }
  }
  autoRun(A, B, pl) {
    const a = this.auto;
    if (!pl) { a.state = 'idle'; return; }
    const man = (i, key) => a.manual.has(i + '.' + key);
    const put = (i, key, v) => { if (!man(i, key)) this.set(i, key, v, { src: 'auto' }); };
    const dirB = B.i === 1 ? 1 : 0;                                                         // crossfader position where B is alone
    const xfAt = (u) => (dirB ? u : 1 - u);
    if (pl.type === 'brake') {                                                              // tape stop on A, then B hits from its first bar
      if (a.state === 'cued' && A.pos >= pl.startA) { pl.t0 = performance.now(); pl.r0 = A.el.playbackRate || 1; A.brakeOn(true); a.state = 'mix'; pl.bOn = false; this.emit('auto'); }
      if (a.state === 'mix') {
        const t = (performance.now() - pl.t0) / 1000, u = clamp(t / pl.brakeT, 0, 1);
        A.el.playbackRate = Math.max(0.0625, pl.r0 * Math.pow(1 - u, 1.6));
        put(A.i, 'filt', lerp(0.5, 0.32, u));
        if (!pl.bOn && t >= pl.brakeT - 0.1) { pl.bOn = true; this.seek(B.i, B.cue, { quiet: true }); this.play(B.i, { from: B.cue }); put(-1, 'xf', xfAt(1)); }
        if (pl.bOn && t >= pl.brakeT + 0.3) this.autoEnd(A, B);
      }
      return;
    }
    if (!pl.synced) {                                                                       // plain fade: B starts at its beginning and the songs cross over
      if (a.state === 'cued' && A.pos >= pl.startA) { this.autoCurves(A, B, pl, 0, 0); this.seek(B.i, B.cue, { quiet: true }); this.play(B.i, { from: B.cue }); a.state = 'mix'; pl.t0 = performance.now(); a.manual = new Set(); this.emit('auto'); }
      if (a.state === 'mix') {
        const pr = clamp((performance.now() - pl.t0) / (pl.D * 1000), 0, 1);
        this.autoCurves(A, B, pl, 0, pr);
        if (pr >= 1) this.autoEnd(A, B);
      }
      return;
    }
    // your loop of A (set in the Mix lab) runs as a beat loop of the deck, with as many jumps back as you asked for
    const mine = pl.myA;
    if (mine && !pl.lv && !A.loop && A.pos > mine.from - 1 && A.pos < mine.from + mine.len - 0.05) { A.loop = myLoop(mine); pl.lv = { off: 0, len: mine.len, lp: A.loop, mine: true }; this.emit('state'); }
    // a loop keeps A repeating a piece of itself: the jumps back are counted, so A's position in the song (and with it the beat B follows) goes on
    const lv = pl.lv, vp = lv ? A.pos + lv.off + (lv.lp.n || 0) * lv.len : A.pos;
    const x = ((vp - pl.gA.o) / pl.gA.P - pl.nA0) / (pl.U || 4);
    const wantB = () => {                                                                   // the place in B that goes with where A is, on the real beats of both
      const real = (vp - liveDrift(A.mix, pl.gA, 'out', A.pos, A.dur) - pl.gA.o) / pl.gA.P, tb = pl.gB.o + (pl.nB0 + (real - pl.nA0) / pl.f2) * pl.gB.P;
      return tb + liveDrift(B.mix, pl.gB, 'in', tb, B.dur);
    };
    if (a.state === 'mix' && pl.type === 'loop' && !pl.lv && !pl.lvDone && x >= 0 && x < 0.5) this.autoLoopOn(A, pl);
    if (lv && !lv.mine && !pl.lvDone && x >= pl.sw + 0.7) { if (A.loop === lv.lp) { A.loop = null; this.emit('state'); } pl.lvDone = true; }    // dropped for good
    if (x > -pl.pre && x < pl.L + 1 && pl.glide && !man(A.i, 'tempo')) {                    // the tempo glide: A drifts to the tempo of B before B is heard
      const want = tempoAt(pl, x) / A.mix.bpm, r = A.range < 0.16 ? (this.setRange(A.i, 0.16), 0.16) : A.range;
      const v = clamp((want - 1) / r, -1, 1), rr = A.p.tempo;
      this.set(A.i, 'tempo', rr + clamp(v - rr, -0.02, 0.02), { src: 'auto' });
    }
    if (a.state === 'cued' && x >= 0) {                                                     // the mix starts: B comes in on A's beat grid
      const want = wantB();
      this.autoCurves(A, B, pl, 0, 0);                                                      // (B comes in with its EQ and filter already set)
      B.sync = true; A.sync = false; this.lockRate(B, A);
      this.seek(B.i, want + 0.05, { quiet: true });
      this.play(B.i, { from: want + 0.05 });
      pl.lpB = pl.myB && want < pl.myB.from + pl.myB.len - 0.05 ? (B.loop = myLoop(pl.myB)) : null;      // your loop of B: it ends by itself, also after the mix
      B.handMoved = false; B.goal = null; B.jumpedAt = performance.now();
      a.state = 'mix'; pl.startedB = true; a.manual = new Set();
      this.emit('auto');
    }
    if (a.state !== 'mix') return;
    // where B has to be (counting the passes of its loop), for SYNC to hold it there. After the swap only B is heard: its speed is left alone.
    const lpB = pl.lpB, atB = B.pos + (lpB ? (lpB.n || 0) * (lpB.b - lpB.a) : 0);
    B.goal = B.handMoved || !A.playing ? null : { e: x >= pl.sw + 0.5 ? 0 : atB - wantB(), quiet: x < 1 };
    this.autoCurves(A, B, pl, x, clamp(x / pl.L, 0, 1));
    if (x >= pl.L || (x >= pl.sw && A.el.ended)) this.autoEnd(A, B);                       // (a drawn mix may run past the end of A)
  }
  /** the loop of a loop transition: A jumps to the steady piece (a whole number of bars before where it is now, so the beat stays) and loops it */
  autoLoopOn(A, pl) {
    const L = pl.loop, len = L.len, target = L.t0 + ((((A.pos - L.t0) % len) + len) % len), off = A.pos - target;
    try { A.el.currentTime = target; } catch { pl.lvDone = true; return; }
    const lp = { a: L.t0, b: L.t0 + len, beats: L.bars * (pl.U || 4), n: 0, auto: true };
    A.loop = lp; pl.lv = { off, len, lp };
    this.emit('state');
  }
  autoEnd(A, B) {
    const a = this.auto;
    A.loop = null; A.goal = null; B.goal = null;
    A.sync = false; B.sync = false; A.brakeOn(false); A.echoSend(0);
    this.set(-1, 'xf', B.i === 1 ? 1 : 0, { src: 'auto' });
    this.pause(A.i); this.unload(A.i);
    this.set(A.i, 'tempo', 0, { src: 'auto' });
    for (const k of ['filt', 'lo', 'mi', 'hi']) this.set(B.i, k, 0.5, { src: 'auto' });                  // every knob back to normal
    this.set(B.i, 'vol', 1, { src: 'auto' });
    B.lockTrim = 0; B.lockRate = 1; B.p.tempo = 0; B.updateRate(); this.emit('param', { i: B.i, key: 'tempo', v: 0 });
    a.state = 'idle'; a.plan = null;
    this.emit('auto'); this.emit('state');
  }
}

