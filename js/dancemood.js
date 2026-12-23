// What a song is doing, bar by bar, for the dancer: read from the detailed waveform in its .wcdata ([peak, low, mid, high], 100 a
// second). The Auto-DJ's section labels (js/mixinfo.js) are made for mixing and call a part melodic when its kick pattern is hard to
// count, so she does not rely on them: bass that is there, with drums hitting, is a part to dance to.
//
//   high    bass, drums and full level: the drop
//   groove  a beat to move to, but not everything at once
//   melody  little drums or little bass: slow, flowing moves
//   quiet   next to nothing

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const top = (list, share = 0.9) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * share)] || 1;
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const between = (list, a, z) => mean(list.slice(Math.max(0, a), Math.max(0, z)));

/** the sudden rises in bass and highs (kicks, snares, hats): [column, size] of each, at least 90 ms apart */
function hits({ data, cols }) {
  const rise = new Float32Array(cols);
  for (let c = 3; c < cols; c++) rise[c] = Math.max(0, data[c * 4 + 1] - data[(c - 3) * 4 + 1]) + Math.max(0, data[c * 4 + 3] - data[(c - 3) * 4 + 3]);
  const out = [];
  for (let c = 3; c < cols - 1; c++) {
    if (rise[c] < 40 || rise[c] < rise[c - 1] || rise[c] < rise[c + 1]) continue;
    const last = out[out.length - 1];
    if (last && c - last[0] < 9) { if (rise[c] > last[1]) out[out.length - 1] = [c, rise[c]]; } else out.push([c, rise[c]]);
  }
  return out;
}

/** stretches of the same mood: [{from, to, mood}] in bars; a stretch of one bar goes to its neighbour */
function stretches(moods) {
  const out = [];
  moods.forEach((mood, i) => {
    const last = out[out.length - 1];
    if (last && last.mood === mood) last.to = i + 1; else out.push({ from: i, to: i + 1, mood });
  });
  for (let i = 0; i < out.length && out.length > 1; i++) {
    if (out[i].to - out[i].from >= 2) continue;
    const into = i ? i - 1 : i + 1;
    out[into].from = Math.min(out[into].from, out[i].from); out[into].to = Math.max(out[into].to, out[i].to);
    out.splice(i, 1);
    i = Math.max(-1, i - 2);
  }
  for (let i = 1; i < out.length; i++) if (out[i].mood === out[i - 1].mood) { out[i - 1].to = out[i].to; out.splice(i--, 1); }
  return out;
}

/**
 * @param detail {perSec, cols, data}
 * @param grid   {start, P}: where the first bar begins and how long a beat is, in seconds
 * @returns {{start, bar, segs: [{from, to, mood}], drive, beats}} `drive` 0 (laid back) to 1 (restless): how the whole song wants to be
 *          danced; `beats` {bass, level}: every beat of the song, so that she can see what is coming
 */
