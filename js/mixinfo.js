// Everything the DJ engine needs to know about a song, computed ONCE from the analysis (tools/build-manifest.mjs stores it in
// songs/index.json as "mix"), so nothing has to be worked out while the music plays.
//
//   bpm, off     tempo and the time of a beat (beats at off + k * 60/bpm)
//   bar0         time of a bar start ("the one"): the beat phase where the music changes most often. Bars are bar0 + n * 240 / bpm.
//   dIn, dOut    how far the real beats sit from that grid near the start / near the end of the song (s); the first part of a song is
//                lined up with bar0 + dIn, the last part with bar0 + dOut (a drummer or a tempo wobble moves the grid a little)
//   mt           beats per bar when it is not 4 (3 = waltz time); every "bar" below, bar0 + n * mt * 60/bpm, is then that long
//   down         how clearly the downbeat (the one) stands out from the other beats (1 = not at all, 1.5+ = clear)
//   ok           0..1: how much of the song a single beat grid fits within 30 ms (steady machine tempo: ~1; unsure: low)
//   res          how well one straight grid fits the whole song (ms; small = a steady machine tempo)
//   intro        where the intro ends (the first full-bass bar, snapped to 4 bars)
//   out          where the outro starts: the earliest sensible moment to start mixing out (snapped to 4 bars)
//   ik           how the song starts: 'm' = melody / pads first (no bass for 4+ bars), 'd' = bass and drums straight away
//   tk           what follows the last drop: 'o' = an outro that fades or keeps the beat, 'm' = a melodic part (drop -> melody: mix with a cut),
//                'e' = the song just ends
//   secs         the song's structure: [[time, kind]...] with kind i intro, d drop (full bass), m melodic, b break, o outro
//   drops        times where the bass comes crashing back after a quiet part (bar aligned)
//   breaks       times where a breakdown (no bass) starts (bar aligned)
//   energy       how intense the song is (loudness, bass, tempo); only meaningful relative to the other songs (the app rescales it)
//   loud         integrated loudness in LUFS (ITU-R BS.1770; falls back to the average level in dBFS), to match the levels of two songs
//   chroma, kvec the 12 pitch-class weights (tuned, 0..1) and the 24 key scores (0-11 major, 12-23 minor) for harmonic matching (see automix.js harmony())
//   tv           how much the tempo wanders, in % (steady machine tempo ~0.1, live drummer 1-3)
//   wp           [[time, shift]...] where the real beats leave the straight grid (dips of the tempo, edits): see js/gridmap.js
//   key, keyConf musical key (Krumhansl-Schmuckler), correlation 0..1
//
// DOM-free: used by the build (Node) and for files opened from the device (browser).

