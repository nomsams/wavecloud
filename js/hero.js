// The "Hero" view of a song, like a guitar game: five lanes (bass, low mid, mid, high mid, treble), and the notes of the song come
// down the highway to a hit line. A note is where the energy of a band of the spectrogram starts to rise (a kick, a snare, a hi-hat, a
// synth stab); a note that goes on is drawn with a tail (a held chord, a pad, a long bass). The beat lines of the song's own grid run
// down the floor, a thicker one on the first beat of a bar. Everything is drawn from the spectrogram that the spectrogram view uses,
// so a song needs nothing extra. extractNotes is plain numbers (tools/test-hero.mjs); drawHero needs a canvas.

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** the five lanes: where each starts in the spectrogram (0 = the lowest row, 1 = the highest; the rows are log-spaced) and its neon colour */
export const LANES = [
  { name: 'bass', from: 0, to: 0.17, colour: [255, 45, 149] },
  { name: 'low mid', from: 0.17, to: 0.34, colour: [255, 140, 40] },
  { name: 'mid', from: 0.34, to: 0.52, colour: [255, 230, 80] },
  { name: 'high mid', from: 0.52, to: 0.74, colour: [60, 235, 150] },
  { name: 'treble', from: 0.74, to: 1, colour: [0, 229, 255] },
];
const LOOK_AHEAD = 3;         // seconds of the song that are on the highway
const MIN_GAP = 0.2;          // seconds between two notes of one lane (a few chunky notes, not every little sound)
/** low-bit: how loud a note is comes in three steps only (1 soft, 2 medium, 3 strong), and the lights in four */
export const levelOf = (s) => (s < 0.45 ? 1 : s < 0.75 ? 2 : 3);
export const stepOf = (v) => (v < 0.25 ? 0 : v < 0.5 ? 0.4 : v < 0.75 ? 0.7 : 1);

const cache = new WeakMap();

/** The notes of every lane: [{ t (s), len (s, 0 for a short note), s (strength 0..1) }], oldest first.
 *  @param spec {cols, rows, data[col * rows + row]} (the spectrogram)  @param duration seconds */
export function extractNotes(spec, duration) {
  if (!spec || !duration) return null;
  const hit = cache.get(spec);
  if (hit) return hit;
  const { cols: C, rows: R, data } = spec, per = C / duration, lanes = [], env = [];
  for (const L of LANES) {
    const r0 = Math.floor(L.from * R), r1 = Math.max(r0 + 1, Math.floor(L.to * R)), e = new Float32Array(C);
    for (let c = 0; c < C; c++) { let s = 0; for (let r = r0; r < r1; r++) s += data[c * R + r]; e[c] = s / (r1 - r0); }
    const sample = []; const stepS = Math.max(1, Math.floor(C / 1500)); for (let c = 0; c < C; c += stepS) sample.push(e[c]);
    sample.sort((a, b) => a - b); const top = Math.max(1, sample[Math.floor(sample.length * 0.97)] || 1);
    for (let c = 0; c < C; c++) e[c] = clamp(e[c] / top);
    const s = new Float32Array(C);                                                            // a little smoothing
    for (let c = 0; c < C; c++) s[c] = (e[Math.max(0, c - 1)] + 2 * e[c] + e[Math.min(C - 1, c + 1)]) / 4;
    env.push(s);
    // an onset: the band rises clearly above what it was in the last 0.3 s, and by a fair share of how much it moves around here (a second either side), at its peak
    const back = Math.max(2, Math.round(per * 0.3)), wnd = Math.max(4, Math.round(per)), gap = Math.max(2, Math.round(per * MIN_GAP)), notes = []; let lastC = -1e9;
    for (let c = back; c < C - 1; c++) {
      let mn = 1; for (let k = c - back; k < c; k++) if (s[k] < mn) mn = s[k];
      const rise = s[c] - mn;
      if (rise < 0.07 || s[c] < 0.25 || s[c] < s[c - 1] || s[c + 1] > s[c] + 0.02) continue;
      let mx = 0, lo = 1; for (let k = Math.max(0, c - wnd); k < Math.min(C, c + wnd); k++) { if (s[k] > mx) mx = s[k]; if (s[k] < lo) lo = s[k]; }
      if (rise < 0.25 * (mx - lo)) continue;
      if (c - lastC < gap) { const p = notes[notes.length - 1]; if (p && s[c] > p.s) { p.s = s[c]; p.t = (c - 0.5) / per; } continue; }
      let k = c, pk = s[c]; while (k < C - 1 && k - c < per * 2.2 && s[k] > 0.62 * pk) { k++; if (s[k] > pk) pk = s[k]; if (k - c > gap && s[k] - Math.min(s[k - 1], s[k - 2]) > 0.1) break; }
      const len = (k - c) / per;
      notes.push({ t: (c - 0.5) / per, len: len >= 0.3 ? Math.round(len * 4) / 4 : 0, s: s[c] }); lastC = c;
    }
    lanes.push(notes);
  }
  for (const l of lanes) for (const n of l) n.lv = levelOf(n.s);
  const out = { lanes, env, per };
  cache.set(spec, out);
  return out;
}

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;
const mix = (c, k) => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k].map(Math.round);