export function readMood(detail, { start, P }, duration) {
  const bar = 4 * P, ps = detail.perSec, count = Math.floor((duration - start) / bar);
  if (!detail.cols || !(count >= 4)) return null;
  const all = hits(detail), level = [], bass = [], punch = [], busy = [];
  let h = 0;
  for (let n = 0; n < count; n++) {
    const a = clamp(Math.round((start + n * bar) * ps), 0, detail.cols - 1), z = clamp(Math.round((start + (n + 1) * bar) * ps), a + 1, detail.cols);
    let pk = 0, lo = 0;
    for (let c = a; c < z; c++) { pk += detail.data[c * 4]; lo += detail.data[c * 4 + 1]; }
    level.push(pk / (z - a)); bass.push(lo / (z - a));
    while (h < all.length && all[h][0] < a) h++;
    const here = [];
    for (let i = h; i < all.length && all[i][0] < z; i++) here.push(all[i][1]);
    busy.push(here.length / bar);                                            // hits a second
    here.sort((x, y) => y - x);
    punch.push(here.slice(0, 4).reduce((x, y) => x + y, 0) / 4);              // the four hardest: a beat each
  }
  const L = top(level), B = top(bass), H = top(punch);
  const moods = level.map((v, n) => {
    const l = v / L, b = bass[n] / B, p = punch[n] / H;
    if (l < 0.45) return 'quiet';
    if (b >= 0.62 && p >= 0.45 && l >= 0.8) return 'high';
    if (p >= 0.45 && (b >= 0.4 || l >= 0.8)) return 'groove';
    return 'melody';
  });
  // how much is going on in each bar, 0 to about 1: level, bass and the hardest hits together (what picks the intensity of a move)
  const energy = level.map((v, n) => clamp(0.4 * (v / L) + 0.3 * (bass[n] / B) + 0.3 * (punch[n] / H), 0, 1.2));
  const segs = stretches(moods), beats = { bass: [], level: [] };
  for (let k = 0; k < count * 4; k++) {
    const a = clamp(Math.round((start + k * P) * ps), 0, detail.cols - 1), z = clamp(Math.round((start + (k + 1) * P) * ps), a + 1, detail.cols);
    let pk = 0, lo = 0;
    for (let c = a; c < z; c++) { pk += detail.data[c * 4]; lo += detail.data[c * 4 + 1]; }
    beats.level.push(pk / (z - a) / L); beats.bass.push(lo / (z - a) / B);
  }
  // how restless is it? hits a second, how hard they hit, and how often the picture changes
  const loud = moods.map((m, n) => (m === 'quiet' ? -1 : n)).filter((n) => n >= 0);
  const rate = mean(loud.map((n) => busy[n])), hard = mean(loud.map((n) => punch[n])) / 510;
  const turns = (segs.length - 1) / ((count * bar) / 60);                     // changes of mood a minute
  const jumps = mean(level.slice(1).map((v, i) => Math.abs(v - level[i]) / L + Math.abs(bass[i + 1] - bass[i]) / B));
  const part = (v, from, over) => clamp((v - from) / over, 0, 1);       // scaled to dance music, so that songs really come apart
  const drive = 0.35 * part(turns, 1.8, 4) + 0.25 * part(jumps, 0.14, 0.16) + 0.2 * part(hard, 0.22, 0.14) + 0.2 * part(rate, 4.7, 1.8);
  return { start, bar, segs, drive, beats, energy, stats: { rate, hard, turns, jumps } };
}

/** the same shape from the section labels, for a song without the detail (drop, melodic, intro / break / outro) */
export function fromSections(secs, { P }, duration) {
  if (!secs?.length) return null;
  const bar = 4 * P, start = secs[0][0], at = (t) => Math.round((t - start) / bar), MOOD = { d: 'high', m: 'melody' };
  const segs = secs.map(([t, k], i) => ({ from: at(t), to: at(secs[i + 1]?.[0] ?? duration), mood: MOOD[k] || 'quiet' })).filter((s) => s.to > s.from);
  return { start, bar, segs, drive: 0.5 };
}

/** how much comes back at beat `k` (below zero: goes away): the two bars after it against the two before */
const change = ({ bass, level }, k) => between(bass, k, k + 8) - between(bass, k - 8, k) + 0.5 * (between(level, k, k + 8) - between(level, k - 8, k));

/** the bar lines where `score` is highest, at least 8 bars apart: [{k, score}] in beats, in song order */
function peaksAt(n, score) {
  const found = [];
  for (let k = 8; k + 4 <= n; k += 4) { const s = score(k); if (s != null) found.push({ k, score: s }); }
  found.sort((a, z) => z.score - a.score);
  const kept = [];
  for (const d of found) if (kept.every((o) => Math.abs(o.k - d.k) >= 32)) kept.push(d);
  return kept.sort((a, z) => a.k - z.k);
}

/**
 * Where the music comes crashing back: [{when, bar, build, hush}], `when` in seconds, `build` the beats of build-up before it (4 to
 * 32; a long break keeps its first half for its own moves), `hush` the beats of near silence right before it. With the beats known,
 * it is a place where bass and level return hard after a break of at least half a bar.
 */
