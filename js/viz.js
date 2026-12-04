// Waveform / Spectrogram panel with a mode switch, drag-to-seek and lazy analysis.
import { Prefs } from './store.js';
import { drawWave, drawSpectro, drawArtwork, freqTicks, makeSeekable } from './waveform.js';
import { clamp, esc } from './util.js';

export class Viz {
  /**
   * @param root       container element
   * @param opts       { loader, player, onPlayAt(track, seconds, frac), tabs=true, compact=false }
   */
  constructor(root, { loader, player, onPlayAt, tabs = true, compact = false }) {
    this.root = root; this.loader = loader; this.player = player; this.onPlayAt = onPlayAt;
    this.compact = compact; this.track = null; this.scrub = null; this.failed = false; this.spec = null;
    root.innerHTML = `<div class="viz${compact ? ' compact' : ''}">
      ${tabs ? `<div class="viz-tabs" role="tablist">
        <button role="tab" data-mode="art">Artwork</button><button role="tab" data-mode="wave">Waveform</button><button role="tab" data-mode="spec">Spectrogram</button></div>` : ''}
      <div class="viz-stage"><canvas></canvas><div class="viz-axis"></div><div class="viz-msg"></div></div></div>`;
    this.canvas = root.querySelector('canvas');
    this.axis = root.querySelector('.viz-axis');
    this.msg = root.querySelector('.viz-msg');
    this.tabsEl = root.querySelector('.viz-tabs');

    this.onMode = () => { this.syncTabs(); this.refresh(); };
    document.addEventListener('wc-viz', this.onMode);
    this.tabsEl?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b) return;
      Prefs.set('viz', b.dataset.mode);
      document.dispatchEvent(new Event('wc-viz'));
    });
    this.onProgress = (e) => { if (this.track && e.detail.track.id === this.track.id && this.msg.classList.contains('on')) this.updateMsg(); };
    loader.addEventListener('progress', this.onProgress);
    this.onPeaks = (e) => { if (this.track && e.detail.track.id === this.track.id) this.refresh(); };
    loader.addEventListener('peaks', this.onPeaks);

    makeSeekable(this.canvas, {
      onScrub: (f) => { this.scrub = f; this.draw(); this.onScrubUi?.(f); },
      onSeek: (f) => {
        const t = this.track;
        if (!t) return;
        if (this.player.track && this.player.track.id === t.id) this.player.seekFrac(f);
        else this.onPlayAt ? this.onPlayAt(t, f * (t.duration || 0), f) : this.player.play(t, { atFrac: f });
      },
    });
    this.syncTabs();
  }

  get mode() { const m = Prefs.get('viz'); return m === 'spec' || m === 'wave' ? m : 'art'; }
  syncTabs() { this.tabsEl?.querySelectorAll('[data-mode]').forEach((b) => { const on = b.dataset.mode === this.mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); }

  setTrack(track) {
    if (this.track && track && this.track.id === track.id) return;
    this.track = track; this.failed = false; this.spec = null; this.scrub = null;
    this.refresh();
  }

  refresh() {
    const t = this.track;
    if (!t) { this.setMsg(''); this.draw(); return; }
    if (this.mode !== 'spec') {
      if (!this.loader.peaks(t) && !this.failed) {
        this.updateMsg();
        this.loader.analyse(t).then((r) => { if (this.track === t) { if (!r) this.failed = true; this.refresh(); } });
      } else this.updateMsg();
    } else {
      this.spec = this.loader.spectroNow.get(t.id) || null;
      if (!this.spec && !this.failed) {
        this.updateMsg();
        this.loader.analyse(t, { spectro: true }).then((r) => {
          if (this.track !== t) return;
          this.spec = r?.spectro || this.loader.spectroNow.get(t.id) || null;
          if (!this.spec) this.failed = true;
          this.refresh();
        });
      } else this.updateMsg();
    }
    this.renderAxis();
    this.draw();
  }

  updateMsg() {
    const t = this.track, wave = this.mode !== 'spec';
    const have = wave ? this.loader.peaks(t) : this.spec;
    if (have || (this.mode === 'art' && !this.failed)) return this.setMsg('');   // artwork is already worth looking at
    if (this.failed) return this.setMsg(wave ? 'Waveform unavailable for this file' : 'Spectrogram unavailable for this file');
    const p = this.loader.progress.get(t.id);
    this.setMsg((wave ? 'Generating waveform' : 'Computing spectrogram') + (p ? ` · ${Math.round(p * 100)}%` : '…'));
  }
  setMsg(s) { this.msg.textContent = s; this.msg.classList.toggle('on', !!s); }

  renderAxis() {
    this.axis.innerHTML = '';   // no frequency numbers
  }

  progress() {
    if (this.scrub != null) return this.scrub;
    const p = this.player;
    if (!this.track || !p.track || p.track.id !== this.track.id) return 0;
    const d = p.duration;
    return d ? clamp(p.time / d, 0, 1) : 0;
  }

  draw() {
    if (!this.canvas.isConnected) return;
    const prog = this.progress();
    if (!this.track) { const g = this.canvas.getContext('2d'); g.clearRect(0, 0, this.canvas.width, this.canvas.height); return; }
    const bw = this.compact ? 2 : 3, gp = this.compact ? 1 : 1.5;
    if (this.mode === 'art') drawArtwork(this.canvas, this.track, this.loader.peaks(this.track), prog, { barW: bw, gap: gp, onReady: () => this.draw() });
    else if (this.mode === 'wave') drawWave(this.canvas, this.track ? this.loader.peaks(this.track) : null, prog, { barW: this.compact ? 2 : 3, gap: this.compact ? 1 : 1.5, loading: this.msg.classList.contains('on') });
    else drawSpectro(this.canvas, this.spec, prog);
  }

  destroy() {
    document.removeEventListener('wc-viz', this.onMode);
    this.loader.removeEventListener('progress', this.onProgress);
    this.loader.removeEventListener('peaks', this.onPeaks);
  }
}