/** Draws the highway on the canvas of `canvas`. @param grid {o (a bar line, s), P (s per beat), M (beats per bar)} or null  @param fit the canvas sizer of waveform.js (returns {w, h, dpr}) @param light fewer glows (a phone) */
export function drawHero(canvas, spec, time, duration, { fit, grid = null, light = false } = {}) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f, g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const N = LANES.length, vx = w / 2, vy = h * 0.1, hy = h * 0.8, hw = Math.min(w * 0.47, h * 0.6);
  const sOf = (dt) => (dt >= 0 ? 1 / (1 + (5 * dt) / LOOK_AHEAD) : 1 - dt * 0.5), yOf = (s) => vy + (hy - vy) * s, xOf = (lane, s) => vx + ((lane + 0.5) / N - 0.5) * 2 * hw * s;
  const far = sOf(LOOK_AHEAD), bottom = 1 + (h - hy) / (hy - vy);
  // no box: only a faint tint of the road and a glow on the horizon, so it blends into the cover or the clip behind it
  let gr = g.createRadialGradient(vx, yOf(far), 0, vx, yOf(far), w * 0.6); gr.addColorStop(0, 'rgba(255,45,149,.16)'); gr.addColorStop(1, 'rgba(255,45,149,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, hy);
  g.beginPath(); g.moveTo(vx - hw * far, yOf(far)); g.lineTo(vx + hw * far, yOf(far)); g.lineTo(vx + hw * bottom, h); g.lineTo(vx - hw * bottom, h); g.closePath();
  gr = g.createLinearGradient(0, yOf(far), 0, h); gr.addColorStop(0, 'rgba(20,8,40,0)'); gr.addColorStop(1, 'rgba(30,12,60,.38)'); g.fillStyle = gr; g.fill();
  g.lineWidth = Math.max(1, dpr);
  for (let i = 0; i <= N; i++) {                                                               // lane lines
    const x0 = vx + (i / N - 0.5) * 2 * hw * far, x1 = vx + (i / N - 0.5) * 2 * hw * bottom;
    g.strokeStyle = i === 0 || i === N ? 'rgba(255,45,149,.7)' : 'rgba(124,58,237,.35)'; g.beginPath(); g.moveTo(x0, yOf(far)); g.lineTo(x1, h); g.stroke();
  }
  if (grid?.P > 0) {                                                                           // the beat lines of the song run down the road
    const M = grid.M || 4, n0 = Math.ceil((time - 0.25 - grid.o) / grid.P);
    for (let n = n0; ; n++) {
      const dt = grid.o + n * grid.P - time; if (dt > LOOK_AHEAD) break;
      const s = sOf(dt), y = yOf(s), bar = ((n % M) + M) % M === 0, fade = clamp(1 - dt / LOOK_AHEAD) * (dt < 0 ? clamp(1 + dt * 4) : 1);
      g.strokeStyle = bar ? rgba([255, 120, 200], 0.75 * fade) : rgba([140, 100, 255], 0.4 * fade); g.lineWidth = Math.max(1, (bar ? 2.2 : 1.1) * dpr * s);
      g.beginPath(); g.moveTo(vx - hw * s, y); g.lineTo(vx + hw * s, y); g.stroke();
    }
  }
  const song = extractNotes(spec, duration), flash = new Float32Array(N), laneW = (2 * hw) / N;
  if (song) {
    for (let l = 0; l < N; l++) {
      const notes = song.lanes[l], col = LANES[l].colour;
      let lo = 0, hi = notes.length; while (lo < hi) { const m = (lo + hi) >> 1; if (notes[m].t < time - 2.4) lo = m + 1; else hi = m; }
      for (let i = lo; i < notes.length; i++) {
        const nt = notes[i], dt0 = nt.t - time; if (dt0 > LOOK_AHEAD) break;
        const dt1 = dt0 + nt.len; if (dt1 < -0.16) continue;
        const holding = dt0 < 0 && dt1 > 0;
        if (dt0 > -0.14 && dt0 <= 0) flash[l] = Math.max(flash[l], 1 + dt0 / 0.14);
        if (holding) flash[l] = Math.max(flash[l], 0.55);
        const sHead = sOf(Math.max(dt0, 0)), cxH = xOf(l, sHead);
        if (nt.len > 0) {                                                                      // the tail of a held note
          const sTail = sOf(Math.min(dt1, LOOK_AHEAD)), tw = laneW * 0.13;
          g.fillStyle = rgba(col, holding ? 0.8 : 0.45);
          g.beginPath(); g.moveTo(xOf(l, sHead) - tw * sHead, yOf(sHead)); g.lineTo(xOf(l, sTail) - tw * sTail, yOf(sTail)); g.lineTo(xOf(l, sTail) + tw * sTail, yOf(sTail)); g.lineTo(cxH + tw * sHead, yOf(sHead)); g.closePath(); g.fill();
        }
        if (dt0 < -0.14) continue;
        const s0 = sOf(dt0), cx = xOf(l, s0), cy = yOf(s0), gw = laneW * s0 * [0, 0.5, 0.68, 0.85][nt.lv], gh = Math.max(5 * dpr, h * 0.05 * s0) * [0, 0.6, 0.85, 1.1][nt.lv], fadeOut = dt0 < 0 ? clamp(1 + dt0 / 0.14) : 1, grow = dt0 < 0 ? 1 + (-dt0 / 0.14) * 0.5 : 1;
        const fw = gw * grow, fh = gh * grow, r = Math.min(fh / 2, fw / 4);
        g.globalAlpha = fadeOut;
        if (!light && nt.lv === 3) { g.fillStyle = rgba(col, 0.3); g.beginPath(); g.roundRect(cx - fw * 0.62, cy - fh * 0.9, fw * 1.24, fh * 1.8, r * 1.6); g.fill(); }      // the glow
        g.fillStyle = rgba(col, nt.lv === 1 ? 0.6 : 1); g.beginPath(); g.roundRect(cx - fw / 2, cy - fh / 2, fw, fh, r); g.fill();
        g.fillStyle = rgba(mix(col, 0.7), 0.95); g.beginPath(); g.roundRect(cx - fw * 0.32, cy - fh * 0.28, fw * 0.64, fh * 0.34, r * 0.6); g.fill();
        g.globalAlpha = 1;
      }
    }
  }
  // the hit line and the frets: each lights with how loud its band is now, and flashes on a note
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = Math.max(2, 2.4 * dpr); g.beginPath(); g.moveTo(vx - hw, hy); g.lineTo(vx + hw, hy); g.stroke();
  const at = song ? clamp(Math.floor(time * song.per), 0, song.env[0].length - 1) : 0;
  for (let l = 0; l < N; l++) {
    const col = LANES[l].colour, cx = xOf(l, 1), lv = song ? stepOf(song.env[l][at]) : 0, fl = flash[l], rad = laneW * (0.3 + 0.07 * lv + 0.12 * fl);
    if (fl > 0 && !light) { gr = g.createRadialGradient(cx, hy, 0, cx, hy, rad * 3); gr.addColorStop(0, rgba(col, 0.6 * fl)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.fillRect(cx - rad * 3, hy - rad * 3, rad * 6, rad * 6); }
    g.fillStyle = rgba(col, 0.15 + 0.45 * lv + 0.4 * fl); g.beginPath(); g.arc(cx, hy, rad, 0, 7); g.fill();
    g.strokeStyle = rgba(mix(col, 0.3), 0.95); g.lineWidth = Math.max(1.5, 2 * dpr); g.beginPath(); g.arc(cx, hy, rad, 0, 7); g.stroke();
  }
}