export function dropsOf(reading) {
  const { start, bar, beats } = reading;
  if (!beats) return dropsByMood(reading);
  const { bass, level } = beats, seen = {};
  const back = peaksAt(bass.length, (k) => {
    const jump = change(beats, k), after = between(bass, k, k + 8);
    if (jump < 0.4 || after < 0.6 || between(level, k, k + 8) < 0.75) return null;
    const gone = (i) => i >= 0 && bass[i] < 0.65 * after;
    let at = k, away = 0;
    while (at > k - 4 && at > 0 && !gone(at - 1)) at--;                // the bass may come back a little ahead of the bar line
    while (away < at && (gone(at - 1 - away) || gone(at - 2 - away))) away++;      // one stray hit does not end the break
    while (away > 0 && !gone(at - away)) away--;
    if (away < 2) return null;
    seen[k] = { at: k - at >= 2 ? at : k, away };
    return jump + between(bass, k, k + 2) - between(bass, k - 2, k);
  });
  const out = [];
  let free = 0;                                     // a build-up cannot begin before the last landing is over
  for (const { k } of back) {
    const { at, away } = seen[k];
    const build = Math.min(at - free, away >= 64 ? 32 : away >= 32 ? 16 : away >= 16 ? 8 : away >= 4 ? away - (away % 4) : 4);
    if (build < 4) continue;
    let hush = 0;
    while (hush < 4 && level[at - 1 - hush] < 0.4) hush++;
    out.push({ when: start + (at / 4) * bar, bar: Math.round(at / 4), build, hush });
    free = at + 8;
  }
  return out;
}

/** where the beat is about to fall away (a breakdown begins): times in seconds */
export function fallsOf({ start, bar, beats }) {
  if (!beats) return [];
  return peaksAt(beats.bass.length, (k) => {
    const jump = change(beats, k);
    return jump <= -0.45 && between(beats.level, k - 8, k) >= 0.75 ? -jump : null;
  }).map(({ k }) => start + (k / 4) * bar);
}

/** the same from the moods alone, for a song known only by its section labels: the calm part must really let go */
function dropsByMood({ start, bar, segs }) {
  const out = [];
  let calm = 0, soft = 0, last = -Infinity;
  for (const s of segs) {
    const n = s.to - s.from;
    if (s.mood !== 'high') { calm += n; if (s.mood !== 'groove') soft += n; continue; }
    const beats = calm * 4, build = beats >= 64 ? 32 : beats >= 32 ? 16 : beats >= 16 ? 8 : beats;
    if ((soft >= 2 || calm >= 8) && s.from - last >= 16) { out.push({ when: start + s.from * bar, bar: s.from, build, hush: 0 }); last = s.from; }
    calm = 0; soft = 0;
  }
  return out;
}

/**
 * The song cut into phrases of 2 to 4 bars, each with its move.
 * @param pools   {high: [], groove: [], melody: [], quiet: []}, and `highEasy` for the drops of a laid-back song
 * @param level   {move: 1..5}: how hard each move works; a phrase takes the moves whose level is close to the energy of its bars
 * @param rare    showpieces: two of these groups come once each, in the first and the last drop
 * @param landed  how many beats the celebration of a drop takes (the first phrase of that drop starts after it)
 * @returns [{when, until, mood, move}] in seconds
 */
/** the intensity (1 to 5) the music asks for: its energy in these bars, leaning a little on how restless the whole song is */
export const wantedLevel = (energy, drive) => clamp(1 + 4 * clamp((energy - 0.3) / 0.65, 0, 1) + 1.4 * (drive - 0.5), 1, 5);

