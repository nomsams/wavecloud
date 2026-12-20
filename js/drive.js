// "Drive": the second game of the Hero view, in the spirit of the neon arcade car games. A synthwave highway with three lanes, a sun on the
// horizon, and a DeLorean at the bottom. Blocks come down the road on the kicks and snares of the song, and glowing orbs on its melody.
// The car drives itself along the route (which is always fair: there is a free lane to reach in every row); touch the road, or press an arrow
// key, to take the wheel, and after a few seconds without a touch the autopilot takes it back. Everything comes from the same notes as the
// guitar game (extractNotes in js/hero.js), so the blocks land on the beat. makeDrive and DriveGame are plain numbers (tools/test-drive.mjs);
// drawDrive needs a canvas.

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const AHEAD = 2.6;                 // seconds of the song that are on the road
const N = 3;                       // lanes
const MANUAL = 3000;               // ms the autopilot waits after a touch
const LEAD = 0.4;                  // s ahead of a block or orb that the autopilot changes lane
const PINK = [255, 45, 149], CYAN = [0, 229, 255], YELLOW = [255, 230, 80], VIOLET = [124, 58, 237], RED = [255, 50, 90];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;

/**
 * The two levels. gap: the least time between two rows of blocks; lv: how strong a kick or snare has to be to bring a block (0 soft ..3 strong);
 * block: lanes blocked in a row (the others are free); move: how often the free lane moves over by one; orbLv, orbGap: the melody notes that
 * become orbs; tol: how close (in lanes) the car has to be to a block or an orb to hit it.
 */
export const DRIVES = {
  drive: { label: 'Drive', gap: 0.85, lv: 3, block: 1, move: 0.7, orbLv: 2, orbGap: 0.4, tol: 0.58 },
  drivehard: { label: 'Drive hard', gap: 0.42, lv: 2, block: 2, move: 0.8, orbLv: 1, orbGap: 0.22, tol: 0.64 },
};

const rng = (seed) => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };

/**
 * The road of a song at a level: rows of blocks { t, blocked: [lane..], safe } (the free lane `safe` moves over by at most one lane from one
 * row to the next, so it can always be reached) and orbs { t, lane } in the free lane of the rows near them (never in a blocked lane).
 * @param song the result of extractNotes (js/hero.js)  @param diff a key of DRIVES
 */
export function makeDrive(song, diff = 'drive') {
  const D = DRIVES[diff] || DRIVES.drive, k0 = song.lanes[0].length, r = rng(Math.round(song.per * 1000) + k0 * 7919 + (diff === 'drivehard' ? 17 : 0));
  const build = (lv) => {
    const cand = []; for (const l of [0, 1]) for (const n of song.lanes[l]) if (n.lv >= lv) cand.push(n.t);
    cand.sort((a, b) => a - b);
    const rows = []; let last = -1e9, safe = 1;
    for (const t of cand) {
      if (t < 2.5 || t - last < D.gap) continue;
      let s = safe;
      if (r() < D.move) { s = safe + (r() < 0.5 ? -1 : 1); if (s < 0 || s >= N) s = safe + (s < 0 ? 1 : -1); }
      const others = [0, 1, 2].filter((x) => x !== s);
      let blocked;
      if (D.block >= 2) blocked = others;
      else blocked = [s !== safe && others.includes(safe) ? safe : others[Math.floor(r() * others.length)]];   // the old lane is the one that gets blocked when she has to move
      rows.push({ t, blocked, safe: s }); safe = s; last = t;
    }
    return rows;
  };
  let rows = build(D.lv);
  for (let lv = D.lv - 1; rows.length < 12 && lv >= 1; lv--) rows = build(lv);        // a quiet song still gets a road
  const orbs = []; let lastO = -1e9;
  const melody = [...song.lanes[3], ...song.lanes[4]].filter((n) => n.lv >= D.orbLv).sort((a, b) => a.t - b.t);
  for (const n of melody) {
    if (n.t < 2 || n.t - lastO < D.orbGap) continue;
    let before = null, after = null;
    for (const row of rows) { if (row.t <= n.t) before = row; else { after = row; break; } }
    const nearB = before && n.t - before.t < 0.3, nearA = after && after.t - n.t < 0.3;
    let lane;
    if (nearB && nearA) { if (before.safe !== after.safe) continue; lane = before.safe; }
    else if (nearB) lane = before.safe; else if (nearA) lane = after.safe; else lane = before ? before.safe : 1;
    orbs.push({ t: n.t, lane }); lastO = n.t;
  }
  return { rows, orbs };
}

