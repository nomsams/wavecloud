// The full-screen player surface: artwork fills the whole screen (and drifts with progress). Under it, one of
//   wave   a zoomed window of the waveform scrolling under a fixed playhead (bright = played, dim = left)
//   spec   the spectrogram as an LED ribbon with the waveform drawn on top of it
//   disco  live FFT lights: kick blinks on the beat, melodies in colour (see disco.js)
// Drag the waveform to scrub; the thin bar underneath jumps anywhere in the track.
import { Prefs } from './store.js';
import { phone, restPaces } from './pace.js';
import { artReady, drawBackdrop, drawWindowWave, drawWindowSpectro, getAccent, fit } from './waveform.js';
import { drawHero, extractNotes, HeroGame, laneAtX, DIFFS } from './hero.js';
import { DriveGame, DRIVES, drawDrive, driveLaneAtX } from './drive.js';
import { HeroFly } from './herofly.js';
import { SmoothClock } from './clock.js';
import { gridAt } from './gridmap.js';
import { DiscoEngine, drawDisco } from './disco.js';
import { BAR_STYLES, BAR_PLACES, BAR_COLOURS, SCREENS, OPAQUE } from './bars.js';
import { Dancer } from './dancer.js';
import { GifDancer } from './gifdancer.js';
import { clamp, toast } from './util.js';

const WINDOW_SEC = 18;       // waveform: seconds visible
const SPEC_WINDOW_SEC = 36;  // spectrogram: twice as much time, edge to edge

