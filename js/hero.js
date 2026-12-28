// The "Hero" view of a song, like a guitar game: five lanes (kick, snare, hats, tune, lead), and the notes of the song come
// down the highway to a hit line. The kick, snare and hats are found in their bands of the spectrogram and put on the song's own beat
// grid (so the kick is on the beat to the millisecond); the tune and the lead are the pitched peaks of the spectrum, a new note each
// time the pitch moves; a note that goes on is drawn with a tail (a held chord, a pad, a long bass). The beat lines of the song's own grid run
// down the floor, a thicker one on the first beat of a bar. Everything is drawn from the spectrogram that the spectrogram view uses,
// so a song needs nothing extra. extractNotes is plain numbers (tools/test-hero.mjs); drawHero needs a canvas.

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** the five lanes: the kick, the snare, the hats and the tune (low and high), where each listens in the spectrogram (0 = the lowest row, 1 = the highest; the rows are log-spaced; the tune lanes look for pitched peaks in the middle of it) and its neon colour */
export const LANES = [
  { name: 'kick', label: 'KICK', from: 0, to: 0.15, colour: [255, 45, 149] },
  { name: 'snare', label: 'SNARE', from: 0.22, to: 0.55, colour: [255, 140, 40] },
  { name: 'hats', label: 'HATS', from: 0.78, to: 1, colour: [60, 235, 150] },
  { name: 'tune', label: 'TUNE', from: 0.2, to: 0.86, colour: [255, 230, 80] },
  { name: 'lead', label: 'LEAD', from: 0.2, to: 0.86, colour: [0, 229, 255] },
];
const LOOK_AHEAD = 3;         // seconds of the song that are on the highway
const MIN_GAP = 0.2;          // seconds between two notes of one lane (a few chunky notes, not every little sound)
/** low-bit: how loud a note is comes in three steps only (1 soft, 2 medium, 3 strong), and the lights in four */
export const levelOf = (s) => (s < 0.45 ? 1 : s < 0.75 ? 2 : 3);
export const stepOf = (v) => (v < 0.25 ? 0 : v < 0.5 ? 0.4 : v < 0.75 ? 0.7 : 1);

const cache = new WeakMap();
const FLY_SHORTEST = 0.08;    // seconds: a note of the fly shorter than this is not put on the highway
const FLY_SPLIT = 8;          // seconds either side that decide what is low and what is high just here (tuneSplit)
const FLY_CHORD = 0.06;       // seconds: notes of one lane that start within this are one beat of the game (the tune keeps the lowest, the lead the highest)

/** The notes of every lane: [{ t (s), len (s, 0 for a short note), s (strength 0..1) }], oldest first. What each lane listens for:
 *    kick    the bass band (about 40-100 Hz), on the beats and eighths of the song's own grid (kick-locked: the same grid as the waveform)
 *    snare   the broad body of a snare or clap (about 150 Hz - 1 kHz), put on the nearest eighth when it is close to one
 *    hats    the highs (above 3 kHz), put on the nearest sixteenth
 *    tune    a melody below the middle of the song's own pitches, and lead above it: the strongest PITCHED peak of the spectrum (a peak that
 *            stands out from its neighbours, so drums are not taken for it), a new note whenever that pitch moves more than about 1.5 semitones
 *  @param spec {cols, rows, data[col * rows + row]} (the spectrogram)  @param duration seconds
 *  @param grid {at(t) -> {o, P}} the beat grid (seconds), or nothing: then the notes stay where the spectrogram puts them
 *  @param fly the notes the note fly heard in the song [{ midi, on, off, p }] (js/herofly.js), or nothing: then tune and lead come from the peaks of the spectrogram. With it, tune is what the fly
 *    heard below the middle of the song's own pitches and lead what it heard above; kick, snare and hats stay as they are */