export function phrases(reading, { pools, rare = [], stunts = {}, seed = 1, landed = 8, level = {} }) {
  const { start, bar, segs, drive, energy } = reading, drops = dropsOf(reading), out = [];
  let rnd = seed >>> 0 || 1;
  const next = () => { rnd ^= rnd << 13; rnd >>>= 0; rnd ^= rnd >>> 17; rnd ^= rnd << 5; rnd >>>= 0; return rnd; };
  const recent = [], bags = {};
  const pick = (name, want) => {                            // every move of a pool comes once before any returns
    const pool = pools[name] || pools.groove;
    if (!bags[name]?.length) {
      bags[name] = [...pool];
      for (let i = bags[name].length - 1; i > 0; i--) { const j = next() % (i + 1); [bags[name][i], bags[name][j]] = [bags[name][j], bags[name][i]]; }
    }
    // the first move that is not a repeat and works about as hard as the music (a wider window if none does)
    const near = (m, tol) => want == null || level[m] == null || Math.abs(level[m] - want) <= tol;
    let i = -1;
    for (const tol of [0.9, 1.5, 2.5]) if ((i = bags[name].findIndex((m) => !recent.includes(m) && near(m, tol))) >= 0) break;
    if (i < 0) i = bags[name].findIndex((m) => !recent.includes(m));
    if (i < 0) i = 0;
    const [move] = bags[name].splice(i, 1);
    recent.push(move); if (recent.length > 2) recent.shift();
    return move;
  };
  const cut = segs.flatMap((s) => {
    const edges = [s.from, ...drops.map((d) => d.bar).filter((b) => b > s.from && b < s.to), s.to];
    return edges.slice(1).map((to, i) => ({ from: edges[i], to, mood: s.mood }));
  });
  for (const s of cut) {
    const hit = drops.some((d) => d.bar === s.from), skip = hit ? Math.min(s.to - s.from, Math.round(landed / 4)) : 0;
    let to = s.to;
    for (const d of drops) {
      const lead = Math.floor((d.when - start) / bar - d.build / 4 + 1e-6);       // the first bar the build-up touches
      if (lead < to && d.bar > s.from) to = Math.max(s.from, lead);              // the build-up has these bars
    }
    const n = to - s.from - skip;
    if (n <= 0) continue;
    const prev = out[out.length - 1];
    if (n === 1 && prev && prev.until - prev.when < 3.5 * bar && Math.abs(prev.until - (start + s.from * bar)) < 0.01) { prev.until += bar; continue; }   // no one-bar moves
    // bars one move is held: 2 in the drops of a restless song, 4 otherwise (and always 4 above about 150 BPM, where 2 bars fly by)
    const hold = s.mood === 'high' && drive >= 0.5 && bar >= 1.6 ? 2 : 4;
    // a drop at 140 beats a minute and up (hardstyle, hardcore, hard techno) gets the hard dances, however steady the song is
    const hard = s.mood === 'high' && pools.hard && bar <= 240 / 139.5;
    const parts = Math.max(Math.ceil(n / 4), Math.floor(n / hold)), list = hard ? 'hard' : s.mood === 'high' && drive < 0.5 ? 'highEasy' : s.mood;
    for (let k = 0, at = s.from + skip; k < parts; k++) {
      const len = Math.floor(n / parts) + (k < n % parts ? 1 : 0);
      const e = energy ? mean(energy.slice(at, at + len)) : null, want = e == null ? null : wantedLevel(e, drive);
      out.push({ when: start + at * bar, until: start + (at + len) * bar, mood: s.mood, move: pick(list, want), seg: s.from, want });
      at += len;
    }
  }
  // the stunts: one opens the first drop and another the last one (or the only one gets one of them). A stunt is a story, so it takes
  // the phrases after it until it has its length; where there is not even its shortest, there is none.
  const names = Object.keys(stunts);
  if (names.length) {
    const drops2 = [...new Set(out.filter((p) => p.mood === 'high').map((p) => p.seg))], first = next() % names.length;
    [...new Set([drops2[0], drops2[drops2.length - 1]])].forEach((seg, k) => {
      const i = out.findIndex((p) => p.seg === seg), name = names[(first + k) % names.length], { beats, min } = stunts[name];
      if (i < 0) return;
      let j = i;
      while (out[j].until - out[i].when < (beats / 4) * bar - 0.01 && out[j + 1]?.seg === seg && Math.abs(out[j + 1].when - out[j].until) < 0.01) j++;
      if (out[j].until - out[i].when < (min / 4) * bar - 0.01) return;
      out.splice(i, j - i + 1, { ...out[i], until: out[j].until, move: name, stunt: true });
    });
  }
  // the showpieces: in the second phrase or so of the first drop and of the last one
  const loud = [...new Set(out.filter((p) => !p.stunt && p.mood === 'high' && p.until - p.when > 1.5 * bar).map((p) => p.seg))];
  if (rare.length && loud.length) {
    const a = next() % rare.length, b = (a + 1 + (next() % Math.max(1, rare.length - 1))) % rare.length;
    const inSeg = (seg) => out.filter((p) => !p.stunt && p.seg === seg && p.until - p.when > 1.5 * bar);     // a showpiece needs its 2 bars
    const first = inSeg(loud[0]), last = inSeg(loud[loud.length - 1]);
    const one = first[Math.min(2, first.length - 1)], two = loud.length > 1 ? last[Math.min(2, last.length - 1)] : first[Math.min(5, first.length - 1)];
    if (one) one.move = rare[a][next() % rare[a].length];
    if (two && two !== one) two.move = rare[b][next() % rare[b].length];
  }
  return out;
}
