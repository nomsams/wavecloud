// Everything the DJ engine needs to know about a song, computed ONCE from the analysis (tools/build-manifest.mjs stores it in
// songs/index.json as "mix"), so nothing has to be worked out while the music plays.
//
//   bpm, off     tempo and the time of a beat (beats at off + k * 60/bpm)
//   bar0         time of a bar start ("the one"): the beat phase where the music changes most often. Bars are bar0 + n * 240 / bpm.
//   dIn, dOut    how far the real beats sit from that grid near the start / near the end of the song (s); the first part of a song is
//                lined up with bar0 + dIn, the last part with bar0 + dOut (a drummer or a tempo wobble moves the grid a little)
//   ph, phc      how many bars bar0 was moved to the start of a phrase (the bar-level changes cluster on one of 4 bars), and how clear that is (0..1)
//   mt           beats per bar when it is not 4 (3 = waltz time); every "bar" below, bar0 + n * mt * 60/bpm, is then that long
//   down         how clearly the downbeat (the one) stands out from the other beats (1 = not at all, 1.5+ = clear)
//   ok           0..1: how much of the song a single beat grid fits within 30 ms (steady machine tempo: ~1; unsure: low)
//   res          how well one straight grid fits the whole song (ms; small = a steady machine tempo)
//   intro        where the intro ends (the first full-bass bar, snapped to 4 bars)
//   out          where the outro starts: the earliest sensible moment to start mixing out (snapped to 4 bars)
//   ob           how much bass the outro still has (0..1.5): a mix swaps the bass where the outro starts when this is low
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
//   kl           [[time, ms]...] fine correction onto the attacks of the kick drum: see js/gridmap.js
//   key, keyConf musical key (see dsp.js keyPass), confidence 0..1
//
// DOM-free: used by the build (Node) and for files opened from the device (browser).

import { lockShift } from './gridmap.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Voice of the song: vx = how much of every second is sung or spoken (digits 0-9), vc = register of the typical voice (m = low, f = high, ? = unsure), vs = share of the song with a voice. */
function voiceInfo(h) {
  if (typeof h.vx !== 'string' || h.vx.length < 10) return {};
  let n = 0; for (let i = 0; i < h.vx.length; i++) if (h.vx.charCodeAt(i) - 48 >= 4) n++;
  const f0 = h.vf0 || 0, vs = r3(n / h.vx.length);
  return { vx: h.vx, vs, vc: vs < 0.06 || !f0 ? '' : f0 < 175 ? 'm' : f0 > 265 ? 'f' : '?' };
}