/** which lane a finger is over (the road is as wide as drawDrive makes it); beyond the road is the outer lane */
export function driveLaneAtX(x, width, height) {
  const hw = Math.min(width * 0.36, height * 0.5);
  return clamp(Math.floor(((x - width / 2) / (2 * hw) + 0.5) * N), 0, N - 1);
}

export class DriveGame {
  constructor() { this.on = false; this.diff = 'drive'; this.clear(); }
  clear() {
    this.score = 0; this.combo = 0; this.best = 0; this.cleared = 0; this.crashed = 0; this.taken = 0; this.pop = null; this.hurtAt = -1e9; this.startedAt = 0;
    this.plan = null; this.song = null; this.planDiff = null; this.last = null; this.ri = 0; this.oi = 0; this.pos = 1; this.target = 1; this.flash = null; this.manualUntil = -1e9;
  }
  start(diff, now = performance.now()) { if (DRIVES[diff]) this.diff = diff; this.on = true; this.clear(); this.startedAt = now; }
  stop() { this.on = false; this.clear(); }
  get accuracy() { const n = this.cleared + this.crashed; return n ? this.cleared / n : 1; }
  /** the driver takes the wheel (a finger or a key): the autopilot waits MANUAL ms */
  steer(lane, now = performance.now()) { this.target = clamp(Math.round(lane), 0, N - 1); this.manualUntil = now + MANUAL; }
  /** true while the autopilot is driving */
  isAuto(now = performance.now()) { return now >= this.manualUntil; }
  planFor(song) {
    if (!this.plan || this.song !== song || this.planDiff !== this.diff) { this.song = song; this.planDiff = this.diff; this.plan = makeDrive(song, this.diff); this.ri = 0; this.oi = 0; this.last = null; }
    return this.plan;
  }
  /** the autopilot: stays in the lane of the last thing it passed, and moves to the lane of the next block or orb LEAD seconds before it arrives */
  route(plan, time) {
    const row = plan.rows[this.ri], orb = (() => { for (let i = this.oi; i < plan.orbs.length; i++) if (!plan.orbs[i].got) return plan.orbs[i]; return null; })();
    const next = row && (!orb || row.t <= orb.t) ? { t: row.t, lane: row.safe } : orb ? { t: orb.t, lane: orb.lane } : null;
    return next && next.t - time < LEAD ? next.lane : this.target;
  }
  /** every frame: the car glides to its lane, and blocks and orbs that have reached the car are judged. After a jump in the song the ones behind it do not count. Returns true when the numbers changed. */
  update(song, time, dt, now = performance.now()) {
    if (!this.on || !song) return false;
    const plan = this.planFor(song), D = DRIVES[this.diff]; let changed = false;
    if (this.isAuto(now)) this.target = this.route(plan, time);
    this.pos += (this.target - this.pos) * (1 - Math.exp(-Math.min(0.1, dt) * 16));
    if (this.last == null || time < this.last - 0.3 || time > this.last + 1.5) {
      this.ri = plan.rows.findIndex((x) => x.t >= time); if (this.ri < 0) this.ri = plan.rows.length;
      this.oi = plan.orbs.findIndex((x) => x.t >= time); if (this.oi < 0) this.oi = plan.orbs.length;
      for (let i = this.oi; i < plan.orbs.length; i++) plan.orbs[i].got = false;
      this.combo = 0; changed = true;
    }
    this.last = time;
    while (this.ri < plan.rows.length && plan.rows[this.ri].t <= time) {
      const row = plan.rows[this.ri++], hit = row.blocked.some((b) => Math.abs(this.pos - b) < D.tol + 0.12);
      if (hit) { this.crashed++; this.combo = 0; this.hurtAt = now; this.pop = { text: 'Crash', lane: Math.round(this.pos), at: now, kind: 'crash' }; }
      else { this.cleared++; this.combo++; this.best = Math.max(this.best, this.combo); this.score += 20 * (1 + Math.min(3, Math.floor(this.combo / 10))); }
      changed = true;
    }
    while (this.oi < plan.orbs.length && plan.orbs[this.oi].t <= time) {
      const orb = plan.orbs[this.oi++];
      if (Math.abs(this.pos - orb.lane) < D.tol) { this.taken++; this.score += 50 * (1 + Math.min(3, Math.floor(this.combo / 10))); this.pop = { text: '+50', lane: orb.lane, at: now, kind: 'orb' }; orb.got = true; changed = true; }
    }
    return changed;
  }
}

