// Canvas renderers: SoundCloud-style waveform bars and a log-frequency spectrogram.
import { clamp } from './util.js';
import { Prefs } from './store.js';

let colors = { played: '#ff5500', unplayed: '#8a8f98' };
export function readColors() {
  const cs = getComputedStyle(document.documentElement);
  colors = {
    played: cs.getPropertyValue('--wave-played').trim() || '#ff5500',
    unplayed: cs.getPropertyValue('--wave-unplayed').trim() || '#8a8f98',
  };
  const accent = parseColor(cs.getPropertyValue('--accent'));
  if (accent.join() !== accentRGB.join()) { accentRGB = accent; buildLUT(); }   // new theme -> new spectrogram colours
}

/** Size a canvas' backing store to its CSS box. Returns null if it is not laid out yet. */
export function fit(canvas, cap = 3, most = Infinity) {      // cap: no finer than this; most: no more dots than this
  // a phone has a pixel ratio of 2.75 to 3: a whole-screen canvas is then 1080 x 2400 and drawn every frame (10 MB each, and the bars, glows and the clip drawn on all of it). Light mode (the default) keeps the big ones at 1.5.
  const big = canvas.clientWidth * canvas.clientHeight > 200000, dpr = Math.min(window.devicePixelRatio || 1, big && Prefs.get('gifLight') !== 'off' ? 1.5 : 3, cap, Math.sqrt(most / Math.max(1, canvas.clientWidth * canvas.clientHeight)));
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (!w || !h) return null;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return { w, h, dpr };
}

export function drawWave(canvas, peaks, progress = 0, { barW = 3, gap = 1.5, loading = false, played = null, unplayed = null, clear = true } = {}) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f;
  const g = canvas.getContext('2d');
  if (clear) g.clearRect(0, 0, w, h);
  const bw = barW * dpr, gp = gap * dpr;
  const count = Math.max(1, Math.floor((w + gp) / (bw + gp)));
  const base = h * 0.72, upH = base - 1 * dpr, lowH = h - base - 1 * dpr;
  const n = peaks ? peaks.length : 0;
  const split = progress * count;
  for (let i = 0; i < count; i++) {
    let v;
    if (peaks) {
      const a = Math.floor((i * n) / count), b = Math.max(a + 1, Math.floor(((i + 1) * n) / count));
      let m = 0;
      for (let k = a; k < b && k < n; k++) if (peaks[k] > m) m = peaks[k];
      v = m / 255;
    } else v = 0.06;
    const x = i * (bw + gp);
    const isPlayed = i + 0.5 <= split;
    g.fillStyle = isPlayed ? (played || colors.played) : (unplayed || colors.unplayed);
    g.globalAlpha = peaks ? 1 : loading ? 0.25 + 0.15 * Math.sin(performance.now() / 300 + i / 4) : 0.25;
    const hu = Math.max(1.5 * dpr, v * upH);
    g.fillRect(x, base - hu, bw, hu);
    g.globalAlpha = peaks ? 0.38 : 0.1;
    g.fillRect(x, base + 1 * dpr, bw, Math.max(1 * dpr, v * lowH));
  }
  g.globalAlpha = 1;
}

// ---- artwork that travels with the playhead ----
// The cover (or several artworks, spread evenly along the timeline) is drawn behind the waveform. It slowly
// pans while the track plays, unplayed audio is dimmed, and a round artwork thumbnail rides the playhead.
const artCache = new Map(); // url -> { canvas|null, cbs[] }
const MAX_ART = 1000;       // longest edge of a cached artwork bitmap (1000x1000x4 = 4 MB each)
const MAX_ART_CACHED = 8;  // least recently used ones are dropped beyond this

