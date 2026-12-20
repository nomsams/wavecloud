// A steady clock for things that scroll with the song (the notes of Hero, the road of Drive). The media clock of a phone moves in
// coarse steps, and the time between the steps is only a guess (player.smoothTime): the guess lands behind, then jumps ahead at the next
// step, and the notes near the hit line, where a little time is many pixels, shake. SmoothClock runs on its own from frame to frame,
// and is only pulled gently towards what the media clock says: a seek or a new song (a big difference) moves it at once.

const GLIDE = 0.25;       // seconds: how fast it is pulled to the media clock
const SEEK = 0.35;        // seconds: a bigger difference than this is a jump in the song

export class SmoothClock {
  constructor() { this.t = 0; this.at = 0; this.raw = NaN; this.rawAt = 0; this.rate = 1; }
  /** @param now performance.now() (ms)  @param raw the media clock (s)  @param playing  @param rate the playback rate. Returns the song time (s). */
  read(now, raw, playing = true, rate = 1) {
    if (raw !== this.raw) { this.raw = raw; this.rawAt = now; }
    const dt = Math.min(0.1, Math.max(0, (now - this.at) / 1000));
    this.at = now; this.rate = rate;
    if (!playing) { this.t = raw; return raw; }
    const est = raw + Math.min(0.25, ((now - this.rawAt) / 1000) * rate);          // what the media clock probably says by now
    let t = this.t + dt * rate;
    const err = est - t;
    if (!(Math.abs(err) < SEEK)) t = est;                                           // a seek, or the first frame
    else t += err * (1 - Math.exp(-dt / GLIDE));
    this.t = t;
    return t;
  }
  /** the time at `now` between frames (a tap), without moving the clock */
  peek(now) { return this.t + (Math.min(0.1, Math.max(0, (now - this.at) / 1000))) * this.rate; }
}