export function extractNotes(spec, duration, grid = null, fly = null) {
  if (!spec || !duration) return null;
  const hit = cache.get(spec);
  if (hit && hit.fly === fly) return hit;
  const { cols: C, rows: R, data } = spec, per = C / duration, lanes = [], env = [];
  const norm = (e) => {                                                                       // 0..1 against the loud end of this lane, a little smoothed
    const sample = []; const stepS = Math.max(1, Math.floor(C / 1500)); for (let c = 0; c < C; c += stepS) sample.push(e[c]);
    sample.sort((a, b) => a - b); const top = Math.max(1, sample[Math.floor(sample.length * 0.97)] || 1), s = new Float32Array(C);
    for (let c = 0; c < C; c++) e[c] = clamp(e[c] / top);
    for (let c = 0; c < C; c++) s[c] = (e[Math.max(0, c - 1)] + 2 * e[c] + e[Math.min(C - 1, c + 1)]) / 4;
    return s;
  };
  const band = (L) => { const r0 = Math.floor(L.from * R), r1 = Math.max(r0 + 1, Math.floor(L.to * R)), e = new Float32Array(C); for (let c = 0; c < C; c++) { let s = 0; for (let r = r0; r < r1; r++) s += data[c * R + r]; e[c] = s / (r1 - r0); } return norm(e); };
  const snap = (t, sub, tol = 0.07) => { if (!grid) return t; const g = grid.at(t); if (!(g?.P > 0)) return t; const q = g.P / sub, ts = g.o + Math.round((t - g.o) / q) * q; return Math.abs(ts - t) <= tol ? ts : t; };
  // an onset: the band rises clearly above what it was in the last 0.3 s, and by a fair share of how much it moves around here (a second either side), at its peak
  const onsets = (s) => {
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
    return notes;
  };
  /** the notes at their grid places: two notes that land on one place are one (the stronger), and none stands closer than the gap */
  const settle = (notes, sub, tol) => {
    for (const n of notes) { const t = snap(n.t, sub, tol); n.t = Math.max(0, t); }
    notes.sort((a, b) => a.t - b.t);
    const out = [];
    for (const n of notes) { const p = out[out.length - 1]; if (p && n.t - p.t < MIN_GAP * 0.6) { if (n.s > p.s) out[out.length - 1] = n; } else out.push(n); }
    return out;
  };
  const sK = band(LANES[0]), sS = band(LANES[1]), sH = band(LANES[2]);
  // kick: found on the bass band, on the grid; and every beat (and eighth) of the grid where the bass clearly jumps counts too, even when the bass line never quite dies away
  let kick = onsets(sK);
  if (grid) {
    const P0 = grid.at(0)?.P || 0, have = new Set(kick.map((n) => Math.round(snap(n.t, 2, 0.09) * 100)));
    for (let t0 = 0; P0 > 0 && t0 < duration; t0 += P0 / 2) {
      const tb = snap(t0, 2, P0 / 4), c = Math.round(tb * per), onBeat = Math.abs(snap(tb, 1, 0.01) - tb) < 0.01;
      if (c < 3 || c >= C - 1 || have.has(Math.round(tb * 100))) continue;
      let pk = 0, base = 1; for (let k = c - 1; k <= c + 1; k++) pk = Math.max(pk, sK[k]); for (let k = c - Math.max(2, Math.round(per * 0.4)); k < c - 1; k++) base = Math.min(base, sK[Math.max(0, k)]);
      if (pk >= (onBeat ? 0.4 : 0.55) && pk - base >= (onBeat ? 0.12 : 0.2)) { kick.push({ t: tb, len: 0, s: pk }); have.add(Math.round(tb * 100)); }
    }
  }
  kick = settle(kick, 2, 0.09);
  const snare = settle(onsets(sS), 2, 0.07), hats = settle(onsets(sH), 4, 0.07);
  // the tune: per column the strongest peak that stands out from its neighbouring rows, in the middle of the spectrum (about 130 Hz - 7 kHz)
  const t0r = Math.floor(0.2 * R), t1r = Math.floor(0.86 * R), wide = Math.max(3, Math.round(R * 0.05)), rowP = new Float32Array(C), val = new Float32Array(C), voiced = new Uint8Array(C);
  const tonal = new Float32Array(C);
  for (let c = 0; c < C; c++) {
    let p = t0r, v = 0; for (let r = t0r; r < t1r; r++) if (data[c * R + r] > v) { v = data[c * R + r]; p = r; }
    // a pitch stands out from BOTH sides: the edge of a broad block (a hi-hat, a snare) is high on one side, so it is not one
    let sl = 0, nl = 0, sr = 0, nr = 0;
    for (let r = Math.max(0, p - wide); r <= Math.min(R - 1, p + wide); r++) if (Math.abs(r - p) > 1) { if (r < p) { sl += data[c * R + r]; nl++; } else { sr += data[c * R + r]; nr++; } }
    const contrast = nl || nr ? v - Math.max(nl ? sl / nl : 0, nr ? sr / nr : 0) : 0;
    rowP[c] = p; val[c] = v; tonal[c] = contrast;
  }
  const vs = Array.from(val).sort((a, b) => a - b), vTop = Math.max(1, vs[Math.floor(vs.length * 0.95)] || 1), cs = Array.from(tonal).sort((a, b) => a - b), cTop = Math.max(10, cs[Math.floor(cs.length * 0.9)] || 10);
  for (let c = 0; c < C; c++) voiced[c] = tonal[c] >= Math.max(14, 0.3 * cTop) && val[c] >= 0.35 * vTop ? 1 : 0;
  const tone = [], tol = Math.max(1.6, R / 70), gapC = Math.max(2, Math.round(per * 0.25));                                               // 1.5 semitones in rows
  if (fly) {                                                                                  // the fly's notes: a pitch (a MIDI note) in place of the row, its sureness in place of the contrast
    for (const n of fly) { const len = n.off - n.on; if (len >= FLY_SHORTEST && n.on < duration) tone.push({ t: Math.max(0, n.on), len: len >= 0.3 ? Math.round(Math.min(len, 6) * 4) / 4 : 0, s: clamp(((n.p ?? 0.9) - 0.75) / 0.25), row: n.midi }); }
  } else for (let c = 0; c < C;) {
    if (!voiced[c]) { c++; continue; }
    let k = c, sum = rowP[c], n = 1, str = 0;
    for (;;) {                                                                                // goes on while the pitch holds; a drum hit over it (up to 0.2 s) does not end it
      let j = k + 1; while (j < C && j <= k + gapC + 1 && !voiced[j]) j++;
      if (j >= C || !voiced[j] || Math.abs(rowP[j] - sum / n) > tol) break;
      sum += rowP[j] * (j - k); n += j - k; k = j;
    }
    for (let j = c; j <= k; j++) str = Math.max(str, Math.min(1, tonal[j] / (1.4 * cTop)));
    if (n >= 2) { const len = n / per; tone.push({ t: Math.max(0, (c - 0.5) / per), len: len >= 0.3 ? Math.round(len * 4) / 4 : 0, s: str, row: sum / n }); }
    c = k + 1;
  }
  const rowsSorted = tone.map((x) => x.row).sort((a, b) => a - b), mid = rowsSorted.length ? rowsSorted[Math.floor(rowsSorted.length / 2)] : (t0r + t1r) / 2;
  if (fly) tuneSplit(tone, mid); else for (const x of tone) x.low = x.row < mid;
  // the fly hears chords: of the notes that start together the tune keeps the lowest and the lead the highest, the way a player would take them
  const one = (list, high) => { list.sort((a, b) => a.t - b.t || (high ? b.row - a.row : a.row - b.row)); const out = []; for (const x of list) { const p = out[out.length - 1]; if (p && x.t - p.t < FLY_CHORD) continue; out.push(x); } return out; };
  const low = settle(fly ? one(tone.filter((x) => x.low), false) : tone.filter((x) => x.low), 4, 0.06), lead = settle(fly ? one(tone.filter((x) => !x.low), true) : tone.filter((x) => !x.low), 4, 0.06);
  lanes.push(kick, snare, hats, low, lead);
  // what is playing now, per lane (the frets light with it): the three bands, and the tune on its low or high side
  const eLow = new Float32Array(C), eLead = new Float32Array(C);
  if (fly) { for (const x of tone) { const e = x.low ? eLow : eLead, v = Math.max(0.5, x.s), c1 = Math.min(C, Math.ceil((x.t + Math.max(x.len, 0.1)) * per)); for (let c = Math.max(0, Math.floor(x.t * per)); c < c1; c++) e[c] = Math.max(e[c], v); } }
  else for (let c = 0; c < C; c++) if (voiced[c]) { const v = clamp(tonal[c] / (1.4 * cTop)); if (rowP[c] < mid) eLow[c] = v; else eLead[c] = v; }
  env.push(sK, sS, sH, eLow, eLead);
  for (const l of lanes) for (const n of l) n.lv = levelOf(n.s);
  const out = { lanes, env, per, fly };
  cache.set(spec, out);
  return out;
}