/** the song's beat lines ahead of `time`: [{ dt, bar }] from a little behind the car to the horizon (every half second without a grid) */
function beatsAhead(time, grid) {
  const out = [], P = grid?.P > 0 ? grid.P : 0.5, o = grid?.P > 0 ? grid.o : 0, M = grid?.M || 4;
  for (let n = Math.ceil((time - 0.3 - o) / P); ; n++) { const dt = o + n * P - time; if (dt > AHEAD) break; out.push({ dt, bar: ((n % M) + M) % M === 0, n }); }
  return out;
}

/** Draws the road, the blocks and orbs, and the car. @param fit the canvas sizer of waveform.js  @param grid {o, P, M} or null  @param game a DriveGame (on) */
export function drawDrive(canvas, song, time, duration, { fit, grid = null, light = false, game, now = performance.now() } = {}) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f, g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const vx = w / 2, vy = h * 0.14, hy = h * 0.8, hw = Math.min(w * 0.36, h * 0.5), laneW = (2 * hw) / N;
  const sOf = (dt) => (dt >= 0 ? 1 / (1 + (5 * dt) / AHEAD) : 1 - dt * 0.5), yOf = (s) => vy + (hy - vy) * s, xOf = (lane, s) => vx + ((lane + 0.5) / N - 0.5) * 2 * hw * s;
  const far = sOf(AHEAD), yh = yOf(far), bottom = 1 + (h - hy) / (hy - vy), at = clamp(Math.floor(time * song.per), 0, song.env[0].length - 1);
  const kick = song.env[0][at] || 0, beats = beatsAhead(time, grid), line = Math.max(1, dpr);

  // the sun on the horizon, cut by stripes, and the mountains in front of it
  const R = Math.min(w * 0.2, h * 0.27);
  g.save(); g.beginPath(); g.rect(0, 0, w, yh); g.clip();
  let gr = g.createLinearGradient(0, yh - R * 1.1, 0, yh); gr.addColorStop(0, rgba(YELLOW, 0.75)); gr.addColorStop(0.55, rgba(PINK, 0.7)); gr.addColorStop(1, rgba(VIOLET, 0.65));
  g.fillStyle = gr; g.beginPath(); g.arc(vx, yh - R * 0.1, R * (1 + 0.04 * kick), 0, 7); g.fill();
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6; i++) g.fillRect(vx - R * 1.2, yh - R * 0.1 - i * R * 0.17 - R * 0.02, R * 2.4, R * (0.015 + 0.03 * (5 - i) * 0.5 + 0.012 * i));
  g.globalCompositeOperation = 'source-over'; g.restore();
  g.beginPath(); g.moveTo(0, yh);
  for (let i = 0; i <= 16; i++) { const x = (i / 16) * w, k = Math.sin(i * 1.7) + Math.sin(i * 0.63 + 1) + 1.6; g.lineTo(x, yh - Math.max(0, k) * h * 0.028 * (0.4 + Math.abs(i / 16 - 0.5) * 2.2)); }
  g.lineTo(w, yh); g.closePath(); g.fillStyle = 'rgba(18,6,40,.8)'; g.fill(); g.strokeStyle = rgba(CYAN, 0.45); g.lineWidth = line; g.stroke();
  gr = g.createRadialGradient(vx, yh, 0, vx, yh, w * 0.6); gr.addColorStop(0, rgba(PINK, 0.18 + 0.1 * kick)); gr.addColorStop(1, rgba(PINK, 0)); g.fillStyle = gr; g.fillRect(0, 0, w, hy);

  // the ground: a grid that runs with the beat, the road over it
  g.fillStyle = 'rgba(14,5,32,.45)'; g.fillRect(0, yh, w, h - yh);
  g.lineWidth = line; g.strokeStyle = rgba(VIOLET, 0.3);
  for (let i = -7; i <= 7; i++) { g.beginPath(); g.moveTo(vx + i * hw * 0.55 * far, yh); g.lineTo(vx + i * hw * 0.55 * bottom, h); g.stroke(); }
  for (const b of beats) { const s = sOf(b.dt), y = yOf(s), a = clamp(1 - b.dt / AHEAD) * (b.dt < 0 ? clamp(1 + b.dt * 3) : 1); g.strokeStyle = b.bar ? rgba(PINK, 0.6 * a) : rgba(VIOLET, 0.35 * a); g.lineWidth = Math.max(1, (b.bar ? 2.2 : 1.2) * dpr * s); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  g.beginPath(); g.moveTo(vx - hw * far, yh); g.lineTo(vx + hw * far, yh); g.lineTo(vx + hw * bottom, h); g.lineTo(vx - hw * bottom, h); g.closePath();
  gr = g.createLinearGradient(0, yh, 0, h); gr.addColorStop(0, 'rgba(24,8,52,.5)'); gr.addColorStop(1, 'rgba(36,14,72,.78)'); g.fillStyle = gr; g.fill();
  for (const side of [-1, 1]) {                                                              // the edges of the road, a soft line under a sharp one
    for (const [lw, a] of [[5, 0.18 + 0.15 * kick], [1.8, 0.9]]) { g.strokeStyle = rgba(side < 0 ? PINK : CYAN, a); g.lineWidth = Math.max(1, lw * dpr); g.beginPath(); g.moveTo(vx + side * hw * far, yh); g.lineTo(vx + side * hw * bottom, h); g.stroke(); }
  }
  g.strokeStyle = 'rgba(255,255,255,.5)';                                                    // the dashes between the lanes run towards you
  const DASH = 0.25, off = ((time % DASH) + DASH) % DASH;
  for (let i = 1; i < N; i++) for (let q = -off - DASH; q < AHEAD; q += DASH) {
    const d0 = Math.max(q, -0.3), d1 = Math.min(q + DASH * 0.45, AHEAD); if (d1 <= d0) continue;
    const s0 = sOf(d0), s1 = sOf(d1), xa = vx + (i / N - 0.5) * 2 * hw * s0, xb = vx + (i / N - 0.5) * 2 * hw * s1;
    g.lineWidth = Math.max(1, 3 * dpr * s0); g.beginPath(); g.moveTo(xa, yOf(s0)); g.lineTo(xb, yOf(s1)); g.stroke();
  }
  for (const b of beats) {                                                                   // light posts at the side of the road on every beat
    if (b.dt < -0.2) continue;
    const s = sOf(b.dt), y = yOf(s), col = b.n % 2 ? CYAN : PINK, a = clamp(1 - b.dt / AHEAD * 0.7), ph = h * 0.15 * s, pw = Math.max(2, 5 * dpr * s);
    for (const side of [-1, 1]) {
      const x = vx + side * hw * 1.2 * s; g.fillStyle = rgba(col, 0.85 * a); g.fillRect(x - pw / 2, y - ph, pw, ph);
      if (!light) { g.fillStyle = rgba(col, 0.25 * a); g.beginPath(); g.arc(x, y - ph, pw * 2.2, 0, 7); g.fill(); }
    }
  }

  // blocks and orbs, the far ones first
  const plan = game.planFor(song), items = [];
  for (let i = Math.max(0, game.ri - 2); i < plan.rows.length; i++) { const row = plan.rows[i], dt = row.t - time; if (dt > AHEAD) break; if (dt > -0.45) for (const b of row.blocked) items.push({ dt, lane: b, block: true, n: i }); }
  for (let i = Math.max(0, game.oi - 2); i < plan.orbs.length; i++) { const o = plan.orbs[i], dt = o.t - time; if (dt > AHEAD) break; if (dt > -0.3 && !o.got) items.push({ dt, lane: o.lane, block: false, n: i }); }
  items.sort((a, b) => b.dt - a.dt);
  for (const it of items) {
    const s = sOf(it.dt), cx = xOf(it.lane, s), cy = yOf(s), fade = clamp((AHEAD - it.dt) / 0.5) * (it.dt < 0 ? clamp(1 + it.dt / 0.3) : 1);
    if (it.block) {
      const bw = laneW * 0.84 * s, bh = Math.max(6 * dpr, h * 0.095 * s);
      g.globalAlpha = fade;
      if (!light) { g.fillStyle = rgba(RED, 0.25); g.beginPath(); g.roundRect(cx - bw * 0.62, cy - bh * 1.15, bw * 1.24, bh * 1.3, bh * 0.3); g.fill(); }
      g.fillStyle = 'rgba(30,6,24,.92)'; g.beginPath(); g.roundRect(cx - bw / 2, cy - bh, bw, bh, bh * 0.16); g.fill();
      g.strokeStyle = rgba(RED, 1); g.lineWidth = Math.max(1.5, 2.6 * dpr * s); g.stroke();
      g.strokeStyle = rgba(PINK, 0.8); g.lineWidth = Math.max(1, 1.6 * dpr * s); g.beginPath(); g.moveTo(cx - bw * 0.36, cy - bh * 0.82); g.lineTo(cx + bw * 0.36, cy - bh * 0.18); g.moveTo(cx + bw * 0.36, cy - bh * 0.82); g.lineTo(cx - bw * 0.36, cy - bh * 0.18); g.stroke();
      g.globalAlpha = 1;
    } else {
      const r = Math.max(3 * dpr, laneW * 0.17 * s), cyo = cy - r * 1.6 - h * 0.012 * s, spin = Math.abs(Math.cos(time * 4 + it.n));
      g.globalAlpha = fade;
      if (!light) { g.fillStyle = rgba(CYAN, 0.16); g.beginPath(); g.arc(cx, cyo, r * 1.45, 0, 7); g.fill(); }
      g.fillStyle = rgba(YELLOW, 1); g.beginPath(); g.moveTo(cx, cyo - r); g.lineTo(cx + r * (0.25 + 0.75 * spin), cyo); g.lineTo(cx, cyo + r); g.lineTo(cx - r * (0.25 + 0.75 * spin), cyo); g.closePath(); g.fill();
      g.strokeStyle = rgba(CYAN, 1); g.lineWidth = Math.max(1, 1.8 * dpr * s); g.stroke();
      g.globalAlpha = 1;
    }
  }

  // fire tracks: a streak of flame along the road behind the front wheels, longer with the combo (the flames of 88 mph), blue-white at the car
  const carX = vx + ((game.pos + 0.5) / N - 0.5) * 2 * hw, fire = clamp((game.combo - 4) / 20) * 0.8 + 0.2 * kick * clamp(game.combo / 6);
  if (fire > 0.05) {
    const sEnd = sOf(0.9 + 0.8 * fire), xAt = (s) => vx + (carX - vx) * s;
    for (const side of [-1, 1]) {
      const wA = laneW * 0.2, x0 = carX + side * wA, x1 = xAt(sEnd) + side * wA * sEnd;
      gr = g.createLinearGradient(0, hy, 0, yOf(sEnd)); gr.addColorStop(0, rgba([190, 235, 255], 0.9 * fire)); gr.addColorStop(0.25, rgba([255, 170, 40], 0.75 * fire)); gr.addColorStop(1, rgba([255, 60, 20], 0));
      g.strokeStyle = gr; g.lineCap = 'round'; g.lineWidth = Math.max(2, laneW * 0.06); g.beginPath(); g.moveTo(x0, hy - 2 * dpr); g.lineTo(x1, yOf(sEnd)); g.stroke();
      if (!light) { g.lineWidth = Math.max(4, laneW * 0.16); g.globalAlpha = 0.25; g.stroke(); g.globalAlpha = 1; }
    }
    g.lineCap = 'butt';
  }
  // the car: a DeLorean seen from behind (brushed steel, the louvred rear deck, the slatted red lights across the back, the gull-wing roof)
  const cx = carX, u = laneW * 0.36, lean = clamp((game.target - game.pos) * 0.12, -0.2, 0.2), hurt = now - game.hurtAt, hop = -u * 0.08 * kick;
  const blink = hurt < 700 && Math.floor(now / 70) % 2 === 0, poly = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * u, y * u) : g.moveTo(x * u, y * u))); g.closePath(); };
  g.save(); g.translate(cx, hy + hop); g.rotate(lean); g.globalAlpha = blink ? 0.35 : 1;
  g.fillStyle = rgba(CYAN, 0.2 + 0.25 * kick); g.beginPath(); g.ellipse(0, u * 0.1, u * 1.4, u * 0.3, 0, 0, 7); g.fill();                         // the glow on the road under it
  g.fillStyle = '#08060e'; g.fillRect(-u * 1.06, -u * 0.34, u * 0.3, u * 0.36); g.fillRect(u * 0.76, -u * 0.34, u * 0.3, u * 0.36);               // the wheels
  const steel = (y0, y1) => { const s = g.createLinearGradient(-u, y0 * u, u, y1 * u); s.addColorStop(0, '#e9edf5'); s.addColorStop(0.45, '#aab1bf'); s.addColorStop(1, '#6f7686'); return s; };
  g.lineWidth = Math.max(1.2, 1.8 * dpr); g.strokeStyle = '#2a2433';
  g.fillStyle = steel(-1.2, 0); poly([[-0.72, -0.84], [-0.56, -1.16], [0.56, -1.16], [0.72, -0.84]]); g.fill(); g.stroke();                       // the roof, with its seams
  g.strokeStyle = 'rgba(40,36,52,.7)'; g.beginPath(); g.moveTo(-u * 0.36, -u * 1.15); g.lineTo(-u * 0.44, -u * 0.86); g.moveTo(u * 0.36, -u * 1.15); g.lineTo(u * 0.44, -u * 0.86); g.stroke();
  g.fillStyle = '#0a0a16'; poly([[-0.5, -0.88], [-0.4, -1.1], [0.4, -1.1], [0.5, -0.88]]); g.fill();                                                // the rear window
  g.fillStyle = rgba(CYAN, 0.28 + 0.12 * kick); poly([[-0.46, -0.9], [-0.37, -1.07], [-0.08, -1.07], [-0.2, -0.9]]); g.fill();
  g.strokeStyle = '#2a2433'; g.lineWidth = Math.max(1.2, 1.8 * dpr);
  g.fillStyle = steel(-0.9, 0); poly([[-1, -0.6], [-0.86, -0.86], [0.86, -0.86], [1, -0.6]]); g.fill(); g.stroke();                                // the rear deck
  g.strokeStyle = 'rgba(30,26,40,.85)'; g.lineWidth = Math.max(1, 1.5 * dpr);                                                                        // its louvres
  for (let i = 0; i < 4; i++) { const y = -0.83 + i * 0.07, w = 0.9 + i * 0.03; g.beginPath(); g.moveTo(-w * u, y * u); g.lineTo(w * u, y * u); g.stroke(); }
  g.strokeStyle = '#2a2433'; g.lineWidth = Math.max(1.2, 1.8 * dpr);
  g.fillStyle = steel(-0.7, 0.1); g.beginPath(); g.roundRect(-u, -0.62 * u, 2 * u, 0.5 * u, u * 0.08); g.fill(); g.stroke();                          // the back
  g.fillStyle = '#14101c'; g.fillRect(-0.9 * u, -0.56 * u, 1.8 * u, 0.2 * u);                                                                         // the lights across it
  if (!light) { g.fillStyle = rgba(RED, 0.3 + 0.3 * kick); g.fillRect(-1.0 * u, -0.66 * u, 2.0 * u, 0.32 * u); }
  g.fillStyle = rgba(RED, 1); for (let i = 0; i < 7; i++) g.fillRect((-0.86 + i * 0.26) * u, -0.54 * u, 0.2 * u, 0.16 * u);
  g.fillStyle = '#16121e'; g.fillRect(-u, -0.14 * u, 2 * u, 0.14 * u);                                                                                 // the bumper
  g.fillStyle = '#f3f1e6'; g.fillRect(-0.32 * u, -0.3 * u, 0.64 * u, 0.15 * u);                                                                       // the plate
  g.fillStyle = '#1c1c3c'; g.fillRect(-0.26 * u, -0.27 * u, 0.52 * u, 0.04 * u); g.fillRect(-0.2 * u, -0.21 * u, 0.4 * u, 0.025 * u);
  g.strokeStyle = rgba(PINK, 0.8); g.lineWidth = Math.max(1, 1.4 * dpr); g.beginPath(); g.moveTo(-u, -0.6 * u); g.lineTo(-u, -0.12 * u); g.stroke();   // neon on the edges: pink left, cyan right
  g.strokeStyle = rgba(CYAN, 0.8); g.beginPath(); g.moveTo(u, -0.6 * u); g.lineTo(u, -0.12 * u); g.stroke();
  g.restore(); g.globalAlpha = 1;
  if (hurt < 300) { g.fillStyle = rgba(RED, 0.22 * (1 - hurt / 300)); g.fillRect(0, 0, w, h); }

  const pop = game.pop, age = pop ? (now - pop.at) / 1000 : 9;
  if (pop && age < 0.7) {
    g.font = `700 ${Math.round(Math.max(12 * dpr, laneW * 0.26))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = pop.kind === 'crash' ? rgba(RED, 1 - age / 0.7) : rgba(YELLOW, 1 - age / 0.7); g.fillText(pop.text, xOf(pop.lane, 1), hy - u * 1.6 - laneW * 0.5 * age);
  }
  const since = (now - game.startedAt) / 1000;
  if (since < 6) {                                                                           // how to play, for the first seconds
    g.font = `600 ${Math.round(Math.max(11 * dpr, laneW * 0.13))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = rgba([255, 255, 255], 0.9 * clamp(6 - since));
    g.fillText('The DeLorean drives itself', vx, h * 0.3); g.fillText('Touch the road to take the wheel', vx, h * 0.3 + laneW * 0.22);
  }
}
