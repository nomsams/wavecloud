// Shared between the browser and tools/build-manifest.mjs (Node) – keep it DOM-free.

export const PEAKS_N = 400;

/** ~4 bars per second (min 400, max 1600): fine enough for the scrolling waveform window, small enough for index.json. */
export const peakCount = (durationSec) => Math.max(PEAKS_N, Math.min(1600, Math.round((durationSec || 0) * 4)));

/** Reduce mono float samples to `n` quantised (0..255) waveform bars. */
export function computePeaks(samples, n = PEAKS_N) {
  const out = new Uint8Array(n);
  const len = samples.length;
  if (!len) return out;
  const raw = new Float32Array(n);
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step);
    const b = Math.min(len, Math.max(a + 1, Math.floor((i + 1) * step)));
    let m = 0, sq = 0;
    for (let j = a; j < b; j++) {
      const v = samples[j] < 0 ? -samples[j] : samples[j];
      if (v > m) m = v;
      sq += v * v;
    }
    const rms = Math.sqrt(sq / (b - a));
    raw[i] = 0.55 * m + 0.45 * Math.min(m, rms * 1.8);
  }
  const sorted = Array.from(raw).sort((x, y) => x - y);
  const ref = sorted[Math.min(n - 1, Math.floor(n * 0.98))] || sorted[n - 1] || 1;
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, Math.pow(raw[i] / ref, 0.85));
    out[i] = Math.max(6, Math.round(v * 255));
  }
  return out;
}

export function peaksToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

export function peaksFromB64(b64) {
  if (!b64) return null;
  try {
    const s = atob(b64);
    const u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return u8;
  } catch { return null; }
}