/** which of the fly's notes are low (TUNE) and which high (LEAD): below or above the average pitch of the notes up to FLY_SPLIT seconds either side, so a part that is played high (or low) all through
 *  still fills both lanes. Where only one pitch is played, the middle of the whole song (mid) decides. Sets x.low. tone: [{ t, row (MIDI) }] */
export function tuneSplit(tone, mid) {
  const by = [...tone].sort((a, b) => a.t - b.t); let i = 0, j = 0, sum = 0;
  for (const x of by) {
    while (j < by.length && by[j].t <= x.t + FLY_SPLIT) sum += by[j++].row;
    while (by[i].t < x.t - FLY_SPLIT) sum -= by[i++].row;
    const here = sum / (j - i); x.low = Math.abs(x.row - here) < 0.01 ? x.row < mid : x.row < here;
  }
}

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;
const mix = (c, k) => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k].map(Math.round);

/** Draws the highway on the canvas of `canvas`. @param grid {o (a bar line, s), P (s per beat), M (beats per bar)} or null  @param fit the canvas sizer of waveform.js (returns {w, h, dpr}) @param light fewer glows (a phone)  @param game a HeroGame (when it is on, hit notes go, missed ones fade, and a tap flashes its lane) */
export function drawHero(canvas, spec, time, duration, { fit, grid = null, light = false, game = null, noteGrid = null, fly = null } = {}) {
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
  const song = extractNotes(spec, duration, noteGrid, fly), flash = new Float32Array(N), laneW = (2 * hw) / N;
  const gl = song && game?.on ? game.playing(song) : null;
  if (song) {
    for (let l = 0; l < N; l++) {
      const notes = gl ? gl[l] : song.lanes[l], col = LANES[l].colour;
      let lo = 0, hi = notes.length; while (lo < hi) { const m = (lo + hi) >> 1; if (notes[m].t < time - 2.4) lo = m + 1; else hi = m; }
      for (let i = lo; i < notes.length; i++) {
        const nt = notes[i], dt0 = nt.t - time; if (dt0 > LOOK_AHEAD) break;
        const dt1 = dt0 + nt.len; if (dt1 < (gl ? -0.5 : -0.16) || nt.st === 1) continue;
        const holding = dt0 < 0 && dt1 > 0;
        if (!gl && dt0 > -0.14 && dt0 <= 0) flash[l] = Math.max(flash[l], 1 + dt0 / 0.14);
        if (!gl && holding) flash[l] = Math.max(flash[l], 0.55);
        const sHead = sOf(Math.max(dt0, 0)), cxH = xOf(l, sHead);
        if (nt.len > 0) {                                                                      // the tail of a held note
          const sTail = sOf(Math.min(dt1, LOOK_AHEAD)), tw = laneW * 0.13;
          g.fillStyle = rgba(col, nt.st >= 2 ? 0.12 : holding ? 0.8 : 0.45);
          g.beginPath(); g.moveTo(xOf(l, sHead) - tw * sHead, yOf(sHead)); g.lineTo(xOf(l, sTail) - tw * sTail, yOf(sTail)); g.lineTo(xOf(l, sTail) + tw * sTail, yOf(sTail)); g.lineTo(cxH + tw * sHead, yOf(sHead)); g.closePath(); g.fill();
        }
        if (dt0 < (gl ? -0.45 : -0.14)) continue;
        const s0 = sOf(dt0), cx = xOf(l, s0), cy = yOf(s0), gw = laneW * s0 * [0, 0.5, 0.68, 0.85][nt.lv], gh = Math.max(5 * dpr, h * 0.05 * s0) * [0, 0.6, 0.85, 1.1][nt.lv], fadeOut = dt0 < 0 ? clamp(1 + dt0 / 0.14) : 1, grow = dt0 < 0 ? 1 + (-dt0 / 0.14) * 0.5 : 1;
        const fw = gw * grow, fh = gh * grow, r = Math.min(fh / 2, fw / 4);
        g.globalAlpha = gl ? (nt.st >= 2 ? 0.3 * clamp(1 + dt0 / 0.45) : 1) : fadeOut;
        if (!light && nt.lv === 3) { g.fillStyle = rgba(col, 0.3); g.beginPath(); g.roundRect(cx - fw * 0.62, cy - fh * 0.9, fw * 1.24, fh * 1.8, r * 1.6); g.fill(); }      // the glow
        g.fillStyle = rgba(col, nt.lv === 1 ? 0.6 : 1); g.beginPath(); g.roundRect(cx - fw / 2, cy - fh / 2, fw, fh, r); g.fill();
        g.fillStyle = rgba(mix(col, 0.7), 0.95); g.beginPath(); g.roundRect(cx - fw * 0.32, cy - fh * 0.28, fw * 0.64, fh * 0.34, r * 0.6); g.fill();
        g.globalAlpha = 1;
      }
    }
  }
  // the hit line and the frets: each lights with how loud its band is now, and flashes on a note
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = Math.max(2, 2.4 * dpr); g.beginPath(); g.moveTo(vx - hw, hy); g.lineTo(vx + hw, hy); g.stroke();
  const pop = gl && game.pop ? game.pop : null, popAge = pop ? (performance.now() - pop.at) / 1000 : 9;
  if (pop && pop.grade !== 'miss' && popAge < 0.18) flash[pop.lane] = Math.max(flash[pop.lane], 1 - popAge / 0.18);
  const at = song ? clamp(Math.floor(time * song.per), 0, song.env[0].length - 1) : 0;
  g.font = `700 ${Math.round(Math.max(9 * dpr, laneW * 0.15))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top';
  for (let l = 0; l < N; l++) {
    const col = LANES[l].colour, cx = xOf(l, 1), lv = song ? stepOf(song.env[l][at]) : 0, fl = flash[l], rad = laneW * (0.3 + 0.07 * lv + 0.12 * fl);
    if (fl > 0 && !light) { gr = g.createRadialGradient(cx, hy, 0, cx, hy, rad * 3); gr.addColorStop(0, rgba(col, 0.6 * fl)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.fillRect(cx - rad * 3, hy - rad * 3, rad * 6, rad * 6); }
    g.fillStyle = rgba(col, 0.15 + 0.45 * lv + 0.4 * fl); g.beginPath(); g.arc(cx, hy, rad, 0, 7); g.fill();
    g.strokeStyle = rgba(mix(col, 0.3), 0.95); g.lineWidth = Math.max(1.5, 2 * dpr); g.beginPath(); g.arc(cx, hy, rad, 0, 7); g.stroke();
    g.fillStyle = rgba(mix(col, 0.4), 0.45 + 0.4 * lv); g.fillText(LANES[l].label, cx, hy + laneW * 0.5);        // what the lane listens for, brighter while it is playing
  }  if (pop && popAge < 0.6) {                                                                  // Perfect / Good / Miss above the fret that was tapped
    const cx = xOf(pop.lane, 1), a = 1 - popAge / 0.6;
    g.font = `700 ${Math.round(Math.max(12 * dpr, laneW * 0.26))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = pop.grade === 'miss' ? rgba([180, 180, 200], a * 0.8) : rgba(pop.grade === 'perfect' ? [255, 240, 140] : [255, 255, 255], a);
    g.fillText(pop.text, cx, hy - laneW * (0.55 + 0.5 * popAge));
  }
}

