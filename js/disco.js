// Disco mode: a live FFT (Web Audio AnalyserNode) drives the lights.
//  * the low band (kick) is tracked for onsets; a tempo tracker estimates the BPM from the kick envelope and keeps a
//    beat clock, so the kick blinks on the beat even when a hit is weak
//  * the spectrum becomes segmented LED bars standing on a glowing floor, with a reflection: bass in the theme accent,
//    everything above in full colour, a springy gravity fall, floating peak caps, and the whole stack bounces on the kick
//  * melodic hits in the high bands throw sparkles
import { fit, getAccent } from './waveform.js';
import { clamp } from './util.js';

const F_MIN = 38, F_MAX = 14000, ROWS = 20;

export class DiscoEngine {
  constructor() {
    this.analyser = null; this.binHz = 21; this.N = 0;
    this.setBands(40);
    this.reset();
  }

  /** Number of bars (the drawing picks it from the screen width). */
  setBands(n) {
    n = Math.max(16, Math.round(n));
    if (this.N === n) return;
    this.N = n; this.bassBands = Math.max(4, Math.round(n * 0.18));
    this.bands = new Float32Array(n); this.prev = new Float32Array(n); this.vel = new Float32Array(n);
    this.cap = new Float32Array(n); this.capVel = new Float32Array(n); this.capHold = new Float32Array(n);
    this.bandMax = new Float32Array(n).fill(0.5);
    this.ranges = null;
    if (this.analyser) this.buildRanges();
  }

  buildRanges() {
    const N = this.N, binHz = this.binHz;
    this.ranges = Array.from({ length: N }, (_, i) => {
      const f0 = F_MIN * Math.pow(F_MAX / F_MIN, i / N), f1 = F_MIN * Math.pow(F_MAX / F_MIN, (i + 1) / N);
      const a = Math.max(1, Math.floor(f0 / binHz));
      return [a, Math.max(a + 1, Math.ceil(f1 / binHz)), Math.sqrt(f0 * f1) / binHz];   // [first bin, end bin, centre bin]
    });
  }

  reset() {
    this.bands.fill(0); this.prev.fill(0); this.vel.fill(0); this.cap.fill(0); this.capVel.fill(0); this.capHold.fill(0);
    this.bandMax.fill(0.5);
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
    this.binHz = sampleRate / analyser.fftSize;
    this.buildRanges();
    this.bassRange = [Math.max(1, Math.floor(40 / this.binHz)), Math.max(3, Math.ceil(140 / this.binHz))];
    return true;
  }

