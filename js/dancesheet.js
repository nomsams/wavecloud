// Your own dancer: a sprite sheet. Two layouts:
//   fl     what FAOSDance and FL Studio's Fruity Dance use: 8 frames per row, one move per row, optionally a text file naming the rows
//   poses  a 3 x 2 set of poses on a plain background, as image generators draw them: the background is cut away and the poses lined up
// The picture is kept in this browser only; it is never uploaded.

export const COLS = 8;
export const POSE_COLS = 3, POSE_ROWS = 2;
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

/** is the picture painted to its corners (no see-through background)? */
export function isOpaque(img) {
  const c = canvasOf(img), g = c.getContext('2d');
  return [[0, 0], [c.width - 1, 0], [0, c.height - 1], [c.width - 1, c.height - 1]].every(([x, y]) => g.getImageData(x, y, 1, 1).data[3] > 250);
}

/**
 * A flat background becomes see-through. A green screen is removed everywhere (also between an arm and the body); any other colour only
 * where it reaches the edge of the picture, so a white dress on a white background stays.
 */
export function keyOut(img) {
  const c = canvasOf(img), w = c.width, h = c.height, g = c.getContext('2d'), im = g.getImageData(0, 0, w, h), d = im.data;
  const edge = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  const bg = [0, 1, 2].map((k) => edge.map((p) => d[p * 4 + k]).sort((a, b) => a - b)[edge.length >> 1]);
  const far = (p) => Math.hypot(d[p * 4] - bg[0], d[p * 4 + 1] - bg[1], d[p * 4 + 2] - bg[2]);
  const green = bg[1] > 120 && bg[1] > bg[0] * 1.35 && bg[1] > bg[2] * 1.35;
  const near = green ? 110 : 38, gone = new Uint8Array(w * h);
  if (green) { for (let p = 0; p < w * h; p++) if (far(p) < near) gone[p] = 1; }
  else {
    const todo = edge.filter((p) => far(p) < near);
    for (const p of todo) gone[p] = 1;
    while (todo.length) {
      const p = todo.pop(), x = p % w;
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !gone[q] && far(q) < near) { gone[q] = 1; todo.push(q); }
    }
  }
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (gone[p]) { d[i + 3] = 0; continue; }
    const x = p % w, rim = (x && gone[p - 1]) || (x < w - 1 && gone[p + 1]) || gone[p - w] || gone[p + w] || (x > 1 && gone[p - 2]) || (x < w - 2 && gone[p + 2]) || gone[p - 2 * w] || gone[p + 2 * w];
    if (!rim) continue;
    d[i + 3] = Math.min(d[i + 3], Math.round(255 * Math.max(0.25, Math.min(1, (far(p) - near * 0.7) / near))));
    if (green) d[i + 1] = Math.min(d[i + 1], Math.max(d[i], d[i + 2]));       // no green fringe
  }
  g.putImageData(im, 0, 0);
  return c;
}

/**
 * The 6 poses of a 3 x 2 sheet as one row of equal frames, every pose standing on the same floor line. The cuts go where the sheet is
 * emptiest near each third and half, because generated sheets are rarely exactly even.
 */
export function cutPoses(src, cols = POSE_COLS, rows = POSE_ROWS) {
  const c = canvasOf(src), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const across = new Uint32Array(w), down = new Uint32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { across[x]++; down[y]++; }
  const cuts = (count, size, sum) => [0, ...Array.from({ length: count - 1 }, (_, k) => {
    const mid = Math.round((size * (k + 1)) / count), reachOut = Math.round(size * 0.08);
    let best = mid;
    for (let i = mid - reachOut; i <= mid + reachOut; i++) if (sum[i] < sum[best] || (sum[i] === sum[best] && Math.abs(i - mid) < Math.abs(best - mid))) best = i;
    return best;
  }), size];
  const xs = cuts(cols, w, across), ys = cuts(rows, h, down), found = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = ys[r]; y < ys[r + 1]; y++) for (let x = xs[k]; x < xs[k + 1]; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || y1 - y0 < 16) continue;
    const feet = [];                                                          // the middle of what stands on the floor keeps her from jumping sideways
    for (let y = Math.round(y1 - (y1 - y0) * 0.12); y <= y1; y++) for (let x = x0; x <= x1; x += 2) if (d[(y * w + x) * 4 + 3] > 40) feet.push(x);
    feet.sort((a, b) => a - b);
    found.push({ x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, foot: feet.length ? feet[feet.length >> 1] : (x0 + x1) / 2 });
  }
  if (!found.length) throw new Error('no poses');
  const half = Math.max(...found.map((f) => Math.max(f.foot - f.x0, f.x0 + f.w - f.foot)));
  const fw = Math.ceil(half * 2 * 1.08), fh = Math.ceil(Math.max(...found.map((f) => f.h)) * 1.06);
  const out = document.createElement('canvas');
  out.width = fw * found.length; out.height = fh;
  const g = out.getContext('2d');
  found.forEach((f, i) => g.drawImage(c, f.x0, f.y0, f.w, f.h, Math.round(i * fw + fw / 2 - (f.foot - f.x0)), fh - f.h, f.w, f.h));
  return { img: out, count: found.length };
}
