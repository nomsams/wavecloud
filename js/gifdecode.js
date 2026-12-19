// A small GIF decoder with no dependencies (it runs in the browser and in Node, so it can be tested). The browser's own <img> cannot
// give a page the frames of a GIF, and WebCodecs' ImageDecoder is missing from some browsers, so the frames are read here:
// blocks, LZW, interlacing, transparency and the three disposal methods. Every frame is handed to `onFrame` as the full picture
// that is on screen at that moment (RGBA, the same buffer each time: copy it before returning).
//
//   const info = await decodeGif(bytes, (rgba, i, delayMs, w, h) => { ... }, { yieldEvery: 8 });
//   info = { width, height, count, totalMs, delays: [ms...] }

/** a browser shows a delay of 0 or 1 (hundredths of a second) as 100 ms: so do the GIFs that were made for it */
const delayOf = (cs) => (cs < 2 ? 100 : cs * 10);

/** reads the image data of one frame (LZW, 1 to 8 bits per pixel) into `out` (indices), returns how many it wrote */
function lzw(data, minBits, out) {
  const clear = 1 << minBits, end = clear + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  let size = minBits + 1, mask = (1 << size) - 1, next = end + 1, prev = -1, first = 0, bits = 0, acc = 0, pos = 0, top = 0, n = 0;
  for (let i = 0; i < clear; i++) suffix[i] = i;
  while (n < out.length) {
    if (top === 0) {
      while (bits < size) {
        if (pos >= data.length) return n;
        acc |= data[pos++] << bits; bits += 8;
      }
      let code = acc & mask;
      acc >>>= size; bits -= size;
      if (code === clear) { size = minBits + 1; mask = (1 << size) - 1; next = end + 1; prev = -1; continue; }
      if (code === end) return n;
      if (prev === -1) { out[n++] = suffix[code]; prev = code; first = code; continue; }
      const given = code;
      if (code >= next) { stack[top++] = first; code = prev; }                 // the one code that is not in the table yet
      while (code >= clear) { stack[top++] = suffix[code]; code = prefix[code]; }
      first = suffix[code];
      stack[top++] = first;
      if (next < 4096) {
        prefix[next] = prev; suffix[next] = first; next++;
        if ((next & mask) === 0 && next < 4096) { size++; mask = (1 << size) - 1; }
      }
      prev = given;
    }
    out[n++] = stack[--top];
  }
  return n;
}

/** @param {Uint8Array} b @param {(rgba: Uint8ClampedArray, index: number, delayMs: number, width: number, height: number) => void} onFrame
 *  @param {{yieldEvery?: number, maxFrames?: number}} [opt] yieldEvery: give the page a turn after that many frames (0: never) */
export async function decodeGif(b, onFrame, opt = {}) {
  const yieldEvery = opt.yieldEvery ?? 0, maxFrames = opt.maxFrames ?? 4000;
  if (b.length < 14 || String.fromCharCode(b[0], b[1], b[2]) !== 'GIF') throw new Error('not a GIF');
  const width = b[6] | (b[7] << 8), height = b[8] | (b[9] << 8);
  if (!width || !height) throw new Error('empty GIF');
  let p = 13, global = null;
  if (b[10] & 0x80) { const n = 3 * (2 << (b[10] & 7)); global = b.subarray(p, p + n); p += n; }
  const skip = () => { while (p < b.length && b[p]) p += b[p] + 1; p++; };       // sub-blocks up to the 0 terminator

  const canvas = new Uint8ClampedArray(width * height * 4), view = new Uint32Array(canvas.buffer);   // what is on screen
  let saved = null, gce = null, last = null;                                      // `last`: how the previous frame is to be left
  const delays = [];
  const indices = new Uint8Array(width * height);
  while (p < b.length && delays.length < maxFrames) {
    const tag = b[p++];
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      const kind = b[p++];
      if (kind === 0xf9 && b[p] >= 4) gce = { disposal: (b[p + 1] >> 2) & 7, trans: b[p + 1] & 1 ? b[p + 4] : -1, cs: b[p + 2] | (b[p + 3] << 8) };
      skip();
      continue;
    }
    if (tag !== 0x2c) continue;                                                   // junk between blocks: look on
    const fx = b[p] | (b[p + 1] << 8), fy = b[p + 2] | (b[p + 3] << 8), fw = b[p + 4] | (b[p + 5] << 8), fh = b[p + 6] | (b[p + 7] << 8), flags = b[p + 8];
    p += 9;
    let table = global;
    if (flags & 0x80) { const n = 3 * (2 << (flags & 7)); table = b.subarray(p, p + n); p += n; }
    const minBits = b[p++];
    const parts = [];
    let total = 0;
    while (p < b.length && b[p]) { parts.push(b.subarray(p + 1, p + 1 + b[p])); total += b[p]; p += b[p] + 1; }
    p++;
    if (minBits < 1 || minBits > 8 || !table) throw new Error('broken GIF');
    const data = new Uint8Array(total);
    for (let i = 0, at = 0; i < parts.length; at += parts[i++].length) data.set(parts[i], at);

    // the previous frame is left as it asked
    if (last && last.disposal === 2) fillRect(view, width, last.rect, 0);
    else if (last && last.disposal === 3 && saved) view.set(saved);
    const g = gce || { disposal: 0, trans: -1, cs: 0 };
    if (g.disposal === 3) saved = view.slice(); else saved = null;

    const pixels = indices.subarray(0, fw * fh);
    pixels.fill(0);
    lzw(data, minBits, pixels);
    const rows = rowOrder(fh, !!(flags & 0x40));
    for (let r = 0; r < fh; r++) {
      const y = fy + rows[r];
      if (y >= height) continue;
      for (let x = 0; x < fw; x++) {
        const cx = fx + x;
        if (cx >= width) break;
        const idx = pixels[r * fw + x];
        if (idx === g.trans) continue;
        const t = idx * 3;
        view[y * width + cx] = 0xff000000 | (table[t + 2] << 16) | (table[t + 1] << 8) | table[t];   // little-endian RGBA
      }
    }
    const ms = delayOf(g.cs);
    delays.push(ms);
    onFrame(canvas, delays.length - 1, ms, width, height);
    last = { disposal: g.disposal, rect: { x: fx, y: fy, w: fw, h: fh } };
    gce = null;
    if (yieldEvery && delays.length % yieldEvery === 0) await new Promise((r) => setTimeout(r, 0));
  }
  if (!delays.length) throw new Error('no frames in the GIF');
  return { width, height, count: delays.length, totalMs: delays.reduce((a, v) => a + v, 0), delays };
}

function fillRect(view, width, r, value) {
  const height = view.length / width;
  for (let y = r.y; y < Math.min(height, r.y + r.h); y++) view.fill(value, y * width + r.x, y * width + Math.min(width, r.x + r.w));
}

/** the row of the picture each stored row belongs to (an interlaced GIF stores every 8th row first, then every 4th, ...) */
function rowOrder(h, interlaced) {
  const out = new Uint32Array(h);
  if (!interlaced) { for (let i = 0; i < h; i++) out[i] = i; return out; }
  let i = 0;
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = start; y < h; y += step) out[i++] = y;
  return out;
}