function getArt(url, onReady) {
  let e = artCache.get(url);
  if (e) e.used = performance.now();
  if (!e) {
    e = { canvas: null, cbs: [], failed: false, used: performance.now() };
    artCache.set(url, e);
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => {
      // downscale once: huge PNGs are expensive to draw every frame
      const k = Math.min(1, MAX_ART / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      e.canvas = c;
      if (artCache.size > MAX_ART_CACHED) {                 // drop the least recently used bitmap (never one that is loading)
        let oldest = null;
        for (const [u, v] of artCache) if (v.canvas && v !== e && (!oldest || v.used < oldest[1].used)) oldest = [u, v];
        if (oldest) artCache.delete(oldest[0]);
      }
      e.cbs.splice(0).forEach((cb) => cb());
    };
    im.onerror = () => { e.failed = true; };
    im.src = url;
  }
  if (!e.canvas && onReady && !e.failed) e.cbs.push(onReady);
  return e.canvas;
}

const gradCache = new Map();
function gradientCanvas(id) {
  if (gradCache.has(id)) return gradCache.get(id);
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  h >>>= 0;
  const h1 = h % 360, h2 = (h1 + 40 + ((h >> 8) % 90)) % 360;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, `hsl(${h1} 80% 52%)`); grad.addColorStop(1, `hsl(${h2} 85% 38%)`);
  g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
  gradCache.set(id, c);
  return c;
}

// `cover` = full-bleed backdrop (slightly zoomed so it can drift); otherwise a wide strip that pans a lot.
function paintPan(g, src, w, h, lp, alpha, cover = false) {
  const scale = cover ? Math.max(h / src.height, w / src.width) * 1.22 : Math.max(h / src.height, (w * 1.7) / src.width);
  const rw = src.width * scale, rh = src.height * scale;
  g.globalAlpha = alpha;
  g.drawImage(src, -(rw - w) * lp, -(rh - h) * (cover ? 0.35 + 0.3 * lp : 0.15 + 0.7 * lp), rw, rh);
  g.globalAlpha = 1;
}

/** Draw the (panned, crossfaded) artwork for `progress` into a context; returns the sources and the active index. */
function paintArt(g, w, h, track, progress, onReady, cover) {
  const fallback = gradientCanvas(track.id);
  const urls = artSources(track);
  const srcs = urls.length ? urls.map((u) => getArt(u, onReady) || fallback) : [fallback];
  const n = srcs.length;
  const p = clamp(progress, 0, 0.9999);
  const k = Math.min(n - 1, Math.floor(p * n)), lp = p * n - k;
  paintPan(g, srcs[k], w, h, lp, 1, cover);
  if (k + 1 < n && lp > 0.88) paintPan(g, srcs[k + 1], w, h, 0, (lp - 0.88) / 0.12, cover);   // crossfade into the next artwork
  return { srcs, k };
}

/** whether the picture a track opens with is decoded (or it has none) */
export function artReady(track) { const urls = track ? artSources(track) : []; return !urls.length || !!getArt(urls[0]); }

/** Full-bleed artwork behind a player surface (sheet or mini bar). It drifts with the track's progress. */
export function drawBackdrop(canvas, track, progress, { onReady, top = 0.3, bottom = 0.9, flat = 0, cap = 3 } = {}) {
  const f = fit(canvas, cap);                                  // cap: the artwork itself is at most 1000 dots, so finer than 1.5 shows nothing more and costs four times as much on a phone
  if (!f) return;
  const { w, h } = f;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  paintArt(g, w, h, track, progress, onReady, true);
  if (flat) { g.fillStyle = `rgba(0,0,0,${flat})`; g.fillRect(0, 0, w, h); return; }   // small surfaces (mini player)
  // The artwork stays vivid: only a thin fade under the header and a fade into the controls at the bottom.
  const scrim = g.createLinearGradient(0, 0, 0, h);
  scrim.addColorStop(0, `rgba(0,0,0,${top})`); scrim.addColorStop(0.14, 'rgba(0,0,0,0)');
  scrim.addColorStop(0.5, 'rgba(0,0,0,0)');
  scrim.addColorStop(0.74, `rgba(0,0,0,${bottom * 0.6})`); scrim.addColorStop(1, `rgba(0,0,0,${bottom})`);
  g.fillStyle = scrim; g.fillRect(0, 0, w, h);
}

/**
 * Zoomed waveform: only `windowSec` seconds are visible, the playhead stays at the centre and the audio scrolls
 * underneath it (like a DJ deck), so the waveform "moves together with the artwork".
 */
