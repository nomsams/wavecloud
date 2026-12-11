// The spiking net of train/train.py, run one 20 ms frame at a time. Weights come from model.json.
import { BANDS } from './features.js';

const DECAY = Math.exp(-20 / 40);                    // the legs' neurons forget with 40 ms
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

export function makeFly({ info, weights }) {
  const w = (name) => Float32Array.from(weights[name].data);
  const earW = w('ear.weight'), earB = w('ear.bias'), upW = w('up.weight'), upB = w('up.bias'), loop = w('loop.weight');
  const outW = w('out.weight'), outB = w('out.bias'), tire = w('tire').map((v) => Math.max(0, v));
  const aA = w('mem_a').map(sigmoid), aW = w('mem_w').map(sigmoid), rW = w('ada_w').map(sigmoid);
  const A = earB.length, W = upB.length, IN = BANDS * 2, delays = info.delays, group = W / delays.length, longest = Math.max(...delays);
  const input = new Float32Array(IN), last = new Float32Array(BANDS), echo = new Float32Array(W);
  const va = new Float32Array(A), sa = new Float32Array(A), vw = new Float32Array(W), sw = new Float32Array(W), tired = new Float32Array(W);
  const past = Array.from({ length: longest }, () => new Float32Array(W));
  const leg = [0, 0];
  let t = 0;

  return {
    A, W, input, spikesA: sa, spikesW: sw, loop, delays,
    reset() {
      for (const a of [va, sa, vw, sw, tired, ...past]) a.fill(0);
      leg[0] = leg[1] = 0; t = 0;
    },
    /** @param frame 32 log-mel values  @returns [beat, bar] how strongly each leg wants to tap, 0 to 1 */
    step(frame) {
      for (let i = 0; i < BANDS; i++) {
        const x = Math.max(0, frame[i]) / 4;
        input[i] = x;
        input[BANDS + i] = t ? Math.max(0, x - last[i]) * 4 : 0;
        last[i] = x;
      }
      for (let n = 0; n < A; n++) {
        let drive = earB[n];
        for (let i = 0, at = n * IN; i < IN; i++) drive += earW[at + i] * input[i];
        va[n] = aA[n] * va[n] * (1 - sa[n]) + (1 - aA[n]) * drive;
        sa[n] = va[n] > 0.3 ? 1 : 0;
      }
      for (let g = 0; g < delays.length; g++) {
        const from = past[((t - delays[g]) % longest + longest) % longest];
        for (let i = g * group; i < (g + 1) * group; i++) echo[i] = t >= delays[g] ? from[i] : 0;
      }
      for (let n = 0; n < W; n++) {
        let cur = upB[n];
        for (let i = 0, at = n * A; i < A; i++) if (sa[i]) cur += upW[at + i];
        for (let i = 0, at = n * W; i < W; i++) if (echo[i]) cur += loop[at + i];
        vw[n] = aW[n] * vw[n] * (1 - sw[n]) + (1 - aW[n]) * cur;
        sw[n] = vw[n] - 0.3 - tire[n] * tired[n] > 0 ? 1 : 0;
        tired[n] = rW[n] * tired[n] + (1 - rW[n]) * sw[n];
      }
      past[t % longest].set(sw);
      for (let k = 0; k < 2; k++) {
        let v = outB[k];
        const at = k * (W + A);
        for (let i = 0; i < W; i++) if (sw[i]) v += outW[at + i];
        for (let i = 0; i < A; i++) if (sa[i]) v += outW[at + W + i];
        leg[k] = DECAY * leg[k] + (1 - DECAY) * v;
      }
      t++;
      return [sigmoid(4 * leg[0]), sigmoid(4 * leg[1])];
    },
  };
}
