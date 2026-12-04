#!/usr/bin/env node
// Renders the WaveCloud app icon (the default "Cloud Wave" logo from js/logos.js) to PNG without any dependencies,
// and writes assets/icon.svg. Usage: node tools/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });

// the SVG comes straight from the logo definitions (store.js only needs localStorage, so give it a stub)
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.self = globalThis;
const { logoFile } = await import(pathToFileURL(path.join(ROOT, 'js', 'logos.js')).href);
fs.writeFileSync(path.join(ROOT, 'assets', 'icon.svg'), logoFile('cloud', { bg: '#ff7a2a', bg2: '#ff3300', fg: '#ffffff', ac: '#ff5500' }) + '\n');
console.log('wrote assets/icon.svg');

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4);
  len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, c]);
};

// ---- the Cloud Wave logo as shapes on a 32 x 32 grid (kept in sync with js/logos.js)
const CIRCLES = [[10.2, 18.6, 4.6], [15.6, 14.4, 6.2], [22.4, 18.2, 4.9]];
const CLOUD_RECT = [10.2, 18.2, 22.4, 23.4];                       // x0 y0 x1 y1
const BARS = [[9.1, 17.4, 2, 4], [12.3, 13.6, 2, 9], [15.5, 11.2, 2, 13.4], [18.7, 14.6, 2, 7.4], [21.9, 17.2, 2, 4.4]];
const inCloud = (x, y) => CIRCLES.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r) || (x >= CLOUD_RECT[0] && x <= CLOUD_RECT[2] && y >= CLOUD_RECT[1] && y <= CLOUD_RECT[3]);
const inBar = (x, y) => BARS.some(([bx, by, bw, bh]) => {
  if (x < bx || x > bx + bw || y < by || y > by + bh) return false;
  const r = bw / 2, cx = bx + r;                                   // fully rounded ends
  if (y < by + r) return (x - cx) ** 2 + (y - (by + r)) ** 2 <= r * r;
  if (y > by + bh - r) return (x - cx) ** 2 + (y - (by + bh - r)) ** 2 <= r * r;
  return true;
});
const TOP = [255, 122, 42], BOTTOM = [255, 51, 0];

function sample(u, v, radius) {         // u,v in 0..32 tile space -> [r,g,b,a]
  const dx = Math.max(radius - u, u - (32 - radius), 0), dy = Math.max(radius - v, v - (32 - radius), 0);
  if (dx * dx + dy * dy > radius * radius) return [0, 0, 0, 0];
  const t = v / 32;
  let c = TOP.map((a, i) => a + (BOTTOM[i] - a) * t);
  if (v < 16) c = c.map((x) => x + (255 - x) * 0.1);               // soft top highlight
  if (inCloud(u, v) && !inBar(u, v)) c = [255, 255, 255];
  return [c[0], c[1], c[2], 255];
}

function icon(size, maskable) {
  const px = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.62 : 1, radius = maskable ? 0 : 8, SS = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      let u = ((x + (sx + 0.5) / SS) / size) * 32, v = ((y + (sy + 0.5) / SS) / size) * 32;
      let s;
      if (maskable) {                                              // full-bleed tile, logo shrunk into the safe zone
        const bgT = v / 32, bg = TOP.map((c, i) => c + (BOTTOM[i] - c) * bgT);
        const lu = (u - 16) / scale + 16, lv = (v - 16) / scale + 16;
        const inside = lu >= 0 && lu <= 32 && lv >= 0 && lv <= 32;
        s = inside && inCloud(lu, lv) && !inBar(lu, lv) ? [255, 255, 255, 255] : [...bg, 255];
      } else s = sample(u, v, radius);
      r += s[0] * s[3]; g += s[1] * s[3]; b += s[2] * s[3]; a += s[3];
    }
    const o = (y * size + x) * 4, n = SS * SS;
    px[o] = a ? Math.round(r / a) : 0; px[o + 1] = a ? Math.round(g / a) : 0; px[o + 2] = a ? Math.round(b / a) : 0; px[o + 3] = Math.round(a / n);
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

for (const [name, size, mask] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true], ['apple-touch-icon.png', 180, false]]) {
  fs.writeFileSync(path.join(ROOT, 'assets', name), icon(size, mask));
  console.log('wrote assets/' + name);
}