export function drawWindowWave(canvas, peaks, time, duration, { windowSec = 20, barW = 2.5, gap = 2, played = '#fff', unplayed = 'rgba(255,255,255,.4)', overlay = false, scale = 0.46 } = {}) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f;
  const g = canvas.getContext('2d');
  if (!overlay) g.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, pps = w / windowSec;           // pixels per second
  if (peaks && duration) {
    const n = peaks.length, bt = duration / n;                  // seconds per peak bucket
    const spacing = (barW + gap) * dpr, bw = barW * dpr, dt = spacing / pps;
    const k0 = Math.floor((time - cx / pps) / dt), k1 = Math.ceil((time + (w - cx) / pps) / dt);
    for (let k = k0; k <= k1; k++) {
      const t = k * dt;
      if (t < 0 || t > duration) continue;
      const idx = Math.max(0, Math.min(n - 1, t / bt - 0.5)), i0 = Math.floor(idx), fr = idx - i0;
      const v = (peaks[i0] * (1 - fr) + peaks[Math.min(n - 1, i0 + 1)] * fr) / 255;   // bars sit on a fixed time grid, so they don't shimmer while scrolling
      const hh = Math.max(1.5 * dpr, v * h * scale);
      g.fillStyle = t <= time ? played : unplayed;
      g.fillRect(cx + (t - time) * pps - bw / 2, cy - hh, bw, hh * 2);
    }
  } else if (!overlay) {
    g.fillStyle = 'rgba(255,255,255,.25)';
    g.fillRect(0, cy - dpr, w, 2 * dpr);
  }
  if (overlay) return;   // the layer underneath already draws the playhead
  // fade both edges, then the playhead
  g.globalCompositeOperation = 'destination-in';
  const m = g.createLinearGradient(0, 0, w, 0);
  m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.14, 'rgba(0,0,0,1)'); m.addColorStop(0.86, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = m; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6 * dpr;
  g.fillStyle = '#fff';
  g.fillRect(Math.round(cx - dpr), 0, Math.max(2, Math.round(2 * dpr)), h);
  g.shadowBlur = 0;
}

export function artSources(track) {
  const urls = track.artworkUrls?.length > 1 ? track.artworkUrls : track.coverUrl ? [track.coverUrl] : [];
  return urls;
}

export function drawArtwork(canvas, track, peaks, progress = 0, { barW = 3, gap = 1.5, onReady } = {}) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const { srcs, k } = paintArt(g, w, h, track, progress, onReady, false);

  // readability scrim + dim what has not been played yet
  const x = Math.round(progress * w);
  const scrim = g.createLinearGradient(0, 0, 0, h);
  scrim.addColorStop(0, 'rgba(0,0,0,.25)'); scrim.addColorStop(1, 'rgba(0,0,0,.55)');
  g.fillStyle = scrim; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,.38)'; g.fillRect(x, 0, w - x, h);

  drawWave(canvas, peaks, progress, { barW, gap, played: '#ffffff', unplayed: 'rgba(255,255,255,.5)', clear: false });

  // playhead + round thumbnail riding on it
  const r = Math.min(h * 0.2, 22 * dpr), cx = clamp(x, r + 3 * dpr, w - r - 3 * dpr), cy = r + 4 * dpr;
  g.fillStyle = '#fff';
  g.fillRect(x - Math.round(dpr / 2), cy, Math.max(1, Math.round(dpr)), h - cy);
  g.save();
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 8 * dpr;
  g.beginPath(); g.arc(cx, cy, r + 2 * dpr, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.restore();
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip();
  const s = srcs[k], side = Math.min(s.width, s.height);
  g.drawImage(s, (s.width - side) / 2, (s.height - side) / 2, side, side, cx - r, cy - r, r * 2, r * 2);
  g.restore();
}

// ---- spectrogram: "LED ribbon" ----
// Instead of a rainbow heat-map: a ramp tinted by the theme accent (black -> accent -> white-hot), mirrored around the
// centre line (bass in the middle, treble fanning out to the edges) and rendered as a dot matrix with a glow on the playhead.
let LUT = new Uint8ClampedArray(256 * 3);
let lutVersion = 0;
let accentRGB = [255, 85, 0];
export const getAccent = () => accentRGB;