/** @param h  the analysis header { bpm, beatOffset, bpmConf, key, keyConf, rmsDb }  @param spectro { cols, rows, data } */
export function computeMix(h, spectro, duration, detail = null) {
  const bpm = h?.bpm;
  if (!bpm || !spectro || !duration || duration < 20) return null;
  // (a "waltz" whose section changes are nearly all four beats apart, and not three, is not one)
  const secTop = h.phS ? h.phS.indexOf(Math.max(...h.phS)) : -1, secShare = secTop < 0 ? 0 : h.phS[secTop];
  const M = h.meter === 3 && !(secShare >= 0.8 && h.ph3 < 0.6) ? 3 : 4;// beats per bar (the analysis finds 3/4 against the 4/4 default)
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
  // The detailed waveform (the coloured one of the DJ controller: 100 columns / s with the bass, the mids and the highs of every 10 ms) tells what the
  // music is doing much better than the coarse spectrogram: kick and bass (red), melodies and vocals (green), hats (blue). Its low band also has the
  // KICKS: a sharp rise of the bass within ~30 ms. "Are the drums playing?" is the clearest sign of a drop (kick comes back) or a break (kick leaves).
  let dv = null;
  if (detail && detail.cols > 200 && detail.data) {
    const dn = detail.cols, d = detail.data, dps = detail.perSec || 100, mk = () => new Float64Array(dn + 1);
    const lo = new Float32Array(dn), pLo = mk(), pMi = mk(), pHi = mk(), pK = mk(), flag = new Uint8Array(dn);
    for (let c = 0; c < dn; c++) { lo[c] = d[c * 4 + 1] / 255; pLo[c + 1] = pLo[c] + lo[c]; pMi[c + 1] = pMi[c] + d[c * 4 + 2] / 255; pHi[c + 1] = pHi[c] + d[c * 4 + 3] / 255; }
    let last = -99;
    for (let c = 4; c < dn - 2; c++) if (lo[c] >= 0.4 && lo[c] - lo[c - 3] >= 0.2 && lo[c] >= lo[c - 1] && lo[c] > lo[c + 1] && c - last >= 12) { flag[c] = 1; last = c; }
    for (let c = 0; c < dn; c++) pK[c + 1] = pK[c] + flag[c];
    const av = (pre, a, b) => { const i = clamp(Math.floor(a * dps), 0, dn - 1), j = clamp(Math.ceil(b * dps), i + 1, dn); return (pre[j] - pre[i]) / (j - i); };
    const cnt = (a, b) => { const i = clamp(Math.floor(a * dps), 0, dn - 1), j = clamp(Math.ceil(b * dps), i, dn); return pK[j] - pK[i]; };
    dv = { av, cnt, pLo, pMi, pHi };
    for (let c = 0; c < cols; c++) {                                  // the coarse columns now come from the detail
      const a = c / cps, b = (c + 1) / cps, l = av(pLo, a, b), mi = av(pMi, a, b), hi = av(pHi, a, b);
      lowPre[c + 1] = lowPre[c] + l;
      totPre[c + 1] = totPre[c] + (0.5 * l + mi + hi) / 2.5;
    }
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
  // Strongest evidence of all, when there is any: the beat where the drums COME BACK after a bar or more without them, or where they STOP
  // after two bars of playing, is almost always a "one". Three or more such moments that agree overrule the votes above.
  if (dv) {
    const kick = [];
    for (let j = 0; j < nBeats; j++) { const t = t0 + j * P + lockShift(h, t0 + j * P); kick.push(dv.cnt(t - 0.07, t + 0.1) > 0 ? 1 : 0); }
    const sum = (a, b) => { let s = 0; for (let i = Math.max(0, a); i < Math.min(kick.length, b); i++) s += kick[i]; return s; };
    const ev = new Array(M).fill(0);
    for (let j = 4; j + 8 <= kick.length; j++) {
      if (kick[j] && sum(j - 4, j) === 0 && sum(j, j + 8) >= 6) ev[j % M]++;
      if (!kick[j] && kick[j - 1] && j >= 8 && sum(j - 8, j) >= 6 && sum(j, j + 4) === 0) ev[j % M]++;
    }
    const all = ev.reduce((p, q) => p + q, 0), top = ev.indexOf(Math.max(...ev));
    if (all >= 3 && ev[top] >= 0.7 * all) phase = top;
  }
  // The notes have the last word when they are clear: nearly every big section change on one beat of four, or most of them and the chord changes too.
  if (M === 4 && secShare >= 0.55 && (secShare >= 0.8 || (h.phC && h.phC[secTop] >= 0.3 && h.phC[secTop] === Math.max(...h.phC)))) phase = secTop;
  const meanN = 1 / M;
  const bar0a = t0 + phase * P;
  // WHICH BAR starts a phrase? Songs are built in phrases of 4 / 8 bars, and sections change on their first bar. The bar-level change (three bands,
  // two bars before / after every bar line) is strongest on one of the four bars of a phrase: that vote moves the bar counter, so "bar 0, 4, 8..."
  // are phrase starts. Everything below (intro, outro, drops, mix points) snaps to that grid.
  const novOf = (b0) => {
    const nb = Math.floor((duration - b0) / bar);
    if (dv) {
      const fe = [new Float64Array(nb), new Float64Array(nb), new Float64Array(nb), new Float64Array(nb)];
      for (let b = 0; b < nb; b++) { const a = b0 + b * bar, e = a + bar; fe[0][b] = dv.av(dv.pLo, a, e); fe[1][b] = dv.av(dv.pMi, a, e); fe[2][b] = dv.av(dv.pHi, a, e); fe[3][b] = Math.min(1, dv.cnt(a, e) / M); }
      const av = (f, i, j) => { let s = 0, n = 0; for (let k = Math.max(0, i); k < Math.min(nb, j); k++) { s += f[k]; n++; } return n ? s / n : 0; };
      const nov = new Float64Array(nb);
      for (let b = 3; b < nb - 3; b++) { let s = 0; for (const f of fe) { const l = av(f, b - 2, b), r = av(f, b, b + 2); s += Math.abs(r - l) / (l + r + 0.02); } nov[b] = s; }
      return { nb, nov };
    }
    const fe = [new Float64Array(nb), new Float64Array(nb), new Float64Array(nb)], bands = [[0, LOW_ROWS], [LOW_ROWS, Math.min(rows, 40)], [Math.min(rows, 40), rows]];
    for (let b = 0; b < nb; b++) {
      const c0 = clamp(Math.floor((b0 + b * bar) * cps), 0, cols - 1), c1 = clamp(Math.floor((b0 + (b + 1) * bar) * cps), c0 + 1, cols);
      bands.forEach(([r0, r1], k) => { let s = 0, n = 0; for (let c = c0; c < c1; c++) for (let r = r0; r < r1; r++) { s += data[c * rows + r]; n++; } fe[k][b] = n ? s / n / 255 : 0; });
    }
    const av = (f, i, j) => { let s = 0, n = 0; for (let k = Math.max(0, i); k < Math.min(nb, j); k++) { s += f[k]; n++; } return n ? s / n : 0; };
    const nov = new Float64Array(nb);
    for (let b = 3; b < nb - 3; b++) { let s = 0; for (const f of fe) { const l = av(f, b - 2, b), r = av(f, b, b + 2); s += Math.abs(r - l) / (l + r + 0.02); } nov[b] = s; }
    return { nb, nov };
  };
  let nv = novOf(bar0a), pph = 0, pshare = 0;
  if (nv.nb >= 24) {
    const pk = []; for (let b = 3; b < nv.nb - 3; b++) if (nv.nov[b] > nv.nov[b - 1] && nv.nov[b] >= nv.nov[b + 1]) pk.push([b, nv.nov[b]]);
    pk.sort((x, y) => y[1] - x[1]);
    const top = pk.slice(0, Math.max(6, Math.round(nv.nb / 10))), hist = new Float64Array(4); let hs = 0;
    for (const [b, v] of top) { hist[b % 4] += v; hs += v; }
    pph = hist.indexOf(Math.max(...hist)); pshare = hs ? hist[pph] / hs : 0;
    if (pshare < 0.4) pph = 0;                                      // no clear phrase grid: stay with the bar counted from the first beat
  }
  const bar0 = bar0a + pph * bar;
  if (pph) nv = novOf(bar0);
  const nBars = Math.floor((duration - bar0) / bar), bnov = nv.nov;
  if (nBars < 12) return null;
  // the bar of the strongest change near b (the thresholds below find a change a bar or two early), then onto the phrase grid when it is within a bar of it
  const novRef = [...bnov].sort((x, y) => y - x)[Math.min(bnov.length - 1, Math.floor(nBars / 12))] || 1;
  const fix = (b, grid = pshare >= 0.4) => {
    let best = clamp(Math.round(b), 0, nBars - 1);
    for (let k = Math.max(3, best - 3); k <= Math.min(nBars - 4, best + 3); k++) if (bnov[k] > bnov[best] * 1.05 && bnov[k] >= 0.3 * novRef) best = k;
    const g = Math.round(best / 4) * 4;
    return grid && Math.abs(g - best) <= 1 ? g : best;
  };

  // one bass / total value per bar, relative to the loud parts
  const lowB = new Float64Array(nBars), totB = new Float64Array(nBars);
  for (let b = 0; b < nBars; b++) { const t = bar0 + b * bar; lowB[b] = avg(lowPre, t, t + bar); totB[b] = avg(totPre, t, t + bar); }
  const p90 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.9)] || 1;
  const lp = p90(lowB) || 1, lowN = lowB.map((v) => v / lp);
  // the spectral distribution bar by bar (bass / mids / highs, one digit per bar, 7 = as loud as the loud parts of the song): the planner reads from it
  // where two songs would fight for the same frequencies
  const midB = new Float64Array(nBars), hiB = new Float64Array(nBars);
  for (let b = 0; b < nBars; b++) {
    const a = bar0 + b * bar, e = a + bar;
    if (dv) { midB[b] = dv.av(dv.pMi, a, e); hiB[b] = dv.av(dv.pHi, a, e); }
    else {
      const c0 = clamp(Math.floor(a * cps), 0, cols - 1), c1 = clamp(Math.floor(e * cps), c0 + 1, cols);
      for (const [f, r0, r1] of [[midB, LOW_ROWS, Math.min(rows, 40)], [hiB, Math.min(rows, 40), rows]]) { let sm = 0, n = 0; for (let c = c0; c < c1; c++) for (let r = r0; r < r1; r++) { sm += data[c * rows + r]; n++; } f[b] = n ? sm / n / 255 : 0; }
    }
  }
  const digits = (f) => { const p = p90(f) || 1e-6; let o = ''; for (let b = 0; b < f.length; b++) o += Math.min(9, Math.round((f[b] / p) * 7)); return o; };
  const bl = digits(lowB), bm = digits(midB), bh = digits(hiB);
  const kb = new Float64Array(nBars);                                // kicks per beat in every bar, 0..1 (0 = the drums are out)
  if (dv) for (let b = 0; b < nBars; b++) { const a = bar0 + b * bar; kb[b] = Math.min(1, dv.cnt(a, a + bar) / M); }
  const loud = []; for (let b = 0; b < nBars; b++) if (lowN[b] >= 0.65) loud.push(kb[b]);
  loud.sort((x, y) => x - y);
  const kickOk = !!dv && loud.length >= 8 && loud[loud.length >> 1] >= 0.5;   // the kick is clear in this song: use it to tell a drop from a melody over a bass note

  const snap4 = (b) => Math.round(b / 4) * 4;
  const mean = (a, s, e) => { let x = 0; for (let i = s; i < e; i++) x += a[i]; return x / Math.max(1, e - s); };
  // intro: first bar where the bass is really there and stays
  let i0 = 0;
  for (let b = 0; b + 1 < nBars; b++) if (lowN[b] >= 0.6 && lowN[b + 1] >= 0.5 && (!kickOk || kb[b] >= 0.35 || kb[b + 1] >= 0.35)) { i0 = b; break; }
  i0 = clamp(i0 < 4 ? snap4(i0) : fix(i0), 0, Math.floor(nBars / 2));
  // structure: every bar is full (bass is on: a drop / main part), melodic (content but little bass) or quiet; short flickers are smoothed out
  const tp = p90(totB) || 1, totN = totB.map((v) => v / tp);
  const cls = new Int8Array(nBars);                                 // 2 full, 1 melodic, 0 quiet
  for (let b = 0; b < nBars; b++) cls[b] = lowN[b] >= 0.65 && (!kickOk || kb[b] >= 0.4) ? 2 : totN[b] >= 0.4 && (lowN[b] < 0.6 || (kickOk && kb[b] < 0.4)) ? 1 : 0;
  const runs = [];                                                  // [start, end, class] in bars
  for (let b = 0; b < nBars;) { let e = b; while (e < nBars && cls[e] === cls[b]) e++; runs.push([b, e, cls[b]]); b = e; }
  for (let r = 1; r < runs.length - 1; r++) {                       // a 1-2 bar flicker belongs to what surrounds it
    if (runs[r][1] - runs[r][0] <= 2 && runs[r - 1][2] === runs[r + 1][2]) { runs[r - 1][1] = runs[r + 1][1]; runs.splice(r, 2); r--; }
  }
  const fulls = runs.filter((r) => r[2] === 2 && r[1] - r[0] >= 8);
  // outro: the end of the last big full-bass part (after the last drop); a very short outro still gets a 16 bar mixing zone
  let outBar = fulls.length ? fix(fulls[fulls.length - 1][1]) : nBars - 16;
  if (nBars - outBar < 8) outBar = Math.floor((nBars - 16) / 4) * 4;
  outBar = clamp(outBar, i0 + 8, Math.max(i0 + 8, nBars - 8));
  const tailN = nBars - outBar;
  const tk = tailN < 4 ? 'e' : mean(totN, outBar, nBars) >= 0.45 && mean(lowN, outBar, nBars) < 0.5 && mean(totN, outBar, Math.min(nBars, outBar + 4)) >= 0.5 ? 'm' : 'o';
  const ik = i0 >= 4 ? 'm' : 'd';
  const lvl = (v) => r3(clamp(20 * Math.log10(Math.max(v, 0.03)), -20, 3));
  const lvi = lvl(mean(totN, 0, clamp(i0 + 2, 4, 12))), lvo = lvl(mean(totN, outBar, nBars));   // how loud the first bars / the outro are next to the loud parts of the song (dB)
  const ob = r3(Math.min(1.5, mean(lowN, outBar, nBars)));           // how much bass the outro keeps (relative to the loud parts): ~0 = a drum / pad outro, 1 = it keeps playing the bass line
  // the sections: every run boundary goes to the bar of the strongest change nearby (and onto the phrase grid); boundaries that land on the same bar,
  // sections shorter than 4 bars and neighbours of the same kind are merged
  const raw = [];
  for (const [s, , c] of runs) {
    const kind = c === 2 ? 'd' : c === 1 ? 'm' : 'b';
    raw.push([s <= 0 ? 0 : fix(s), kind]);
  }
  raw.sort((x, y) => x[0] - y[0]);
  const sec2 = [];
  for (const [bi, k] of raw) {
    while (sec2.length && (sec2[sec2.length - 1][0] === bi || (sec2.length > 1 && bi - sec2[sec2.length - 1][0] < 3 && sec2[sec2.length - 1][1] !== 'i'))) sec2.pop();
    if (sec2.length && sec2[sec2.length - 1][1] === k) continue;
    sec2.push([bi, k]);
  }
  // the intro (before the first full bar) and the outro (from outBar) are cut out of whatever section they fall into
  const kindAt = (p) => { let k = sec2[0] ? sec2[0][1] : 'b'; for (const [bi, kk2] of sec2) if (bi <= p) k = kk2; return k; };
  const pts = [...new Set([0, i0, outBar, ...sec2.map((x) => x[0])])].filter((p) => p >= 0 && p < nBars).sort((x, y) => x - y), fin = [];
  for (const p of pts) { const k = p < i0 ? 'i' : p >= outBar ? 'o' : kindAt(p); if (!fin.length || fin[fin.length - 1][1] !== k) fin.push([p, k]); }
  const secs = fin.map(([bi, k]) => [r3(bar0 + bi * bar), k]);

  // drops (bass crashes back after a quiet stretch) and breaks (4+ bars without bass)
  const drops = [], breaks = [];
  for (let b = 8; b + 4 <= nBars; b++) {
    const pre = mean(lowN, b - 4, b), post = mean(lowN, b, b + 4);
    if (pre < 0.5 && post > 0.8 && post - pre > 0.4 && (!drops.length || b - drops[drops.length - 1] >= 16)) drops.push(fix(b));
  }
  for (let b = i0; b < nBars;) {
    let e = b; while (e < nBars && lowN[e] < 0.35) e++;
    if (e - b >= 4) { breaks.push(fix(b)); b = e; } else b++;
  }

  // how intense is it? (the loud part of the song only)
  let sumT = 0, sumL = 0, n = 0;
  for (let b = i0; b < Math.min(nBars, Math.max(i0 + 1, outBar)); b++) { sumT += totB[b]; sumL += lowB[b]; n++; }
  if (!n) { sumT = totB[Math.min(i0, nBars - 1)] || 0; sumL = lowB[Math.min(i0, nBars - 1)] || 0; n = 1; }
  const energy = 0.5 * (sumT / n) + 0.3 * (sumL / n) + 0.2 * clamp((bpm - 90) / 90, 0, 1);   // raw; the app rescales it over the whole library

  return {
    ...voiceInfo(h), bl, bm, bh, lvi, lvo, ph: pph, phc: r3(pshare), ...(kickOk ? { kk: 1 } : {}),
    bpm: Math.round(bpm * 1000) / 1000, off: r3(t0), bar0: r3(bar0), dIn: r3(h.dIn || 0), dOut: r3(h.dOut || 0), res: h.gridMs ?? null, ok: h.gridOk ?? null, conf: h.bpmConf || 0, down: r3(votes[phase] / meanN), ...(M !== 4 ? { mt: M } : {}),
    ob, intro: r3(bar0 + i0 * bar), out: r3(bar0 + outBar * bar), ik, tk, secs: secs.slice(0, 14),
    drops: drops.slice(0, 6).map((b) => r3(bar0 + b * bar)), breaks: breaks.slice(0, 6).map((b) => r3(bar0 + b * bar)),
    energy: r3(energy), loud: h.lufs ?? h.rmsDb ?? null, key: h.key || '', keyConf: h.keyConf ?? 0,
    ...(h.keyChroma ? { chroma: h.keyChroma, kvec: h.keyVec } : {}), ...(h.tempoVar != null ? { tv: h.tempoVar } : {}), ...(h.wp ? { wp: h.wp } : {}), ...(h.kl ? { kl: h.kl } : {}),
  };
}
