// Generated cover art for tracks that have no cover image: a soft "mesh gradient" of four glowing colour blobs on a dark base.
//
// The colours are picked in OKLCH (Ottosson's OKLab, a perceptually uniform space), so every blob has about the same lightness and
// weight whatever its hue: a plain HSL gradient makes yellow glare and blue sink. The hues follow a colour-harmony scheme (analogous,
// split-complementary, triad or complement) around a base hue that comes from the ARTIST, so the songs of one artist look related;
// the track id only shifts the hue a little and moves the blobs. Blob positions use the golden-ratio sequence (low discrepancy:
// spread out without ever looking like a grid). Everything is deterministic: the same track always gets the same cover.
import { hash, esc } from './util.js';

const TAU = Math.PI * 2, PHI = 0.6180339887498949;

/** small seeded random generator (mulberry32) */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** OKLCH (L 0..1, chroma, hue in degrees) -> sRGB [r, g, b] 0..255, lowering the chroma until the colour fits the screen's gamut */
function oklch(L, C, H) {
  const conv = (c) => {
    const a = c * Math.cos(H * TAU / 360), b = c * Math.sin(H * TAU / 360);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  };
  const fits = (v) => v.every((x) => x >= -0.0005 && x <= 1.0005);
  let lo = 0, hi = C, v = conv(0);
  if (fits(conv(C))) lo = C; else for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (fits(conv(mid))) lo = mid; else hi = mid; }
  v = conv(lo);
  return v.map((x) => { x = Math.min(1, Math.max(0, x)); return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); });
}

/** hue offsets (degrees from the base hue) of the four blobs, by harmony scheme */
const SCHEMES = [[0, 28, -30, 62], [0, 150, 210, 25], [0, 120, 240, 60], [0, 180, 24, 204], [0, 40, 180, -35]];

/** the recipe of a cover: base colour, angle and four blobs with position, size and colour */
export function artFor(track) {
  const key = String(track.id ?? track.title ?? '?'), who = (track.artist || '').trim().toLowerCase();
  const r = rng(hash(key)), base = (who ? hash(who) : hash(key)) % 360;
  const H = (base + (who ? (r() - 0.5) * 50 : 0) + 360) % 360;                           // artist sets the family, the track nudges it
  const scheme = SCHEMES[Math.floor(r() * SCHEMES.length)], dir = r() < 0.5 ? 1 : -1;
  const p0 = r(), q0 = r();
  const blobs = scheme.map((off, i) => {
    const light = [0.72, 0.64, 0.76, 0.56][i] + (r() - 0.5) * 0.08, chroma = 0.15 + r() * 0.07;
    return {
      x: ((p0 + i * PHI) % 1) * 100, y: ((q0 + i * PHI * PHI * 1.7) % 1) * 100,         // golden-ratio spread
      r: 0.55 + r() * 0.2,                                                               // reach, as a fraction of the farthest-corner distance
      c: oklch(light, chroma, (H + dir * off + 360) % 360),
    };
  });
  return { angle: Math.floor(r() * 360), dark: [oklch(0.24 + r() * 0.06, 0.09, H), oklch(0.17 + r() * 0.05, 0.07, (H + dir * 40 + 360) % 360)], blobs };
}

const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** CSS `background` value of a cover */
export function gradientFor(track) {
  const a = typeof track === 'string' ? artFor({ id: track }) : artFor(track);
  const layers = a.blobs.map((b) => `radial-gradient(circle at ${b.x.toFixed(0)}% ${b.y.toFixed(0)}%, ${rgb(b.c, 1)} 0%, ${rgb(b.c, 0.55)} ${(b.r * 45).toFixed(0)}%, ${rgb(b.c, 0)} ${(b.r * 100).toFixed(0)}%)`);
  return `linear-gradient(135deg, rgba(255,255,255,.1), rgba(255,255,255,0) 45%), ${layers.join(', ')}, linear-gradient(${a.angle}deg, ${rgb(a.dark[0])}, ${rgb(a.dark[1])})`;
}

/** HTML for a square cover (CSS decides the size) */
export function coverHTML(track) {
  const img = track.coverUrl ? `<img src="${esc(track.coverUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
  return `<span class="art" style="background:${gradientFor(track)}">${img}</span>`;
}

const artCache = new Map();
/** PNG data URL used for the lock-screen / Media Session artwork: the same picture drawn on a canvas */
export function artDataURL(track) {
  if (track.coverUrl) return track.coverUrl;
  if (artCache.has(track.id)) return artCache.get(track.id);
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), a = artFor(track);
  const ang = (a.angle - 90) * Math.PI / 180, dx = Math.cos(ang) * S / 2, dy = Math.sin(ang) * S / 2;
  const base = g.createLinearGradient(S / 2 - dx, S / 2 - dy, S / 2 + dx, S / 2 + dy);
  base.addColorStop(0, rgb(a.dark[0])); base.addColorStop(1, rgb(a.dark[1]));
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (const b of a.blobs) {
    const x = b.x / 100 * S, y = b.y / 100 * S, far = Math.hypot(Math.max(x, S - x), Math.max(y, S - y));
    const rad = g.createRadialGradient(x, y, 0, x, y, far * b.r);
    rad.addColorStop(0, rgb(b.c, 1)); rad.addColorStop(0.45, rgb(b.c, 0.55)); rad.addColorStop(1, rgb(b.c, 0));
    g.fillStyle = rad; g.fillRect(0, 0, S, S);
  }
  const url = c.toDataURL('image/png');
  artCache.set(track.id, url);
  return url;
}
