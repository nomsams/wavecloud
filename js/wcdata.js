// ".wcdata": everything the player needs about a song, precomputed at build time and deflate-compressed.
//   magic "WCD1" | u32 headerLen | header JSON | peaks (u8) | spectrogram (u8, cols*rows) | detail (u8, cols*4: peak, low, mid, high; 100 per second)
// Header: { v, size (audio file bytes), duration, bpm, beatOffset, bpmConf, key, keyIdx, keyConf, peaksLen, spec:{cols,rows,fmin,fmax} }
// Works in Node (build) and browsers (CompressionStream / DecompressionStream "deflate-raw").

const enc = new TextEncoder(), dec = new TextDecoder();

async function pipe(u8, stream) {
  const w = stream.writable.getWriter();
  w.write(u8); w.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encodeWC({ header, peaks, spectro, detail }) {
  const h = { v: 1, ...header, peaksLen: peaks.length, spec: spectro && { cols: spectro.cols, rows: spectro.rows, fmin: spectro.fmin, fmax: spectro.fmax }, det: detail && { perSec: detail.perSec, cols: detail.cols } };
  const hb = enc.encode(JSON.stringify(h));
  const sLen = spectro ? spectro.data.length : 0;
  const dLen = detail ? detail.data.length : 0;
  const out = new Uint8Array(8 + hb.length + peaks.length + sLen + dLen);
  out.set([0x57, 0x43, 0x44, 0x31]);                                   // "WCD1"
  new DataView(out.buffer).setUint32(4, hb.length, true);
  out.set(hb, 8); out.set(peaks, 8 + hb.length);
  if (spectro) out.set(spectro.data, 8 + hb.length + peaks.length);
  if (detail) out.set(detail.data, 8 + hb.length + peaks.length + sLen);
  return pipe(out, new CompressionStream('deflate-raw'));
}

/** @returns {{header, peaks: Uint8Array, spectro: {cols,rows,fmin,fmax,data}|null}} */
export async function decodeWC(arrayBuffer) {
  const raw = await pipe(new Uint8Array(arrayBuffer), new DecompressionStream('deflate-raw'));
  if (raw[0] !== 0x57 || raw[1] !== 0x43 || raw[2] !== 0x44 || raw[3] !== 0x31) throw new Error('not a WCD1 file');
  const hl = new DataView(raw.buffer, raw.byteOffset).getUint32(4, true);
  const header = JSON.parse(dec.decode(raw.subarray(8, 8 + hl)));
  const p0 = 8 + hl, peaks = raw.slice(p0, p0 + header.peaksLen);
  const spectro = header.spec ? { ...header.spec, data: raw.slice(p0 + header.peaksLen, p0 + header.peaksLen + header.spec.cols * header.spec.rows) } : null;
  const d0 = p0 + header.peaksLen + (spectro ? header.spec.cols * header.spec.rows : 0);
  const detail = header.det ? { ...header.det, data: raw.slice(d0, d0 + header.det.cols * 4) } : null;       // [peak, low, mid, high] per column
  return { header, peaks, spectro, detail };
}