const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** @param h  the analysis header { bpm, beatOffset, bpmConf, key, keyConf, rmsDb }  @param spectro { cols, rows, data } */
export function computeMix(h, spectro, duration) {
  const bpm = h?.bpm;
  if (!bpm || !spectro || !duration || duration < 20) return null;
  const M = h.meter === 3 ? 3 : 4;                                    // beats per bar (the analysis finds 3/4 against the 4/4 default)
  const P = 60 / bpm, bar = M * P, { cols, rows, data } = spectro, cps = cols / duration;

  // per-column level of the bass (below ~150 Hz) and of everything, 0..1, with prefix sums for fast window averages
  const LOW_ROWS = 14;
  const lowPre = new Float64Array(cols + 1), totPre = new Float64Array(cols + 1);
  for (let c = 0; c < cols; c++) {
    let lo = 0, all = 0;
    for (let r = 0; r < rows; r++) { const v = data[c * rows + r] / 255; all += v * (r < LOW_ROWS ? 1.5 : 1); if (r < LOW_ROWS) lo += v; }
    lowPre[c + 1] = lowPre[c] + lo / LOW_ROWS;
    totPre[c + 1] = totPre[c] + all / (rows + LOW_ROWS * 0.5);
  }
  const avg = (pre, a, b) => {                                       // mean over seconds [a, b)
    const i = clamp(Math.floor(a * cps), 0, cols - 1), j = clamp(Math.ceil(b * cps), i + 1, cols);
    return (pre[j] - pre[i]) / (j - i);
  };

  // which of the four beats is "the one"? The music changes (a new section starts) on bar starts, so the beat phase with the
  // biggest before/after contrast wins
  const t0 = ((h.beatOffset % P) + P) % P;
  const nBeats = Math.floor((duration - t0) / P);
  const W = 2 * bar, jn = [];                                        // compare two bars before and after every beat
  for (let j = 8; j + 8 <= nBeats; j++) {
    const t = t0 + j * P;
    jn.push([j, Math.abs(avg(totPre, t, t + W) - avg(totPre, t - W, t)) + Math.abs(avg(lowPre, t, t + W) - avg(lowPre, t - W, t))]);
  }
  // only the strongest changes count (drops, new sections): they happen on bar lines, so their beat phase votes for "the one"
  jn.sort((x, y) => y[1] - x[1]);
  const nov = new Float64Array(M);
  for (const [j, n] of jn.slice(0, Math.max(8, Math.round(jn.length * 0.05)))) nov[j % M] += n;
  // the drums vote too: the kick lands hardest on the one, and in 4/4 the snare / clap on 2 and 4 (so the one is the beat BEFORE them)
  const novSum = nov.reduce((p, q) => p + q, 0) || 1, votes = new Float64Array(M);
  const sh = (a, i) => a[((i % M) + M) % M] ?? 0;
  const lowS = h.phLow && h.phLow.length === M ? h.phLow : null, midS = h.phMid && h.phMid.length === M ? h.phMid : null;
  for (let p = 0; p < M; p++) {
    let a = 0;
    if (lowS) a += lowS[p] - 1 / M;
    if (midS) a += M === 4 ? 0.5 * ((sh(midS, p + 1) + sh(midS, p + 3)) / 2 - (sh(midS, p) + sh(midS, p + 2)) / 2) : 0.25 * (((sh(midS, p + 1) + sh(midS, p + 2)) / 2) - midS[p]);
    votes[p] = 0.45 * nov[p] / novSum + 0.55 * (a + 1 / M);               // both are shares that sum to about 1
  }
  let phase = 0;
  for (let k = 1; k < M; k++) if (votes[k] > votes[phase] * 1.03) phase = k;   // ties stay on the first beat
  const meanN = 1 / M;
  const bar0 = t0 + phase * P, nBars = Math.floor((duration - bar0) / bar);
  if (nBars < 12) return null;

  // one bass / total value per bar, relative to the loud parts
  const lowB = new Float64Array(nBars), totB = new Float64Array(nBars);
  for (let b = 0; b < nBars; b++) { const t = bar0 + b * bar; lowB[b] = avg(lowPre, t, t + bar); totB[b] = avg(totPre, t, t + bar); }
  const p90 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.9)] || 1;
  const lp = p90(lowB) || 1, lowN = lowB.map((v) => v / lp);

  const snap4 = (b) => Math.round(b / 4) * 4;
  const mean = (a, s, e) => { let x = 0; for (let i = s; i < e; i++) x += a[i]; return x / Math.max(1, e - s); };
  // intro: first bar where the bass is really there and stays
  let i0 = 0;
  for (let b = 0; b + 1 < nBars; b++) if (lowN[b] >= 0.6 && lowN[b + 1] >= 0.5) { i0 = b; break; }
  i0 = clamp(snap4(i0), 0, Math.floor(nBars / 2));
  // structure: every bar is full (bass is on: a drop / main part), melodic (content but little bass) or quiet; short flickers are smoothed out
  const tp = p90(totB) || 1, totN = totB.map((v) => v / tp);
  const cls = new Int8Array(nBars);                                 // 2 full, 1 melodic, 0 quiet
  for (let b = 0; b < nBars; b++) cls[b] = lowN[b] >= 0.65 ? 2 : totN[b] >= 0.4 && lowN[b] < 0.6 ? 1 : 0;
  const runs = [];                                                  // [start, end, class] in bars
  for (let b = 0; b < nBars;) { let e = b; while (e < nBars && cls[e] === cls[b]) e++; runs.push([b, e, cls[b]]); b = e; }
  for (let r = 1; r < runs.length - 1; r++) {                       // a 1-2 bar flicker belongs to what surrounds it
    if (runs[r][1] - runs[r][0] <= 2 && runs[r - 1][2] === runs[r + 1][2]) { runs[r - 1][1] = runs[r + 1][1]; runs.splice(r, 2); r--; }
  }
  const fulls = runs.filter((r) => r[2] === 2 && r[1] - r[0] >= 8);
  // outro: the end of the last big full-bass part (after the last drop); a very short outro still gets a 16 bar mixing zone
  let outBar = fulls.length ? snap4(fulls[fulls.length - 1][1]) : nBars - 16;
  if (nBars - outBar < 8) outBar = Math.floor((nBars - 16) / 4) * 4;
  outBar = clamp(outBar, i0 + 8, Math.max(i0 + 8, nBars - 8));
  const tailN = nBars - outBar;
  const tk = tailN < 4 ? 'e' : mean(totN, outBar, nBars) >= 0.45 && mean(lowN, outBar, nBars) < 0.5 && mean(totN, outBar, Math.min(nBars, outBar + 4)) >= 0.5 ? 'm' : 'o';
  const ik = i0 >= 4 ? 'm' : 'd';
  const secs = [];
  for (const [s, , c] of runs) {
    const kind = c === 2 ? 'd' : c === 1 ? 'm' : 'b';
    const k = s < i0 ? 'i' : s >= outBar ? 'o' : kind;
    if (!secs.length || secs[secs.length - 1][1] !== k) secs.push([r3(bar0 + s * bar), k]);
  }

  // drops (bass crashes back after a quiet stretch) and breaks (4+ bars without bass)
  const drops = [], breaks = [];
  for (let b = 8; b + 4 <= nBars; b++) {
    const pre = mean(lowN, b - 4, b), post = mean(lowN, b, b + 4);
    if (pre < 0.5 && post > 0.8 && post - pre > 0.4 && (!drops.length || b - drops[drops.length - 1] >= 16)) drops.push(b);
  }
  for (let b = i0; b < nBars;) {
    let e = b; while (e < nBars && lowN[e] < 0.35) e++;
    if (e - b >= 4) { breaks.push(b); b = e; } else b++;
  }

  // how intense is it? (the loud part of the song only)
  let sumT = 0, sumL = 0, n = 0;
  for (let b = i0; b < Math.max(i0 + 1, outBar); b++) { sumT += totB[b]; sumL += lowB[b]; n++; }
  const energy = 0.5 * (sumT / n) + 0.3 * (sumL / n) + 0.2 * clamp((bpm - 90) / 90, 0, 1);   // raw; the app rescales it over the whole library

  return {
    bpm: Math.round(bpm * 1000) / 1000, off: r3(t0), bar0: r3(bar0), dIn: r3(h.dIn || 0), dOut: r3(h.dOut || 0), res: h.gridMs ?? null, ok: h.gridOk ?? null, conf: h.bpmConf || 0, down: r3(votes[phase] / meanN), ...(M !== 4 ? { mt: M } : {}),
    intro: r3(bar0 + i0 * bar), out: r3(bar0 + outBar * bar), ik, tk, secs: secs.slice(0, 14),
    drops: drops.slice(0, 6).map((b) => r3(bar0 + b * bar)), breaks: breaks.slice(0, 6).map((b) => r3(bar0 + b * bar)),
    energy: r3(energy), loud: h.lufs ?? h.rmsDb ?? null, key: h.key || '', keyConf: h.keyConf ?? 0,
    ...(h.keyChroma ? { chroma: h.keyChroma, kvec: h.keyVec } : {}), ...(h.tempoVar != null ? { tv: h.tempoVar } : {}), ...(h.wp ? { wp: h.wp } : {}),
  };
}