// ---------- the game: tap the lane when a note is at the hit line (it is a bonus; the view is made to be watched)
/** Easy: only the strong notes, at most one in 0.5 s over all the lanes, and a wide window (a tap off the beat costs nothing). Hard: every note, a tight window, and a wrong tap breaks the combo. */
export const DIFFS = {
  easy: { label: 'Easy', window: 0.26, lvMin: 3, thin: 0.5, penalty: false },
  hard: { label: 'Hard', window: 0.13, lvMin: 1, thin: 0, penalty: true },
};

/** the notes to play at a difficulty: copies of the notes (each with its own state st: 0 waiting, 1 hit, 2 missed, 3 skipped) */
export function playNotes(song, diff) {
  const D = DIFFS[diff] || DIFFS.easy;
  let all = [];
  song.lanes.forEach((l, lane) => { for (const n of l) if (n.lv >= D.lvMin) all.push({ ...n, lane, st: 0 }); });
  all.sort((a, b) => a.t - b.t);
  if (D.thin) {                                                                                  // not two notes closer than `thin` seconds (the stronger one stays)
    const keep = [];
    for (const n of all) { const p = keep[keep.length - 1]; if (!p || n.t - p.t >= D.thin) keep.push(n); else if (n.s > p.s) keep[keep.length - 1] = n; }
    all = keep;
  }
  const lanes = LANES.map(() => []);
  for (const n of all) lanes[n.lane].push(n);
  return lanes;
}

