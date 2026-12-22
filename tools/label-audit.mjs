#!/usr/bin/env node
// Which clips make the cut fly look wrong? Per clip (by id, no names): how many cuts you labelled, how many strong jumps the picture has, the busiest second (a strobe or gate effect shows as many jumps in one second),
// the longest black stretch, and what the fly found, marked wrongly (a mark with no label: perhaps a cut nobody labelled) and missed. Then the score with the flagged clips (a burst of 6 or more jumps in a second, or a
// black stretch of 1.5 s or more) left out, and the times of the marks that have no label, to look at in the lab. Reads the curves node train/cutswarm.mjs --mode=div --fold=k wrote (clips/local/swarm-div-a-k.json).
//   node tools/label-audit.mjs
import fs from 'node:fs';
process.argv.push('--native');
const { loadClips, match, score, add } = await import('../train/cutfly.mjs');
const { pickPeaks } = await import('../fly/eye.js');
const clips = loadClips(), byId = Object.fromEntries(clips.map((c) => [c.id, c])), dir = new URL('../clips/local/', import.meta.url);
const LEVELS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.92, 0.96];
const lg = (p) => Math.log(Math.max(1e-4, Math.min(1 - 1e-4, p)) / (1 - Math.max(1e-4, Math.min(1 - 1e-4, p)))), sig = (z) => 1 / (1 + Math.exp(-z));
const mix = (c, K) => Float64Array.from(c.curves[0], (_, i) => sig(c.curves.slice(0, K).reduce((s, q) => s + lg(q[i]), 0) / K));
const med = (a) => { const s = Float64Array.from(a).sort(); return s[s.length >> 1] || 0; };
const rows = [];
for (let k = 0; k < 5; k++) {
  const fd = JSON.parse(fs.readFileSync(new URL(`swarm-div-a-${k}.json`, dir), 'utf8')), tr = fd.clips.filter((c) => c.train);
  let bl = 0.5, bf = -1; for (const L of LEVELS) { const f = score(tr.reduce((a, c) => add(a, match(pickPeaks(mix(c, 5), L), c.y)), { tp: 0, fp: 0, fn: 0 })).f; if (f > bf) { bf = f; bl = L; } }
  for (const c of fd.clips.filter((c) => !c.train).map((c0) => ({ ...c0, y: Array.from(byId[c0.id].y, (q, i) => (q ? i : -1)).filter((i) => i >= 0) }))) {      // the labels as they are now (after a review), the curves as the swarm drew them
    const r = byId[c.id], m = r.m, n = m.length, fps = 1000 / r.step, found = pickPeaks(mix(c, 5), bl), TOL = Math.max(2, Math.round(150 / r.step)), res = match(found, c.y, TOL), truth = new Set(c.y);
    const strong = []; for (let i = 1; i < n - 1; i++) if (m[i] >= m[i - 1] && m[i] > m[i + 1] && m[i] / (med(m.slice(Math.max(0, i - 12), i + 13)) + 0.5) > 5) strong.push(i);
    let burst = 0; for (let a = 0; a < strong.length; a++) { let b = a; while (b < strong.length && strong[b] - strong[a] <= fps) b++; burst = Math.max(burst, b - a); }
    const eyeFile = new URL(`eye/${c.id}.bin`, dir), E = fs.existsSync(eyeFile) ? fs.readFileSync(eyeFile) : null; let run = 0, longest = 0;
    if (E) for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < 108; j++) s += E[i * 108 + j]; if (s / 108 < 14) { run++; longest = Math.max(longest, run); } else run = 0; }
    rows.push({ id: c.id.slice(0, 6), secs: Math.round(n / fps), labels: c.y.length, tuned: c.tuned ? 'T' : '', strong: strong.length, burst, blackRun: +(longest / fps).toFixed(1), tp: res.tp, fp: res.fp, fn: res.fn,
      unlabelled: found.filter((d) => !c.y.some((q) => Math.abs(q - d) <= TOL)).map((d) => +(d / fps).toFixed(1)) });
  }
}
rows.sort((a, b) => b.fp + b.fn - (a.fp + a.fn));
console.log('id      secs labels T strong burst/s blackRun  found wrong missed');
for (const r of rows.slice(0, 16)) console.log(`${r.id} ${String(r.secs).padStart(4)} ${String(r.labels).padStart(5)} ${r.tuned.padEnd(1)} ${String(r.strong).padStart(6)} ${String(r.burst).padStart(5)} ${String(r.blackRun).padStart(7)}  ${String(r.tp).padStart(5)} ${String(r.fp).padStart(5)} ${String(r.fn).padStart(6)}`);
const flag = (r) => r.burst >= 6 || r.blackRun >= 1.5, F = (set) => { const t = set.reduce((a, r) => ({ tp: a.tp + r.tp, fp: a.fp + r.fp, fn: a.fn + r.fn }), { tp: 0, fp: 0, fn: 0 }), s = score(t); return `P ${s.p.toFixed(2)} R ${s.r.toFixed(2)} F1 ${s.f.toFixed(3)} (wrong ${t.fp}, missed ${t.fn}, ${set.length} clips)`; };
console.log('\nall clips        ', F(rows)); console.log('without flagged  ', F(rows.filter((r) => !flag(r)))); console.log('flagged only     ', F(rows.filter(flag)));
console.log('\nmarks the fly makes where you have no label (seconds), per clip:'); for (const r of rows.filter((r) => r.unlabelled.length)) console.log(' ', r.id, r.unlabelled.join(' '));
