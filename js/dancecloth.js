// A skirt that swings. The hem is a chain of points hanging from the hips: each one is a spring (with some damping) that is pulled
// along when the hips are thrown to one side, so the hem lags behind the hips, overshoots and settles; neighbouring points drag at
// each other, the outer ones swing more than the middle, and a hem that is out to the side also rises a little (it flares). Landing from
// a jump or dropping into a squat makes the hem float up and settle. It is a handful of numbers per frame: no mesh, no collisions.
// A character that wears a skirt draws its hem points through `cloth.at(u)` (u from -1 at the left of the hem to 1 at the right).

const N = 7;                       // hem points, left to right
const STIFF = 62, DAMP = 6.5, LINK = 36, LIMIT = 24, STEP = 1 / 90;

export class Cloth {
  constructor() { this.x = new Float32Array(N); this.v = new Float32Array(N); this.rise = 0; this.rv = 0; this.last = null; this.vx = 0; this.vy = 0; this.on = true; }
  /** everything settles at once (the skirt is switched off, or the dancer jumped somewhere else) */
  reset() { this.x.fill(0); this.v.fill(0); this.rise = this.rv = this.vx = this.vy = 0; this.last = null; }
  /**
   * Moves the skirt on by dt seconds while the hips are at (hx, hy) in the units of the pose (hy: how high above the floor, up is
   * positive). Returns whether anything is still moving.
   */
  step(dt, hx, hy) {
    if (!this.on) { if (this.last) this.reset(); return false; }
    const last = this.last;
    this.last = [hx, hy];
    if (!last || dt <= 0) return false;
    const vx = (hx - last[0]) / dt, vy = (hy - last[1]) / dt;
    let ax = (vx - this.vx) / dt, ay = (vy - this.vy) / dt;
    this.vx = vx; this.vy = vy;
    const lim = (v, m) => (v > m ? m : v < -m ? -m : v);
    ax = lim(ax, 2600); ay = lim(ay, 2600);                              // a drag or a cut to another move is not a shake
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(STEP, left); left -= h;
      for (let i = 0; i < N; i++) {
        const u = (i / (N - 1)) * 2 - 1, lever = 0.55 + 0.45 * Math.abs(u);       // the hem swings more than the waist, the corners more than the middle
        const a = this.x[i - 1] !== undefined ? this.x[i - 1] : this.x[i], b = this.x[i + 1] !== undefined ? this.x[i + 1] : this.x[i];
        const f = -STIFF * this.x[i] - DAMP * this.v[i] + LINK * (a + b - 2 * this.x[i]) - lever * ax * 1.5;
        this.v[i] += f * h;
      }
      for (let i = 0; i < N; i++) { this.x[i] = lim(this.x[i] + this.v[i] * h, LIMIT); }
      this.rv += (-70 * this.rise - 5.5 * this.rv - ay * 0.16) * h;                // the hem floats when the hips fall, sinks when they rise
      this.rise = lim(this.rise + this.rv * h, 14);
    }
    return true;
  }
  /** how far the hem has moved at u (-1 left .. 1 right), in pose units: dx sideways, dy upwards-negative (the hem flares up as it swings out) */
  at(u, k = 1) {
    const p = ((Math.max(-1, Math.min(1, u)) + 1) / 2) * (N - 1), i = Math.min(N - 2, Math.floor(p)), t = p - i;
    const dx = (this.x[i] + (this.x[i + 1] - this.x[i]) * t) * k;
    return { dx, dy: -Math.abs(dx) * 0.2 - this.rise * (0.35 + 0.65 * Math.abs(u)) * k };
  }
  /** the largest sideways swing right now (to tell whether it is worth drawing it any other way) */
  get swing() { let m = 0; for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(this.x[i])); return m; }
}
