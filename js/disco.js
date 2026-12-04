// Disco mode: a live FFT (Web Audio AnalyserNode) drives the lights.
//  * the low band (kick) is tracked for onsets; a tempo tracker estimates the BPM from the kick envelope and keeps a
//    beat clock, so the kick blinks on the beat even when a hit is weak
//  * the other bands become LED columns: bass in the theme accent, everything above in full colour
//  * melodic hits in the high bands throw sparkles
import { fit, getAccent } from './waveform.js';
import { clamp } from './util.js';

const N = 28, F_MIN = 45, F_MAX = 12000, BASS_BANDS = 5, ROWS = 9;

export class DiscoEngine {
  constructor() {
    this.bands = new Float32Array(N);
    this.prev = new Float32Array(N);
    this.hold = new Float32Array(N);
    this.analyser = null;
    this.reset();
  }

  reset() {
    this.bands.fill(0); this.prev.fill(0); this.hold.fill(0);
    this.bandMax = new Float32Array(N).fill(0.5);
    this.bpm = 0; this.candBpm = 0; this.candN = 0;
    this.kickPulse = 0; this.kick = 0; this.ringAt = -1e9; this.lastOnset = -1e9;
    this.beatTime = null; this.prevBass = 0; this.avgFlux = 0.02; this.bassLevel = 0;
    this.series = []; this.lastCalc = 0; this.sparkles = []; this.lastT = 0;
    this.grid = null;            // precomputed { bpm, offset } from the build step
    this.kickSharp = 0; this.melodyFlash = 0;
  }

  setGrid(bpm, offset) { this.grid = bpm ? { bpm, offset: offset || 0 } : null; if (this.grid) this.bpm = bpm; }

  attach(analyser, sampleRate) {
    if (!analyser) return false;
    if (this.analyser === analyser) return true;
    this.analyser = analyser;
    this.data = new Uint8Array(analyser.frequencyBinCount);
    const binHz = sampleRate / analyser.fftSize;
    this.ranges = Array.from({ length: N }, (_, i) => {
      const f0 = F_MIN * Math.pow(F_MAX / F_MIN, i / N), f1 = F_MIN * Math.pow(F_MAX / F_MIN, (i + 1) / N);
      const a = Math.max(1, Math.floor(f0 / binHz));
      return [a, Math.max(a + 1, Math.ceil(f1 / binHz))];
    });
    this.bassRange = [Math.max(1, Math.floor(40 / binHz)), Math.max(3, Math.ceil(140 / binHz))];
    return true;
  }

