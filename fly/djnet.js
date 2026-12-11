// The DJ neurons of train/train_dj.py, one beat at a time.
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

export function makeDj({ info, weights }) {
  const w = (name) => Float32Array.from(weights[name].data);
  const enterW = w('enter.weight'), enterB = w('enter.bias'), loop = w('loop.weight'), outW = w('out.weight'), outB = w('out.bias');
  const a = w('mem').map(sigmoid), r = w('ada').map(sigmoid), tire = w('tire').map((v) => Math.max(0, v));
  const W = enterB.length, IN = enterW.length / W, delays = info.delays, group = W / delays.length, longest = Math.max(...delays), wide = 2 * W + IN;
  const v = new Float32Array(W), s = new Float32Array(W), tired = new Float32Array(W), echo = new Float32Array(W);
  const past = Array.from({ length: longest }, () => new Float32Array(W));
  let t = 0;
  return {
    W, spikes: s, info, loop,
    reset() { for (const x of [v, s, tired, ...past]) x.fill(0); t = 0; },
    /** @param x the 27 numbers of djfeat.js  @returns [start, volA, volB, hpA, hpB], each 0..1 */
    step(x) {
      for (let g = 0; g < delays.length; g++) {
        const from = past[((t - delays[g]) % longest + longest) % longest];
        for (let i = g * group; i < (g + 1) * group; i++) echo[i] = t >= delays[g] ? from[i] : 0;
      }
      for (let n = 0; n < W; n++) {
        let cur = enterB[n];
        for (let i = 0, at = n * IN; i < IN; i++) cur += enterW[at + i] * x[i];
        for (let i = 0, at = n * W; i < W; i++) if (echo[i]) cur += loop[at + i];
        v[n] = a[n] * v[n] * (1 - s[n]) + (1 - a[n]) * cur;
        s[n] = v[n] - 0.3 - tire[n] * tired[n] > 0 ? 1 : 0;
        tired[n] = r[n] * tired[n] + (1 - r[n]) * s[n];
      }
      past[t % longest].set(s);
      t++;
      return Array.from({ length: 5 }, (_, k) => {
        let o = outB[k];
        const at = k * wide;
        for (let i = 0; i < W; i++) { o += outW[at + i] * s[i] + outW[at + W + i] * Math.max(-1, Math.min(1, v[i])); }
        for (let i = 0; i < IN; i++) o += outW[at + 2 * W + i] * x[i];
        return sigmoid(o);
      });
    },
  };
}
