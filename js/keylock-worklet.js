// Pitch lock for a deck whose speed is changed. The audio element plays like a record (preservesPitch off: clean, but the pitch follows the
// speed) and this puts the pitch back: it reads the sound 1/rate as fast as it comes in. That drifts, so about once a second it jumps by a few
// hundredths of a second to a spot that looks the same (the best correlation) and cross-fades. The browsers' own pitch keeping splices about a
// hundred times a second, which smears chords and bass into something that sounds out of tune.
/* global AudioWorkletProcessor, registerProcessor, sampleRate */
const SIZE = 1 << 14;                      // ring buffer (samples)
const MASK = SIZE - 1;

registerProcessor('keylock', class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'rate', defaultValue: 1, minValue: 0.5, maxValue: 2, automationRate: 'k-rate' }]; }

  constructor() {
    super();
    const ms = (v) => Math.round((v / 1000) * sampleRate);
    this.D = ms(36);                       // the delay it keeps to (the same for every deck, so that two decks stay in step)
    this.H = ms(13);                       // how far the delay may drift before a jump
    this.J = ms(26);                       // the length of a jump ...
    this.S = ms(11);                       // ... give or take this much
    this.M = ms(10);                       // how much sound is compared
    this.F = ms(8);                        // cross-fade
    this.wait = ms(11);                    // how long a jump may wait for a drum hit to pass
    this.buf = [new Float32Array(SIZE), new Float32Array(SIZE)];
    this.w = 0;                            // samples written
    this.r = -this.D;                      // where we read
    this.old = 0;                          // the read position that is fading out
    this.fade = 0;                         // samples left of the cross-fade
  }

  /** the jump (samples, + = forward) whose sound is most like the sound here */
  find(dir) {
    const [a, b] = this.buf, from = Math.floor(this.r);
    const mono = (i) => a[i & MASK] + b[i & MASK];
    let best = -Infinity, at = this.J;
    const tryJump = (j) => {
      let xy = 0, yy = 1e-9;
      for (let k = 0; k < this.M; k += 4) { const x = mono(from + k), y = mono(from + dir * j + k); xy += x * y; yy += y * y; }
      const score = xy / Math.sqrt(yy);
      if (score > best) { best = score; at = j; }
    };
    for (let j = this.J - this.S; j <= this.J + this.S; j += 4) tryJump(j);
    const near = at;
    for (let j = near - 3; j <= near + 3; j++) tryJump(j);
    return dir * at;
  }

  /** would a jump here skip or repeat the start of a drum hit? */
  hit(dir) {
    const [a, b] = this.buf, from = Math.floor(this.r), step = this.M >> 2;
    const peak = (i0, i1) => { let m = 0; for (let i = i0; i < i1; i += 3) m = Math.max(m, Math.abs(a[i & MASK] + b[i & MASK])); return m; };
    let before = peak(from - 2 * this.M, from - (dir > 0 ? 0 : this.J));
    for (let i = dir > 0 ? from : from - this.J, end = dir > 0 ? from + this.J : from; i < end; i += step) {
      const p = peak(i, i + step);
      if (p > 0.05 && p > 1.9 * before) return true;
      before = Math.max(before * 0.8, p);
    }
    return false;
  }

  read(c, pos) {
    const i = Math.floor(pos), f = pos - i, b = this.buf[c];
    if (f === 0) return b[i & MASK];
    const p0 = b[(i - 1) & MASK], p1 = b[i & MASK], p2 = b[(i + 1) & MASK], p3 = b[(i + 2) & MASK];   // cubic (Hermite)
    return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
  }

  process(inputs, outputs, params) {
    const input = inputs[0], out = outputs[0], n = out[0].length;
    const L = input[0], R = input[1] || input[0];
    for (let i = 0; i < n; i++) { this.buf[0][(this.w + i) & MASK] = L ? L[i] : 0; this.buf[1][(this.w + i) & MASK] = R ? R[i] : 0; }
    this.w += n;
    const rate = params.rate[0], dir = rate > 1.0015 ? 1 : rate < 0.9985 ? -1 : 0, lo = this.D - this.H, hi = this.D + this.H;
    // at the normal speed the delay eases back to its usual length (a speed change far too small to hear), so both decks line up again
    const off = this.w - n - this.r - this.D, step = dir ? 1 / rate : 1 + (Math.abs(off) < 48 ? 0 : Math.max(-0.002, Math.min(0.002, off / (sampleRate * 4))));
    for (let i = 0; i < n; i++) {
      const delay = this.w - n + i - this.r;
      // jump when the drift has used up its room (the other edge only as a safety, e.g. when the direction of the change turns round)
      const jump = delay > (dir > 0 ? hi : hi + this.J) ? 1 : delay < (dir < 0 ? lo : lo - this.H * 0.8) ? -1 : 0;
      // a drum hit in the way: wait for it to pass, as long as there is room
      if (!this.fade && jump && (Math.abs(delay - this.D) > this.H + this.wait || !(i & 63 ? true : this.hit(jump)))) {
        const j = this.find(jump);
        this.old = this.r; this.r += j; this.fade = this.F;
      }
      const t = this.fade ? this.fade / this.F : 0;
      for (let c = 0; c < out.length; c++) {
        const now = this.read(c & 1, this.r);
        out[c][i] = t ? now + (this.read(c & 1, this.old) - now) * t : now;
      }
      this.r += step;
      if (this.fade) { this.old += step; this.fade--; }
    }
    return true;
  }
});