  /** Call once per animation frame. `now` in ms. */
  update(now, playing, trackTime) {
    const t = now / 1000, dt = clamp((now - this.lastT) / 1000, 0.001, 0.1);
    this.lastT = now;
    if (!this.analyser || !playing) {                       // fade out when paused
      const d = Math.exp(-dt * 6);
      for (let i = 0; i < N; i++) { this.bands[i] *= d; this.hold[i] *= d; }
      this.kickPulse *= d; this.kick *= d; this.kickSharp *= d; this.melodyFlash *= d;
      return;
    }
    const data = this.data;
    this.analyser.getByteFrequencyData(data);

    // --- frequency bands (with a slow automatic gain so quiet and loud songs both light up) ---
    for (let i = 0; i < N; i++) {
      const [a, b] = this.ranges[i];
      let s = 0;
      for (let k = a; k < b; k++) s += data[k];
      const e = s / ((b - a) * 255);
      this.bandMax[i] = Math.max(e, this.bandMax[i] * Math.exp(-dt * 0.12));
      const lvl = clamp((e - this.bandMax[i] * 0.55) / (this.bandMax[i] * 0.45 + 1e-3), 0, 1);
      this.prev[i] = this.bands[i];
      this.bands[i] = lvl > this.bands[i] ? lvl : this.bands[i] * Math.exp(-dt * 9);
      this.hold[i] = Math.max(this.bands[i], this.hold[i] - dt * 0.55);
    }

    // --- kick: onset of the 40-140 Hz band ---
    let sb = 0;
    const [ra, rb] = this.bassRange;
    for (let k = ra; k < rb; k++) sb += data[k];
    const bass = sb / ((rb - ra) * 255);
    this.bassLevel = bass;
    const flux = bass - this.prevBass;
    this.prevBass = bass;
    this.avgFlux = this.avgFlux * 0.97 + Math.max(0, flux) * 0.03;
    if (flux > Math.max(0.03, this.avgFlux * 2.2) && bass > 0.3 && t - this.lastOnset > 0.17) {
      this.lastOnset = t; this.ringAt = t; this.kickPulse = 1;
      if (this.grid) { /* beat grid is precomputed: exact, no nudging */ }
      else if (this.bpm) {                                   // nudge the beat clock towards real hits that land near the beat
        const period = 60 / this.bpm;
        let d = (((t - this.beatTime) % period) + period) % period;
        if (d > period / 2) d -= period;
        if (Math.abs(d) < period * 0.22) this.beatTime += d * 0.35;
      } else this.beatTime = t;
    }
    this.kickPulse *= Math.exp(-dt * 8);

    // --- tempo ---
    this.series.push({ t, v: bass });
    while (this.series.length && t - this.series[0].t > 12) this.series.shift();
    if (!this.grid && t - this.lastCalc > 0.5) { this.lastCalc = t; this.calcBpm(t); }

    // beat clock: blink on the predicted beat too
    let beatEnv = 0;
    if (this.grid && trackTime != null) {                    // exact beats from the precomputed grid (works after seeks too)
      const period = 60 / this.grid.bpm, since = (((trackTime - this.grid.offset) % period) + period) % period;
      beatEnv = Math.exp((-since / period) * 7) * 0.95;           // tight attack/decay so it lands on the kick
      this.bpm = this.grid.bpm;
    } else if (this.bpm && this.beatTime != null) {
      const period = 60 / this.bpm, since = (((t - this.beatTime) % period) + period) % period;
      beatEnv = Math.exp((-since / period) * 5) * 0.85;
    }
    this.kick = Math.max(this.kickPulse, beatEnv);
    this.kickSharp = Math.pow(this.kick, 1.6);                      // only strong beats move things much

    // --- melody sparkles: sudden rises in the colourful (high) bands ---
    let spawned = 0;
    for (let i = BASS_BANDS + 4; i < N && spawned < 3; i++) {
      if (this.bands[i] - this.prev[i] > 0.3 && Math.random() < 0.8) {
        this.sparkles.push({ x: (i + 0.5) / N + (Math.random() - 0.5) * 0.03, dy: (Math.random() - 0.5) * 0.3, hue: this.hue(i, t), t, life: 0.7 + Math.random() * 0.5, size: 3 + Math.random() * 5 });
        spawned++;
      }
    }
    this.melodyFlash = Math.max(this.melodyFlash * Math.exp(-dt * 11), spawned ? 0.8 : 0);
    if (this.sparkles.length > 90) this.sparkles.splice(0, this.sparkles.length - 90);
    this.sparkles = this.sparkles.filter((s) => t - s.t < s.life);
  }

  hue(i, t) { return (30 + ((i - BASS_BANDS) / (N - BASS_BANDS)) * 290 + t * 18) % 360; }

  /** Autocorrelation of the kick envelope over the last 8 s -> BPM (70-176). */
  calcBpm(t) {
    const S = this.series, span = 8, rate = 50, n = span * rate;
    if (S.length < 20 || t - S[0].t < 5) return;
    const x = new Float32Array(n);
    let j = 0, mean = 0;
    for (let k = 0; k < n; k++) {
      const tt = t - span + k / rate;
      while (j < S.length - 1 && S[j + 1].t < tt) j++;
      x[k] = S[j].v; mean += x[k];
    }
    mean /= n;
    let zero = 0;
    for (let k = 0; k < n; k++) { x[k] -= mean; zero += x[k] * x[k]; }
    if (zero < 1e-4) return;
    const ac = new Float32Array(46);
    for (let lag = 12; lag <= 45; lag++) { let s = 0; for (let k = 0; k < n - lag; k++) s += x[k] * x[k + lag]; ac[lag] = s / zero; }
    let best = 17;
    for (let l = 17; l <= 43; l++) if (ac[l] > ac[best]) best = l;
    if (best >= 34 && ac[Math.round(best / 2)] >= 0.8 * ac[best]) best = Math.round(best / 2);   // prefer the beat over the bar
    if (ac[best] < 0.12) return;
    const a = ac[best - 1], b = ac[best], c = ac[best + 1], den = a - 2 * b + c;
    const lag = den ? best + (0.5 * (a - c)) / den : best;
    const bpm = (60 * rate) / lag;
    if (!this.bpm) { this.bpm = bpm; if (this.beatTime == null) this.beatTime = this.lastOnset; return; }
    if (Math.abs(bpm - this.bpm) / this.bpm < 0.05) { this.bpm = this.bpm * 0.7 + bpm * 0.3; this.candN = 0; }
    else {                                                     // a different tempo has to persist before we follow it
      if (Math.abs(bpm - this.candBpm) < 3) this.candN++; else { this.candBpm = bpm; this.candN = 1; }
      if (this.candN >= 3) { this.bpm = bpm; this.candN = 0; }
    }
  }
}

