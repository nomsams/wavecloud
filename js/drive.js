// "Drive": the second game of the Hero view, in the spirit of the neon arcade car games. A synthwave highway with three lanes, a sun on the
// horizon, and a DeLorean at the bottom. Traffic comes down the road on the kicks and snares of the song, and little lights on its melody.
// The car drives itself along the route (which is always fair: there is a free lane to reach in every row); touch the road, or press an arrow
// key, to take the wheel, and after a few seconds without a touch the autopilot takes it back. Everything comes from the same notes as the
// guitar game (extractNotes in js/hero.js), so the blocks land on the beat. makeDrive and DriveGame are plain numbers (tools/test-drive.mjs);
// drawDrive needs a canvas.

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const AHEAD = 2.6;                 // seconds of the song that are on the road
const N = 3;                       // lanes
const MANUAL = 3000;               // ms the autopilot waits after a touch
const LEAD = 0.4;                  // s ahead of a block or orb that the autopilot changes lane
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;

/**
 * The two levels. gap: the least time between two rows of blocks; lv: how strong a kick or snare has to be to bring a block (0 soft ..3 strong);
 * block: lanes blocked in a row (the others are free); move: how often the free lane moves over by one; orbLv, orbGap: the melody notes that
 * become orbs; tol: how close (in lanes) the car has to be to a block or an orb to hit it.
 */
export const DRIVES = {
  drive: { label: 'Drive', gap: 1.1, lv: 3, block: 1, move: 0.7, orbLv: 2, orbGap: 0.4, tol: 0.58 },
  drivehard: { label: 'Drive hard', gap: 0.6, lv: 2, block: 2, move: 0.8, orbLv: 1, orbGap: 0.22, tol: 0.64 },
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

/** the song's beat lines ahead of `time`: [{ dt, bar, n }] from a little behind the car to the horizon (every half second without a grid) */
function beatsAhead(time, grid) {
  const out = [], P = grid?.P > 0 ? grid.P : 0.5, o = grid?.P > 0 ? grid.o : 0, M = grid?.M || 4;
  for (let n = Math.ceil((time - 0.3 - o) / P); ; n++) { const dt = o + n * P - time; if (dt > AHEAD) break; out.push({ dt, bar: ((n % M) + M) % M === 0, n }); }
  return out;
}

// the look: calm synthwave at dusk. One violet-magenta family with a warm sun, thin lines, steady lamp posts; nothing flashes.
const SKY_TOP = [10, 6, 28], SKY_LOW = [58, 22, 84], SUN_TOP = [240, 170, 120], SUN_LOW = [190, 70, 140], GRID = [150, 90, 220], LAMP = [255, 214, 160], TAIL = [255, 70, 80];
const CARS = [[44, 40, 62], [32, 44, 70], [66, 36, 58], [38, 38, 48], [28, 52, 62]];                  // the other cars: dark, a little blue, wine, graphite
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
let scan = null;                                                                                    // a faint scanline pattern, made once
const scanlines = (g) => { if (!scan) { const c = document.createElement('canvas'); c.width = 1; c.height = 3; const x = c.getContext('2d'); x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, 2, 1, 1); scan = g.createPattern(c, 'repeat'); } return scan; };

