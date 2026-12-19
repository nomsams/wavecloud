// Full screen, like a film: the player's visuals take the whole screen and the controls fade away once you leave them alone.
// The button does it at once (with the browser's own full screen where it has one); Disco and Spectrogram also fade into it by
// themselves while a song plays (Settings can turn that off). Any touch brings the controls back.
import { Prefs } from './store.js';

const IDLE_FULL = 3000, IDLE_AUTO = 10000;     // how long the controls wait: in full screen, and before fading by themselves

export class Immersive {
  constructor({ sheet, stage, player, button, onChange, onFull }) {
    Object.assign(this, { sheet, stage, player, button, onChange, onFull });
    this.full = false; this.hidden = false; this.browser = false; this.seen = performance.now(); this.at = null;
    button.addEventListener('click', () => this.setFull(!this.full));
    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(type, (e) => this.touched(e), { capture: true });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.browser) this.setFull(false); });   // Esc, back button
    setInterval(() => this.tick(), 400);
  }

  allowed() {
    const c = this.sheet.classList;
    return c.contains('open') && !c.contains('show-queue') && this.stage.mode !== 'dj' && !document.querySelector('#modal.open');
  }
  /** something is being dragged or set: leave the controls where they are */
  busy() {
    const d = this.stage.dancer;
    return this.stage.scrubTime != null || !!d?.held || (!!d && !d.panel.hidden) || this.stage.barsPanel?.hidden === false || !!document.activeElement?.matches('#sheet input, #sheet select');
  }
  tick() {
    if (!this.allowed()) { this.leave(); this.seen = performance.now(); return; }
    if (this.hidden) { if (!this.full && !this.player.playing) this.show(); return; }
    if (this.busy()) { this.seen = performance.now(); return; }
    const auto = this.player.playing && (this.stage.mode === 'disco' || this.stage.mode === 'spec' || this.stage.mode === 'hero') && Prefs.get('idleFull') !== false;
    if ((this.full || auto) && performance.now() - this.seen >= (this.full ? IDLE_FULL : IDLE_AUTO)) this.hide();
  }
  touched(e) {
    if (e.type === 'pointermove' && e.pointerType === 'mouse') {          // a resting mouse still reports tiny moves
      const moved = !this.at || Math.hypot(e.clientX - this.at[0], e.clientY - this.at[1]) > 4;
      if (moved) this.at = [e.clientX, e.clientY]; else return;
    }
    this.seen = performance.now();
    if (!this.hidden) return;
    this.show();
    if (e.type !== 'pointerdown') return;
    e.stopPropagation(); e.preventDefault();                              // the first tap only brings the controls back
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, { capture: true }), 700);
  }

  hide() {
    if (this.hidden) return;
    this.hidden = true; this.sheet.classList.add('immersive'); this.onChange();
  }
  show() {
    if (!this.hidden) return;
    this.hidden = false; this.sheet.classList.remove('immersive'); this.seen = performance.now(); this.onChange();
  }
  setFull(on) {
    if (on === this.full) return;
    this.full = on; this.seen = performance.now();
    this.button.classList.toggle('on', on); this.button.setAttribute('aria-pressed', String(on));
    if (on) {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })   // iPhone has none: the page does it alone
        ?.then(() => { if (this.full) this.browser = true; else document.exitFullscreen().catch(() => {}); }).catch(() => {});
    } else {
      this.browser = false;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      this.show();
    }
    this.onFull?.();
  }
  leave() { this.setFull(false); this.show(); }
}
