// Generated cover art for tracks that have no cover image.
import { hash, esc } from './util.js';

export function gradientFor(key) {
  const h = hash(key), h1 = h % 360, h2 = (h1 + 40 + ((h >> 8) % 90)) % 360, a = (h >> 16) % 360;
  return `linear-gradient(${a}deg, hsl(${h1} 80% 52%), hsl(${h2} 85% 38%))`;
}

/** HTML for a square cover (CSS decides the size). */
export function coverHTML(track) {
  const initial = esc((track.title || '?').trim().charAt(0).toUpperCase());
  const img = track.coverUrl ? `<img src="${esc(track.coverUrl)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
  return `<span class="art" style="background:${gradientFor(track.id)}"><b>${initial}</b>${img}</span>`;
}

const artCache = new Map();
/** PNG data URL used for the lock-screen / Media Session artwork. */
export function artDataURL(track) {
  if (track.coverUrl) return track.coverUrl;
  if (artCache.has(track.id)) return artCache.get(track.id);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const h = hash(track.id), h1 = h % 360, h2 = (h1 + 40 + ((h >> 8) % 90)) % 360;
  const grad = g.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, `hsl(${h1} 80% 52%)`);
  grad.addColorStop(1, `hsl(${h2} 85% 38%)`);
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,.9)';
  g.font = '700 120px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((track.title || '?').trim().charAt(0).toUpperCase(), 128, 136);
  const url = c.toDataURL('image/png');
  artCache.set(track.id, url);
  return url;
}
