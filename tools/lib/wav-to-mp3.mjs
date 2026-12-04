// WAV -> MP3 (CBR) using the pure-JS lamejs encoder, so no ffmpeg is needed.
// (Waveform, spectrogram, BPM, key are precomputed afterwards by tools/build-manifest.mjs into "<song>.wcdata".)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const OK_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];

let lame = null;
export function loadEncoder() {
  if (lame) return lame;
  let code;
  try { code = fs.readFileSync(path.join(path.dirname(require.resolve('lamejs/package.json')), 'lame.all.js'), 'utf8'); }
  catch { throw new Error('The MP3 encoder is not installed. Run "npm install" in the project folder first.'); }
  // lamejs' npm entry point is broken ("MPEGMode is not defined"); its pre-bundled script works when evaluated on its own.
  const ctx = vm.createContext({});
  vm.runInContext(code + '\n;this.__lame = lamejs;', ctx);
  lame = ctx.__lame;
  return lame;
}

/** Parse a PCM / float WAV into per-channel Float32Arrays (-1..1). */
export function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let o = 12, fmt = null, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') {
      fmt = { tag: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
      if (fmt.tag === 0xfffe && size >= 26) fmt.tag = b.readUInt16LE(o + 8 + 24); // WAVE_FORMAT_EXTENSIBLE
    } else if (id === 'data') { data = { start: o + 8, len: Math.min(size, b.length - o - 8) }; break; }
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('unsupported WAV layout');
  if (![1, 3].includes(fmt.tag)) throw new Error('unsupported WAV encoding (tag ' + fmt.tag + ')');
  const bytes = fmt.bits / 8, frames = Math.floor(data.len / (bytes * fmt.ch));
  const chans = Array.from({ length: fmt.ch }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < fmt.ch; c++) {
      const p = data.start + (i * fmt.ch + c) * bytes;
      let v;
      if (fmt.tag === 3) v = fmt.bits === 64 ? b.readDoubleLE(p) : b.readFloatLE(p);
      else if (fmt.bits === 16) v = b.readInt16LE(p) / 32768;
      else if (fmt.bits === 24) v = b.readIntLE(p, 3) / 8388608;
      else if (fmt.bits === 32) v = b.readInt32LE(p) / 2147483648;
      else if (fmt.bits === 8) v = (b[p] - 128) / 128;
      else throw new Error('unsupported bit depth ' + fmt.bits);
      chans[c][i] = v;
    }
  }
  return { rate: fmt.rate, chans };
}

function resample(x, from, to) {
  const n = Math.floor((x.length * to) / from), out = new Float32Array(n), k = from / to;
  for (let i = 0; i < n; i++) {
    const p = i * k, i0 = Math.floor(p), f = p - i0;
    out[i] = x[i0] * (1 - f) + (x[Math.min(i0 + 1, x.length - 1)] * f);
  }
  return out;
}

const toInt16 = (f) => {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 32768 : v * 32767; }
  return o;
};

/** Convert one WAV to MP3. Returns { duration, bytes }. */
export function wavToMp3(src, dest, { kbps = 320 } = {}) {
  const lame = loadEncoder();
  let { rate, chans } = readWav(src);
  chans = chans.slice(0, 2);
  const duration = chans[0].length / rate;


  if (!OK_RATES.includes(rate)) { // e.g. 96 kHz: bring it to 44.1 kHz for MP3
    chans = chans.map((c) => resample(c, rate, 44100)); rate = 44100;
  }
  const L = toInt16(chans[0]), R = chans[1] ? toInt16(chans[1]) : null;
  const enc = new lame.Mp3Encoder(R ? 2 : 1, rate, kbps);
  const parts = [], BLOCK = 1152 * 8;
  for (let i = 0; i < L.length; i += BLOCK) {
    const buf = R ? enc.encodeBuffer(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK)) : enc.encodeBuffer(L.subarray(i, i + BLOCK));
    if (buf.length) parts.push(Buffer.from(buf));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(Buffer.from(tail));
  const out = Buffer.concat(parts);
  fs.writeFileSync(dest, out);
  return { duration, bytes: out.length };
}