export class SheetStage {
  constructor({ loader, player, onChange }) {
    this.loader = loader; this.player = player; this.onChange = onChange || (() => {});
    this.track = null; this.scrubTime = null; this.failed = false; this.spec = null; this.lastBg = 0; this.bpmText = '';
    this.disco = new DiscoEngine();
    this.sheetEl = document.getElementById('sheet');
    this.bg = document.getElementById('sheetBg');
    this.discoCanvas = document.getElementById('sheetDisco');
    this.bpmEl = document.getElementById('discoBpm');
    this.linkBtn = document.getElementById('discoLink');
    this.buzzBtn = document.getElementById('discoBuzz');
    this.linked = false; this._onset = null;
    this.wave = document.getElementById('sheetWave');
    this.msg = document.querySelector('#sheet .s-msg');
    this.seek = document.getElementById('sheetSeek');
    this.fill = document.getElementById('sheetSeekFill');
    this.tabs = document.querySelector('#sheet .s-tabs');

    this.tabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-stage]');
      if (b) this.setMode(b.dataset.stage);
    });
    this.heroFly = new HeroFly({ srcOf: (t) => this.loader.srcOf(t), onChange: () => { this.syncHeroHint(); this.onChange(); } });          // the note fly listens to the song for the TUNE and LEAD lanes
    this.guitar = new HeroGame(); this.drive = new DriveGame();                        // the two games of Hero; `game` is the one that is on
    this.clock = new SmoothClock(); this.heroAt = 0;
    this.buildHeroBar();
    document.addEventListener('keydown', (e) => {                                     // Drive: the arrow keys (or A and D) change lane
      if (!this.drive.on || this.mode !== 'hero' || !this.sheetEl.classList.contains('open') || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
      const d = e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A' ? -1 : e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D' ? 1 : 0;
      if (d) { e.preventDefault(); this.drive.steer(this.drive.target + d, performance.now()); }
    });
    addEventListener('online', () => { if (this.failed) { this.failed = false; this.refresh(); } });      // the picture could not be fetched: again, now that there is a network
    this.bindWaveDrag();
    this.bindSeekBar();
    this.linkBtn.addEventListener('click', () => {
      Prefs.set('discoBass', !(Prefs.get('discoBass') !== false));
      if (Prefs.get('discoBass') !== false) this.enableLink(); else this.disableLink();
      this.syncLink(); toast(Prefs.get('discoBass') !== false ? 'Bass link on: Bass Boost pumps with the kick' : 'Bass link off');
    });
    if (this.buzzBtn) {                        // phones can buzz on the kick (Android; iPhone browsers have no vibration API)
      if (!navigator.vibrate) this.buzzBtn.hidden = true;
      this.buzzBtn.addEventListener('click', () => {
        Prefs.set('haptic', Prefs.get('haptic') === false);
        this.syncLink();
        const on = Prefs.get('haptic') !== false;
        toast(on ? 'Haptics on: the phone buzzes on the kick' : 'Haptics off');
        if (on) navigator.vibrate?.(40);
      });
    }
    loader.addEventListener('peaks', (e) => { if (this.track && e.detail.track.id === this.track.id) this.refresh(); });
    loader.addEventListener('progress', (e) => { if (this.track && e.detail.track.id === this.track.id && this.msg.classList.contains('on')) this.updateMsg(); });
    this.dancer = document.getElementById('discoDance') ? new Dancer({ stage: this, player, onChange: () => this.onChange() }) : null;
    this.gifs = document.getElementById('discoGif') ? new GifDancer({ stage: this, player, onChange: () => this.onChange() }) : null;
    this.buildBars();
    this.closePanelsOnOutsideTap();
    this.syncTabs();
  }

  /** a tap anywhere outside the settings panels of Disco mode (dancer, GIF, bars) closes them; a drag (moving a dancer, scrolling) does not */
  closePanelsOnOutsideTap() {
    const panels = () => [this.barsPanel, this.dancer?.panel, this.gifs?.panel].filter(Boolean);
    const keep = '.dancer-panel, #discoBars, #discoDanceSet, #discoGifSet';           // the panels, and the gears that open and close them themselves
    let down = null;
    document.addEventListener('pointerdown', (e) => {
      down = panels().some((p) => !p.hidden) && !e.target.closest(keep) ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
    }, true);
    document.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10;
      down = null;
      if (moved) return;
      for (const p of panels()) p.hidden = true;
      // the tap only closes the panels: what is under the finger (a link, a button) does not get it
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', eat, true), 450);
    }, true);
    document.addEventListener('pointercancel', () => { down = null; }, true);
  }

  // ---------- the frequency bars: how they look and where they stand ----------
  buildBars() {
    const panel = this.barsPanel = document.getElementById('barsPanel');
    const rows = [['barStyle', 'Style', BAR_STYLES], ['tunnelRide', 'Ride', [['all', 'All, one after the other'], ['tokyo', 'Tokyo'], ['neon', 'Neo Tokyo'], ['outrun', 'Synthwave'], ['wasteland', 'Wasteland'], ['factory', 'Iron works'], ['planets', 'Planets'], ['choco', 'Chocolate factory'], ['candy', 'Candy rain'], ['ginger', 'Gingerbread village'], ['toys', 'Toy room'], ['wonder', 'Wonderland'], ['clouds', 'Cloud kingdom'], ['sakura', 'Cherry blossom'], ['sea', 'Atlantis'], ['abyss', 'Deep sea'], ['peak', 'Mountains'], ['balloons', 'Balloons'], ['rio', 'Rio'], ['canyon', 'Canyon'], ['amazon', 'Amazon'], ['floating', 'Floating mountains'], ['siberia', 'Siberia'], ['pole', 'North Pole'], ['lanterns', 'Sky lanterns'], ['egypt', 'Pyramids'], ['safari', 'Savanna'], ['petra', 'Petra'], ['machu', 'Machu Picchu'], ['taj', 'Taj Mahal'], ['wall', 'Great Wall'], ['rome', 'Rome'], ['maya', 'Chichén Itzá'], ['easter', 'Easter Island'], ['paris', 'Paris'], ['santorini', 'Santorini'], ['volcano', 'Volcano'], ['warp', 'Space warp'], ['fractal', 'Fractal']]], ['zoomKind', 'Fractal', [['all', 'All, one inside the other'], ['mandel', 'Mandelbrot'], ['julia', 'Julia spirals'], ['ship', 'Burning Ship'], ['mirror', 'Kaleidoscope'], ['spiral', 'Neon spiral'], ['temple', 'Cyber temple']]], ['barPlace', 'Place', BAR_PLACES], ['barColor', 'Colours', BAR_COLOURS], ['barExtras', 'Extras', [['on', 'Sparks, pulses, glow beads'], ['off', 'Off']]], ['barRing', 'Circles', [['on', 'Kick ring, burst and droplets'], ['off', 'Off']]]];
    panel.innerHTML = rows.map(([key, label, list]) => `<div class="bars-row" role="group" aria-label="${label}"><span>${label}</span>${list.map(([v, name]) => `<button data-key="${key}" data-v="${v}">${name}</button>`).join('')}</div>`).join('');
    document.getElementById('discoBars').addEventListener('click', () => { panel.hidden = !panel.hidden; if (this.dancer) this.dancer.panel.hidden = true; if (this.gifs) this.gifs.panel.hidden = true; });
    document.getElementById('discoDanceSet')?.addEventListener('click', () => { panel.hidden = true; if (this.gifs) this.gifs.panel.hidden = true; });
    document.getElementById('discoGifSet')?.addEventListener('click', () => { panel.hidden = true; if (this.dancer) this.dancer.panel.hidden = true; });
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-key]');
      if (!b) return;
      Prefs.set(b.dataset.key, b.dataset.v);
      if (b.dataset.key === 'barStyle' && b.dataset.v === 'fall') Prefs.set('barColor', 'mixed');       // Light fall starts in all its colours (Theme and Synthwave can be picked after)
      if (b.dataset.key === 'barStyle' && OPAQUE.includes(b.dataset.v)) Prefs.set('barColor', 'synth');     // and the Night tunnel and the Fractal zoom in the colours of the night drive
      this.syncBars(); this.onChange();
    });
    this.syncBars();
  }
  syncBars() {
    for (const b of this.barsPanel.querySelectorAll('[data-key]')) { const on = Prefs.get(b.dataset.key) === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    // anything but the original look is drawn in front of the party stage, where it can be seen
    const fall = SCREENS.includes(Prefs.get('barStyle'));       // a backdrop: it stays behind the party stage, and has no place or extras of its own
    this.sheetEl.classList.toggle('bars-front', !fall && (Prefs.get('barStyle') !== 'led' || Prefs.get('barPlace') !== 'middle'));
    for (const b of this.barsPanel.querySelectorAll('[data-key="barPlace"], [data-key="barExtras"], [data-key="barRing"]')) b.closest('.bars-row').hidden = fall;
    this.barsPanel.querySelector('[data-key="tunnelRide"]').closest('.bars-row').hidden = Prefs.get('barStyle') !== 'tunnel';
    this.barsPanel.querySelector('[data-key="zoomKind"]').closest('.bars-row').hidden = Prefs.get('barStyle') !== 'zoom';
  }
  /** what drawDisco needs: the choice, and which part of the screen the controls leave free */
  barLook(now) {
    const full = this.sheetEl.classList.contains('immersive');
    if (!this.free || this.free.full !== full || now - this.free.at > 250) {
      const box = this.sheetEl.getBoundingClientRect(), edge = (q, side) => this.sheetEl.querySelector(q).getBoundingClientRect()[side] - box.top;
      this.free = { at: now, full, top: full ? 0 : edge('.disco-btns', 'bottom'), bottom: full ? box.height : edge('.sheet-info', 'top') };
    }
    return { ...this.free, style: Prefs.get('barStyle'), ride: Prefs.get('tunnelRide'), zoom: Prefs.get('zoomKind'), place: Prefs.get('barPlace'), colours: Prefs.get('barColor'), extras: Prefs.get('barExtras') !== 'off' && Prefs.get('barStyle') !== 'off', ring: Prefs.get('barRing') !== 'off' };
  }

  get mode() { const m = Prefs.get('stage'); return m === 'spec' || m === 'hero' || m === 'disco' || m === 'dj' ? m : 'wave'; }
  get windowSec() { return this.mode === 'spec' ? SPEC_WINDOW_SEC : this.mode === 'hero' ? 10 : WINDOW_SEC; }
  get duration() { return this.player.duration || this.track?.duration || 0; }
  get isCurrent() { return !!this.track && this.player.track?.id === this.track.id; }
  get time() { return this.scrubTime ?? (this.isCurrent ? this.player.smoothTime : 0); }

  syncTabs() {
    this.tabs.querySelectorAll('[data-stage]').forEach((b) => b.classList.toggle('on', b.dataset.stage === this.mode));
    this.wave.parentElement.classList.toggle('wide', this.mode === 'spec');
    this.wave.parentElement.classList.toggle('s-hero', this.mode === 'hero');
    this.sheetEl.classList.toggle('disco', this.mode === 'disco');
    this.sheetEl.classList.toggle('dj', this.mode === 'dj');
    if (this.linkBtn) this.syncLink();
    this.dancer?.sync();
    this.gifs?.sync();
    this.syncHero();
    if (this.mode !== 'disco') this.barsPanel.hidden = true;
  }

  get game() { return this.drive.on ? this.drive : this.guitar; }
  /** the song time for Hero: a steady clock (js/clock.js), shifted by what the speaker adds, so a note is at the hit line when it is heard */
  heroTime(now) {
    if (this.scrubTime != null) return this.scrubTime;
    if (!this.isCurrent) return 0;
    const p = this.player, a = p.audio;
    return this.clock.read(now, a.currentTime || 0, p.playing, a.playbackRate || 1) + p.outputOffset;
  }
  /** Hero: watch it, or tap it to play (the guitar game on Easy or Hard, or Drive). The little bar with the difficulty and the score shows while a game is on. */
  buildHeroBar() {
    const box = this.wave.parentElement;
    this.heroBar = document.createElement('div'); this.heroBar.className = 'hero-bar'; this.heroBar.hidden = true;
    this.heroBar.innerHTML = Object.entries({ ...DIFFS, ...DRIVES }).map(([k, d]) => `<button type="button" data-g="${k}">${d.label}</button>`).join('') + '<button type="button" data-g="world" title="Drive into the next world">World ›</button><span class="hero-score"></span><button type="button" data-g="exit" aria-label="Stop the game">✕</button>';
    this.heroHint = document.createElement('div'); this.heroHint.className = 'hero-hint'; this.heroHint.hidden = true; this.heroHint.textContent = 'Tap to play';
    box.append(this.heroBar, this.heroHint);
    this.heroBar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      if (b.dataset.g === 'world') { this.drive.travel(); return; }
      if (b.dataset.g === 'exit') { this.game.stop(); this.refresh(); } else { Prefs.set('heroDiff', b.dataset.g); this.beginGame(b.dataset.g); }
      this.syncHero(); this.onChange();
    });
  }
  /** starts a game: Easy and Hard are the guitar game, Drive and Drive hard the car */
  beginGame(d) {
    this.guitar.stop(); this.drive.stop(); this.clock = new SmoothClock();
    if (DRIVES[d]) this.drive.start(d); else this.guitar.start(DIFFS[d] ? d : 'easy');
    if (phone) { if (this.drive.on) this.heroFly.rest(); this.heroFly.want(this.track, this.drive.on); }      // a phone has one chip for both: while Drive is on, only notes that were heard before are used
  }
  startGame() { this.beginGame(Prefs.get('heroDiff')); this.syncHero(); }
  syncHero() {
    if (!this.heroBar) return;
    const hero = this.mode === 'hero', on = hero && this.game.on;
    this.heroBar.hidden = !on; this.heroHint.hidden = !hero || on; this.wave.parentElement.classList.toggle('s-drive', hero && this.drive.on);
    this.heroBar.querySelector('[data-g=world]').hidden = !this.drive.on;
    this.heroBar.querySelectorAll('[data-g]').forEach((b) => b.classList.toggle('on', b.dataset.g === this.game.diff));
  }
  /** the song's own beat grid for the notes of Hero (the kick lands on the beat) */
  noteGrid() { const m = this.track?.mix, d = this.duration; return m?.bpm && d ? { at: (x) => gridAt(m, x, d) } : null; }
  /** the notes of Hero for this song: the lanes from the spectrogram, and the tune and lead from the note fly once it has heard the song. A game that is on keeps the notes it started with
   *  (the fly may finish in the middle of a round: the new notes come with the next one) */
  flyNow() {
    const fly = this.heroFly.notes(this.track), on = this.game.on || this.drive.on;
    if (!on) this.flyHeld = null;
    else if (!this.flyHeld || this.flyHeld.id !== this.track?.id) this.flyHeld = { id: this.track?.id, fly };
    return on ? this.flyHeld.fly : fly;
  }
  songNotes() { return extractNotes(this.spec, this.duration, this.noteGrid(), this.flyNow()); }
  syncHeroHint() {
    if (!this.heroHint) return;
    const s = this.heroFly.state(this.track);
    this.heroHint.textContent = s.status === 'listening' ? `Tap to play · the fly is listening ${Math.round(s.progress * 100)}%` : 'Tap to play';
  }
  tapLane(e) {
    const r = this.wave.getBoundingClientRect(), song = this.songNotes();
    if (!song || !this.isCurrent) return;
    this.game.tap(song, laneAtX(e.clientX - r.left, r.width, r.height), this.clock.peek(performance.now()) + this.player.outputOffset);
  }
  /** Drive: the car goes to the lane under the finger */
  steer(e) { const r = this.wave.getBoundingClientRect(); this.drive.steer(driveLaneAtX(e.clientX - r.left, r.width, r.height, this.drive.cam || 0)); }

  setMode(m) {
    const was = this.mode;
    if (was === 'hero' && m !== 'hero') { this.guitar.stop(); this.drive.stop(); if (phone) this.heroFly.rest(); }
    Prefs.set('stage', m); this.failed = false;
    this.syncTabs(); this.syncHero();
    if (m === 'disco') { this.startDisco(); if (Prefs.get('discoBass') !== false) this.enableLink(); }
    else if (was === 'disco') this.disableLink();
    this.refresh(); this.onMode?.();
  }

  // Disco + Bass Boost: entering Disco turns Bass Boost on (only for now: your own setting is not changed), leaving goes back to your setting,
  // and while linked the bass punch pulses with the kick.
  enableLink() {
    if (this.linked) return;
    if (!this.player.bass) this.player.setBass(true, { save: false });
    this.linked = true;
  }
  disableLink() {
    if (!this.linked) return;
    this.linked = false;
    const own = !!Prefs.get('bass');
    if (this.player.bass !== own) this.player.setBass(own, { save: false }); else this.player.applyBass();
  }
  suspend() { if (this.linked) this.player.applyBass(); }   // sheet closed: stop pumping
  syncLink() {
    const on = Prefs.get('discoBass') !== false;
    this.linkBtn.classList.toggle('on', on);
    this.linkBtn.textContent = on ? 'Bass link · on' : 'Bass link · off';
    if (this.buzzBtn) { const h = Prefs.get('haptic') !== false; this.buzzBtn.classList.toggle('on', h); this.buzzBtn.textContent = h ? 'Haptics · on' : 'Haptics · off'; }
  }
  /** a moving picture that fills the graphics chip: 60 a second are enough on a phone that shows 120 (js/app.js) */
  get heavy() { return phone && ((this.mode === 'disco' && OPAQUE.includes(Prefs.get('barStyle'))) || (this.mode === 'hero' && this.drive.on)); }
  toggleMode() { this.setMode({ wave: 'spec', spec: 'hero', hero: 'disco', disco: 'dj', dj: 'wave' }[this.mode]); }

  /** Needs the Web Audio graph (an analyser on the output). Built lazily on the first Disco tap (a user gesture). */
  startDisco() {
    const p = this.player;
    if (!p.ensureGraph()) { toast('Disco mode needs Web Audio, which this browser does not offer'); return false; }
    p.ctx?.resume?.();
    this.disco.attach(p.analyser, p.ctx.sampleRate);
    this.applyGrid();
    return true;
  }

  /** The beat grid (BPM + first beat) is precomputed at build time; the live tracker is only a fallback. */
  applyGrid() {
    const t = this.track;
    if (!t) return;
    if (t.bpm && t.beatOffset != null) this.disco.setGrid(t.bpm, t.beatOffset);
    this.loader.precomputed(t).then((wc) => { if (this.track === t && wc?.header.bpm) this.disco.setGrid(wc.header.bpm, wc.header.beatOffset); });
  }

  setTrack(track) {
    if (this.track && track && this.track.id === track.id) return;
    if (this.track && track) this.holdArt();
    this.track = track; this.failed = false; this.spec = null; this.scrubTime = null; this.lastBg = 0;
    this.disco.reset();
    if (this.mode === 'disco' && this.disco.analyser) this.applyGrid();
    this.refresh();
  }

  /** a copy of the old picture stays on top and fades away as soon as the new artwork is there */
  holdArt() {
    const bg = this.bg;
    this.fadeEl?.remove();
    if (this._covered || !bg.width || !this.sheetEl.classList.contains('open')) return;           // the player is not on screen
    const old = this.fadeEl = document.createElement('canvas'), since = performance.now();
    old.width = bg.width; old.height = bg.height; old.className = 'sheet-bg sheet-fade'; old.setAttribute('aria-hidden', 'true');
    old.getContext('2d').drawImage(bg, 0, 0);
    old.style.transform = bg.style.transform;
    bg.after(old);
    const go = () => {
      if (!artReady(this.track) && performance.now() - since < 1200) { setTimeout(go, 60); return; }
      this.lastBg = 0; this.onChange();
      setTimeout(() => { old.classList.add('out'); setTimeout(() => old.remove(), 800); }, 90);
    };
    setTimeout(go, 30);
  }

  refresh() {
    const t = this.track;
    if (!t) return;
    if (this.mode !== 'spec' && this.mode !== 'hero') {
      if (!this.loader.peaks(t) && !this.failed) {
        this.loader.analyse(t).then((r) => { if (this.track === t) { if (!r) this.failed = true; this.refresh(); } });
      }
    } else {
      this.spec = this.loader.spectroNow.get(t.id) || null;
      if (!this.spec && !this.failed) {
        this.loader.analyse(t, { spectro: true }).then((r) => {
          if (this.track !== t) return;
          this.spec = r?.spectro || this.loader.spectroNow.get(t.id) || null;
          if (!this.spec) this.failed = true;
          this.refresh();
        });
      }
      if (this.mode === 'hero') { this.heroFly.want(t, phone && this.drive.on); this.syncHeroHint(); }
    }
    this.updateMsg();
    this.onChange();
  }

  updateMsg() {
    const t = this.track, spec = this.mode === 'spec' || this.mode === 'hero';
    const have = spec ? this.spec : this.loader.peaks(t);
    let text = '';
    if (!have) {
      if (this.failed) text = spec ? 'Spectrogram unavailable for this file' : 'Waveform unavailable for this file';
      else { const p = this.loader.progress.get(t.id); text = (spec ? 'Loading spectrogram' : 'Loading waveform') + (p ? ` · ${Math.round(p * 100)}%` : '…'); }
    } else if (this.mode === 'disco' && !this.disco.analyser) text = 'Tap “Disco” to start the lights';
    this.msg.textContent = text; this.msg.classList.toggle('on', !!text);
  }

  // Dragging the waveform moves the audio under the fixed playhead; a tap jumps to the tapped spot.
  bindWaveDrag() {
    const el = this.wave;
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      if (!this.track) return;
      if (this.mode === 'hero' && this.game.on) {                                                                 // in a game a touch is a tap on a lane (or steering the car), not a scrub
        e.preventDefault();
        if (this.drive.on) { el.setPointerCapture(e.pointerId); this.steering = true; this.steer(e); } else this.tapLane(e);
        return;
      }
      el.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, t: this.time, moved: false };
    });
    el.addEventListener('pointermove', (e) => {
      if (this.steering) { this.steer(e); return; }
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4) drag.moved = true;
      if (drag.moved) { this.scrubTime = clamp(drag.t - (dx / el.clientWidth) * this.windowSec, 0, this.duration); this.onChange(); }
    });
    const end = (e, commit) => {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.moved && this.mode === 'hero') { this.scrubTime = null; if (commit) this.startGame(); this.onChange(); return; }          // a tap on the highway starts the game
      let target = this.scrubTime;
      if (!d.moved) target = clamp(d.t + ((e.clientX - el.getBoundingClientRect().left) / el.clientWidth - 0.5) * this.windowSec, 0, this.duration);
      this.scrubTime = null;
      if (commit && target != null) this.commitSeek(target);
      this.onChange();
    };
    el.addEventListener('pointerup', (e) => { this.steering = false; end(e, true); });
    el.addEventListener('pointercancel', (e) => { this.steering = false; end(e, false); });
  }

  bindSeekBar() {
    const el = this.seek;
    let active = false;
    const frac = (e) => { const r = el.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
    el.addEventListener('pointerdown', (e) => { active = true; el.setPointerCapture(e.pointerId); this.scrubTime = frac(e) * this.duration; this.onChange(); });
    el.addEventListener('pointermove', (e) => { if (active) { this.scrubTime = frac(e) * this.duration; this.onChange(); } });
    const end = (e, commit) => { if (!active) return; active = false; const t = frac(e) * this.duration; this.scrubTime = null; if (commit) this.commitSeek(t); this.onChange(); };
    el.addEventListener('pointerup', (e) => end(e, true));
    el.addEventListener('pointercancel', (e) => end(e, false));
  }

  commitSeek(t) {
    if (this.isCurrent) this.player.seek(t);
    else if (this.track) this.player.play(this.track, { at: t });
  }

  draw(now = performance.now()) {
    const t = this.track;
    if (!t || !this.wave.isConnected) return;
    const dur = this.duration, time = this.time, prog = dur ? clamp(time / dur, 0, 1) : 0, disco = this.mode === 'disco';
    if (disco && !this.disco.analyser && this.player.analyser) { this.startDisco(); if (Prefs.get('discoBass') !== false) this.enableLink(); }    // graph already exists (e.g. Bass Boost was used)

    if (!this.player.playing) restPaces();
    // a picture that fills the whole screen (the Night tunnel; Drive in full screen): nothing behind it can be seen, so nothing behind it is drawn. In full screen the waveform is not to be seen either, once it has faded out
    const full = this.sheetEl.classList.contains('immersive'); if (full !== this._full) { this._full = full; this._fullAt = now; }
    const faded = full && now - this._fullAt > 900, covered = !Prefs.get('gif') && ((disco && !!this.disco.analyser && OPAQUE.includes(Prefs.get('barStyle'))) || (faded && this.mode === 'hero' && this.drive.on && !!this.spec));
    if (covered !== this._covered) { this._covered = covered; this.sheetEl.classList.toggle('covered', covered); this.lastBg = 0; }

    // the backdrop only drifts slowly: ~12 fps is plenty (and cheap on phones); in Disco it also breathes with the kick
    if (!covered && (now - this.lastBg > 80 || this.scrubTime != null || disco)) {
      this.lastBg = now;
      drawBackdrop(this.bg, t, prog, { top: 0.32, bottom: 0.92, cap: Prefs.get('gif') ? 3 : 1.5, onReady: () => { this.lastBg = 0; this.onChange(); } });
    }

    if (this.mode === 'dj') {                                 // the DJ console draws its own waveform lanes
      this.onDjFrame?.(now);
    } else if (this.mode === 'hero') {                         // notes come down a highway to a hit line, from the spectrogram
      const ht = this.heroTime(now), dt = Math.min(0.1, Math.max(0, (now - this.heroAt) / 1000)), m = t.mix, g = m?.bpm && dur ? gridAt(m, ht, dur) : null, grid = g ? { o: g.o, P: g.P, M: m.mt || 4 } : null, light = Prefs.get('gifLight') !== 'off';
      this.heroAt = now;
      const song = this.drive.on ? this.songNotes() : null;
      if (this.drive.on && (song || !this.failed) && drawDrive(this.wave, song, ht, dur, { fit, grid, light, game: this.drive, now, drops: m?.drops, moving: this.player.playing })) { /* the road; it goes on while the next song is being read */ }
      else drawHero(this.wave, this.spec, ht, dur, { fit, grid, light, game: this.game, noteGrid: this.noteGrid(), fly: this.flyNow() });
      if (this.game.on) {
        if (this.drive.on) { if (song) this.drive.update(song, ht, dt, now); } else this.game.update(this.songNotes(), ht);
        if (this.drive.on) { const go = this.heroBar.querySelector('[data-g=world]'), next = this.drive.ahead, name = next && now < next.until ? `${next.name} ›` : 'World ›'; if (go.textContent !== name) go.textContent = name; }      // which one is coming
        const txt = `${this.drive.on && this.drive.isAuto(now) ? 'AUTO · ' : ''}${this.game.score} · ×${this.game.combo} · ${Math.round(this.game.accuracy * 100)}%`, el = this.heroBar.querySelector('.hero-score');
        if (el.textContent !== txt) el.textContent = txt;
      }
    } else if (this.mode === 'spec') {
      drawWindowSpectro(this.wave, this.spec, time, dur, SPEC_WINDOW_SEC);
      // the waveform rides on top of the spectrogram: where the energy is (dots) and how loud it is (bars)
      const [ar, ag, ab] = getAccent();
      drawWindowWave(this.wave, this.loader.peaks(t), time, dur, { windowSec: SPEC_WINDOW_SEC, overlay: true, barW: 1.4, gap: 2.2, scale: 0.28, played: `rgba(${Math.min(255, ar + 70)},${Math.min(255, ag + 70)},${Math.min(255, ab + 70)},.62)`, unplayed: 'rgba(255,255,255,.16)' });
    } else if (!(disco && faded)) {
      const big = this.sheetEl.classList.contains('immersive') ? { barW: 5, gap: 4, scale: 0.3, played: `rgb(${getAccent().map(Math.round).join()})`, unplayed: 'rgba(255,255,255,.55)' } : {};
      drawWindowWave(this.wave, this.loader.peaks(t), time, dur, { windowSec: WINDOW_SEC, ...big });
    }

    if (disco) {
      this.disco.mix = t.mix || null;
      this.disco.update(now, this.player.playing, this.isCurrent ? this.player.heardTime : null);
      if (this.linked) this.player.bassPulse(this.disco.kickSharp);
      if (this.disco.lastOnset !== this._onset) {                // a new kick: a short buzz (Android)
        this._onset = this.disco.lastOnset;
        if (this.player.playing && Prefs.get('haptic') !== false) { try { navigator.vibrate?.(16); } catch { /* ignore */ } }
      }
      drawDisco(this.discoCanvas, this.disco, now, this.barLook(now));
      this.dancer?.draw(now);
      this.gifs?.draw(now);
      const txt = this.disco.bpm ? `${Math.round(this.disco.bpm)} BPM` : '';
      if (txt !== this.bpmText) { this.bpmText = txt; this.bpmEl.textContent = txt; }
    }
    // a small pulse on the kick; with the party stage up, the whole backdrop bounces with the dancer
    const bounce = disco ? this.dancer?.bounce || 0 : 0;
    if (!covered) this.bg.style.transform = disco ? `translateY(${(-10 * bounce).toFixed(1)}px) scale(${(1 + 0.018 * this.disco.kickSharp + 0.08 * bounce).toFixed(4)})` : '';
    this.discoCanvas.style.transform = bounce ? `scale(${(1 + 0.07 * bounce).toFixed(4)})` : '';
    this.fill.style.transform = `scaleX(${prog})`;
  }
}
