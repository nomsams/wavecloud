// Sound into the network's input: 50 frames a second, 32 bands. The analysis is the one of Beat This! (22 050 Hz, 1024-sample window,
// hop 441, 128 mel bands 30 Hz to 11 kHz, ln(1 + 1000 x); window and filters in mel.json, MIT, see LICENSE.beat-this.txt), so that its
// public spectrograms can be trained on; the 128 bands are then averaged in fours. Used both here and by train/prep.mjs.
export const RATE = 22050, HOP = 441, BANDS = 32, FPS = RATE / HOP, SIZE = 1024;

/** @returns (samples: SIZE values) => Float32Array(BANDS) */
export function makeAnalyser({ window, filters }) {
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), mag = new Float64Array(SIZE / 2 + 1);
  const order = new Uint16Array(SIZE), cos = new Float64Array(SIZE / 2), sin = new Float64Array(SIZE / 2);
  for (let i = 0; i < SIZE; i++) { let r = 0; for (let b = 0; b < 10; b++) r |= ((i >> b) & 1) << (9 - b); order[i] = r; }
  for (let i = 0; i < SIZE / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / SIZE); sin[i] = -Math.sin((2 * Math.PI * i) / SIZE); }
  return (samples, out = new Float32Array(BANDS)) => {
    for (let i = 0; i < SIZE; i++) { re[order[i]] = (samples[i] || 0) * window[i]; im[i] = 0; }
    for (let half = 1; half < SIZE; half *= 2) {
      const stride = SIZE / (2 * half);
      for (let at = 0; at < SIZE; at += 2 * half) {
        for (let k = 0; k < half; k++) {
          const a = at + k, b = a + half, c = cos[k * stride], s = sin[k * stride], xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
    for (let i = 0; i <= SIZE / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
    out.fill(0);
    for (let m = 0; m < filters.length; m++) {
      let v = 0;
      for (const [bin, w] of filters[m]) v += mag[bin] * w;
      out[m >> 2] += Math.log1p((v * 1000) / Math.sqrt(SIZE)) / 4;
    }
    return out;
  };
}

/** every frame of a whole signal (frame k is centred on sample k * HOP): Float32Array(frames * BANDS) */
export function allFrames(analyse, pcm) {
  const n = Math.floor(pcm.length / HOP) + 1, out = new Float32Array(n * BANDS), win = new Float32Array(SIZE);
  for (let k = 0; k < n; k++) {
    const from = k * HOP - SIZE / 2;
    for (let i = 0; i < SIZE; i++) win[i] = pcm[from + i] || 0;
    analyse(win, out.subarray(k * BANDS, (k + 1) * BANDS));
  }
  return out;
}