function parseColor(str) {
  const m = String(str).trim();
  let r;
  if ((r = /^#([0-9a-f]{3})$/i.exec(m))) return [...r[1]].map((c) => parseInt(c + c, 16));
  if ((r = /^#([0-9a-f]{6})/i.exec(m))) return [0, 2, 4].map((i) => parseInt(r[1].slice(i, i + 2), 16));
  if ((r = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(m))) return [+r[1], +r[2], +r[3]];
  return [255, 85, 0];
}

function buildLUT() {
  const [r, g, b] = accentRGB;
  for (let i = 0; i < 256; i++) {
    // most of a mix sits in the upper-middle of the dB range, so spread the contrast: only real energy lights up
    const t = Math.pow(Math.max(0, (i / 255 - 0.18) / 0.82), 1.0);
    let k, c;
    if (t < 0.03) { c = [0, 0, 0]; }                                       // keep the noise floor black
    else if (t < 0.6) { k = Math.pow((t - 0.03) / 0.57, 1.3); c = [r * k, g * k, b * k]; }               // black -> accent
    else { k = (t - 0.6) / 0.4; c = [r + (255 - r) * 0.9 * k, g + (255 - g) * 0.9 * k, b + (255 - b) * 0.9 * k]; }   // accent -> white-hot
    LUT[i * 3] = c[0]; LUT[i * 3 + 1] = c[1]; LUT[i * 3 + 2] = c[2];
  }
  lutVersion++;
}
buildLUT();

const specCanvases = new WeakMap();
function specBitmap(spec) {
  const hit = specCanvases.get(spec);
  if (hit && hit.ver === lutVersion) return hit.c;
  const c = hit ? hit.c : document.createElement('canvas');
  c.width = spec.cols; c.height = spec.rows;
  const g = c.getContext('2d');
  const img = g.createImageData(spec.cols, spec.rows);
  const px = img.data;
  for (let col = 0; col < spec.cols; col++) {
    for (let r = 0; r < spec.rows; r++) {
      const v = spec.data[col * spec.rows + r];
      const o = ((spec.rows - 1 - r) * spec.cols + col) * 4;   // row 0 = lowest frequency = bottom of the bitmap
      px[o] = LUT[v * 3]; px[o + 1] = LUT[v * 3 + 1]; px[o + 2] = LUT[v * 3 + 2]; px[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  specCanvases.set(spec, { c, ver: lutVersion });
  return c;
}

// 16 brightness levels, each with a ramp colour; dot radius grows with the level (halftone)
const LEVELS = 16;
let levelColors = [], levelsVersion = -1;
function ensureLevelColors() {
  if (levelsVersion === lutVersion) return;
  levelsVersion = lutVersion;
  levelColors = [];
  const sums = [];
  for (let v = 0; v < 256; v++) sums.push((LUT[v * 3] + LUT[v * 3 + 1] + LUT[v * 3 + 2]) / 765);
  for (let l = 0; l < LEVELS; l++) {
    const target = (l + 0.5) / LEVELS;
    let v = 0;
    while (v < 255 && sums[v] < target) v++;
    levelColors.push(`rgb(${LUT[v * 3]},${LUT[v * 3 + 1]},${LUT[v * 3 + 2]})`);
  }
}

let ledSmall = null, ledCtx = null;
/** paint(sg, gw, gh) draws the mirrored spectrogram into a small grid canvas (1 pixel = 1 LED); the LEDs are then drawn as dots. */
function drawLED(canvas, f, paint) {
  const { w, h, dpr } = f;
  const g = canvas.getContext('2d');
  const cell = Math.max(3, Math.round(4 * dpr));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  if (!ledSmall) { ledSmall = document.createElement('canvas'); ledCtx = ledSmall.getContext('2d', { willReadFrequently: true }); }
  if (ledSmall.width !== gw || ledSmall.height !== gh) { ledSmall.width = gw; ledSmall.height = gh; }
  const sg = ledCtx;
  sg.fillStyle = '#000'; sg.fillRect(0, 0, gw, gh);
  sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = 'high';
  if (paint) paint(sg, gw, gh);
  g.clearRect(0, 0, w, h);   // transparent: the dots float on whatever is behind (the artwork)
  if (!paint) return;
  ensureLevelColors();
  const px = sg.getImageData(0, 0, gw, gh).data;
  const buckets = Array.from({ length: LEVELS }, () => []);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = (y * gw + x) * 4, lum = (px[i] + px[i + 1] + px[i + 2]) / 765;
    const l = Math.min(LEVELS - 1, Math.floor(lum * LEVELS));
    if (lum > 0.02) buckets[l].push(x, y);
  }
  // faint dark halo behind every lit dot (still transparent everywhere else)
  g.fillStyle = 'rgba(0,0,0,.14)';
  g.beginPath();
  for (let l = 0; l < LEVELS; l++) for (let k = 0; k < buckets[l].length; k += 2) {
    const cx = buckets[l][k] * cell + cell / 2, cy = buckets[l][k + 1] * cell + cell / 2;
    g.moveTo(cx + cell * 0.5, cy); g.arc(cx, cy, cell * 0.5, 0, Math.PI * 2);
  }
  g.fill();
  g.globalAlpha = 0.88;
  for (let l = 0; l < LEVELS; l++) {
    const pts = buckets[l];
    if (!pts.length) continue;
    const r = cell * (0.2 + 0.3 * (l / (LEVELS - 1)));
    g.fillStyle = levelColors[l];
    g.beginPath();
    for (let k = 0; k < pts.length; k += 2) {
      const cx = pts[k] * cell + cell / 2, cy = pts[k + 1] * cell + cell / 2;
      g.moveTo(cx + r, cy); g.arc(cx, cy, r, 0, Math.PI * 2);
    }
    g.fill();
  }
}

/** Mirror a horizontal slice of the bitmap into both halves of the grid (bass on the centre line). */
function paintMirrored(sg, gw, gh, bmp, sx, sw, dx, dw) {
  const half = gh / 2;
  sg.drawImage(bmp, sx, 0, sw, bmp.height, dx, 0, dw, half);
  sg.save(); sg.translate(0, gh); sg.scale(1, -1);
  sg.drawImage(bmp, sx, 0, sw, bmp.height, dx, 0, dw, half);
  sg.restore();
}

/** Glow around the playhead in the accent colour + the playhead line. */
function playheadGlow(g, x, w, h, dpr) {
  const [r, gg, b] = accentRGB, span = Math.max(40 * dpr, w * 0.1);
  const grad = g.createLinearGradient(x - span, 0, x + span, 0);
  grad.addColorStop(0, `rgba(${r},${gg},${b},0)`); grad.addColorStop(0.5, `rgba(${r},${gg},${b},.38)`); grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = grad; g.fillRect(x - span, 0, span * 2, h);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#fff';
  g.fillRect(Math.round(x - dpr), 0, Math.max(2, Math.round(2 * dpr)), h);
}

/** Whole track; the played part glows, what is left is dimmed. */
export function drawSpectro(canvas, spec, progress = 0) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f;
  drawLED(canvas, f, spec && ((sg, gw, gh) => paintMirrored(sg, gw, gh, specBitmap(spec), 0, spec.cols, 0, gw)));
  const g = canvas.getContext('2d');
  const x = Math.round(progress * w);
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x, 0, w - x, h); g.globalCompositeOperation = 'source-over';   // what is left fades out
  playheadGlow(g, x, w, h, dpr);
}

// brightness level (0..LEVELS-1, or -1 = dark) for every 0..255 value, from the luminance of the ramp colour
let levelOf = new Int8Array(256), levelOfVersion = -1;
function ensureLevelOf() {
  if (levelOfVersion === lutVersion) return;
  levelOfVersion = lutVersion;
  for (let v = 0; v < 256; v++) {
    const lum = (LUT[v * 3] + LUT[v * 3 + 1] + LUT[v * 3 + 2]) / 765;
    levelOf[v] = lum > 0.02 ? Math.min(LEVELS - 1, Math.floor(lum * LEVELS)) : -1;
  }
}

/**
 * Zoomed window: only `windowSec` seconds are visible and scroll under a fixed playhead in the centre.
 * Every dot sits on a fixed time grid (column k is at k * dt seconds) and is positioned with sub-pixel precision from
 * the same clock and pixels-per-second as drawWindowWave, so the spectrogram and the waveform on top of it move in lockstep.
 */
export function drawWindowSpectro(canvas, spec, time, duration, windowSec = 20) {
  const f = fit(canvas);
  if (!f) return;
  const { w, h, dpr } = f;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  if (spec && duration) {
    ensureLevelColors(); ensureLevelOf();
    const cell = Math.max(3, Math.round(4 * dpr), Math.round(h / 90)), pps = w / windowSec, dt = cell / pps;     // bigger dots in full screen
    const big = cell > Math.round(4 * dpr);                           // there, quiet and loud differ more, so a loud part is not one flat wall
    const half = Math.max(4, Math.floor(cy / cell)), R = spec.rows, C = spec.cols, perSec = C / duration, data = spec.data;
    const k0 = Math.floor((time - cx / pps) / dt) - 1, k1 = Math.ceil((time + (w - cx) / pps) / dt) + 1;
    const buckets = Array.from({ length: LEVELS }, () => []);
    const r0s = new Int32Array(half), r1s = new Int32Array(half);
    for (let j = 0; j < half; j++) { r0s[j] = Math.floor((j * R) / half); r1s[j] = Math.max(r0s[j], Math.floor(((j + 1) * R) / half) - 1); }
    for (let k = k0; k <= k1; k++) {
      const t = k * dt;
      if (t < 0 || t > duration) continue;
      const c0 = Math.max(0, Math.min(C - 1, Math.floor((t - dt / 2) * perSec)));
      const c1 = Math.max(c0, Math.min(C - 1, Math.ceil((t + dt / 2) * perSec) - 1));
      const x = cx + (t - time) * pps;
      for (let j = 0; j < half; j++) {
        let sum = 0, mx = 0, n = 0;
        for (let c = c0; c <= c1; c++) for (let r = r0s[j]; r <= r1s[j]; r++) { const v = data[c * R + r]; sum += v; n++; if (v > mx) mx = v; }
        const lv = levelOf[Math.round((sum / n + mx) / 2)];
        if (lv >= 0) buckets[lv].push(x, j);
      }
    }
    // faint dark halo behind every lit dot, then the dots (radius grows with brightness: halftone)
    g.fillStyle = 'rgba(0,0,0,.14)';
    g.beginPath();
    for (let l = 0; !big && l < LEVELS; l++) { const p = buckets[l]; for (let i = 0; i < p.length; i += 2) { const dy = (p[i + 1] + 0.5) * cell; g.moveTo(p[i] + cell * 0.5, cy - dy); g.arc(p[i], cy - dy, cell * 0.5, 0, 6.2832); g.moveTo(p[i] + cell * 0.5, cy + dy); g.arc(p[i], cy + dy, cell * 0.5, 0, 6.2832); } }
    g.fill();
    g.globalAlpha = 0.88;
    for (let l = 0; l < LEVELS; l++) {
      const p = buckets[l];
      if (!p.length) continue;
      const q = l / (LEVELS - 1), r = cell * (big ? 0.05 + 0.47 * q ** 2.4 : 0.2 + 0.3 * q);
      g.fillStyle = levelColors[l];
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) { const dy = (p[i + 1] + 0.5) * cell; g.moveTo(p[i] + r, cy - dy); g.arc(p[i], cy - dy, r, 0, 6.2832); g.moveTo(p[i] + r, cy + dy); g.arc(p[i], cy + dy, r, 0, 6.2832); }
      g.fill();
    }
    g.globalAlpha = 1;
  }
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(cx, 0, w - cx, h); g.globalCompositeOperation = 'source-over';   // what is left to play fades out
  playheadGlow(g, cx, w, h, dpr);
}

/** Frequency labels for the axis: bass is on the centre line, so y runs from 0.5 (low) up to 0 (high). */
export function freqTicks(spec) {
  const out = [];
  const { fmin, fmax } = spec;
  for (const f of [100, 250, 500, 1000, 2000, 4000, 8000, 16000]) {
    if (f < fmin * 1.2 || f > fmax) continue;
    out.push({ label: f >= 1000 ? f / 1000 + 'k' : String(f), y: 0.5 * (1 - Math.log(f / fmin) / Math.log(fmax / fmin)) });
  }
  return out;
}

/** Tap / drag-to-scrub on a canvas. onScrub(frac|null) while dragging; onSeek(frac) on release. */
export function makeSeekable(el, { onScrub, onSeek }) {
  let active = false;
  const frac = (e) => { const r = el.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return;
    active = true;
    el.setPointerCapture(e.pointerId);
    onScrub?.(frac(e));
  });
  el.addEventListener('pointermove', (e) => { if (active) onScrub?.(frac(e)); });
  const end = (e, commit) => {
    if (!active) return;
    active = false;
    const f = frac(e);
    onScrub?.(null);
    if (commit) onSeek?.(f);
  };
  el.addEventListener('pointerup', (e) => end(e, true));
  el.addEventListener('pointercancel', (e) => end(e, false));
}