/** which lane a tap is in: x and width of the canvas in the same units (the road is as wide as the drawing makes it) */
export function laneAtX(x, width, height) {
  const hw = Math.min(width * 0.47, height * 0.6);
  return clamp(Math.floor(((x - width / 2) / (2 * hw) + 0.5) * LANES.length), 0, LANES.length - 1);
}

export class HeroGame {
  constructor() { this.on = false; this.diff = 'easy'; this.clear(); }
  clear() { this.score = 0; this.combo = 0; this.best = 0; this.hits = 0; this.misses = 0; this.pop = null; this.lanes = null; this.song = null; this.laneDiff = null; this.last = null; this.idx = []; }
  start(diff) { if (DIFFS[diff]) this.diff = diff; this.on = true; this.clear(); }
  stop() { this.on = false; this.clear(); }
  setDiff(diff) { if (DIFFS[diff] && diff !== this.diff) { this.diff = diff; this.clear(); } }
  get window() { return DIFFS[this.diff].window; }
  get accuracy() { const n = this.hits + this.misses; return n ? this.hits / n : 1; }
  /** the notes of this song at this difficulty (made once) */
  playing(song) {
    if (!this.lanes || this.song !== song || this.laneDiff !== this.diff) { this.song = song; this.laneDiff = this.diff; this.lanes = playNotes(song, this.diff); this.idx = LANES.map(() => 0); this.last = null; }
    return this.lanes;
  }
  /** every frame: notes that went by unhit are missed; after a jump in the song, the notes behind it are skipped (not counted) and the ones ahead wait again. Returns true when the numbers changed. */
  update(song, time) {
    if (!this.on || !song) return false;
    const lanes = this.playing(song), w = this.window; let changed = false;
    if (this.last == null || time < this.last - 0.3 || time > this.last + 1.5) {
      lanes.forEach((l, i) => { this.idx[i] = 0; for (const n of l) n.st = n.t < time - w ? 3 : 0; });
      this.combo = 0; changed = true;
    }
    this.last = time;
    lanes.forEach((l, i) => {
      while (this.idx[i] < l.length && l[this.idx[i]].t < time - w) { const n = l[this.idx[i]++]; if (n.st === 0) { n.st = 2; this.misses++; this.combo = 0; changed = true; } }
    });
    return changed;
  }
  /** a tap on `lane` at song time `time`: { grade: 'perfect' | 'good' } for a hit, or null */
  tap(song, lane, time, now = performance.now()) {
    if (!this.on || !song) return null;
    const w = this.window; let best = null;
    for (const n of this.playing(song)[lane] || []) { if (n.st !== 0) continue; const d = Math.abs(n.t - time); if (d <= w && (!best || d < Math.abs(best.t - time))) best = n; if (n.t > time + w) break; }
    if (!best) {
      if (DIFFS[this.diff].penalty) { this.combo = 0; this.misses++; }
      this.pop = { text: 'Miss', lane, at: now, grade: 'miss' };
      return null;
    }
    best.st = 1; this.hits++; this.combo++; this.best = Math.max(this.best, this.combo);
    const grade = Math.abs(best.t - time) < w / 2 ? 'perfect' : 'good';
    this.score += best.lv * (grade === 'perfect' ? 100 : 60) * (1 + Math.min(3, Math.floor(this.combo / 10)));
    this.pop = { text: grade === 'perfect' ? 'Perfect' : 'Good', lane, at: now, grade };
    return { grade };
  }
}