/** Draws the road, the traffic and the lights, and the car. @param fit the canvas sizer of waveform.js  @param grid {o, P, M} or null  @param game a DriveGame (on) */
export function drawDrive(canvas, song, time, duration, { fit, grid = null, light = false, game, now = performance.now() } = {}) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f, g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const vx = w / 2, vy = h * 0.14, hy = h * 0.8, hw = Math.min(w * 0.36, h * 0.5), laneW = (2 * hw) / N;
  const sOf = (dt) => (dt >= 0 ? 1 / (1 + (5 * dt) / AHEAD) : 1 - dt * 0.5), yOf = (s) => vy + (hy - vy) * s, xOf = (lane, s) => vx + ((lane + 0.5) / N - 0.5) * 2 * hw * s;
  const far = sOf(AHEAD), yh = yOf(far), bottom = 1 + (h - hy) / (hy - vy), at = clamp(Math.floor(time * song.per), 0, song.env[0].length - 1);
  const kick = (song.env[0][at] || 0) * 0.5, beats = beatsAhead(time, grid), line = Math.max(1, dpr);

  // the sky, a few stars, the low striped sun
  let gr = g.createLinearGradient(0, 0, 0, yh); gr.addColorStop(0, rgba(SKY_TOP, 0.55)); gr.addColorStop(1, rgba(SKY_LOW, 0.5)); g.fillStyle = gr; g.fillRect(0, 0, w, yh);
  for (let i = 0; i < 38; i++) { const x = hash(i) * w, y = hash(i + 50) * yh * 0.8; g.fillStyle = `rgba(255,240,230,${0.2 + 0.4 * hash(i + 90) * (0.75 + 0.25 * Math.sin(now / 900 + i))})`; g.fillRect(x, y, dpr, dpr); }
  const R = Math.min(w * 0.17, h * 0.23);
  g.save(); g.beginPath(); g.rect(0, 0, w, yh); g.clip();
  gr = g.createLinearGradient(0, yh - R * 1.9, 0, yh); gr.addColorStop(0, rgba(SUN_TOP, 0.72)); gr.addColorStop(1, rgba(SUN_LOW, 0.7));
  g.fillStyle = gr; g.beginPath(); g.arc(vx, yh - R * 0.55, R, 0, 7); g.fill();
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6; i++) g.fillRect(vx - R * 1.1, yh - R * 0.5 - i * R * 0.17, R * 2.2, R * (0.018 + 0.026 * (5 - i) * 0.55));
  g.globalCompositeOperation = 'source-over'; g.restore();
  // the city on the horizon: dark blocks with a few warm windows (the same every frame)
  const bw = w / 30; g.fillStyle = 'rgba(8,4,20,.96)';
  for (let i = 0; i < 30; i++) {
    const x = i * bw, mid = Math.abs((i + 0.5) / 30 - 0.5) * 2, bh = h * (0.015 + 0.1 * hash(i + 7) * (0.25 + mid)) ;
    g.fillRect(x, yh - bh, bw + 1, bh + 1);
    for (let k = 0; k < 4; k++) if (hash(i * 9 + k) > 0.7) { g.fillStyle = rgba(LAMP, 0.3 + 0.2 * hash(i * 3 + k)); g.fillRect(x + bw * (0.2 + 0.25 * k), yh - bh + bh * (0.25 + 0.5 * hash(i + k)), Math.max(1, bw * 0.12), Math.max(1, dpr * 1.5)); g.fillStyle = 'rgba(8,4,20,.96)'; }
  }
  gr = g.createLinearGradient(0, yh - h * 0.07, 0, yh + h * 0.02); gr.addColorStop(0, rgba(SUN_LOW, 0)); gr.addColorStop(1, rgba(SUN_LOW, 0.3 + 0.1 * kick)); g.fillStyle = gr; g.fillRect(0, yh - h * 0.07, w, h * 0.09);     // the haze at the horizon

  // the ground, a faint grid running with the beat, and the road
  g.fillStyle = 'rgba(10,5,24,.62)'; g.fillRect(0, yh, w, h - yh);
  g.lineWidth = line; g.strokeStyle = rgba(GRID, 0.2);
  for (let i = -7; i <= 7; i++) { g.beginPath(); g.moveTo(vx + i * hw * 0.55 * far, yh); g.lineTo(vx + i * hw * 0.55 * bottom, h); g.stroke(); }
  for (const b of beats) { const s = sOf(b.dt), y = yOf(s), a = clamp(1 - b.dt / AHEAD) * (b.dt < 0 ? clamp(1 + b.dt * 3) : 1); g.strokeStyle = rgba(GRID, 0.24 * a); g.lineWidth = Math.max(1, 1.2 * dpr * s); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  g.beginPath(); g.moveTo(vx - hw * far, yh); g.lineTo(vx + hw * far, yh); g.lineTo(vx + hw * bottom, h); g.lineTo(vx - hw * bottom, h); g.closePath();
  gr = g.createLinearGradient(0, yh, 0, h); gr.addColorStop(0, 'rgba(26,14,48,.72)'); gr.addColorStop(1, 'rgba(14,8,30,.88)'); g.fillStyle = gr; g.fill();
  g.strokeStyle = rgba([235, 200, 255], 0.55); g.lineWidth = Math.max(1, 1.6 * dpr);                                       // the edges of the road
  for (const side of [-1, 1]) { g.beginPath(); g.moveTo(vx + side * hw * far, yh); g.lineTo(vx + side * hw * bottom, h); g.stroke(); }
  g.strokeStyle = 'rgba(235,225,255,.42)';                                                                                  // the dashes between the lanes run towards you at one steady speed
  const DASH = 0.3, off = ((time % DASH) + DASH) % DASH;
  for (let i = 1; i < N; i++) for (let q = -off - DASH; q < AHEAD; q += DASH) {
    const d0 = Math.max(q, -0.3), d1 = Math.min(q + DASH * 0.45, AHEAD); if (d1 <= d0) continue;
    const s0 = sOf(d0), s1 = sOf(d1), xa = vx + (i / N - 0.5) * 2 * hw * s0, xb = vx + (i / N - 0.5) * 2 * hw * s1;
    g.lineWidth = Math.max(1, 2.6 * dpr * s0); g.beginPath(); g.moveTo(xa, yOf(s0)); g.lineTo(xb, yOf(s1)); g.stroke();
  }
  for (const b of beats) {                                                                                                  // street lamps on a beat, the same on both sides
    if (b.dt < -0.2) continue;
    const s = sOf(b.dt), y = yOf(s), a = clamp(1 - b.dt / AHEAD * 0.6), ph = h * 0.2 * s, pw = Math.max(1.5, 3 * dpr * s);
    for (const side of [-1, 1]) {
      const x = vx + side * hw * 1.16 * s;
      g.fillStyle = `rgba(30,20,50,${0.9 * a})`; g.fillRect(x - pw / 2, y - ph, pw, ph);
      g.fillRect(x - pw / 2 - (side > 0 ? 0 : 0), y - ph, -side * pw * 5, pw * 0.8);
      const hx = x - side * pw * 5;
      if (!light) { g.fillStyle = rgba(LAMP, 0.16 * a); g.beginPath(); g.ellipse(hx, y - ph + pw, pw * 5, pw * 3.2, 0, 0, 7); g.fill(); g.fillStyle = rgba(LAMP, 0.07 * a); g.beginPath(); g.ellipse(vx + side * hw * 0.82 * s, y, hw * 0.5 * s, hw * 0.07 * s, 0, 0, 7); g.fill(); }
      g.fillStyle = rgba(LAMP, 0.95 * a); g.fillRect(hx - pw * 1.2, y - ph + pw * 0.5, pw * 2.4, pw * 0.9);
    }
  }

  // the traffic (the blocks) and the little lights (the orbs), the far ones first
  const plan = game.planFor(song), items = [];
  for (let i = Math.max(0, game.ri - 2); i < plan.rows.length; i++) { const row = plan.rows[i], dt = row.t - time; if (dt > AHEAD) break; if (dt > -0.45) for (const b of row.blocked) items.push({ dt, lane: b, block: true, n: i * 3 + b }); }
  for (let i = Math.max(0, game.oi - 2); i < plan.orbs.length; i++) { const o = plan.orbs[i], dt = o.t - time; if (dt > AHEAD) break; if (dt > -0.3 && !o.got) items.push({ dt, lane: o.lane, block: false, n: i }); }
  items.sort((a, b) => b.dt - a.dt);
  for (const it of items) {
    const s = sOf(it.dt), cx = xOf(it.lane, s), cy = yOf(s), fade = clamp((AHEAD - it.dt) / 0.5) * (it.dt < 0 ? clamp(1 + it.dt / 0.3) : 1);
    g.globalAlpha = fade;
    if (it.block) {                                                                                                         // a car ahead, seen from behind: dark body, red lights
      const u = laneW * 0.27 * s, c = CARS[Math.floor(hash(it.n) * CARS.length)];
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(cx, cy, u * 1.2, u * 0.2, 0, 0, 7); g.fill();
      g.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; g.beginPath(); g.roundRect(cx - u, cy - u * 0.62, u * 2, u * 0.62, u * 0.14); g.fill();
      g.fillStyle = `rgb(${c[0] * 0.8 | 0},${c[1] * 0.8 | 0},${c[2] * 0.8 | 0})`; g.beginPath(); g.moveTo(cx - u * 0.7, cy - u * 0.6); g.lineTo(cx - u * 0.5, cy - u * 1.05); g.lineTo(cx + u * 0.5, cy - u * 1.05); g.lineTo(cx + u * 0.7, cy - u * 0.6); g.closePath(); g.fill();
      g.fillStyle = 'rgba(14,10,28,.9)'; g.beginPath(); g.moveTo(cx - u * 0.52, cy - u * 0.64); g.lineTo(cx - u * 0.4, cy - u * 0.98); g.lineTo(cx + u * 0.4, cy - u * 0.98); g.lineTo(cx + u * 0.52, cy - u * 0.64); g.closePath(); g.fill();
      if (!light) { g.fillStyle = rgba(TAIL, 0.22); g.beginPath(); g.ellipse(cx, cy - u * 0.4, u * 1.15, u * 0.4, 0, 0, 7); g.fill(); }
      g.fillStyle = rgba(TAIL, 0.95); g.fillRect(cx - u * 0.9, cy - u * 0.5, u * 0.5, u * 0.14); g.fillRect(cx + u * 0.4, cy - u * 0.5, u * 0.5, u * 0.14);
    } else {                                                                                                                // a small light hanging over the road, pale and soft
      const r = Math.max(1.5 * dpr, laneW * 0.04 * s), cyo = cy - laneW * 0.2 * s;
      if (!light) { g.fillStyle = rgba([200, 190, 255], 0.14); g.beginPath(); g.arc(cx, cyo, r * 2.4, 0, 7); g.fill(); }
      g.fillStyle = rgba([245, 235, 255], 0.95); g.beginPath(); g.arc(cx, cyo, r, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  // two tracks of flame behind the wheels on a good run, thin and warm
  const carX = vx + ((game.pos + 0.5) / N - 0.5) * 2 * hw, fire = clamp((game.combo - 6) / 24) * 0.55;
  if (fire > 0.04) {
    const sEnd = sOf(0.8 + 0.6 * fire), xAt = (s) => vx + (carX - vx) * s;
    for (const side of [-1, 1]) {
      const wA = laneW * 0.15, x0 = carX + side * wA, x1 = xAt(sEnd) + side * wA * sEnd;
      gr = g.createLinearGradient(0, hy, 0, yOf(sEnd)); gr.addColorStop(0, rgba([200, 225, 255], 0.7 * fire)); gr.addColorStop(0.3, rgba([255, 150, 70], 0.5 * fire)); gr.addColorStop(1, rgba([255, 70, 60], 0));
      g.strokeStyle = gr; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, laneW * 0.035); g.beginPath(); g.moveTo(x0, hy - 2 * dpr); g.lineTo(x1, yOf(sEnd)); g.stroke();
    }
    g.lineCap = 'butt';
  }
  // the car: a DeLorean from behind, smaller and dark steel, a single dim red band of lights
  const cx = carX, u = laneW * 0.27, lean = clamp((game.target - game.pos) * 0.1, -0.16, 0.16), hurt = now - game.hurtAt, hop = -u * 0.04 * kick;
  const blink = hurt < 700 && Math.floor(now / 70) % 2 === 0, poly = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * u, y * u) : g.moveTo(x * u, y * u))); g.closePath(); };
  g.save(); g.translate(cx, hy + hop); g.rotate(lean); g.globalAlpha = blink ? 0.35 : 1;
  g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(0, u * 0.08, u * 1.3, u * 0.22, 0, 0, 7); g.fill();
  g.fillStyle = '#07050c'; g.fillRect(-u * 1.04, -u * 0.34, u * 0.28, u * 0.36); g.fillRect(u * 0.76, -u * 0.34, u * 0.28, u * 0.36);
  const steel = (y0, y1) => { const s = g.createLinearGradient(-u, y0 * u, u, y1 * u); s.addColorStop(0, '#9a9fb0'); s.addColorStop(0.5, '#6c7183'); s.addColorStop(1, '#4a4e5e'); return s; };
  g.lineWidth = Math.max(1, 1.4 * dpr); g.strokeStyle = '#1c1826';
  g.fillStyle = steel(-1.2, 0); poly([[-0.72, -0.84], [-0.56, -1.16], [0.56, -1.16], [0.72, -0.84]]); g.fill(); g.stroke();
  g.fillStyle = '#0a0a16'; poly([[-0.5, -0.88], [-0.4, -1.1], [0.4, -1.1], [0.5, -0.88]]); g.fill();
  g.fillStyle = rgba([180, 150, 255], 0.16); poly([[-0.46, -0.9], [-0.37, -1.07], [-0.08, -1.07], [-0.2, -0.9]]); g.fill();
  g.fillStyle = steel(-0.9, 0); poly([[-1, -0.6], [-0.86, -0.86], [0.86, -0.86], [1, -0.6]]); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(20,16,30,.8)'; g.lineWidth = Math.max(1, 1.2 * dpr);
  for (let i = 0; i < 4; i++) { const y = -0.83 + i * 0.07, wd = 0.9 + i * 0.03; g.beginPath(); g.moveTo(-wd * u, y * u); g.lineTo(wd * u, y * u); g.stroke(); }
  g.strokeStyle = '#1c1826'; g.lineWidth = Math.max(1, 1.4 * dpr);
  g.fillStyle = steel(-0.7, 0.1); g.beginPath(); g.roundRect(-u, -0.62 * u, 2 * u, 0.5 * u, u * 0.08); g.fill(); g.stroke();
  g.fillStyle = '#120e1a'; g.fillRect(-0.9 * u, -0.56 * u, 1.8 * u, 0.2 * u);
  g.fillStyle = rgba(TAIL, 0.85); g.fillRect(-0.86 * u, -0.5 * u, 1.72 * u, 0.08 * u); g.fillStyle = rgba(TAIL, 0.5); g.fillRect(-0.86 * u, -0.4 * u, 1.72 * u, 0.04 * u);
  if (!light) { g.fillStyle = rgba(TAIL, 0.16 + 0.1 * kick); g.fillRect(-1.0 * u, -0.66 * u, 2.0 * u, 0.34 * u); }
  g.fillStyle = '#14101c'; g.fillRect(-u, -0.14 * u, 2 * u, 0.14 * u);
  g.fillStyle = '#cfcbd8'; g.fillRect(-0.3 * u, -0.3 * u, 0.6 * u, 0.14 * u);
  g.restore(); g.globalAlpha = 1;
  if (hurt < 300) { g.fillStyle = rgba(TAIL, 0.16 * (1 - hurt / 300)); g.fillRect(0, 0, w, h); }

  const pop = game.pop, age = pop ? (now - pop.at) / 1000 : 9;
  if (pop && age < 0.7) {
    g.font = `600 ${Math.round(Math.max(11 * dpr, laneW * 0.2))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = pop.kind === 'crash' ? rgba(TAIL, 1 - age / 0.7) : rgba([240, 230, 255], 0.9 * (1 - age / 0.7)); g.fillText(pop.text, xOf(pop.lane, 1), hy - u * 1.6 - laneW * 0.4 * age);
  }
  const since = (now - game.startedAt) / 1000;
  if (since < 5) {
    g.font = `500 ${Math.round(Math.max(10 * dpr, laneW * 0.11))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = rgba([240, 230, 255], 0.7 * clamp(5 - since));
    g.fillText('Autopilot  ·  touch the road to take the wheel', vx, h * 0.3);
  }
  g.fillStyle = scanlines(g); g.globalAlpha = 0.9; g.fillRect(0, 0, w, h); g.globalAlpha = 1;                                // a faint CRT scanline texture over it all
}