/** Draw the lights onto a canvas that covers the whole player (it sits between the artwork and the controls). */
export function drawDisco(canvas, eng, now) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const [ar, ag, ab] = getAccent(), t = now / 1000, k = eng.kick;
  const acc = (a) => `rgba(${ar},${ag},${ab},${a})`;

  // kick: soft screen flash (capped, so it never strobes hard), a burst from the centre and an expanding ring
  const flash = 0.1 * eng.kickSharp;                                  // slight kick flash in the theme colour
  if (flash > 0.004) { g.fillStyle = acc(flash.toFixed(3)); g.fillRect(0, 0, w, h); }
  if (eng.melodyFlash > 0.05) { g.fillStyle = `rgba(255,255,255,${(0.07 * eng.melodyFlash).toFixed(3)})`; g.fillRect(0, 0, w, h); }   // a soft flick on melodic hits
  const cx = w / 2, cy = h * 0.4;
  if (k > 0.02) {
    const rad = h * (0.16 + 0.34 * k), grad = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grad.addColorStop(0, acc((0.45 * k).toFixed(3))); grad.addColorStop(1, acc(0));
    g.fillStyle = grad; g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  const age = t - eng.ringAt;
  if (age < 0.55) {
    g.strokeStyle = acc(((1 - age / 0.55) * 0.85).toFixed(3)); g.lineWidth = 3 * dpr;
    g.beginPath(); g.arc(cx, cy, h * (0.05 + age * 0.85), 0, Math.PI * 2); g.stroke();
  }

  // LED columns mirrored around the centre line: bass in the accent colour, everything above in full colour
  const pitch = w / N, rowH = (h * 0.17) / ROWS, dotR = Math.min(pitch * 0.34, rowH * 0.46);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) * pitch, lvl = eng.bands[i], lit = Math.round(lvl * ROWS), cap = Math.round(eng.hold[i] * ROWS);
    const col = i < BASS_BANDS ? acc(1) : `hsl(${eng.hue(i, t).toFixed(0)} 95% 60%)`;
    g.fillStyle = col;
    for (let r = 0; r < ROWS; r++) {
      const on = r < lit, isCap = !on && r === cap - 1 && cap > lit;
      g.globalAlpha = on ? 0.95 - (r / ROWS) * 0.25 : isCap ? 0.9 : 0.07;
      const off = (r + 0.5) * rowH;
      g.beginPath(); g.arc(x, cy - off, dotR, 0, Math.PI * 2); g.arc(x, cy + off, dotR, 0, Math.PI * 2); g.fill();
    }
  }
  g.globalAlpha = 1;

  // sparkles for melodic hits
  for (const s of eng.sparkles) {
    const a = (t - s.t) / s.life;
    if (a >= 1) continue;
    const x = s.x * w, y = cy + s.dy * h - a * h * 0.05, r = s.size * dpr * (1 - a * 0.5);
    g.fillStyle = `hsla(${s.hue.toFixed(0)} 100% 65% / ${(0.35 * (1 - a)).toFixed(3)})`;
    g.beginPath(); g.arc(x, y, r * 2.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = `hsla(${s.hue.toFixed(0)} 100% 85% / ${(1 - a).toFixed(3)})`;
    g.beginPath(); g.arc(x, y, r * 0.7, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `hsla(${s.hue.toFixed(0)} 100% 90% / ${(0.8 * (1 - a)).toFixed(3)})`; g.lineWidth = dpr;
    g.beginPath(); g.moveTo(x - r * 2, y); g.lineTo(x + r * 2, y); g.moveTo(x, y - r * 2); g.lineTo(x, y + r * 2); g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}