  /** Call once per animation frame. `now` in ms. */
  update(now, playing, trackTime) {
    const t = now / 1000, dt = clamp((now - this.lastT) / 1000, 0.001, 0.1);
    this.lastT = now;
    const N = this.N;
    if (!this.analyser || !playing || !this.ranges) {       // fade out when paused
      const d = Math.exp(-dt * 6);
      for (let i = 0; i < N; i++) { this.bands[i] *= d; this.cap[i] *= d; }
      this.kickPulse *= d; this.kick *= d; this.kickSharp *= d; this.melodyFlash *= d;
      return;
    }
    const data = this.data;
    this.analyser.getByteFrequencyData(data);

    // --- frequency bands (with a slow automatic gain so quiet and loud songs both light up) ---
    for (let i = 0; i < N; i++) {
      const [a, b, c] = this.ranges[i];
      let e;
      if (b - a <= 2) { const i0 = Math.floor(c), fr = c - i0; e = (data[i0] * (1 - fr) + data[Math.min(data.length - 1, i0 + 1)] * fr) / 255; }   // sub-bin bands: interpolate, so the lows stay smooth
      else { let s = 0; for (let k = a; k < b; k++) s += data[k]; e = s / ((b - a) * 255); }
      this.bandMax[i] = Math.max(e, this.bandMax[i] * Math.exp(-dt * 0.12));
      const lvl = clamp((e - this.bandMax[i] * 0.5) / (this.bandMax[i] * 0.5 + 1e-3), 0, 1);
      this.prev[i] = this.bands[i];
      if (lvl >= this.bands[i]) { this.bands[i] += (lvl - this.bands[i]) * Math.min(1, dt * 40); this.vel[i] = 0; }   // fast attack
      else { this.vel[i] += dt * 5.5; this.bands[i] = Math.max(lvl, this.bands[i] - this.vel[i] * dt); }              // gravity fall
      // peak cap: sticks for a moment, then drops
      if (this.bands[i] >= this.cap[i]) { this.cap[i] = this.bands[i]; this.capVel[i] = 0; this.capHold[i] = 0.22; }
      else if (this.capHold[i] > 0) this.capHold[i] -= dt;
      else { this.capVel[i] += dt * 1.8; this.cap[i] = Math.max(this.bands[i], this.cap[i] - this.capVel[i] * dt); }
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
    for (let i = this.bassBands + 3; i < N && spawned < 3; i++) {
      if (this.bands[i] - this.prev[i] > 0.12 && Math.random() < 0.8) {
        this.sparkles.push({ x: (i + 0.5) / N, level: this.bands[i], hue: this.hue(i, t), t, life: 0.7 + Math.random() * 0.5, size: 3 + Math.random() * 5, drift: (Math.random() - 0.5) * 0.03 });
        spawned++;
      }
    }
    this.melodyFlash = Math.max(this.melodyFlash * Math.exp(-dt * 11), spawned ? 0.8 : 0);
    if (this.sparkles.length > 90) this.sparkles.splice(0, this.sparkles.length - 90);
    this.sparkles = this.sparkles.filter((s) => t - s.t < s.life);
  }

  hue(i, t) { return (20 + ((i - this.bassBands) / (this.N - this.bassBands)) * 300 + t * 18) % 360; }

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
  eng.setBands(clamp(Math.round(w / dpr / 10), 28, 72));
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const [ar, ag, ab] = getAccent(), t = now / 1000, k = eng.kick, ks = eng.kickSharp, N = eng.N;
  const acc = (a) => `rgba(${ar},${ag},${ab},${a})`;

  // kick: soft screen flash (capped, so it never strobes hard) and a burst + ring from the centre
  const flash = 0.1 * ks;
  if (flash > 0.004) { g.fillStyle = acc(flash.toFixed(3)); g.fillRect(0, 0, w, h); }
  if (eng.melodyFlash > 0.05) { g.fillStyle = `rgba(255,255,255,${(0.06 * eng.melodyFlash).toFixed(3)})`; g.fillRect(0, 0, w, h); }
  const cx = w / 2, base = h * 0.5, maxH = h * 0.35;
  if (k > 0.02) {
    const rad = h * (0.16 + 0.34 * k), cy0 = h * 0.4, grad = g.createRadialGradient(cx, cy0, 0, cx, cy0, rad);
    grad.addColorStop(0, acc((0.4 * k).toFixed(3))); grad.addColorStop(1, acc(0));
    g.fillStyle = grad; g.fillRect(cx - rad, cy0 - rad, rad * 2, rad * 2);
  }
  const age = t - eng.ringAt;
  if (age < 0.55) {
    g.strokeStyle = acc(((1 - age / 0.55) * 0.8).toFixed(3)); g.lineWidth = 3 * dpr;
    g.beginPath(); g.arc(cx, h * 0.4, h * (0.05 + age * 0.85), 0, Math.PI * 2); g.stroke();
  }

  // ---- bars ----
  const pitch = w / N, bw = Math.max(2, pitch * 0.74), segH = maxH / ROWS, gap = Math.max(1.5, segH * 0.16), bounce = 1 + 0.1 * ks;
  const colors = Array.from({ length: N }, (_, i) => (i < eng.bassBands ? [ar, ag, ab] : hsl2rgb(eng.hue(i, t), 0.95, 0.58)));
  g.globalCompositeOperation = 'lighter';

  // floor: a glowing horizon that flashes on the kick, and a pool of accent light
  const floor = g.createLinearGradient(0, 0, w, 0);
  floor.addColorStop(0, acc(0)); floor.addColorStop(0.5, acc((0.35 + 0.55 * k).toFixed(3))); floor.addColorStop(1, acc(0));
  g.fillStyle = floor; g.fillRect(0, base - dpr, w, 2 * dpr);
  const R = w * 0.6;
  g.save(); g.translate(cx, base); g.scale(1, 0.28);
  const pool = g.createRadialGradient(0, 0, 0, 0, 0, R);
  pool.addColorStop(0, acc((0.12 + 0.3 * ks).toFixed(3))); pool.addColorStop(1, acc(0));
  g.fillStyle = pool; g.fillRect(-R, -R, R * 2, R * 2); g.restore();

  const barsPass = (flip, alphaMul, heightMul) => {
    g.save();
    g.translate(0, base); g.scale(1, flip * heightMul);
    for (let i = 0; i < N; i++) {
      const lvl = Math.min(1, eng.bands[i] * bounce), x = i * pitch + (pitch - bw) / 2;
      const [r, gg, b] = colors[i];
      const lit = lvl * ROWS, full = Math.floor(lit), part = lit - full, capRow = Math.min(ROWS - 1, Math.floor(eng.cap[i] * ROWS));
      // soft glow column behind the bar
      if (lvl > 0.05) {
        const gl = g.createLinearGradient(0, 0, 0, -lvl * maxH);
        gl.addColorStop(0, `rgba(${r | 0},${gg | 0},${b | 0},${(0.0 * alphaMul).toFixed(3)})`); gl.addColorStop(1, `rgba(${r | 0},${gg | 0},${b | 0},${(0.22 * alphaMul).toFixed(3)})`);
        g.fillStyle = gl; g.fillRect(x - pitch * 0.45, -lvl * maxH, bw + pitch * 0.9, lvl * maxH);
      }
      for (let row = 0; row < ROWS; row++) {
        const y = -(row + 1) * segH + gap / 2;
        let a, fill;
        if (row < full) { a = 0.55 + 0.4 * (row / ROWS); fill = 0; }
        else if (row === full && part > 0.15) { a = 0.55 * part + 0.1; fill = 0; }
        else if (row === capRow && eng.cap[i] > lvl + 0.04) { a = 0.95; fill = 1; }
        else { a = 0.028; fill = 0; }
        if (a < 0.03 && alphaMul < 0.5) continue;                                  // skip the ghost grid in the reflection
        const hot = row === full - 1 && row >= 0 && lvl > 0.1;                      // brightest tip of the bar
        g.fillStyle = fill || hot ? `rgba(${Math.min(255, r + 120) | 0},${Math.min(255, gg + 120) | 0},${Math.min(255, b + 120) | 0},${(a * alphaMul).toFixed(3)})` : `rgba(${r | 0},${gg | 0},${b | 0},${(a * alphaMul).toFixed(3)})`;
        g.fillRect(x, y, bw, segH - gap);
      }
    }
    g.restore();
  };
  barsPass(1, 1, 1);
  barsPass(-1, 0.22, 0.34);                                                         // reflection on the floor

  // sparkles for melodic hits: they pop above the bar that triggered them
  for (const s of eng.sparkles) {
    const a = (t - s.t) / s.life;
    if (a >= 1) continue;
    const x = (s.x + s.drift * a) * w, y = base - Math.min(1, s.level) * maxH - h * 0.03 - a * h * 0.07, r = s.size * dpr * (1 - a * 0.5);
    g.fillStyle = `hsla(${s.hue.toFixed(0)} 100% 65% / ${(0.35 * (1 - a)).toFixed(3)})`;
    g.beginPath(); g.arc(x, y, r * 2.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = `hsla(${s.hue.toFixed(0)} 100% 85% / ${(1 - a).toFixed(3)})`;
    g.beginPath(); g.arc(x, y, r * 0.7, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `hsla(${s.hue.toFixed(0)} 100% 90% / ${(0.8 * (1 - a)).toFixed(3)})`; g.lineWidth = dpr;
    g.beginPath(); g.moveTo(x - r * 2, y); g.lineTo(x + r * 2, y); g.moveTo(x, y - r * 2); g.lineTo(x, y + r * 2); g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}

function hsl2rgb(hh, s, l) {
  hh = ((hh % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const c = (tt) => { tt = (tt + 1) % 1; return Math.round(255 * (tt < 1 / 6 ? p + (q - p) * 6 * tt : tt < 0.5 ? q : tt < 2 / 3 ? p + (q - p) * (2 / 3 - tt) * 6 : p)); };
  return [c(hh + 1 / 3), c(hh), c(hh - 1 / 3)];
}
