// The note fly's weights as one small binary file instead of JSON: every number as a 16-bit float (half precision), 1.5 MB for the 384 + 384 fly
// where the JSON is 6.25 MB (1.4 MB instead of 1.9 MB over the wire), and it loads without parsing numbers. Written by tools/pack-fly.mjs, read by the worker (fly/notes.worker.js).
//   bytes 0-3 "NFLY" | 4 version (1) | 5-7 zero | 8-11 length H of the header (u32, little endian) | header: JSON { info, order: [[name, count], ...] } | zeros up to a multiple of 2 | the numbers, 16 bit, in that order
// readNet gives what makeNoteNet (fly/notes.js) takes: { info, weights: { name: Float64Array } }.
const MAGIC = [0x4e, 0x46, 0x4c, 0x59];

/** a 16-bit half float to a number */
export function fromHalf(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  if (e === 0) return s * f * 2 ** -24;
  if (e === 31) return f ? NaN : s * Infinity;
  return s * (1 + f / 1024) * 2 ** (e - 15);
}

const roundEven = (q) => { const f = Math.floor(q), d = q - f; return d > 0.5 || (d === 0.5 && f % 2 === 1) ? f + 1 : f; };
/** a number to a 16-bit half float, rounded to the nearest (ties to even), straight from the double (no rounding twice) */
export function toHalf(x) {
  if (x !== x) return 0x7e00;
  const sign = x < 0 || Object.is(x, -0) ? 0x8000 : 0, a = Math.abs(x);
  if (a >= 65520) return sign | 0x7c00;                                                 // too big for a half: infinity
  if (a < 2 ** -14) return sign | roundEven(a / 2 ** -24);                              // zero or a subnormal half (rounding up to 1024 gives the smallest normal one)
  let e = Math.floor(Math.log2(a)); while (2 ** e > a) e--; while (2 ** (e + 1) <= a) e++;
  let r = roundEven((a / 2 ** e - 1) * 1024); if (r === 1024) { r = 0; e++; }
  return e + 15 >= 31 ? sign | 0x7c00 : sign | ((e + 15) << 10) | r;
}

/** @param j { info, weights: { name: [..] | { data } } } @returns ArrayBuffer */
export function packNet(j) {
  const order = Object.keys(j.weights).map((k) => [k, (j.weights[k].data ?? j.weights[k]).length]);
  const head = new TextEncoder().encode(JSON.stringify({ info: j.info, order })), pad = (12 + head.length) % 2, total = order.reduce((s, [, n]) => s + n, 0);
  const buf = new ArrayBuffer(12 + head.length + pad + total * 2), bytes = new Uint8Array(buf), dv = new DataView(buf);
  bytes.set(MAGIC, 0); bytes[4] = 1; dv.setUint32(8, head.length, true); bytes.set(head, 12);
  let at = 12 + head.length + pad;
  for (const [k] of order) for (const x of j.weights[k].data ?? j.weights[k]) { dv.setUint16(at, toHalf(x), true); at += 2; }
  return buf;
}

/** @param buf ArrayBuffer @returns { info, weights: { name: Float64Array } } */
export function readNet(buf) {
  const bytes = new Uint8Array(buf), dv = new DataView(buf);
  if (MAGIC.some((m, i) => bytes[i] !== m) || bytes[4] !== 1) throw new Error('not a note fly file');
  const hl = dv.getUint32(8, true), { info, order } = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + hl)));
  let at = 12 + hl + ((12 + hl) % 2); const weights = {};
  const table = new Float64Array(65536); for (let h = 0; h < 65536; h++) table[h] = fromHalf(h);
  for (const [k, n] of order) { const a = new Float64Array(n); for (let i = 0; i < n; i++, at += 2) a[i] = table[dv.getUint16(at, true)]; weights[k] = a; }
  return { info, weights };
}
