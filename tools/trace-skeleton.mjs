// Reads a dance off the joints of a figure in a clip and writes it as a model-free move trace (tools/traces/<name>.json, format "wavemove" 2).
//   node tools/trace-skeleton.mjs <joints.json> --name hipsway --title "..." --fps 10 --cycle 4 --wave 2.22:4 [--wave 6.9:1] [--out file]
//     --wave seconds:h   a repeat found in the clip (its length in seconds) that goes round h times in one cycle of the dance's beats; the
//                        channels are fitted with it and its harmonics (--harm 2 by default), so a clip that is not a clean loop still gives a loop
//     --hands-out 0.1    move both hands outwards by this much (torso lengths) before the arms are worked out: a hand that rests on a wide hip
//                        of the figure in the clip lands on the body of a narrower character, so on it, not in front of its belly
//     --amp x=0.06,tilt=12   set the largest swing of a channel (torso lengths or degrees): a pose model puts the hips inside the dress, where
//                        they move far less than the figure's outline, so the shape of the channel is the model's and its size can be the one
//                        measured on the outline (node tools/trace-sway.mjs ... --spectrum)
// The joints come from a pose model run over the pictures of a clip (MediaPipe's 33 points: `fromMediaPipe`, a person facing the camera) or are
// named joints read off pictures by hand (`{ "fps": 20, "frames": [{ "j": { "neck": [x, y], ... } }] }`, names in JOINTS). Only numbers go
// in and come out, never a picture of the clip: lengths are in torso lengths, angles in degrees.
//
// A key of the trace (js/movefmt.js plays it on any body of js/dancerig.js; every field but t, x, y, lean, tilt is optional):
//   x y          the hips' travel sideways and downwards from the middle of the cycle, in torso lengths
//   roll         the hip line tilted (+ is the screen's right side lower), degrees
//   lean tilt    the torso from the vertical, the head against the torso (+ clockwise on the screen), degrees
//   turn         the face turned to one side, -1 (left) .. 1 (right)
//   sl sr        a shoulder lifted, in torso lengths
//   la ra        an arm [theta, reach, bend, ear, crown]: the way the shoulder points at the hand (degrees from straight down, outwards
//                positive, 180 straight up), how far it is of what the arm can stretch (0..1), which side the elbow bends to (+1 outwards),
//                and how much the hand rests on the ear / on the top of the head (0..1: it stays there on a head of other proportions)
//   ll rl        a leg [x, up, knee]: the foot's place from the middle of the stance and how far it is off the floor, in leg lengths, and
//                which way the knee goes (+1 outwards, -1 inwards; 0 is the rest pose's)
// `rig` keeps the proportions of the traced figure in torso lengths (the traced figure is only a reference: a body that plays the
// trace uses its own bone lengths), `fx` is for the data that is not the skeleton (see js/movefmt.js): `skirt` and `hair` kicks and the props.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const DEG = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r3 = (v) => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const finite = (v) => v.filter(Number.isFinite);
const median = (v) => { const s = finite(v).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const quant = (v, q) => { const s = finite(v).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const smooth = (u) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };

/** the names of the joints a hand-made trace gives: screen left first (l...) and right (r...) */
export const JOINTS = ['lear', 'rear', 'nose', 'lsho', 'rsho', 'lelb', 'relb', 'lwri', 'rwri', 'lhip', 'rhip', 'lknee', 'rknee', 'lank', 'rank'];
/** MediaPipe's pose points (a person facing the camera: the person's right is the screen's left) and how sure the model must be of them */
const MP = { nose: [0, 0.3], lear: [8, 0.1], rear: [7, 0.1], lsho: [12, 0.1], rsho: [11, 0.1], lelb: [14, 0.1], relb: [13, 0.1], lwri: [16, 0.1], rwri: [15, 0.1], lhip: [24, 0.3], rhip: [23, 0.3], lknee: [26, 0.5], rknee: [25, 0.5], lank: [28, 0.5], rank: [27, 0.5] };
export function fromMediaPipe(frames, fps) {
  return frames.map((fr, i) => {
    const j = {};
    if (fr.lm) for (const [name, [k, need]] of Object.entries(MP)) {
      const p = fr.lm[k], leg = /knee|ank/.test(name);
      if (p[3] >= need && !(leg && (p[1] > 0.995 || p[1] < 0))) j[name] = [p[0] * fr.w, p[1] * fr.h];       // a leg that is not in the picture is a guess of the model
    }
    return { t: i / fps, j };
  });
}

/** per frame the figure in torso lengths and degrees; NaN for what was not seen */
export function measure(frames) {
  const have = (j, ...n) => n.every((k) => j[k]);
  const shoulderMid = frames.map(({ j }) => (have(j, 'lsho', 'rsho') ? mid(j.lsho, j.rsho) : null)), hipMid = frames.map(({ j }) => (have(j, 'lhip', 'rhip') ? mid(j.lhip, j.rhip) : null));
  // the neck is where the torso ends: the shoulders sit at 0.8 of it (as in js/dancerig.js)
  const neckOf = (i) => (shoulderMid[i] && hipMid[i] ? [hipMid[i][0] + (shoulderMid[i][0] - hipMid[i][0]) / 0.8, hipMid[i][1] + (shoulderMid[i][1] - hipMid[i][1]) / 0.8] : null);
  const T = median(frames.map((_, i) => (neckOf(i) ? dist(neckOf(i), hipMid[i]) : NaN)));
  const bone = (j, a, b) => (j[a] && j[b] ? dist(j[a], j[b]) / T : NaN);
  const rig = {
    shoulderHalf: median(frames.map(({ j }) => bone(j, 'lsho', 'rsho') / 2)), hipHalf: median(frames.map(({ j }) => bone(j, 'lhip', 'rhip') / 2)),
    upper: quant(frames.flatMap(({ j }) => [bone(j, 'lsho', 'lelb'), bone(j, 'rsho', 'relb')]), 0.85), fore: quant(frames.flatMap(({ j }) => [bone(j, 'lelb', 'lwri'), bone(j, 'relb', 'rwri')]), 0.85),
    thigh: quant(frames.flatMap(({ j }) => [bone(j, 'lhip', 'lknee'), bone(j, 'rhip', 'rknee')]), 0.85), shin: quant(frames.flatMap(({ j }) => [bone(j, 'lknee', 'lank'), bone(j, 'rknee', 'rank')]), 0.85),
    head: median(frames.map(({ j }) => bone(j, 'lear', 'rear') / 2)),
  };
  const legLen = (rig.thigh + rig.shin) * T, floor = quant(frames.flatMap(({ j }) => [j.lank?.[1], j.rank?.[1]]), 0.95);
  const side = { l: -1, r: 1 };
  const out = frames.map(({ j }, i) => {
    const neck = neckOf(i), hip = hipMid[i], v = { t: frames[i].t };
    if (!neck || !hip) return v;
    v.x = hip[0] / T; v.y = hip[1] / T;
    v.lean = Math.atan2(neck[0] - hip[0], hip[1] - neck[1]) / DEG;
    v.roll = Math.atan2(j.rhip[1] - j.lhip[1], j.rhip[0] - j.lhip[0]) / DEG;
    const head = have(j, 'lear', 'rear') ? mid(j.lear, j.rear) : null, R = head ? dist(j.lear, j.rear) / 2 : null;
    if (head) {
      v.tilt = Math.atan2(j.rear[1] - j.lear[1], j.rear[0] - j.lear[0]) / DEG - v.lean;
      if (j.nose) v.turn = clamp(((j.nose[0] - head[0]) / R) * 1.4, -1, 1);
    }
    const shoTilt = Math.atan2(j.rsho[1] - j.lsho[1], j.rsho[0] - j.lsho[0]) / DEG - v.lean;                 // + : the right shoulder lower
    v.sl = Math.sin(shoTilt * DEG) * rig.shoulderHalf;
    for (const s of ['l', 'r']) {
      const sd = side[s], sho = j[s + 'sho'], elb = j[s + 'elb'], wri = j[s + 'wri'];
      if (elb) { v[s + 'ex'] = (elb[0] - sho[0]) / T; v[s + 'ey'] = (elb[1] - sho[1]) / T; }
      if (wri) { v[s + 'wx'] = (wri[0] - sho[0]) / T; v[s + 'wy'] = (wri[1] - sho[1]) / T; }
      if (wri && head) {
        const ear = [head[0] + sd * 0.95 * R, head[1] + 0.25 * R], crown = [head[0] + sd * 0.5 * R, head[1] - R];
        v[s + 'ear'] = smooth((1.2 - dist(wri, ear) / R) / 0.8); v[s + 'crown'] = smooth((1.2 - dist(wri, crown) / R) / 0.8);
      }
      if (j[s + 'knee'] && j[s + 'ank'] && Number.isFinite(legLen)) {
        const hp = j[s + 'hip'], kn = j[s + 'knee'], ak = j[s + 'ank'];
        v[s + 'fx'] = (ak[0] - hip[0]) / legLen; v[s + 'up'] = clamp((floor - ak[1]) / legLen, 0, 0.6);
        const lx = hp[0] + ((kn[1] - hp[1]) / (ak[1] - hp[1] || 1)) * (ak[0] - hp[0]);          // where the line hip-ankle is at the knee's height
        v[s + 'kn'] = clamp((sd * (kn[0] - lx)) / (0.1 * legLen), -1, 1);
      }
    }
    return v;
  });
  return { rig, T, legLen, frames: out };
}

/** least squares fit of a channel with the given waves: the periods (s) and how many harmonics of each; returns the sampler `at(phase)` of one cycle */
export function fit(times, values, waves, harm = 2) {
  const basis = (t) => { const row = [1]; for (const w of waves) for (let m = 1; m <= harm; m++) row.push(Math.cos((2 * Math.PI * m * t) / w.period), Math.sin((2 * Math.PI * m * t) / w.period)); return row; };
  const rows = [], ys = [];
  times.forEach((t, i) => { if (Number.isFinite(values[i])) { rows.push(basis(t)); ys.push(values[i]); } });
  const n = 1 + waves.length * harm * 2;
  if (rows.length < n + 2) return null;
  // normal equations with a little ridge so a clip shorter than a repeat still solves
  const A = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => rows.reduce((s, r) => s + r[a] * r[b], 0) + (a === b && a > 0 ? 1e-6 * rows.length : 0))), y = Array.from({ length: n }, (_, a) => rows.reduce((s, r, i) => s + r[a] * ys[i], 0));
  for (let c = 0; c < n; c++) {                                                                     // Gauss-Jordan
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [y[c], y[p]] = [y[p], y[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; y[r] -= f * y[c]; }
  }
  const coef = y.map((v, i) => v / A[i][i]);
  const resid = Math.sqrt(rows.reduce((s, r, i) => s + (r.reduce((q, b, k) => q + b * coef[k], 0) - ys[i]) ** 2, 0) / rows.length);
  return { mean: coef[0], resid, at: (phase) => { let v = coef[0], k = 1; for (const w of waves) for (let m = 1; m <= harm; m++, k += 2) v += coef[k] * Math.cos(2 * Math.PI * m * w.h * phase) + coef[k + 1] * Math.sin(2 * Math.PI * m * w.h * phase); return v; } };
}

