#!/usr/bin/env node
// Renders the WaveCloud app icon (orange tile + white waveform) to PNG without any dependencies.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4);
  len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, c]);
};

function icon(size, maskable) {
  const px = Buffer.alloc(size * size * 4);
  const bars = [0.28, 0.5, 0.78, 0.5, 0.9, 0.62, 0.36, 0.55, 0.24];
  const pad = size * (maskable ? 0.26 : 0.16), inner = size - pad * 2;
  const bw = inner / (bars.length * 1.7 - 0.7), gap = bw * 0.7;
  const r = size * (maskable ? 0 : 0.22);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4;
    // rounded tile
    const dx = Math.max(r - x, x - (size - 1 - r), 0), dy = Math.max(r - y, y - (size - 1 - r), 0);
    if (dx * dx + dy * dy > r * r) { px[o + 3] = 0; continue; }
    const t = (x + y) / (2 * size);
    px[o] = 255; px[o + 1] = Math.round(120 - 70 * t); px[o + 2] = 0; px[o + 3] = 255;
    const bx = x - pad;
    if (bx >= 0 && bx < inner) {
      const i = Math.floor(bx / (bw + gap)), within = bx - i * (bw + gap);
      if (i < bars.length && within <= bw) {
        const h = inner * bars[i], cy = size / 2;
        if (Math.abs(y - cy) <= h / 2) { px[o] = px[o + 1] = px[o + 2] = 255; }
      }
    }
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
