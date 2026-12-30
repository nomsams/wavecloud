// "Drive": the second game of the Hero view, in the spirit of the neon arcade car games. A road with three lanes and a steel car from the eighties. Slabs of light lie on the road on the kicks and snares of the song, and little lights
// hang over it on its melody. The car drives itself along the route (which is always fair: there is a free lane to reach in every row); touch the road, or press an arrow key, to take the wheel, and after a few seconds without a touch
// the autopilot takes it back. Everything comes from the same notes as the guitar game (extractNotes in js/hero.js), so the slabs land on the beat. makeDrive and DriveGame are plain numbers (tools/test-drive.mjs); drawDrive shows it:
// js/driveworld.js says what stands along the road, js/drivegl.js draws it, js/driveflat.js is the simple picture for devices without WebGL2.

import { newStage, roadOf, carryOn, buildDrive, nextWorld, LABEL } from './driveworld.js';
import { makeDriveGL } from './drivegl.js';
import { paceOf, phone } from './pace.js';
import { drawFlat } from './driveflat.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const N = 3;                       // lanes
const MANUAL = 3000;               // ms the autopilot waits after a touch
const LEAD = 0.4;                  // s ahead of a block or orb that the autopilot changes lane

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

/** which lane a finger is over (the road is as wide as buildDrive makes it); beyond the road is the outer lane. @param cam how far the view has moved to the side, in lanes */
export function driveLaneAtX(x, width, height, cam = 0) {
  const hw = Math.min(width * 0.36, height * 0.6);
  return clamp(Math.floor(((x - width / 2) / (2 * hw) + 0.5) * N + cam), 0, N - 1);
}

export class DriveGame {
  constructor() { this.on = false; this.diff = 'drive'; this.clear(); }
  clear() {
    this.score = 0; this.combo = 0; this.best = 0; this.cleared = 0; this.crashed = 0; this.taken = 0; this.pop = null; this.hurtAt = -1e9; this.startedAt = 0;
    this.plan = null; this.song = null; this.planDiff = null; this.last = null; this.ri = 0; this.oi = 0; this.pos = 1; this.target = 1; this.flash = null; this.manualUntil = -1e9;
  }
  start(diff, now = performance.now()) { if (DRIVES[diff]) this.diff = diff; this.on = true; this.clear(); this.startedAt = now; }
  stop() { this.on = false; this.clear(); }
  /** the listener wants to see another world: it begins a little way down the road (drawDrive) */
  travel() { this.wish = true; }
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


const pictures = new WeakMap(); let chip = null;          // what is on the road of a game; the graphics chip's part, made at the first picture (undefined: this device cannot)

const EMPTY = { rows: [], orbs: [] }, QUIET = { none: true, per: 40, lanes: [[], [], [], [], []], env: [0, 1, 2, 3, 4].map(() => new Float32Array(1)) };      // no music: what the car drives through until the next song has been read

/** Draws the road, the world around it and the car. Another song, or a jump in this one, does not stop the drive: the car goes on where it is. @param song null while the next one is being read (nothing is drawn, and it answers false, when there was no drive yet)  @param moving whether the music plays  @param fit the canvas sizer of waveform.js  @param grid {o, P, M} or null  @param game a DriveGame (on)  @param road a road of its own (the test page)  @param drops where the song drops, in seconds (js/mixinfo.js) */
export function drawDrive(canvas, song, time, duration, { fit, grid = null, light = false, game, now = performance.now(), road = null, drops = null, moving = true } = {}) {
  if (chip === null || chip?.gl.isContextLost()) chip = makeDriveGL() || undefined;
  let st = pictures.get(game); if (!song && (!st || !chip)) return false;
  if (!chip) { drawFlat(canvas, song, time, duration, { fit, grid, light, game, now }); return true; }
  const pace = paceOf('drive'); if (!road) pace.frame(now);      // a device that cannot keep up gets a coarser picture (js/pace.js)
  const f = phone ? fit(canvas, 1.5, pace.now.most) : fit(canvas); if (!f) return true;
  const { w, h, dpr } = f, g = canvas.getContext('2d');
  if (!song) { st.idle ??= { at: st.last, now }; if (moving) st.idle.at += clamp((now - st.idle.now) / 1000, 0, 0.1); st.idle.now = now; time = st.idle.at; grid = null; }
  else if (!st || (road && st.road !== road)) pictures.set(game, st = { ...newStage(), song, road: road || roadOf(song, grid, drops) });
  else if (!road && (st.song !== song || (st.last != null && Math.abs(time - st.last) > 0.5 && Math.abs(time - st.last - (now - st.shown) / 1000) > 0.5))) { const was = { parts: st.road.parts, pos: st.pos }; if (st.song !== song) { st.road = roadOf(song, grid, drops, { seen: st.road.seen }); st.song = song; st.show = 0; } carryOn(st.road, time, was); st.last = time - 1 / 60; }
  if (song) st.idle = null; st.shown = now;      // (a long gap between two pictures is no jump in the song)
  if (game.wish) { game.wish = false; game.ahead = { name: LABEL[nextWorld(st.road, time)], until: now + 3500 }; }
  const scene = buildDrive(st, { song: song || QUIET, road: st.road, plan: song ? game.planFor(song) : EMPTY, game, time, now, grid, w, h }); scene.level = pace.now; game.cam = st.cam;
  const pic = chip.draw(scene); g.imageSmoothingQuality = pic.width === w ? 'low' : 'high'; g.drawImage(pic, 0, 0, w, h);
  const laneW = (2 * Math.min(w * 0.36, h * 0.6)) / N, pop = game.pop, age = pop ? (now - pop.at) / 1000 : 9; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (pop && pop.kind === 'crash' && age < 0.7) { g.font = `800 ${Math.round(Math.max(12 * dpr, laneW * 0.17))}px system-ui, sans-serif`; g.fillStyle = `rgba(255,120,110,${1 - age / 0.7})`; g.fillText(pop.text, w / 2 + (pop.lane - 1 - st.cam) * laneW, h * 0.86 - laneW * (0.72 + 0.4 * age)); }
  const sight = scene.sight; if (sight) { const px = Math.round(Math.max(12 * dpr, Math.min(laneW * 0.13, 19 * dpr))); g.font = `600 ${px}px system-ui, sans-serif`; g.fillStyle = `rgba(205,228,255,${(0.85 * sight.a).toFixed(3)})`; g.fillText(sight.name, w / 2, h * 0.17); }      // which planet that is
  const since = (now - game.startedAt) / 1000; if (since < 5) { g.font = `600 ${Math.round(Math.max(11 * dpr, Math.min(laneW * 0.11, 16 * dpr)))}px system-ui, sans-serif`; g.fillStyle = `rgba(255,255,255,${0.8 * clamp(5 - since)})`; g.fillText('Autopilot  ·  touch the road to take the wheel', w / 2, h * 0.24); }
  return true;
}