const ARM_CH = ['ex', 'ey', 'wx', 'wy'], LEG_CH = ['fx', 'up', 'kn'];
/** the angles of one arm from where its elbow and hand are of the shoulder (torso lengths): see the key `la` */
export function armOf(elb, wri, side, full, ear, crown) {
  const len = Math.hypot(wri[0], wri[1]), theta = Math.atan2(wri[0] * side, wri[1]) / DEG;
  const dx = wri[0] / (len || 1), dy = wri[1] / (len || 1), along = elb[0] * dx + elb[1] * dy, mx = 2 * along * dx - elb[0], my = 2 * along * dy - elb[1], pick = (px, py) => side * px + 0.4 * py;
  return [r3(theta), r3(clamp(len / full, 0.02, 1)), pick(elb[0], elb[1]) >= pick(mx, my) ? 1 : -1, r3(clamp(ear, 0, 1)), r3(clamp(crown, 0, 1))];
}

/** joints (hand-made or a pose model's) to a trace: every channel fitted with the clip's repeats and sampled `samples` times over the cycle */
export function buildTrace(input, opts) {
  const fps = opts.fps || input.fps || 10, frames = Array.isArray(input) ? fromMediaPipe(input, fps) : input.frames.map((f, i) => ({ t: f.t ?? i / fps, j: f.j })), m = measure(frames);
  const waves = opts.waves.map((w) => ({ period: w.period, h: w.h })), times = frames.map((f) => f.t), n = opts.samples || Math.max(8, opts.cycle * 8);
  const chans = {}, errors = {};
  const get = (key) => { if (!(key in chans)) { const f = fit(times, m.frames.map((fr) => fr[key]), waves, opts.harm || 2); chans[key] = f; if (f) errors[key] = r3(f.resid); } return chans[key]; };
  const rig = Object.fromEntries(Object.entries(m.rig).map(([k, v]) => [k, Number.isFinite(v) ? r3(v) : null]));
  const arm = (s, side, i) => {
    const c = Object.fromEntries(ARM_CH.map((k) => [k, get(s + k)])), full = (rig.upper || 0.5) + (rig.fore || 0.45);
    if (ARM_CH.some((k) => !c[k])) return [0, 0.5, side, 0, 0];
    const ph = i / n, ear = get(s + 'ear'), crown = get(s + 'crown');
    return armOf([c.ex.at(ph) + side * (opts.handsOut || 0) * 0.5, c.ey.at(ph)], [c.wx.at(ph) + side * (opts.handsOut || 0), c.wy.at(ph)], side, full, ear ? ear.at(ph) : 0, crown ? crown.at(ph) : 0);
  };
  const keys = [], X = get('x'), Y = get('y');
  const legs = ['l', 'r'].every((s) => LEG_CH.every((k) => get(s + k)));
  const fx0 = legs ? (get('lfx').mean + get('rfx').mean) / 2 : 0;
  for (let i = 0; i < n; i++) {
    const ph = i / n, at = (k, d = 0) => (get(k) ? get(k).at(ph) : d), key = { t: r3(ph * opts.cycle), x: r3(at('x') - X.mean), y: r3(at('y') - Y.mean), roll: r3(at('roll')), lean: r3(at('lean')), tilt: r3(at('tilt')), turn: r3(at('turn')), sl: r3(at('sl')), sr: r3(-at('sl')), la: arm('l', -1, i), ra: arm('r', 1, i) };
    if (legs) for (const [s, f] of [['l', 'll'], ['r', 'rl']]) key[f] = [r3(at(s + 'fx') - fx0), r3(at(s + 'up')), r3(at(s + 'kn'))];
    keys.push(key);
  }
  if (legs) {                                                                                       // the lowest foot of the dance is on the floor
    const low = Math.min(...keys.flatMap((k) => [k.ll[1], k.rl[1]]));
    for (const k of keys) { k.ll[1] = r3(k.ll[1] - low); k.rl[1] = r3(k.rl[1] - low); }
  }
  for (const [ch, peak] of Object.entries(opts.amp || {})) {
    const mean = keys.reduce((a, k) => a + k[ch], 0) / keys.length, big = Math.max(...keys.map((k) => Math.abs(k[ch] - mean)));
    if (big > 1e-9) for (const k of keys) k[ch] = r3(mean + ((k[ch] - mean) * peak) / big);
  }
  for (const arm of ['la', 'ra']) for (let i = 1; i < keys.length; i++) {                               // the angle carries on past 180 instead of jumping to -180
    const p = keys[i - 1][arm], q = keys[i][arm];
    while (q[0] - p[0] > 180) q[0] = r3(q[0] - 360);
    while (q[0] - p[0] < -180) q[0] = r3(q[0] + 360);
  }
  return { format: 'wavemove', version: 2, name: opts.name, title: opts.title, cycle: opts.cycle, gain: opts.gain || 1, rig, legs, keys, fx: opts.fx || {}, fitted: errors, source: { frames: frames.length, fps, waves: opts.waves } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), flag = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
  const waves = a.flatMap((x, i) => (x === '--wave' ? [a[i + 1]] : [])).map((s) => { const [p, h] = s.split(':'); return { period: Number(p), h: Number(h) }; });
  const input = JSON.parse(readFileSync(a[0], 'utf8'));
  const trace = buildTrace(input, { name: flag('name', 'dance'), title: flag('title', 'Dance'), fps: Number(flag('fps', 10)), cycle: Number(flag('cycle', 4)), waves, harm: Number(flag('harm', 2)), gain: Number(flag('gain', 1)), handsOut: Number(flag('hands-out', 0)), amp: Object.fromEntries((flag('amp', '') || '').split(',').filter(Boolean).map((p) => p.split('=')).map(([k, v]) => [k, Number(v)])), samples: flag('samples', null) ? Number(flag('samples')) : null });
  console.error('rig', JSON.stringify(trace.rig), 'legs', trace.legs, '\nfit residual (torso lengths or degrees):', JSON.stringify(trace.fitted));
  const out = flag('out', null); if (out) writeFileSync(out, JSON.stringify(trace)); else console.log(JSON.stringify(trace));
}
