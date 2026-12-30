// Playback engine: queue, shuffle/repeat, streaming-or-cached source selection, preloading,
// Bass Boost (Web Audio) and Media Session (lock screen / headset controls).
import { Prefs, Durations } from './store.js';
import { artDataURL } from './art.js';
import { toast, clamp } from './util.js';
import { EQ_BANDS, readEq, eqActive } from './eq.js';

const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class Player extends EventTarget {
  constructor(loader) {
    super();
    this.loader = loader;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', '');
    this.audio.volume = Prefs.get('volume');
    this.queue = [];
    this.order = [];
    this.pos = -1;
    this.track = null;
    this.loading = false;
    this.blobUrl = null;
    this.token = 0;
    this.shuffle = Prefs.get('shuffle');
    this.repeat = Prefs.get('repeat');
    this.bass = Prefs.get('bass');
    this.eq = readEq();
    this.sleepMode = null;      // 'time' | 'track' | null (sleep timer)
    this.sleepEnd = 0;
    this.ctx = null;
    this._lastPersist = 0;
    this._lastPos = 0;

    this.decks = [this.audio];          // the DJ engine adds a second element
    this.bindAudio(this.audio);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.ctx?.resume?.(); });
    this.setupMediaSession();
    // Background playback: tell the OS this is "playback" audio (plays with the silent switch on and keeps going when the
    // screen locks), and keep the element in the DOM, which some mobile browsers are happier with.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* unsupported */ }
    try { this.audio.style.display = 'none'; (document.body || document.documentElement).appendChild(this.audio); } catch { /* ignore */ }
    this._retried = null;
  }

  /** Attach the playback listeners to <audio> element `a` (and detach them from the previous one). */
  bindAudio(a) {
    this._ac?.abort();
    const ac = (this._ac = new AbortController()), o = { signal: ac.signal };
    a.addEventListener('play', () => { this.wanted = true; this.ctx?.resume?.(); this.syncSession(); this.emit('state'); }, o);
    a.addEventListener('pause', () => { if (!a.ended) this.wanted = false; this.syncSession(); this.emit('state'); this.persist(true); }, o);
    a.addEventListener('playing', () => { this.loading = false; this.syncSession(); this.emit('state'); }, o);
    a.addEventListener('waiting', () => { this.loading = true; this.emit('state'); }, o);
    a.addEventListener('canplay', () => { this.loading = false; this.emit('state'); }, o);
    a.addEventListener('ended', () => this.onEnded(), o);
    a.addEventListener('timeupdate', () => { this.emit('time'); this.persist(); this.positionState(); }, o);
    a.addEventListener('durationchange', () => {
      if (this.track && isFinite(a.duration) && a.duration > 0) {
        this.track.duration = a.duration;
        Durations.set(this.track.id, a.duration);
        this.emit('duration');
      }
    }, o);
    a.addEventListener('error', () => this.onError(), o);
  }

  /** A second <audio> element for the DJ engine (same settings as the main one). */
  makeDeckElement() {
    const a = new Audio();
    a.preload = 'auto'; a.setAttribute('playsinline', ''); a.volume = Prefs.get('volume'); a.muted = this.audio.muted;
    try { a.style.display = 'none'; (document.body || document.documentElement).appendChild(a); } catch { /* ignore */ }
    this.decks.push(a);
    return a;
  }

  /** The DJ engine has finished bringing in `track` on element `el`: from now on that is "the player" (UI, lock screen, queue). */
  handover(el, track) {
    this.audio = el;
    this.bindAudio(el);
    this.track = track;
    const n = this.nextTrack();                                     // (the same song can be in the queue twice: the coming one is meant)
    if (n?.track === track) this.advance(n);
    else {
      const ahead = this.order.findIndex((qi, i) => i > this.pos && this.queue[qi] === track), any = this.queue.indexOf(track);
      if (ahead >= 0) this.pos = ahead; else if (any >= 0) this.pos = this.order.indexOf(any);
    }
    this.token++; this._retried = null; this.loading = false; this.blobUrl = null;
    if (isFinite(el.duration) && el.duration > 0) { track.duration = el.duration; Durations.set(track.id, el.duration); }
    this.handing = true;
    this.emit('track'); this.emit('duration'); this.emit('state'); this.emit('time'); this.emit('queue');
    this.handing = false;
    this.updateMediaSession(); this.syncSession(); this.pushRecent(track);
    this.background(this.token, this.loader.isCached(track));
  }

  /** A source failed. Retry once (a transient network / cache hiccup is far more likely than a broken file), then say why. */
  onError() {
    const a = this.audio, t = this.track;
    if (!t || !a.getAttribute('src')) return;
    const code = a.error?.code || 0;
    if (this._retried !== this.token) {
      this._retried = this.token;
      const at = a.currentTime || 0, token = this.token;
      setTimeout(async () => {
        if (token !== this.token) return;
        let src = null;
        if (this.loader.isCached(t)) src = await this.loader.cachedBlobUrl(t);     // fall back to the stored copy
        if (token !== this.token) { if (src) URL.revokeObjectURL(src); return; }
        const prev = this.blobUrl; this.blobUrl = src;
        a.src = src || this.loader.srcOf(t);
        if (prev) setTimeout(() => URL.revokeObjectURL(prev), 1500);
        if (at > 0.5) a.addEventListener('loadedmetadata', () => { if (token === this.token) a.currentTime = at; }, { once: true });
        if (this.wanted) a.play().catch(() => {});                        // (a restored song that was never started stays quiet)
      }, 400);
      return;
    }
    this.loading = false;
    this.emit('state');
    const why = !navigator.onLine ? 'you are offline and this song is not saved on the device'
      : code === 3 ? 'the file looks damaged'
      : code === 2 ? 'the network dropped, check your connection'
      : code === 4 ? `this device can't play ${t.ext.toUpperCase()} or the file is missing`
      : 'unknown playback error';
    toast(`Can't play “${t.title}”: ${why}`, 5000);
  }

  /** Lock-screen / notification controls need an accurate playback state. */
  syncSession() {
    if (!('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = this.track ? (this.audio.paused ? 'paused' : 'playing') : 'none'; } catch { /* ignore */ }
  }

  emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }

  // ---------- state ----------
  get playing() { return !this.audio.paused && !this.audio.ended; }
  get duration() { const d = this.audio.duration; return isFinite(d) && d > 0 ? d : this.track?.duration || 0; }
  get time() { return this.audio.currentTime || 0; }
  /** currentTime extrapolated between media clock updates, so scrolling visuals move smoothly on every browser. */
  get smoothTime() {
    const a = this.audio, ct = a.currentTime || 0, now = performance.now();
    if (ct !== this._ct) { this._ct = ct; this._ctAt = now; }
    return this.playing ? ct + Math.min(0.25, ((now - (this._ctAt || now)) / 1000) * a.playbackRate) : ct;
  }
  /** the position coming out of the speaker now: through Web Audio the sound trails the element by the output latency, and
   *  `beatNudge` (ms) is the listener's own correction, for example for wireless headphones that do not report theirs */
  get heardTime() { return this.smoothTime + this.outputOffset; }
  /** how far what is heard is from the media clock (s): the output latency, and the listener's own correction */
  get outputOffset() {
    const lag = Math.min(0.4, this.ctx?.outputLatency || this.ctx?.baseLatency || 0);
    return this.playing ? (Prefs.get('beatNudge') || 0) / 1000 - lag * this.audio.playbackRate : 0;
  }
  get upcoming() { return this.order.map((i) => this.queue[i]); }

  // ---------- queue ----------
  buildOrder(startIdx) {
    const idx = this.queue.map((_, i) => i);
    if (this.shuffle) {
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      if (startIdx >= 0) { idx.splice(idx.indexOf(startIdx), 1); idx.unshift(startIdx); }
    }
    this.order = idx; this.nextOrder = null;
    this.pos = startIdx >= 0 ? idx.indexOf(startIdx) : -1;
  }

  setQueue(tracks, start) {
    this.queue = tracks.slice();
    if (start && !this.queue.includes(start)) this.queue.unshift(start);        // picked from outside the list (filtered away, or no longer in it): it plays first, then the list
    this.buildOrder(start ? this.queue.indexOf(start) : -1);
    this.emit('queue');
  }

  /** Play a track; `queue` is the list it was picked from (the "context"). */
  async play(track, { queue, at = 0, atFrac = 0, autoplay = true } = {}) {
    if (queue) this.setQueue(queue, track);
    else if (!this.queue.includes(track)) this.setQueue([track], track);
    else this.pos = this.order.indexOf(this.queue.indexOf(track));
    return this.load(track, { at, atFrac, autoplay });
  }

  playAll(tracks, shuffle = false) {
    if (!tracks.length) return;
    this.setShuffle(shuffle);
    const start = shuffle ? tracks[Math.floor(Math.random() * tracks.length)] : tracks[0];
    return this.play(start, { queue: tracks });
  }

  addNext(track) {
    if (!this.track) return this.play(track, { queue: [track] });
    this.queue.push(track);
    this.pinned = track;                                          // Auto-DJ leaves a song you asked to play next where it is
    this.order.splice(this.pos + 1, 0, this.queue.length - 1);
    this.emit('queue'); toast('Playing next');
    this.preloadNext();
  }
  enqueue(track) {
    if (!this.track) return this.play(track, { queue: [track] });
    this.queue.push(track);
    this.order.push(this.queue.length - 1);
    this.emit('queue'); toast('Added to queue');
  }

  async load(track, { at = 0, atFrac = 0, autoplay = true } = {}) {
    this.dj?.cancel();                              // a manual track change ends any mix that is running
    const token = ++this.token;
    const a = this.audio;
    this.track = track; this.wanted = autoplay;
    this.loading = true;
    this.emit('track'); this.emit('state');

    // Everything up to play() is synchronous, so the browser still counts it as the tap that started playback (iOS is strict).
    // Cached tracks are served from Cache Storage by the service worker (Range-aware), so the plain URL is all we need.
    let sameOrigin = true;
    try { sameOrigin = new URL(track.url, location.href).origin === location.origin; a.crossOrigin = sameOrigin ? null : 'anonymous'; } catch { /* ignore */ }
    const viaSW = !!navigator.serviceWorker?.controller && sameOrigin;
    const cached = this.loader.isCached(track);
    const offlineBlob = cached && !viaSW && !navigator.onLine;   // no service worker and no network: the only way to play it
    const prev = this.blobUrl;
    this.blobUrl = null;
    this._retried = null;
    a.src = this.loader.srcOf(track);
    if (prev) setTimeout(() => URL.revokeObjectURL(prev), 1500);
    if (at > 0 || atFrac > 0) a.addEventListener('loadedmetadata', () => { if (token !== this.token) return; a.currentTime = at > 0 ? at : atFrac * a.duration; this.emit('time'); }, { once: true });

    let started = null;
    if (autoplay) {
      if (this.fxWanted) this.ensureGraph();
      this.dj?.prime();
      started = a.play();
    }
    if (offlineBlob) this.onError();      // goes straight to the stored copy
    this.updateMediaSession();
    if (started) {
      try { await started; }
      catch (e) {
        if (e.name === 'NotAllowedError') { this.wanted = false; this.loading = false; this.emit('state'); toast('Tap play to start'); }
        else if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') { this.loading = false; this.emit('state'); }   // NotSupportedError is reported by the error handler
      }
      if (token === this.token && autoplay && document.hidden && a.paused && !a.error) a.play().catch(() => {});   // started from the lock screen: try once more
      if (token === this.token) { this.pushRecent(track); this.background(token, cached); }
    }
  }

  /** Let the stream start first, then fetch+cache+analyse in the background and preload what's next. */
  background(token, cached) {
    if (this.bgToken === token) return;
    this.bgToken = token;
    const track = this.track;
    setTimeout(async () => {
      if (token !== this.token) return;
      await this.loader.warm(track);
      if (token === this.token) this.preloadNext();
    }, cached ? 300 : 2500);
  }

  /** What comes after this song. Only looks: the preloader and the DJ ask all the time, `advance` is what moves the queue. */
  nextTrack() {
    if (!this.order.length) return null;
    const p = this.pos + 1;
    if (p < this.order.length) return { track: this.queue[this.order[p]], pos: p };
    if (this.repeat !== 'all') return null;
    if (!this.shuffle) return { track: this.queue[this.order[0]], pos: 0 };
    if (this.nextOrder?.length !== this.queue.length) {               // the next round is shuffled once, and does not begin with the song that just played
      const idx = this.queue.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      if (idx.length > 1 && this.queue[idx[0]] === this.track) idx.push(idx.shift());
      this.nextOrder = idx;
    }
    return { track: this.queue[this.nextOrder[0]], pos: 0, order: this.nextOrder };
  }
  advance(n) {
    this.pos = n.pos;
    if (n.order) { this.order = n.order; this.nextOrder = null; this.emit('queue'); }
  }

  async preloadNext() {
    const n = this.nextTrack();
    if (!n || n.track === this.track) return;
    await this.loader.preload(n.track);   // the service worker serves it from the device cache the moment it starts
  }

  /** Next button / lock screen: with DJ mode on this is a quick beat-synced transition, otherwise a plain skip. */
  skipTrack() {
    if (this.track && this.playing && this.time < 25) this.dj?.noteSkip(this.track);          // skipped right away: Auto-DJ remembers
    if (this.dj?.mixNext()) return null;
    return this.next();
  }

  next() {
    const n = this.nextTrack();
    if (!n) { this.audio.currentTime = 0; this.audio.pause(); this.emit('state'); return; }
    this.advance(n);
    return this.load(n.track);
  }

  prev() {
    if (this.time > 3 || this.pos <= 0) {
      if (this.pos <= 0 && this.repeat === 'all' && this.time <= 3 && this.order.length > 1) {
        this.pos = this.order.length - 1; return this.load(this.queue[this.order[this.pos]]);
      }
      return this.seek(0);
    }
    this.pos--;
    return this.load(this.queue[this.order[this.pos]]);
  }

  jumpTo(position) { // index into `upcoming`
    if (position < 0 || position >= this.order.length) return;
    this.pos = position;
    return this.load(this.queue[this.order[position]]);
  }

  onEnded() {
    if (this.dj?.endedEarly()) return;             // the outgoing deck ran out while a mix was still running: finish it now
    if (this.sleepMode === 'track') {           // sleep timer "end of this track": stop here, line up the next song
      this.setSleep(null);
      const n = this.nextTrack();
      if (n) { this.advance(n); this.load(n.track, { autoplay: false }); }
      this.emit('state');
      toast('Sleep timer: stopped after this track');
      return;
    }
    if (this.repeat === 'one') { this.audio.currentTime = 0; this.audio.play().catch(() => {}); return; }
    this.next();
  }

  // ---------- transport ----------
  async toggle() {
    if (!this.track) return;
    if (this.audio.paused || this.audio.ended) {
      if (this.fxWanted) this.ensureGraph();
      this.dj?.prime();
      this.ctx?.resume?.();
      try { await this.audio.play(); }
      catch (e) {
        if (e.name === 'NotAllowedError') toast('The browser blocked playback – tap play once more');
        else if (e.name === 'NotSupportedError' && this.audio.error) this.onError();
      }
      if (this.bgToken !== this.token) { this.pushRecent(this.track); this.background(this.token, this.loader.isCached(this.track)); }
    } else this.audio.pause();
  }
  pause() { this.audio.pause(); }
  seek(t) {
    if (!this.track) return;
    const d = this.duration;
    this.audio.currentTime = clamp(t, 0, d ? Math.max(0, d - 0.05) : t);
    this.emit('time');
  }
  seekFrac(f) { this.seek(f * this.duration); }
  skip(sec) { this.seek(this.time + sec); }

  setVolume(v) { const x = clamp(v, 0, 1); for (const a of this.decks) { a.volume = x; a.muted = false; } Prefs.set('volume', this.audio.volume); this.emit('volume'); }
  toggleMute() { const m = !this.audio.muted; for (const a of this.decks) a.muted = m; this.emit('volume'); }
  setShuffle(on) {
    this.shuffle = !!on; Prefs.set('shuffle', this.shuffle);
    const at = this.order[this.pos];
    if (this.queue.length) this.buildOrder(!this.track ? -1 : this.queue[at] === this.track ? at : this.queue.indexOf(this.track));
    this.emit('mode'); this.emit('queue');
  }
  cycleRepeat() {
    this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat];
    Prefs.set('repeat', this.repeat); this.emit('mode');
  }

  // ---------- Sleep timer ----------
  // 'time': pause after N minutes (the last 20 s fade out); 'track': pause when the current song ends.
  get sleepLeft() { return this.sleepMode === 'time' ? Math.max(0, this.sleepEnd - Date.now()) : null; }
  setSleep(mode, minutes = 0) {
    clearInterval(this._sleepTimer);
    this.sleepMode = mode || null;
    this.sleepEnd = mode === 'time' ? Date.now() + minutes * 60000 : 0;
    this._sleepSec = -1;
    for (const a of this.decks) a.volume = Prefs.get('volume');          // undo a fade that was under way
    if (this.sleepMode === 'time') this._sleepTimer = setInterval(() => this.sleepTick(), 500);
    this.emit('sleep');
  }
  sleepTick() {
    if (this.sleepMode !== 'time') return;
    const left = this.sleepEnd - Date.now();
    if (left <= 0) { this.pause(); this.setSleep(null); toast('Sleep timer: good night'); return; }
    if (left < 20000 && this.playing) { const v = clamp(Prefs.get('volume') * (left / 20000), 0, 1); for (const a of this.decks) a.volume = v; }   // iPhones ignore this (fixed volume)
    const s = Math.ceil(left / 1000);
    if (s !== this._sleepSec) { this._sleepSec = s; this.emit('sleep'); }
  }

  // ---------- Bass Boost ----------
  // One switch. Chain: pre-gain (headroom) -> 5-band equalizer -> low-shelf @100 Hz -> peaking @55 Hz -> compressor (limiter) -> makeup.
  // The graph is built lazily the first time Bass Boost is enabled so that normal playback stays a plain
  // <audio> element (best background/lock-screen behaviour on mobile). Afterwards the switch just ramps the filters.
  ensureGraph() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      const ctx = new AC({ latencyHint: 'playback' });
      const src = ctx.createMediaElementSource(this.audio);
      const pre = ctx.createGain();
      const eq = EQ_BANDS.map((b) => {
        const f = ctx.createBiquadFilter(); f.type = b.type; f.frequency.value = b.f; f.gain.value = 0;
        if (b.type === 'peaking') f.Q.value = 1.1;
        return f;
      });
      const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 100;
      const punch = ctx.createBiquadFilter(); punch.type = 'peaking'; punch.frequency.value = 55; punch.Q.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.knee.value = 10; comp.attack.value = 0.004; comp.release.value = 0.22;
      const out = ctx.createGain();
      src.connect(pre);
      let prev = pre;
      for (const f of eq) { prev.connect(f); prev = f; }
      prev.connect(low); low.connect(punch); punch.connect(comp); comp.connect(out); out.connect(ctx.destination);
      const analyser = ctx.createAnalyser();            // live FFT for Disco mode (sees the Bass Boost too)
      analyser.fftSize = 4096; analyser.smoothingTimeConstant = 0.5; analyser.minDecibels = -95; analyser.maxDecibels = -20;
      out.connect(analyser);
      this.analyser = analyser;
      ctx.onstatechange = () => { if (ctx.state !== 'running' && this.playing) ctx.resume().catch(() => {}); };
      this.ctx = ctx; this.fx = { pre, eq, low, punch, comp, out, src };
      this.applyBass(true);
      return true;
    } catch (e) { console.warn('[WaveCloud] Web Audio unavailable', e); return false; }
  }

  get fxWanted() { return this.bass || eqActive(this.eq); }

  /** Sets every effect (Bass Boost + equalizer) to its target; the equalizer gets matching headroom so boosts never clip. */
  applyBass(immediate = false) {
    if (!this.ctx) return;
    const { pre, eq, low, punch, comp, out } = this.fx, t = this.ctx.currentTime, k = immediate ? 0.001 : 0.08, on = this.bass;
    const set = (p, v) => p.setTargetAtTime(v, t, k);
    const gains = eqActive(this.eq) ? this.eq.gains : EQ_BANDS.map(() => 0);
    eq.forEach((f, i) => set(f.gain, gains[i]));
    set(low.gain, on ? 9 : 0);
    set(punch.gain, on ? 4 : 0);
    set(pre.gain, (on ? 0.7 : 1) * Math.pow(10, -Math.max(0, ...gains) / 20));
    set(out.gain, on ? 1.15 : 1);
    set(comp.threshold, on ? -16 : 0);
    set(comp.ratio, on ? 5 : 1);
  }

  /** save = false: only for now (the bass link of Disco), your own choice stays what it was */
  setBass(on, { save = true } = {}) {
    this.bass = !!on;
    if (save) Prefs.set('bass', this.bass);
    if (this.bass && !this.ensureGraph()) { this.bass = false; Prefs.set('bass', false); toast('Bass Boost is not supported in this browser'); }
    this.ctx?.resume?.();
    this.applyBass();
    if (this.bass && IOS && !this._iosWarned) { this._iosWarned = true; toast('Heads up: on iPhone, audio effects can pause when the screen locks', 4500); }
    this.emit('fx');
  }
  toggleBass() { this.setBass(!this.bass); }

  /** next = { on, gains } from the Equalizer page. */
  setEq(next) {
    this.eq = next; Prefs.set('eq', next);
    if (this.fxWanted && this.track && !this.ensureGraph()) { toast('The equalizer is not supported in this browser'); return; }
    this.ctx?.resume?.();
    this.applyBass();
    if (eqActive(next) && IOS && !this._iosWarned) { this._iosWarned = true; toast('Heads up: on iPhone, audio effects can pause when the screen locks', 4500); }
    this.emit('fx');
  }

  /** Disco "bass link": the sub peak and the low shelf punch harder on every kick (k = 0..1). No-op when Bass Boost is off. */
  bassPulse(k) {
    if (!this.ctx || !this.bass || !this.fx) return;
    const { punch, low } = this.fx, t = this.ctx.currentTime;
    punch.gain.setTargetAtTime(4 + 5 * k, t, 0.015);
    low.gain.setTargetAtTime(9 + 2.5 * k, t, 0.015);
  }

  // ---------- Media Session ----------
  setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const h = (name, fn) => { try { ms.setActionHandler(name, fn); } catch { /* unsupported */ } };
    h('play', () => { if (!this.playing) this.toggle(); });
    h('pause', () => this.pause());
    h('previoustrack', () => this.prev());
    h('nexttrack', () => this.skipTrack());
    h('seekbackward', (d) => this.skip(-(d?.seekOffset || 10)));
    h('seekforward', (d) => this.skip(d?.seekOffset || 10));
    h('seekto', (d) => this.seek(d.seekTime));
  }
  updateMediaSession() {
    if (!('mediaSession' in navigator) || !this.track || typeof MediaMetadata === 'undefined') return;
    const t = this.track;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist || 'WaveCloud', album: t.album || t.folder || 'WaveCloud',
      artwork: [{ src: artDataURL(t), sizes: '256x256' }],
    });
  }
  positionState() {
    const now = Date.now();
    if (now - this._lastPos < 1000 || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    this._lastPos = now;
    const d = this.duration;
    if (!d) return;
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(this.time, d), playbackRate: this.audio.playbackRate }); } catch { /* ignore */ }
  }

  // ---------- persistence ----------
  pushRecent(track) {
    const r = [track.id, ...Prefs.get('recent').filter((x) => x !== track.id)].slice(0, 20);
    Prefs.set('recent', r);
    this.emit('recent');
  }
  persist(force = false) {
    const now = Date.now();
    if (!this.track || (!force && now - this._lastPersist < 4000)) return;
    this._lastPersist = now;
    Prefs.set('last', { id: this.track.id, t: this.time, q: this.queue.map((t) => t.id).slice(0, 300) });
  }
}
