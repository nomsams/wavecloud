// Song fingerprinting for the pairing app (runs in the browser, decoded at 11.025 kHz mono):
//   dur    exact length in seconds
//   bpm    tempo estimate (onset autocorrelation)
//   key    musical key (Krumhansl-Schmuckler profiles on a chroma vector)
//   chroma 12 pitch-class energies over the whole song
//   seq    48 time segments x 12 chroma (structure over time)
//   ltas   long-term average spectrum in 32 log-spaced bands (the "spectrogram fingerprint")
// similarity(a, b) combines them into a 0..1 score that says how likely two files are versions of the same song.
(function () {
  const SR = 11025, SEGS = 48, BANDS = 32;
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

  function makeFFT(N) {
    const cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), rev = new Uint32Array(N), win = new Float32Array(N);
    for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = -Math.sin((2 * Math.PI * i) / N); }
    const bits = Math.log2(N);
    for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)); }
    const re = new Float32Array(N), im = new Float32Array(N);
    return {
      N, win,
      /** windowed FFT of x[start .. start+N); fills re/im */
      run(x, start) {
        for (let i = 0; i < N; i++) { const s = start + i; re[rev[i]] = s >= 0 && s < x.length ? x[s] * win[i] : 0; im[rev[i]] = 0; }
        for (let size = 2; size <= N; size <<= 1) {
          const half = size >> 1, step = N / size;
          for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
            const a = i + j, b = a + half;
            const tr = re[b] * cosT[k] - im[b] * sinT[k], ti = re[b] * sinT[k] + im[b] * cosT[k];
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
        }
        return { re, im };
      },
    };
  }

  const pearson = (a, b) => {
    const n = a.length; let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
    return da && db ? num / Math.sqrt(da * db) : 0;
  };
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const yieldUI = () => new Promise((r) => setTimeout(r, 0));

  function detectKey(chroma) {
    let best = -2, idx = 0;
    for (let t = 0; t < 12; t++) {
      const maj = MAJOR.map((_, i) => MAJOR[(i - t + 12) % 12]), min = MINOR.map((_, i) => MINOR[(i - t + 12) % 12]);
      const cM = pearson(chroma, maj), cm = pearson(chroma, min);
      if (cM > best) { best = cM; idx = t; }
      if (cm > best) { best = cm; idx = 12 + t; }
    }
    return { idx, name: NOTES[idx % 12] + (idx >= 12 ? ' minor' : ' major'), conf: best };
  }

  function detectBpm(mono) {
    const fft = makeFFT(1024), hop = 256, kmax = Math.floor((4000 * 1024) / SR);
    const frames = Math.floor((mono.length - 1024) / hop);
    const env = new Float32Array(frames);
    let prev = new Float32Array(kmax);
    for (let f = 0; f < frames; f++) {
      const { re, im } = fft.run(mono, f * hop);
      let flux = 0;
      for (let k = 1; k < kmax; k++) { const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]); const d = m - prev[k]; if (d > 0) flux += d; prev[k] = m; }
      env[f] = flux;
    }
    let mean = 0; for (const v of env) mean += v; mean /= env.length || 1;
    for (let i = 0; i < env.length; i++) env[i] -= mean;
    const fps = SR / hop, lmin = Math.floor((60 * fps) / 200), lmax = Math.ceil((60 * fps) / 60);
    const ac = new Float32Array(lmax + 2);
    for (let lag = lmin; lag <= lmax + 1; lag++) { let s = 0; for (let i = 0; i + lag < env.length; i++) s += env[i] * env[i + lag]; ac[lag] = s / (env.length - lag); }
    let bl = lmin; for (let l = lmin; l <= lmax; l++) if (ac[l] > ac[bl]) bl = l;
    const a = ac[bl - 1], b = ac[bl], c = ac[bl + 1], den = a - 2 * b + c;
    const lag = den ? bl + (0.5 * (a - c)) / den : bl;
    let bpm = (60 * fps) / lag;
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    return Math.round(bpm * 10) / 10;
  }

  async function analyseBuffer(arrayBuffer) {
    const ctx = new OfflineAudioContext(1, 1, SR);
    const audio = await ctx.decodeAudioData(arrayBuffer);
    const n = audio.length, mono = new Float32Array(n);
    for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / audio.numberOfChannels; }
    const dur = audio.duration;

    // chroma + long-term average spectrum in one FFT pass
    const N = 4096, hop = 2048, fft = makeFFT(N);
    const frames = Math.max(1, Math.floor((n - N) / hop));
    const kLo = Math.ceil((65 * N) / SR), kHi = Math.floor((2000 * N) / SR);
    const pc = new Int8Array(N / 2);
    for (let k = kLo; k <= kHi; k++) pc[k] = ((Math.round(12 * Math.log2((k * SR) / N / 440) + 69) % 12) + 12) % 12;
    const bandOf = new Int16Array(N / 2).fill(-1), bandN = new Float32Array(BANDS);
    const f0 = 50, f1 = 5000;
    for (let k = 1; k < N / 2; k++) {
      const f = (k * SR) / N;
      if (f < f0 || f >= f1) continue;
      const b = Math.floor((Math.log(f / f0) / Math.log(f1 / f0)) * BANDS);
      bandOf[k] = b; bandN[b]++;
    }
    const chroma = new Float64Array(12), seq = new Float64Array(SEGS * 12), ltas = new Float64Array(BANDS);
    const fr = new Float64Array(12), bandP = new Float64Array(BANDS);
    let used = 0;
    for (let f = 0; f < frames; f++) {
      const { re, im } = fft.run(mono, f * hop);
      fr.fill(0); bandP.fill(0);
      for (let k = 1; k < N / 2; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        if (k >= kLo && k <= kHi) fr[pc[k]] += Math.sqrt(p);
        if (bandOf[k] >= 0) bandP[bandOf[k]] += p;
      }
      let sum = 0; for (let i = 0; i < 12; i++) sum += fr[i];
      if (sum > 1e-6) {
        const seg = Math.min(SEGS - 1, Math.floor((f * SEGS) / frames));
        for (let i = 0; i < 12; i++) { chroma[i] += fr[i] / sum; seq[seg * 12 + i] += fr[i] / sum; }
        used++;
      }
      for (let b = 0; b < BANDS; b++) ltas[b] += 10 * Math.log10(bandP[b] / (bandN[b] || 1) + 1e-9);
      if (f % 200 === 0) await yieldUI();
    }
    for (let i = 0; i < 12; i++) chroma[i] /= used || 1;
    for (let b = 0; b < BANDS; b++) ltas[b] /= frames;
    for (let s = 0; s < SEGS; s++) { let t = 0; for (let i = 0; i < 12; i++) t += seq[s * 12 + i]; if (t) for (let i = 0; i < 12; i++) seq[s * 12 + i] /= t; }
    await yieldUI();
    const bpm = detectBpm(mono);
    const key = detectKey(chroma);
    const r3 = (a) => Array.from(a, (v) => Math.round(v * 1000) / 1000);
    return { v: 1, dur: Math.round(dur * 100) / 100, bpm, key: key.name, keyIdx: key.idx, keyConf: Math.round(key.conf * 100) / 100, chroma: r3(chroma), seq: r3(seq), ltas: r3(ltas) };
  }

  /** How alike are two analysed songs? Returns { score, parts } (all 0..1). */
  function similarity(a, b) {
    const r = Math.min(a.dur, b.dur) / Math.max(a.dur, b.dur);
    const dur = Math.pow(r, 3);
    const chroma = clamp01((pearson(a.chroma, b.chroma) - 0.3) / 0.7);
    const ltas = clamp01((pearson(a.ltas, b.ltas) - 0.7) / 0.3);
    let sq = 0;
    for (let s = 0; s < SEGS; s++) sq += pearson(a.seq.slice(s * 12, s * 12 + 12), b.seq.slice(s * 12, s * 12 + 12));
    const seq = clamp01((sq / SEGS - 0.2) / 0.8);
    let key = 0;
    if (a.keyIdx === b.keyIdx) key = 1;
    else {
      const ta = a.keyIdx % 12, tb = b.keyIdx % 12, ma = a.keyIdx >= 12, mb = b.keyIdx >= 12;
      const rel = ma !== mb && ((ma ? (ta + 3) % 12 : ta) === (mb ? (tb + 3) % 12 : tb)); // relative major/minor
      const fifth = ma === mb && (((ta - tb + 12) % 12) === 7 || ((tb - ta + 12) % 12) === 7);
      key = rel || fifth ? 0.5 : 0;
    }
    const q = a.bpm / b.bpm;
    const bpm = Math.abs(q - 1) < 0.03 ? 1 : Math.abs(q - 2) < 0.06 || Math.abs(q - 0.5) < 0.03 ? 0.5 : 0;
    const score = 0.28 * dur + 0.20 * seq + 0.17 * chroma + 0.15 * ltas + 0.10 * key + 0.10 * bpm;
    return { score, parts: { dur, seq, chroma, ltas, key, bpm } };
  }

  window.WCAnalyze = { analyseBuffer, similarity };
})();
