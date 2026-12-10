// Your own dancer: a sprite sheet in the layout FAOSDance and FL Studio's Fruity Dance use (8 frames per row, one move per row,
// optionally a text file naming the rows). The picture is kept in this browser only; it is never uploaded.

export const COLS = 8;
const DB = 'wavecloud-dancer', STORE = 'sheet';

function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(mode, run) {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode), req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
    });
  } finally { d.close(); }
}
export const stored = () => tx('readonly', (s) => s.get('own')).catch(() => null);
export const store = (rec) => tx('readwrite', (s) => s.put(rec, 'own'));
export const forget = () => tx('readwrite', (s) => s.delete('own')).catch(() => {});

export function readImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not a picture')); };
    img.src = url;
  });
}

const canvasOf = (img) => { const c = document.createElement('canvas'); c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height; c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0); return c; };

/** how many rows the sheet has, when no text file says: the largest number whose row borders are all see-through */
export function guessRows(img) {
  const c = canvasOf(img), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const solid = new Float32Array(h);                                      // share of each pixel line that is painted
  for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x += 2) if (d[(y * w + x) * 4 + 3] > 24) n++; solid[y] = n / Math.ceil(w / 2); }
  for (let rows = 40; rows >= 2; rows--) {
    const fh = h / rows;
    if (fh < 24 || Math.abs(fh - Math.round(fh)) > 0.02) continue;
    let open = true;
    for (let k = 1; k < rows && open; k++) { const y = Math.round(k * fh); if (Math.min(solid[y] ?? 1, solid[y - 1] ?? 1) > 0.01) open = false; }
    if (open) return rows;
  }
  return Math.max(1, Math.round(h / (w / COLS)));                         // else: square frames
}

function hsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max / 255];
}
function rgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
/** a tone that can be skin: warm, neither grey nor garish */
export const isSkin = (h, s, v) => h >= 4 && h <= 46 && s >= 0.07 && s <= 0.66 && v >= 0.36;

/**
 * The sheet in the colours of the app: every coloured pixel takes the hue of `accent`. Skin tones, greys, black and white stay as they are.
 * With a colourless accent (the black and white theme) the coloured parts turn grey.
 */
export function recolour(img, accent) {
  const c = canvasOf(img), g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  const [ah, as] = hsv(...accent);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
    if (s < 0.2 || v < 0.16 || isSkin(h, s, v)) continue;
    const [r, gg, b] = rgb(ah, as < 0.15 ? 0 : s, v);
    d[i] = r; d[i + 1] = gg; d[i + 2] = b;
  }
  g.putImageData(im, 0, 0);
  return c;
}
