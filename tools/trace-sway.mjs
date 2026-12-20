// Measures how horizontal bands of a dancer move sideways in a clip, to read a hip sway off it without a pose model.
//   node tools/trace-sway.mjs <clip.gif|mp4> <width> <height> [--bands head:0.08-0.22,chest:0.28-0.4,hips:0.5-0.6] [--mask red] [--fps 10]
// Only numbers come out (pixels per frame and per band): nothing of the clip is stored. Needs ffmpeg in PATH.
// Two ways of following a band:
//   flow (default): the shift that best lines up the pixels that changed between two frames, summed over time (works on any background)
//   --mask red|pink|blue|dark: the middle of the pixels of one colour in the band (for clips with a plain coloured outfit)
// Output is JSON: { fps, frames, bands: { name: [x per frame, in frame widths, drift removed] } }, the starting point of a trace
// (see tools/trace-moves.mjs for the next step).
import { spawn } from 'node:child_process';

const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const [file, W, H] = [args[0], Number(args[1]), Number(args[2])];
if (!file || !W || !H) { console.error('usage: node tools/trace-sway.mjs <clip> <width> <height> [--bands name:y0-y1,...] [--mask red] [--fps n]'); process.exit(1); }
const fps = Number(flag('fps', 10));
const bands = flag('bands', 'head:0.08-0.22,chest:0.28-0.4,hips:0.5-0.6,knees:0.7-0.8').split(',').map((s) => { const [n, r] = s.split(':'), [a, b] = r.split('-').map(Number); return { name: n, y0: Math.round(a * H), y1: Math.round(b * H) }; });
const mask = flag('mask', null);
const MASKS = { red: (r, g, b) => r > 130 && g < 90 && b < 110, pink: (r, g, b) => r > 190 && g > 130 && g < 200 && b > 140 && r - g > 25, blue: (r, g, b) => b > r + 30 && b > g + 20, dark: (r, g, b) => r + g + b < 150 };

const frames = await new Promise((res, rej) => {
  const chunks = [], p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  p.stdout.on('data', (d) => chunks.push(d)); p.on('error', rej);
  p.on('close', () => { const all = Buffer.concat(chunks), n = Math.floor(all.length / (W * H * 3)); res(Array.from({ length: n }, (_, i) => all.subarray(i * W * H * 3, (i + 1) * W * H * 3))); });
});
const lum = (f) => { const o = new Float32Array(W * H); for (let i = 0; i < W * H; i++) o[i] = 0.3 * f[i * 3] + 0.59 * f[i * 3 + 1] + 0.11 * f[i * 3 + 2]; return o; };

/** the shift s (pixels, to the right) that best explains a band going from frame a to frame b, over the pixels that changed */
function shiftOf(a, b, y0, y1, reach = 14) {
  const used = [];                                              // the pixels that moved vote, the same ones for every shift
  for (let y = y0; y < y1; y++) for (let x = reach; x < W - reach; x++) { const i = y * W + x; if (Math.abs(a[i] - b[i]) >= 14) used.push(i); }
  if (used.length < 40) return 0;
  let best = 0, bestCost = Infinity;
  for (let s = -reach; s <= reach; s++) {
    let cost = 0;
    for (const i of used) cost += Math.abs(a[i] - b[i + s]);
    cost = cost / used.length + 0.05 * Math.abs(s);              // a slight pull towards no shift
    if (cost < bestCost) { bestCost = cost; best = s; }
  }
  return best;
}

const out = { fps, frames: frames.length, width: W, height: H, bands: {} };
if (mask) {
  const test = MASKS[mask];
  for (const band of bands) {
    out.bands[band.name] = frames.map((f) => {
      let sx = 0, n = 0;
      for (let y = band.y0; y < band.y1; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (test(f[i], f[i + 1], f[i + 2])) { sx += x; n++; } }
      return n > 30 ? sx / n / W : null;
    });
  }
} else {
  const grey = frames.map(lum);
  for (const band of bands) {
    let x = 0; const track = [0];
    for (let i = 1; i < grey.length; i++) { x += shiftOf(grey[i - 1], grey[i], band.y0, band.y1) / W; track.push(x); }
    const n = track.length - 1;
    out.bands[band.name] = track.map((v, i) => v - (v === track[n] || !n ? 0 : 0) - (track[n] * i) / n);       // a loop comes back to where it began: remove the drift
  }
}
// round for reading
for (const k in out.bands) out.bands[k] = out.bands[k].map((v) => (v == null ? null : Math.round(v * 10000) / 10000));
// --spectrum: the strongest sway of each band (period in seconds, size in frame widths) and where it is in its cycle relative to the first band
if (flag('spectrum', null) != null || args.includes('--spectrum')) {
  const rows = Object.entries(out.bands).map(([name, v]) => {
    const t = v.map((x, i) => [i / fps, x]).filter(([, x]) => x != null), mean = t.reduce((a, [, x]) => a + x, 0) / t.length;
    let best = null;
    for (let period = 0.3; period <= 4; period *= 1.01) {
      let re = 0, im = 0;
      for (const [sec, x] of t) { re += (x - mean) * Math.cos((2 * Math.PI * sec) / period); im += (x - mean) * Math.sin((2 * Math.PI * sec) / period); }
      const size = (2 * Math.hypot(re, im)) / t.length;
      if (!best || size > best.size) best = { period, size, phase: Math.atan2(im, re) };
    }
    return { name, ...best };
  });
  const lock = rows[0];
  for (const r of rows) {
    // size and phase of each band at the period of the first one, so the bands can be compared
    let re = 0, im = 0; const v = out.bands[r.name].map((x, i) => [i / fps, x]).filter(([, x]) => x != null), mean = v.reduce((a, [, x]) => a + x, 0) / v.length;
    for (const [sec, x] of v) { re += (x - mean) * Math.cos((2 * Math.PI * sec) / lock.period); im += (x - mean) * Math.sin((2 * Math.PI * sec) / lock.period); }
    console.log(r.name.padEnd(7), 'own period', r.period.toFixed(2) + 's', 'size', (r.size * 100).toFixed(1) + '%', '| at', lock.period.toFixed(2) + 's:', 'size', ((2 * Math.hypot(re, im)) / v.length * 100).toFixed(1) + '%', 'phase', ((Math.atan2(im, re) - Math.atan2(0, 1)) * 180 / Math.PI).toFixed(0) + 'deg');
  }
} else console.log(JSON.stringify(out));
