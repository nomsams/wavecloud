// What a clip looks like and how fast it is: plain calculations on small pictures (24 x 24 RGBA of each sample), no page, no video.
// Used by js/clipscan.js (which makes the pictures), tools/clip-lab.html (which shows and saves the result) and the mixer (which
// uses it to choose the clip that comes next).

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
export const SIDE = 24;                                           // the pictures are SIDE x SIDE

/** grey values of a picture (RGBA bytes) */
export function lumaOf(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return out;
}

/** a small signature of a picture to compare edges of clips: 8 x 8 grey and 4 x 4 colour, as plain numbers (112 of them) */
export function signature(rgba) {
  const sig = [], block = (n, f) => {
    const k = SIDE / n;
    for (let by = 0; by < n; by++) for (let bx = 0; bx < n; bx++) f(bx * k, by * k, k);
  };
  const lum = lumaOf(rgba);
  block(8, (x0, y0, k) => { let s = 0; for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) s += lum[(y0 + y) * SIDE + x0 + x]; sig.push(Math.round(s / (k * k))); });
  block(4, (x0, y0, k) => {
    const c = [0, 0, 0];
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { const o = ((y0 + y) * SIDE + x0 + x) * 4; c[0] += rgba[o]; c[1] += rgba[o + 1]; c[2] += rgba[o + 2]; }
    for (const v of c) sig.push(Math.round(v / (k * k)));
  });
  return sig;
}
/** 0 (the same picture) to 1 (as different as can be) */
export function edgeDistance(a, b) {
  if (!a || !b) return 1;
  let l = 0, c = 0;
  for (let i = 0; i < 64; i++) l += Math.abs(a[i] - b[i]);
  for (let i = 64; i < 112; i++) c += Math.abs(a[i] - b[i]);
  return clamp(0.6 * (l / 64 / 255) * 2.2 + 0.4 * (c / 48 / 255) * 2.2);          // the 2.2: two unrelated pictures are rarely further apart than about 45 %
}
/** how well B can follow A: the last picture of A against the first of B. @returns 0..1, 1 = they join without a visible jump */
export const joinScore = (lastOfA, firstOfB) => 1 - edgeDistance(lastOfA, firstOfB);
/** how well a clip loops on itself */
export const loopScore = (clip) => joinScore(clip.edges?.last, clip.edges?.first);

/** the look of a clip from some of its pictures: mean hue (0..1, round), saturation, brightness, contrast, colourfulness */
export function lookOf(pictures) {
  let sx = 0, sy = 0, sat = 0, val = 0, contrast = 0, colour = 0, n = 0;
  for (const p of pictures) {
    let mr = 0, mg = 0, mb = 0, ml = 0, q = 0, rg = [], yb = [];
    const px = p.length / 4;
    for (let i = 0; i < px; i++) { mr += p[i * 4]; mg += p[i * 4 + 1]; mb += p[i * 4 + 2]; }
    mr /= px; mg /= px; mb /= px;
    const lum = lumaOf(p);
    for (const v of lum) ml += v; ml /= px;
    for (const v of lum) q += (v - ml) ** 2;
    for (let i = 0; i < px; i++) { const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2]; rg.push(r - g); yb.push(0.5 * (r + g) - b); }
    const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
    colour += Math.sqrt(sd(rg) ** 2 + sd(yb) ** 2) + 0.3 * Math.sqrt(((mr - mg) ** 2 + (0.5 * (mr + mg) - mb) ** 2));
    const mx = Math.max(mr, mg, mb), mn = Math.min(mr, mg, mb), d = mx - mn;
    let h = 0;
    if (d > 1e-6) h = mx === mr ? ((mg - mb) / d + 6) % 6 : mx === mg ? (mb - mr) / d + 2 : (mr - mg) / d + 4;
    const w = d / 255 + 1e-3;                                                      // grey pictures say nothing about hue
    sx += w * Math.cos((h / 6) * 2 * Math.PI); sy += w * Math.sin((h / 6) * 2 * Math.PI);
    sat += mx ? d / mx : 0; val += mx / 255; contrast += Math.sqrt(q / px) / 128; n++;
  }
  n ||= 1;
  return { hue: ((Math.atan2(sy, sx) / (2 * Math.PI)) + 1) % 1, sat: sat / n, val: val / n, contrast: contrast / n, colour: colour / n / 100 };
}
/** 0 (alike) to 1: colours and light. Hue counts for little when a clip is nearly grey. */
export function lookDistance(a, b) {
  const dh = Math.min(Math.abs(a.hue - b.hue), 1 - Math.abs(a.hue - b.hue)) * 2, grey = Math.min(a.sat, b.sat);
  return clamp(0.35 * dh * clamp(grey * 3) + 0.25 * Math.abs(a.val - b.val) + 0.2 * Math.abs(a.sat - b.sat) + 0.2 * Math.abs(a.contrast - b.contrast) * 1.5);
}

