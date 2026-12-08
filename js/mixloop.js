// Loops of a mix you make in the Mix lab: a few beats of one song played n times in a row. DOM-free.
//
//   loop = { from: where it starts in the song (s), beats, len: one pass (s), n: how often it is heard }
//
// Everything on the mix timeline counts in LOOPED time: the song with the passes put in. Before the loop that is the song's own time, after it
// the song's own time plus shiftOf(loop). The functions here make the looped version of what the analysis knows about a song, and of its audio.

export const shiftOf = (loop) => (loop ? loop.len * (loop.n - 1) : 0);
/** the moment of the song that is heard at the looped time t */
export const origTime = (loop, t) => (!loop || t < loop.from ? t : t < loop.from + loop.len * loop.n ? loop.from + ((t - loop.from) % loop.len) : t - shiftOf(loop));
/** where a moment of the song is on the looped time line (its first time round) */
const later = (loop, t) => (t >= loop.from + loop.len ? t + shiftOf(loop) : t);

/** the mix info of a song with the loop in it: marks move, the strings with one letter per bar or per second repeat with the audio */
export function loopMix(m, loop, dur) {
  if (!loop || !m?.bpm) return m;
  const end = dur + shiftOf(loop), bar = ((m.mt || 4) * 60) / m.bpm, out = { ...m };
  for (const k of ['bl', 'bm', 'bh']) {
    if (!m[k]) continue;
    let s = '';
    for (let t = m.bar0 + bar / 2; t < end && s.length < 4000; t += bar) { const i = Math.floor((origTime(loop, t) - m.bar0) / bar); s += i >= 0 && i < m[k].length ? m[k][i] : '0'; }
    out[k] = s;
  }
  if (m.vx) { let s = ''; for (let t = 0.5; t < end && s.length < 4000; t += 1) s += m.vx[Math.floor(origTime(loop, t))] ?? '0'; out.vx = s; }
  for (const k of ['out', 'intro']) if (m[k] != null) out[k] = later(loop, m[k]);
  if (m.drops) out.drops = m.drops.map((t) => later(loop, t));
  if (m.secs) out.secs = m.secs.map(([t, kind]) => [later(loop, t), kind]);
  out.wp = undefined; out.kl = undefined;
  return out;
}

/** the waveform (columns of 4 bytes, perSec columns a second) with the loop in it */
export function loopDetail(det, loop) {
  if (!loop || !det) return det;
  const cols = det.cols + Math.round(shiftOf(loop) * det.perSec), data = new Uint8Array(cols * 4);
  for (let i = 0; i < cols; i++) {
    const k = Math.min(det.cols - 1, Math.max(0, Math.floor(origTime(loop, (i + 0.5) / det.perSec) * det.perSec)));
    data.set(det.data.subarray(k * 4, k * 4 + 4), i * 4);
  }
  return { ...det, cols, data };
}

/**
 * The looped audio between the looped times v0 and v1 (seconds), from the decoded song. make(channels, length, sampleRate) returns an
 * AudioBuffer. Every seam gets a 4 ms cross-fade with the sound that would have come, so that it does not click.
 */
export function loopBuffer(make, buf, loop, v0, v1) {
  const sr = buf.sampleRate, n = Math.max(1, Math.round((v1 - v0) * sr)), out = make(buf.numberOfChannels, n, sr), fade = Math.round(0.004 * sr);
  const at = new Int32Array(n);                                       // which sample of the song each sample of the result is
  for (let i = 0; i < n; i++) at[i] = Math.round(origTime(loop, v0 + i / sr) * sr);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c), dst = new Float32Array(n);
    for (let i = 0; i < n; i++) dst[i] = src[at[i]] ?? 0;
    for (let i = 1; i < n; i++) {
      if (Math.abs(at[i] - at[i - 1] - 1) < 3) continue;               // (rounding), a seam jumps by far more
      const on = at[i - 1] + 1;
      for (let k = 0; k < fade && i + k < n; k++) dst[i + k] = dst[i + k] * (k / fade) + (src[on + k] ?? 0) * (1 - k / fade);
    }
    out.copyToChannel(dst, c);
  }
  return out;
}

/** a decoded buffer as a 16-bit WAV file, so that an <audio> element can play it */
export function wavOf(buf) {
  const ch = Math.min(2, buf.numberOfChannels), n = buf.length, bytes = new ArrayBuffer(44 + n * ch * 2), d = new DataView(bytes);
  const text = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); d.setUint32(4, 36 + n * ch * 2, true); text(8, 'WAVEfmt ');
  d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true); d.setUint32(24, buf.sampleRate, true);
  d.setUint32(28, buf.sampleRate * ch * 2, true); d.setUint16(32, ch * 2, true); d.setUint16(34, 16, true);
  text(36, 'data'); d.setUint32(40, n * ch * 2, true);
  const pcm = new Int16Array(bytes, 44);
  for (let c = 0; c < ch; c++) {
    const x = buf.getChannelData(c);
    for (let i = 0; i < n; i++) pcm[i * ch + c] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
