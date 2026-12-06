// Decode a song to mono PCM (at most 32 kHz) for analysis. Order: ffmpeg (any format) -> native WAV -> MP3 via mpg123-decoder.
// Returns null when the format can't be decoded here (the browser then falls back to analysing it on first play).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readWav } from './wav-to-mp3.mjs';
import { lufsOf } from '../../js/dsp.js';

const MAX_RATE = 32000;

function mixDown(chans, rate) {
  const n = chans[0].length, mono = new Float32Array(n);
  for (const c of chans) for (let i = 0; i < n; i++) mono[i] += c[i] / chans.length;
  const lufs = lufsOf(chans.slice(0, 2), rate);                                       // BS.1770 loudness of the real stereo signal at full rate
  if (rate <= MAX_RATE) return { samples: mono, rate, lufs };
  const k = rate / MAX_RATE, m = Math.floor(n / k), out = new Float32Array(m);       // box filter = cheap anti-aliasing
  for (let i = 0; i < m; i++) {
    const a = Math.floor(i * k), b = Math.max(a + 1, Math.floor((i + 1) * k));
    let s = 0;
    for (let j = a; j < b; j++) s += mono[j];
    out[i] = s / (b - a);
  }
  return { samples: out, rate: MAX_RATE, lufs };
}

export async function decodeMono(file, { ffmpeg = false } = {}) {
  const ext = path.extname(file).toLowerCase();
  if (ffmpeg) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '2', '-ar', String(MAX_RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
    if (r.status === 0 && r.stdout?.length) {
      const b = r.stdout, all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 8))), n = all.length / 2;
      const L = new Float32Array(n), R = new Float32Array(n), mono = new Float32Array(n);
      for (let i = 0; i < n; i++) { L[i] = all[2 * i]; R[i] = all[2 * i + 1]; mono[i] = (L[i] + R[i]) / 2; }
      return { samples: mono, rate: MAX_RATE, lufs: lufsOf([L, R], MAX_RATE) };
    }
  }
  if (ext === '.wav') {
    try { const { rate, chans } = readWav(file); return mixDown(chans, rate); } catch { return null; }
  }
  if (ext === '.mp3') {
    try {
      const { MPEGDecoder } = await import('mpg123-decoder');
      const d = new MPEGDecoder();
      await d.ready;
      const r = d.decode(new Uint8Array(fs.readFileSync(file)));
      d.free();
      if (!r.channelData?.length || !r.samplesDecoded) return null;
      return mixDown(r.channelData, r.sampleRate);
    } catch { return null; }
  }
  return null;
}