/** per sample: how much the picture changed from the one before (the first from the last: a loop). `pictures` are grey values. */
export function motionOfPictures(lumas) {
  const n = lumas.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = lumas[i], b = lumas[i ? i - 1 : n - 1]; let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]); out[i] = s / a.length; }
  return out;
}

/** samples that are (almost) black: runs of them, as [from, to) in sample numbers */
export function blackRuns(lumas, level = 14) {
  const dark = lumas.map((l) => { let s = 0; for (const v of l) s += v; return s / l.length < level; });
  const runs = []; let from = -1;
  dark.forEach((d, i) => { if (d && from < 0) from = i; if (!d && from >= 0) { runs.push([from, i]); from = -1; } });
  if (from >= 0) runs.push([from, dark.length]);
  return { runs, fraction: dark.filter(Boolean).length / Math.max(1, dark.length) };
}
/** "reveal" edits: parts blacked out and shown again to the music. 0..1: several runs of black between pictures, a good part of the time */
export function revealScore(lumas, level = 14) {
  const { runs, fraction } = blackRuns(lumas, level);
  const inner = runs.filter(([a, b]) => a > 0 && b < lumas.length);                 // black at the very start or end is a fade, not a reveal
  if (inner.length < 2) return 0;
  return clamp(Math.min(inner.length / 4, 1) * (fraction > 0.04 && fraction < 0.75 ? 1 : 0.3));
}

/** "scratch" edits: the picture goes back and forth. A sample looks more like the one two before than like the one just before. 0..1 */
export function scratchScore(lumas, motion) {
  const n = lumas.length;
  if (n < 8) return 0;
  const d = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]); return s / a.length; };
  const floor = Math.max(1, median(motion) * 0.5);
  let back = 0, counted = 0;
  for (let i = 2; i < n; i++) {
    const near = d(lumas[i], lumas[i - 1]);
    if (near < floor) continue;                                                    // standing still tells nothing
    counted++;
    if (d(lumas[i], lumas[i - 2]) < 0.6 * near) back++;
  }
  return counted < 6 ? 0 : clamp((back / counted - 0.1) / 0.3);
}

/** hard cuts: the samples where the picture is replaced (a jump far above what the clip usually moves). @returns indexes */
export function cutsOf(motion) {
  const m = median(motion) + 1e-6, cuts = [];
  for (let i = 1; i < motion.length; i++) if (motion[i] > 6 * m && motion[i] > 25 && motion[i] >= motion[i - 1] && motion[i] >= (motion[i + 1] ?? 0)) cuts.push(i);
  return cuts;
}

/** how fast a clip is, 0 (slow, calm) to 1 (many hits and cuts): hits per second, cuts per second and how much moves */
export function paceOf({ hitsPerSec = 0, cutsPerSec = 0, motion = 0 }) {
  return clamp(0.5 * clamp(hitsPerSec / 4) + 0.25 * clamp(cutsPerSec / 1.5) + 0.25 * clamp(motion / 25));
}

/** The rhythms of a clip from the beats of its sound: a stretch of steady beats is one rhythm; when the spacing changes by more than 8 %
 *  (and stays changed for 4 beats) a new one begins. @param beats ms, ascending  @returns [{from, to, period}] (ms) */
export function splitBeats(beats) {
  if (beats.length < 4) return beats.length >= 2 ? [{ from: beats[0], to: beats[beats.length - 1], period: median(beats.slice(1).map((b, i) => b - beats[i])) }] : [];
  const gaps = beats.slice(1).map((b, i) => b - beats[i]), out = [];
  let start = 0, ref = median(gaps.slice(0, 4));
  for (let i = 4; i <= gaps.length; i++) {
    const win = gaps.slice(i - 4, i), m = median(win);
    if (Math.abs(m / ref - 1) > 0.08 && win.every((g) => Math.abs(g / m - 1) < 0.12)) {
      const end = i - 4;
      if (end - start >= 3) out.push({ from: beats[start], to: beats[end], period: median(gaps.slice(start, end)) });
      start = end; ref = m;
    }
  }
  if (gaps.length - start >= 3) out.push({ from: beats[start], to: beats[beats.length - 1], period: median(gaps.slice(start)) });
  return out;
}

/** the join of every clip to every other: score[a][b] = how well b can follow a (the last picture of a against the first of b) */
export function joinMatrix(clips) {
  return clips.map((a) => clips.map((b) => (a === b ? null : Math.round(joinScore(a.edges?.last, b.edges?.first) * 1000) / 1000)));
}
