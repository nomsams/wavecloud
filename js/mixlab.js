// The Mix lab (mixlab.html): look at the mix the Auto-DJ plans for two songs as automation lanes, bend, move and stretch them, listen,
// set cue points and say what was wrong. The curve model and storage are in mixedit.js; the audio chain is the player's own (dj.js Deck),
// so what you hear here is what the Auto-DJ does.
import { loadLibrary } from './library.js';
import { decodeWC } from './wcdata.js';
import { Prefs } from './store.js';
import { clamp, camelotOf, fmtTime, esc } from './util.js';
import { planMix, mixCurves, tempoAt, gridOf, gridSrc, fitSaved, ramp, logLerp, liveDrift } from './automix.js';
import { createView } from './mixview.js';
import { shiftOf, origTime, loopMix, loopDetail, loopBuffer, wavOf } from './mixloop.js';
import { partsOf, VOICE } from './mixstory.js';
import { createControls } from './mixcontrols.js';
import * as op from './mixops.js';
import { stroke, extend, drawn } from './mixdraw.js';
import { learn, myStyle, forgetStyle } from './mixlearn.js';
import { createPractice } from './mixpractice.js';
import { Deck, KEYLOCK_DELAY } from './dj.js';
import { LANES, evalPts, isFlat, editCurves, lanesFrom, normalizeEdit, savedMix, saveMix, setCue, cuesOf, cuedMix, read, write, myGrid, saveGrid, applyMyGrid, analysedMix, tapGrid, pairKey } from './mixedit.js';
import { VERSION } from './changelog.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const COLOR = { o: '#ff8a3d', n: '#3dc7ee', '': '#b8e062' };
const TITLE = 13;                                                  // height of the title strip of a clip (px)
const TAGS = ['bass too early', 'bass too late', 'too short', 'too long', 'starts too early', 'starts too late', 'off beat', 'keys clash', 'voices clash', 'B too loud', 'A too loud', 'energy drops', 'wrong cue point'];

const S = {
  tracks: [], A: null, B: null, a: null, b: null, plan: null, layout: null, lanes: null, auto: null, autoLayout: '',
  view: [-8, 40], hover: null, base: '', compare: null, sel: null, open: new Set(), history: [], redo: [], cursor: -4, notes: [], rating: '', tags: new Set(), detail: new Map(),
};
const mute = [false, false], solo = [false, false];
const coarse = matchMedia('(pointer: coarse)').matches;
const narrow = matchMedia('(max-width: 640px)');
let view = null, controls = null;                                  // what the Auto-DJ is doing (mixview.js) and the ways to change it (mixcontrols.js)

// ---------------------------------------------------------------- loops
// S.RA / S.RB are the two songs. S.A / S.B, S.a / S.b and S.det() are what the timeline shows: with a loop in the mix, the song with the
// passes put in (mixloop.js).
const real = (side) => (side === 'A' ? S.RA : S.RB);
const loopOf = (side) => S.layout?.['loop' + side] || null;
const looked = new Map();
const once = (key, make) => { if (!looked.has(key)) { looked.set(key, make()); if (looked.size > 12) looked.delete(looked.keys().next().value); } return looked.get(key); };
const loopKey = (l) => (l ? [l.from, l.len, l.n].join(',') : '');
function relook() {
  if (!S.layout) return;
  for (const side of ['A', 'B']) {
    const t = real(side), loop = loopOf(side), mix = cuedMix(t);
    S[side] = loop ? { ...t, duration: t.duration + shiftOf(loop) } : t;
    S[side.toLowerCase()] = loop ? once(['mix', t.id, loopKey(loop), mix.bpm, mix.bar0, mix.out, mix.intro].join('|'), () => loopMix(mix, loop, t.duration)) : mix;
  }
}
S.det = (side) => {
  const t = real(side), det = S.detail.get(t.id), loop = loopOf(side);
  return det && loop ? once(['det', t.id, loopKey(loop)].join('|'), () => loopDetail(det, loop)) : det;
};

// ---------------------------------------------------------------- the time axis: x = bars since the mix started (bars of A)
const synced = () => !!S.layout.synced;
const barSec = () => (synced() ? S.layout.U * S.layout.gA.P : S.layout.bar);
const timeA = (x) => op.timeA(S.layout, x);
const timeB = (x) => op.timeB(S.layout, x);
/** where B has to play while the mix is previewed: on the real beats of both songs, like the Auto-DJ does it */
function wantPreviewB(x) {
  const l = S.layout;
  if (!l.synced) return timeB(x);
  const ta = timeA(x), real = x - liveDrift(S.A.mix, l.gA, 'out', ta, S.A.duration) / (l.U * l.gA.P), tb = timeB(real);
  return tb + liveDrift(S.B.mix, l.gB, 'in', tb, S.B.duration);
}
const barOfA = (t) => op.barOfA(S.layout, t);
const barOfB = (t) => op.barOfB(S.layout, t);
const tempoOf = (x) => (synced() ? evalPts(S.lanes.tempo, x) : S.a.bpm);

/** first and last bar of the mix: where the knob lanes begin and end */
const extent = () => op.extentOf(S.lanes);

// ---------------------------------------------------------------- planning
const energies = () => S.tracks.map((t) => t.mix.energy);
function energyOf(t) { const e = energies(), lo = Math.min(...e), hi = Math.max(...e); return ((t.mix?.energy ?? lo) - lo) / (hi - lo || 1); }

function planPair(A, B) {
  const a = cuedMix(A), env = (now) => ({ now: Math.max(0, now), dur: A.duration, rA: 1, mode: 'full', length: Prefs.get('djLength') || 'normal', energyOf, trimA: 1, loops: false, slam: true, noSaved: true, detA: S.detail.get(A.id), detB: S.detail.get(B.id) });
  let pl = planMix(env((a.out || A.duration) - 120), A, B);
  if (pl.synced && a.wp) { const near = planMix(env(pl.startA - 20), A, B); if (near.synced) pl = near; }     // a wandering tempo has a local grid: the one near the mix, as in the player
  return pl;
}

/** the plan as a time layout plus lanes */
function fromPlan(pl, a, b) {
  let layout, sample, tempo, to, pre = 0, keep;
  if (pl.synced) {
    layout = { synced: true, type: pl.type, srcA: gridSrc(a), srcB: gridSrc(b), nA0: pl.nA0, nB0: pl.nB0, startA: pl.startA, cueB: pl.cueB, L: pl.L, sw: pl.sw, U: pl.U || a.mt || 4, f2: pl.f2, k: pl.k, gA: pl.gA, gB: pl.gB, T0: pl.T0, T1: pl.T1, trimB: pl.trimB, bpmA: a.bpm, bpmB: b.bpm };
    sample = (x) => mixCurves(pl, x, clamp(x / pl.L, 0, 1));
    tempo = (x) => tempoAt(pl, x);
    to = pl.L; pre = pl.glide ? pl.pre : 0;
    keep = pl.rec ? [pl.rec.X, pl.rec.X + pl.rec.S2, pl.sw] : [pl.sw];
  } else {
    const U = a.mt || 4, bar = U * gridOf(a, 'out').P, brake = pl.type === 'brake';
    const D = brake ? pl.brakeT + 0.7 : pl.D, delay = brake ? pl.brakeT - 0.06 : 0;
    layout = { synced: false, type: pl.type, slam: !!pl.slam, brakeT: pl.brakeT || 0, startA: pl.startA, cueB: pl.cueB, rB: pl.rB || 1, bar, delay, L: D / bar, sw: delay / bar, U, trimB: pl.trimB };
    sample = brake ? (x) => {
      const t = x * bar, u = clamp(t / pl.brakeT, 0, 1);
      const vol = pl.slam ? 1 - ramp(t, pl.brakeT - 0.04, pl.brakeT + 0.03) : 1 - ramp(t, pl.brakeT - 0.2, pl.brakeT + 0.3);
      return { o: { vol, lp: logLerp(20000, pl.slam ? 1600 : 2200, ramp(u, pl.slam ? 0.25 : 0, 1)) }, n: { vol: t >= delay ? 1 : 0 }, echo: !!pl.slam && t >= pl.brakeT * 0.45 && t < pl.brakeT + 0.1 };
    } : (x) => mixCurves(pl, 0, clamp((x * bar) / D, 0, 1));
    tempo = () => a.bpm;
    to = layout.L; keep = [layout.sw];
  }
  return { layout, lanes: lanesFrom({ to, pre, sample, tempo, trimB: layout.trimB || 1, keep }) };
}

/** (re)plan the current pair. fresh = ignore a saved version; keep = leave the view and what is playing as they are */
function load(fresh = false, keep = false) {
  if (!keep) stop();
  const A = S.RA, B = S.RB;
  S.A = A; S.B = B; S.a = cuedMix(A); S.b = cuedMix(B);
  S.plan = planPair(A, B);
  const auto = fromPlan(S.plan, S.a, S.b);
  const mine = fresh ? null : fitSaved(savedMix(A, B), S.a, S.b);
  const use = mine ? { layout: { ...mine.layout, synced: true }, lanes: mine.lanes } : auto;
  S.layout = clone(use.layout); S.lanes = clone(use.lanes); S.auto = auto.lanes; S.autoLayout = JSON.stringify(auto.layout);
  S.mine = !!mine;
  S.sel = null; S.history = []; S.redo = []; S.compare = null;
  S.base = snap();
  // changes you made to this pair and did not save are still here
  const draft = fresh ? null : (read('drafts') || {})[pairKey(A, B)];
  const kept = draft && (draft.layout.synced ? fitSaved(draft, S.a, S.b) : !S.layout.synced && draft.layout.type === S.layout.type ? draft : null);
  if (fresh) dropDraft();
  else if (kept) { S.history = [S.base]; S.layout = clone({ ...kept.layout, synced: !!draft.layout.synced }); S.lanes = clone(kept.lanes); }
  relook();
  S.open = new Set([...(keep ? S.open : []), ...LANES.filter((l) => !isFlat(S.lanes[l.id])).map((l) => l.id)]);
  const [lo, hi] = extent();
  if (!keep) { S.cursor = lo - 4; S.view = [lo - 6, hi + 6]; }
  buildLanes();
  summary();
  drawAll();
  inspect();
  paintGrids();
  loadAudio();
  if (kept) tell('Your unsaved changes to this pair are back. “Plan again” throws them away.');
}

function summary() {
  relook();
  const l = S.layout;
  paintLoop();
  view.paintPlan();
  view.tell();
  controls.paint();
  $('#compare').disabled = !S.compare && !differs();
  $('#compare').textContent = S.compare ? 'Back to yours' : 'Hear Auto-DJ’s';
  $('#useMix').disabled = !l.synced;
  $('#useMix').title = l.synced ? 'The Auto-DJ plays this pair the way it looks here' : 'Only beat-matched mixes can be saved for the Auto-DJ. Your feedback still counts.';
  $('#forgetMix').disabled = !savedMix(S.A, S.B);
  $('#cueResetA').disabled = cuesOf(S.A)?.out == null;
  $('#cueResetB').disabled = cuesOf(S.B)?.intro == null;
  const s = myStyle();
  $('#styleInfo').textContent = s ? `Learned: ${Math.round(s.pre)} bars before the swap and ${Math.round(s.post)} after, from ${s.from || 'your example'}.` : 'It has not learned anything yet.';
  $('#forgetStyle').disabled = !s;
}

// ---------------------------------------------------------------- history
const clone = (v) => JSON.parse(JSON.stringify(v));
const snap = () => JSON.stringify({ layout: S.layout, lanes: S.lanes });
function remember(before) {
  if (before === snap()) return;
  if (S.compare) { S.history.push(S.compare); S.compare = null; }           // you changed the Auto-DJ's version: yours is one more Undo away
  S.history.push(before);
  if (S.history.length > 100) S.history.shift();
  S.redo = [];
}
function travel(from, to) {
  if (!from.length) { tell(from === S.history ? 'Nothing to undo.' : 'Nothing to redo.', false); return; }
  tell(from === S.history ? 'Took back the last change.' : 'Done again.');
  to.push(snap());
  const v = JSON.parse(from.pop());
  S.layout = v.layout; S.lanes = v.lanes; S.sel = null; S.compare = null;
  keepInView();
  changed();
  replay();
}
function changed() { keepDraft(); summary(); drawAll(); inspect(); markRows(); }
const isChanged = (id) => JSON.stringify(S.lanes[id]) !== JSON.stringify(S.auto[id]);
const differs = () => LANES.some((l) => isChanged(l.id)) || JSON.stringify(S.layout) !== S.autoLayout;

// ---------------------------------------------------------------- drafts: what you changed is kept per pair, so that nothing is lost by looking at another one
function writeDraft(value) {
  const all = read('drafts') || {}, key = pairKey(S.A, S.B);
  if (!value && !all[key]) return;
  const next = { ...all };
  if (value) next[key] = value; else delete next[key];
  for (const k of Object.keys(next).sort((x, y) => next[y].at - next[x].at).slice(30)) delete next[k];
  write('drafts', next);
}
const dropDraft = () => writeDraft(null);
function keepDraft() { if (!S.compare) writeDraft(snap() === S.base ? null : { ...clone({ layout: S.layout, lanes: S.lanes }), at: Date.now() }); }

// ---------------------------------------------------------------- changes to the whole mix (buttons, typed requests, dragging)
function tell(text, ok = true) {
  const el = $('#reply');
  el.textContent = text; el.dataset.text = text;
  el.classList.toggle('bad', !ok);
  toast(text, ok);
}
/** the same message next to your thumb, when the reply line at the top is out of sight */
let toastTimer = 0;
function toast(text, ok = true) {
  const el = $('#barSay'), r = $('#reply').getBoundingClientRect();
  clearTimeout(toastTimer);
  el.hidden = !text || (r.height > 0 && r.bottom > 0 && r.top < innerHeight - 80);
  el.textContent = text;
  el.classList.toggle('bad', !ok);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}
function keepInView() {
  const [lo, hi] = extent(), span = S.view[1] - S.view[0];
  if (lo < S.view[0] + span * 0.02 || hi > S.view[1] - span * 0.02) S.view = [lo - 6, hi + 6];
}
const replay = () => { if (preview.playing && !preview.check) play(S.playX ?? S.cursor); };
function commit(before, say) {
  S.sel = null;
  remember(before); keepInView(); changed(); replay();
  if (say) tell(say);
}
/** put the result of an operation (mixops.js) on the page. moved: the mix slid along song A, so A stays where it is on the screen */
function apply(r, { moved = false } = {}) {
  if (!r.edit) { tell(r.say, false); return false; }
  const before = snap(), [lo0] = extent();
  S.layout = r.edit.layout; S.lanes = r.edit.lanes;
  if (moved) S.view = [S.view[0] - r.done, S.view[1] - r.done];
  const [lo1] = extent();
  if (S.cursor < lo0) S.cursor = Math.round((lo1 - (lo0 - S.cursor)) * 1000) / 1000;       // a cursor before the mix stays as far before it
  commit(before, r.say);
  return true;
}
function compare() {
  if (S.compare) {
    const v = JSON.parse(S.compare);
    S.compare = null; S.layout = v.layout; S.lanes = v.lanes;
    tell('Back to your version.');
  } else if (differs()) {
    S.compare = snap(); S.layout = JSON.parse(S.autoLayout); S.lanes = clone(S.auto);
    tell('This is the Auto-DJ’s own version. Press again for yours.');
  } else return;
  S.sel = null; keepInView(); changed(); replay();
}
function listen(from) {
  const [lo] = extent();
  S.cursor = from === 'start' ? lo - 2 : from === 'swap' ? S.layout.sw - 2 : S.cursor;
  drawRuler();
  play(S.cursor);
}

/** the moment the "now" strip talks about: what plays, else where the pointer is, else the cursor */
const moment = () => S.playX ?? S.hover ?? S.cursor;
function showMoment() {
  view.now(moment(), S.playX != null ? 'Playing' : S.hover != null ? 'At the pointer' : 'At the cursor');
  view.draw(S.playX ?? S.cursor);
}

// ---------------------------------------------------------------- canvases
function fit(cv) {
  const w = cv.clientWidth, h = Number(cv.dataset.h), r = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); cv.style.height = h + 'px'; }
  const g = cv.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}
const px = (x, w) => ((x - S.view[0]) / (S.view[1] - S.view[0])) * w;
const barAt = (p, w) => S.view[0] + (p / w) * (S.view[1] - S.view[0]);
const vline = (g, x, h, color, width = 1) => { g.fillStyle = color; g.fillRect(Math.round(x) - width / 2, 0, width, h); };

function grid(g, w, h) {
  const per = w / (S.view[1] - S.view[0]), [lo, hi] = extent();
  g.fillStyle = 'rgba(255,255,255,.035)';
  g.fillRect(px(lo, w), 0, px(hi, w) - px(lo, w), h);                        // the mix itself
  const step = per > 7 ? 1 : 4;
  for (let b = Math.ceil(S.view[0] / step) * step; b <= S.view[1]; b += step) {
    vline(g, px(b, w), h, b % 4 === 0 ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.06)');
    if (per > 70) for (let q = 1; q < S.layout.U; q++) vline(g, px(b + q / S.layout.U, w), h, 'rgba(255,255,255,.03)');
  }
  vline(g, px(S.layout.sw, w), h, 'rgba(255,213,74,.55)', 1.5);
  for (const side of ['A', 'B']) {
    const loop = loopOf(side);
    if (loop) for (let k = 0; k <= loop.n; k++) vline(g, px((side === 'A' ? barOfA : barOfB)(loop.from + k * loop.len), w), h, 'rgba(255,111,165,.4)');
  }
}

function flag(g, x, y, text, color, side = 1) {
  g.font = '600 10px system-ui, sans-serif';
  const tw = g.measureText(text).width + 8, left = side > 0 ? x : x - tw;
  g.fillStyle = color; g.fillRect(left, y, tw, 13); g.fillRect(x - 0.75, y, 1.5, 200);
  g.fillStyle = '#10131a'; g.fillText(text, left + 4, y + 10);
}

function drawRuler() {
  const { g, w, h } = fit($('#ruler'));
  const per = w / (S.view[1] - S.view[0]), step = per > 34 ? 1 : per > 10 ? 4 : 8, [lo, hi] = extent();
  grid(g, w, h);
  g.fillStyle = '#98a0ad'; g.font = '10px system-ui, sans-serif';
  for (let b = Math.ceil(S.view[0] / step) * step; b <= S.view[1]; b += step) g.fillText(String(b), px(b, w) + 2, h - 4);
  flag(g, px(lo, w), 2, 'START', '#b8e062');
  // an END close to the swap: the two flags point away from each other, or END goes a row down when START leaves no room for that
  const xs = px(S.layout.sw, w), near = px(hi, w) - xs < 66, left = near && xs - px(lo, w) >= 76;
  flag(g, xs, 2, 'SWAP', '#ffd54a', left ? -1 : 1);
  flag(g, px(hi, w), near && !left ? 15 : 2, 'END', '#98a0ad', near ? 1 : -1);
  for (const n of S.notes) flag(g, px(n.x, w), 16, '✎', '#ff6fa5');
  g.fillStyle = '#fff'; const c = px(S.cursor, w);
  g.beginPath(); g.moveTo(c - 5, h); g.lineTo(c + 5, h); g.lineTo(c, h - 8); g.fill();
}

function drawWave(side) {
  const A = side === 'A', { g, w, h } = fit($('#wave' + side));
  const m = A ? S.a : S.b, track = A ? S.A : S.B, time = A ? timeA : timeB, barOf = A ? barOfA : barOfB;
  grid(g, w, h);
  const det = S.det(side), dur = track.duration, mid = (h - 12) / 2;
  if (det) {
    const d = det.data, n = det.cols, ps = det.perSec;
    for (let p = 0; p < w; p++) {
      const t0 = time(barAt(p, w)), t1 = time(barAt(p + 1, w));
      if (t1 < 0 || t0 > dur) continue;
      const i0 = clamp(Math.floor(t0 * ps), 0, n - 1), i1 = clamp(Math.ceil(t1 * ps), i0 + 1, n);
      let lo = 0, md = 0, hg = 0;
      for (let i = i0; i < i1; i++) { if (d[i * 4 + 1] > lo) lo = d[i * 4 + 1]; if (d[i * 4 + 2] > md) md = d[i * 4 + 2]; if (d[i * 4 + 3] > hg) hg = d[i * 4 + 3]; }
      for (const [v, color] of [[lo, '#ff5a36'], [md, '#46d17a'], [hg, '#e8f4ff']]) { const s = (v / 255) * mid * (color === '#e8f4ff' ? 0.6 : color === '#46d17a' ? 0.8 : 1); g.fillStyle = color; g.fillRect(p, mid - s, 1, s * 2); }
    }
  } else { g.fillStyle = '#98a0ad'; g.fillText('loading waveform…', 8, mid); }
  // the parts of the song, and where somebody sings
  for (const part of partsOf(m, dur)) {
    const x0 = px(barOf(part.from), w), x1 = px(barOf(part.to), w);
    if (x1 < 0 || x0 > w) continue;
    g.fillStyle = part.color; g.fillRect(x0, h - 12, x1 - x0 - 1, 12);
    g.fillStyle = '#fff'; g.font = '9px system-ui, sans-serif'; if (x1 - x0 > 34) g.fillText(part.name, Math.max(x0, 0) + 3, h - 3);
  }
  if (m.vx) for (let s = 0; s < m.vx.length; s++) if (m.vx.charCodeAt(s) - 48 >= 4) { g.fillStyle = VOICE; g.fillRect(px(barOf(s), w), h - 15, Math.max(1, px(barOf(s + 1), w) - px(barOf(s), w)), 3); }
  const loop = loopOf(side);
  if (loop) for (let k = 0; k < loop.n; k++) {                         // the passes of the loop
    const x0 = px(barOf(loop.from + k * loop.len), w), x1 = px(barOf(loop.from + (k + 1) * loop.len), w);
    g.fillStyle = k % 2 ? 'rgba(255,111,165,.14)' : 'rgba(255,111,165,.26)'; g.fillRect(x0, 0, x1 - x0, h - 15);
    g.fillStyle = '#ff6fa5'; g.fillRect(x0, 0, 1.5, h - 15);
    if (k === loop.n - 1) g.fillRect(x1 - 1.5, 0, 1.5, h - 15);
    g.font = '700 10px system-ui, sans-serif';
    const label = k ? String(k + 1) : 'LOOP';
    if (x1 - x0 > 20) { g.fillRect(x0, 0, g.measureText(label).width + 8, 13); g.fillStyle = '#14151a'; g.fillText(label, x0 + 4, 10); }
  }
  // the beat grid of this song (yellow = beat 1)
  const gr = songGrid(side), U = m.mt || 4, perBeat = (gr.P / (time(1) - time(0))) * (w / (S.view[1] - S.view[0]));
  if (perBeat * U > 14) {
    for (let k = Math.ceil((time(S.view[0]) - gr.o) / gr.P); gr.o + k * gr.P <= time(S.view[1]); k++) {
      const one = ((k % U) + U) % U === 0;
      if (one || perBeat > 12) { g.fillStyle = one ? 'rgba(255,213,74,.7)' : 'rgba(255,255,255,.3)'; g.fillRect(Math.round(px(barOf(gr.o + k * gr.P), w)), 0, 1, h - 15); }
    }
  }
  // before the first and after the last second there is nothing
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.fillRect(0, 0, Math.max(0, px(barOf(0), w)), h);
  const end = px(barOf(dur), w); if (end < w) g.fillRect(end, 0, w - end, h);
  // the drops the analysis found
  for (const t of m.drops || []) {
    const p = px(barOf(t), w);
    if (p < -30 || p > w) continue;
    g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(p - 0.5, 16, 1, h - 31);
    g.beginPath(); g.moveTo(p - 5, 16); g.lineTo(p + 5, 16); g.lineTo(p, 24); g.fill();
    g.font = '600 9px system-ui, sans-serif'; g.fillText('DROP', p + 6, 24);
  }
  const cue = A ? m.out : m.intro, own = cuesOf(track)?.[A ? 'out' : 'intro'] != null;
  if (cue != null) flag(g, px(barOf(cue), w), 2, (A ? 'OUT' : 'IN') + (own ? ' (yours)' : ''), own ? '#ffd54a' : COLOR[A ? 'o' : 'n']);
  $('#time' + side).textContent = fmtTime(clamp(time(S.cursor), 0, dur));
}

// ---------------------------------------------------------------- lanes
function range(lane) {
  if (lane.k !== 'tempo') return [lane.min, lane.max];
  const v = [...[...S.lanes.tempo, ...S.auto.tempo].map((p) => p.v), S.a.bpm, synced() ? S.layout.T1 : S.b.bpm];
  return [Math.floor(Math.min(...v) - 3), Math.ceil(Math.max(...v) + 3)];
}
const laneHeight = (lane) => (!S.open.has(lane.id) ? 20 : lane.k === 'echo' ? (S.draw ? 60 : 46) : lane.k === 'tempo' ? 76 : S.draw ? 132 : 88);
const yOf = (lane, v, h) => { const [lo, hi] = range(lane); return TITLE + 5 + (1 - (v - lo) / (hi - lo)) * (h - TITLE - 10); };
const vOf = (lane, y, h) => { const [lo, hi] = range(lane); return clamp(lo + (1 - (y - TITLE - 5) / (h - TITLE - 10)) * (hi - lo), lo, hi); };
const show = (lane, v) => (lane.k === 'tempo' ? v.toFixed(1) + ' BPM' : lane.k === 'echo' ? (v > 0.5 ? 'on' : 'off') : lane.k === 'hp' || lane.k === 'lp' ? Math.round(20 * Math.pow(1000, v)) + ' Hz' : Math.round(v * 100) + ' %');

function buildLanes() {
  const box = $('#lanes');
  box.innerHTML = '';
  for (const lane of LANES) {
    const row = document.createElement('div');
    row.className = 'row lane ' + lane.deck;
    row.dataset.id = lane.id;
    row.innerHTML = `<div class="lab" title="Show or hide"><i></i>${lane.label}</div><canvas></canvas>`;
    row.querySelector('.lab').addEventListener('click', () => { if (S.open.has(lane.id)) S.open.delete(lane.id); else S.open.add(lane.id); drawLane(lane); });
    box.appendChild(row);
    wireLane(lane, row.querySelector('canvas'));
  }
  markRows();
}
const rowOf = (id) => $(`.lane[data-id="${id}"]`);
function markRows() {
  for (const lane of LANES) {
    const row = rowOf(lane.id);
    row.classList.toggle('flat', isFlat(S.lanes[lane.id]));
    row.classList.toggle('changed', isChanged(lane.id));
  }
}

function curve(g, lane, pts, w, h) {
  g.beginPath();
  for (let p = 0; p <= w; p += 1.5) { const y = yOf(lane, evalPts(pts, barAt(p, w)), h); if (p) g.lineTo(p, y); else g.moveTo(p, y); }
  g.stroke();
}
const handleAt = (lane, pts, i, w, h) => { const x = (pts[i].x + pts[i + 1].x) / 2; return [px(x, w), yOf(lane, evalPts(pts, x), h)]; };
const hasHandle = (pts, i, w) => Math.abs(pts[i].v - pts[i + 1].v) > 1e-4 && px(pts[i + 1].x, w) - px(pts[i].x, w) > 18;

function drawLane(lane) {
  const cv = rowOf(lane.id).querySelector('canvas');
  cv.dataset.h = laneHeight(lane);
  const { g, w, h } = fit(cv), pts = S.lanes[lane.id], open = S.open.has(lane.id), color = COLOR[lane.deck];
  grid(g, w, h);
  const x0 = px(pts[0].x, w), x1 = px(pts[pts.length - 1].x, w);
  if (!open) { g.fillStyle = color + '55'; if (!isFlat(pts)) g.fillRect(x0, 7, x1 - x0, 6); g.fillStyle = '#98a0ad'; g.font = '10px system-ui, sans-serif'; g.fillText(isFlat(pts) ? 'stays at ' + show(lane, pts[0].v) : '', 8, 14); return; }
  const loop = lane.deck && loopOf(lane.deck === 'o' ? 'A' : 'B');
  if (loop) { const barOf = lane.deck === 'o' ? barOfA : barOfB, a = px(barOf(loop.from), w); g.fillStyle = 'rgba(255,111,165,.12)'; g.fillRect(a, TITLE, px(barOf(loop.from + loop.len * loop.n), w) - a, h); }
  g.fillStyle = color + 'cc'; g.fillRect(x0, 0, Math.max(8, x1 - x0), TITLE);
  g.fillStyle = '#10131a'; g.font = '600 10px system-ui, sans-serif'; g.fillText(lane.label, Math.max(x0, 0) + 4, 10);
  // reference lines: 100 % for the knobs
  if (lane.k !== 'tempo' && lane.max > 1) { g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, Math.round(yOf(lane, 1, h)), w, 1); }
  // the other song's curve of the same knob, and what the Auto-DJ had planned
  const other = LANES.find((l) => l.k === lane.k && l.deck && l.deck !== lane.deck);
  g.lineWidth = 1;
  if (other && lane.k !== 'echo') { g.strokeStyle = COLOR[other.deck] + '66'; g.setLineDash([5, 4]); curve(g, lane, S.lanes[other.id], w, h); }
  if (isChanged(lane.id)) { g.strokeStyle = 'rgba(255,255,255,.45)'; g.setLineDash([2, 3]); curve(g, lane, S.auto[lane.id], w, h); }
  g.setLineDash([]);
  g.beginPath(); g.moveTo(x0, h);
  for (let p = x0; p < x1; p += 1.5) g.lineTo(p, yOf(lane, evalPts(pts, barAt(p, w)), h));
  g.lineTo(x1, yOf(lane, pts[pts.length - 1].v, h)); g.lineTo(x1, h); g.closePath();
  g.fillStyle = color + '2e'; g.fill();
  if (lane.k === 'tempo') {                                            // the own tempo of both songs, and who plays the curve when
    g.font = '600 10px system-ui, sans-serif';
    for (const [deck, bpm, name] of [['o', S.a.bpm, 'A'], ['n', synced() ? S.layout.T1 : S.b.bpm, 'B']]) {
      const y = yOf(lane, bpm, h);
      g.strokeStyle = COLOR[deck]; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.setLineDash([]);
      g.fillStyle = COLOR[deck]; g.fillText(`${name} on its own ${bpm.toFixed(1)}`, name === 'A' ? 6 : 118, h - 3);
    }
    const from = px(bStart(), w), to = px(extent()[1], w);
    for (const [a, b, c] of [[0, from, COLOR.o], [from, to, COLOR['']], [to, w, COLOR.n]]) {
      if (b <= a) continue;
      g.save(); g.beginPath(); g.rect(a, 0, b - a, h); g.clip(); g.strokeStyle = c; g.lineWidth = 2.5; curve(g, lane, pts, w, h); g.restore();
    }
  } else { g.strokeStyle = color; g.lineWidth = 2; curve(g, lane, pts, w, h); }
  g.lineWidth = 1.5;
  for (let i = 0; i < pts.length; i++) {
    const sel = S.sel && S.sel.lane === lane.id && S.sel.i === i;
    if (i + 1 < pts.length && hasHandle(pts, i, w)) { const [hx, hy] = handleAt(lane, pts, i, w, h); g.beginPath(); g.arc(hx, hy, 3.5, 0, 7); g.strokeStyle = sel && S.sel.seg ? '#fff' : color; g.fillStyle = '#1b1e25'; g.fill(); g.stroke(); }
    g.beginPath(); g.arc(px(pts[i].x, w), yOf(lane, pts[i].v, h), (sel && !S.sel.seg ? 6 : 4.5) + (coarse ? 1.5 : 0), 0, 7); g.fillStyle = sel && !S.sel.seg ? '#fff' : color; g.fill();
  }
}

function drawAll() {
  if (!S.layout) return;
  relook();
  paintBpm(S.playX ?? S.cursor);
  drawRuler(); drawWave('A'); drawWave('B');
  for (const lane of LANES) drawLane(lane);
  head(S.playX ?? S.cursor);
  showMoment();
}

function head(x) {
  const el = $('#playhead'), cv = $('#ruler'), p = px(x, cv.clientWidth);
  el.style.display = p >= 0 && p <= cv.clientWidth ? 'block' : 'none';
  el.style.left = cv.offsetLeft + p + 'px';
}

// ---------------------------------------------------------------- editing
const snapStep = () => Number($('#snap').value);
/** Shift or Ctrl held: fine movement (five times finer, and nothing snaps) */
const isFine = (ev) => !!(ev && (ev.shiftKey || ev.ctrlKey || ev.metaKey));
const snapped = (x, ev) => { const fine = isFine(ev), s = fine ? 0 : snapStep(); return s ? Math.round(x / s) * s : Math.round(x * (fine ? 1000 : 100)) / (fine ? 1000 : 100); };
/** where a drag is: it goes with the pointer, but five times slower while Shift or Ctrl is held (pressed or let go at any moment) */
function steady(ev, x = ev.clientX, y = ev.clientY) {
  let lx = ev.clientX, ly = ev.clientY;
  return (e) => { const k = isFine(e) ? 0.2 : 1; x += (e.clientX - lx) * k; y += (e.clientY - ly) * k; lx = e.clientX; ly = e.clientY; return { x, y }; };
}

/** the lanes a move or stretch of `lane` acts on */
const group = (lane) => {
  const mode = $('#link').value;
  return mode === 'all' ? LANES.map((l) => l.id) : mode === 'deck' && lane.deck ? LANES.filter((l) => l.deck === lane.deck).map((l) => l.id) : [lane.id];
};

/** apply x -> f(x) to the points of some lanes (and to the swap when it is the whole mix, or all of B) */
function remap(ids, from, f) {
  for (const id of ids) S.lanes[id] = from.lanes[id].map((p) => ({ ...p, x: Math.round(f(p.x) * 1000) / 1000 }));
  if (ids.length === LANES.length || (ids.length > 1 && ids.includes('volB'))) S.layout.sw = Math.round(f(from.layout.sw) * 1000) / 1000;
}

function addPoint(lane, x, v) {
  const pts = S.lanes[lane.id];
  let i = pts.findIndex((p) => p.x > x);
  if (i < 0) i = pts.length;
  if (pts.some((p) => Math.abs(p.x - x) < 0.02)) return;
  const prev = pts[i - 1];
  pts.splice(i, 0, { x, v: lane.k === 'echo' ? (v > 0.5 ? 1 : 0) : v, c: 0, s: lane.k === 'echo' ? 'h' : prev ? prev.s : 'c' });
  S.sel = { lane: lane.id, i };
  S.open.add(lane.id);
}
function removePoint(lane, i) {
  const pts = S.lanes[lane.id];
  if (pts.length <= 2) return;
  pts.splice(i, 1);
  S.sel = null;
}

function hit(lane, cv, ev) {
  const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, w = r.width, h = r.height, pts = S.lanes[lane.id];
  const reach = ev.pointerType === 'touch' ? 22 : 9;
  const x0 = px(pts[0].x, w), x1 = px(pts[pts.length - 1].x, w);
  const out = { mx, my, w, h, x: barAt(mx, w) };
  let near = -1, best = reach;                                       // the nearest point, not the first one in reach
  for (let i = 0; i < pts.length; i++) { const d = Math.hypot(px(pts[i].x, w) - mx, yOf(lane, pts[i].v, h) - my); if (d <= best) { near = i; best = d; } }
  if (near >= 0) return { ...out, what: 'point', i: near };
  for (let i = 0; i + 1 < pts.length; i++) if (hasHandle(pts, i, w)) { const [hx, hy] = handleAt(lane, pts, i, w, h); if (Math.hypot(hx - mx, hy - my) <= reach) return { ...out, what: 'ring', i }; }
  if (my <= TITLE + 2 && mx >= x0 - reach && mx <= x1 + reach) return { ...out, what: Math.abs(mx - x0) <= reach ? 'left' : Math.abs(mx - x1) <= reach ? 'right' : 'move' };
  return { ...out, what: 'empty' };
}

// ---- one finger at a time on the timeline: whatever it is doing can be called off when a second one arrives (pinch to zoom)
let gesture = null;                                                 // { cancel() }
let frame = 0, told = 0;
/** redraw once per screen refresh while something is dragged; the story and the estimate are heavier and follow a few times a second */
function live(work) {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    work();
    const t = performance.now();
    if (t - told > 160) { told = t; view.tell(); showMoment(); inspect(); }
  });
}
const noFrame = () => { cancelAnimationFrame(frame); frame = 0; };

/** the value under your finger, above it where you can see it */
function bubble(ev, text) {
  const el = $('#bubble');
  el.hidden = !text;
  if (!text) return;
  el.textContent = text;
  const half = el.offsetWidth / 2 + 4;
  el.style.left = clamp(ev.clientX, half, innerWidth - half) + 'px';
  el.style.top = Math.max(34, ev.clientY - (ev.pointerType === 'touch' ? 56 : 18)) + 'px';
}
const barName = (x) => 'bar ' + Math.round(x * 4) / 4;

const drawable = (lane) => S.draw && lane.k !== 'tempo' && S.open.has(lane.id);

function wireLane(lane, cv) {
  let drag = null, lastTap = 0;
  // a finger on something that can be dragged, or one that draws, must not scroll the page
  cv.addEventListener('touchstart', (ev) => {
    if (ev.touches.length !== 1 || !S.open.has(lane.id)) return;
    const t = ev.touches[0];
    if (drawable(lane) || hit(lane, cv, { clientX: t.clientX, clientY: t.clientY, pointerType: 'touch' }).what !== 'empty') ev.preventDefault();
  }, { passive: false });
  const at2 = (ev, r) => [barAt(ev.clientX - r.left, r.width), vOf(lane, ev.clientY - r.top, r.height)];
  const finish = (cancelled) => {
    const d = drag;
    if (!d) return;
    drag = null; gesture = null; noFrame(); bubble(null);
    if (d.what === 'pan') return;
    if (cancelled) { const v = JSON.parse(d.before); S.layout = v.layout; S.lanes = v.lanes; S.sel = null; drawAll(); return; }
    if (d.what === 'draw') {
      const r = drawn(d.base, d.s, lane, d.opts);
      S.lanes[lane.id] = r ? r.pts : d.base;
      if (r) tell(`Drew ${lane.label} from ${barName(r.from)} to ${barName(r.to)}.`);
    }
    remember(d.before); changed();
  };
  cv.addEventListener('pointerdown', (ev) => {
    if (ev.button || gesture || !ev.isPrimary) return;
    const open = S.open.has(lane.id), r = cv.getBoundingClientRect();
    if (open) S.lastLane = lane.id;
    const cancel = { cancel: () => finish(true) };
    if (drawable(lane)) {
      cv.setPointerCapture(ev.pointerId);
      const [lo, hi] = extent(), s = stroke(Math.max(1 / 32, ((S.view[1] - S.view[0]) / r.width) * 2));
      S.sel = null;
      drag = { what: 'draw', s, base: clone(S.lanes[lane.id]), before: snap(), opts: { snap: isFine(ev) ? 0 : snapStep(), edges: [lo, S.layout.sw, hi] }, follow: steady(ev) };
      extend(s, ...at2(ev, r));
      gesture = cancel;
      return;
    }
    const at = open ? hit(lane, cv, ev) : { what: 'empty' };
    cv.setPointerCapture(ev.pointerId);
    if (at.what === 'empty') {                                        // a swipe scrolls the timeline, a tap adds or lets go
      drag = { what: 'pan', cx: ev.clientX, cy: ev.clientY, view: [...S.view], moved: false, at };
      gesture = cancel;
      return;
    }
    const ids = at.what === 'point' || at.what === 'ring' ? [lane.id] : group(lane);
    // the end you grab moves, the other end stays: of everything that moves with it
    const own = S.lanes[lane.id], e0 = own[0].x, e1 = own[own.length - 1].x, [m0, m1] = ids.length > 1 ? op.extentOf(Object.fromEntries(ids.map((id) => [id, S.lanes[id]]))) : [e0, e1];
    // a point is taken where it is (it does not jump to the pointer), everything else where you touched it
    const x0 = at.what === 'point' ? r.left + px(own[at.i].x, r.width) : ev.clientX, y0 = at.what === 'point' ? r.top + yOf(lane, own[at.i].v, r.height) : ev.clientY;
    drag = { ...at, ids, e0, e1, m0, m1, x0, before: snap(), from: clone({ lanes: S.lanes, layout: S.layout }), follow: steady(ev, x0, y0) };
    gesture = cancel;
    if (at.what === 'point') S.sel = { lane: lane.id, i: at.i };
    if (at.what === 'ring') S.sel = { lane: lane.id, i: at.i, seg: true };
    inspect(); drawLane(lane);
  });
  cv.addEventListener('pointermove', (ev) => {
    if (!drag) { cv.style.cursor = S.open.has(lane.id) && !S.draw ? { point: 'move', ring: 'ns-resize', move: 'grab', left: 'ew-resize', right: 'ew-resize' }[hit(lane, cv, ev).what] || 'default' : ''; return; }
    const r = cv.getBoundingClientRect();
    if (drag.what === 'pan') {
      if (Math.abs(ev.clientX - drag.cx) > 6) drag.moved = true;
      if (!drag.moved) return;
      const d = ((ev.clientX - drag.cx) / r.width) * (drag.view[1] - drag.view[0]);
      S.view = [drag.view[0] - d, drag.view[1] - d];
      live(drawAll);
      return;
    }
    if (drag.what === 'draw') {
      const all = ev.getCoalescedEvents?.() || [];
      let at = null;
      for (const e of all.length ? all : [ev]) { const p = drag.follow(e); at = [barAt(e.clientX - r.left, r.width), vOf(lane, p.y - r.top, r.height)]; extend(drag.s, ...at); }
      const [x, v] = at;
      bubble(ev, `${lane.label} ${show(lane, v)} · ${barName(x)}`);
      live(() => { if (!drag) return; const d = drawn(drag.base, drag.s, lane, drag.opts); S.lanes[lane.id] = d ? d.pts : drag.base; drawLane(lane); });
      return;
    }
    const pts = S.lanes[lane.id], from = drag.from.lanes[lane.id], at = drag.follow(ev), vx = at.x - r.left, vy = at.y - r.top, fine = isFine(ev) ? ' · fine' : '';
    if (drag.what === 'point') {
      const lo = drag.i ? from[drag.i - 1].x : -64, hi = drag.i + 1 < from.length ? from[drag.i + 1].x : 256;
      drag.sideways ||= Math.abs(at.x - drag.x0) > (isFine(ev) ? 0.8 : 4);            // straight up or down leaves its bar alone
      pts[drag.i].x = drag.sideways ? clamp(snapped(barAt(vx, r.width), ev), lo, hi) : from[drag.i].x;
      const v = vOf(lane, vy, r.height);
      pts[drag.i].v = lane.k === 'echo' ? (v > 0.5 ? 1 : 0) : Math.round((lane.max > 1 && Math.abs(v - 1) < 0.03 ? 1 : v) * 1000) / 1000;
      bubble(ev, `${show(lane, pts[drag.i].v)} · ${fine ? 'bar ' + pts[drag.i].x.toFixed(3) : barName(pts[drag.i].x)}${fine}`);
    } else if (drag.what === 'ring') {
      const up = from[drag.i + 1].v > from[drag.i].v ? 1 : -1;
      pts[drag.i].s = 'c';
      pts[drag.i].c = Math.round(clamp((from[drag.i].s === 'c' ? from[drag.i].c : 0) + ((vy - drag.my) / 70) * up, -1, 1) * 100) / 100;
    } else if (drag.what === 'move') {
      const d = snapped(barAt(vx, r.width) - drag.x, ev);
      remap(drag.ids, drag.from, (x) => x + d);
      bubble(ev, `${d > 0 ? '+' : ''}${fine ? d.toFixed(3) : Math.round(d * 100) / 100} bars${fine}`);
    } else {
      const right = drag.what === 'right', anchor = right ? drag.m0 : drag.m1, edge = right ? drag.e1 : drag.e0;
      const to = snapped(edge + barAt(vx, r.width) - drag.x, ev);
      const k = Math.max(0.1, (to - anchor) / (edge - anchor || 1));
      remap(drag.ids, drag.from, (x) => anchor + (x - anchor) * k);
    }
    live(() => { if (drag?.ids?.length > 1) drawAll(); else drawLane(lane); });
  });
  cv.addEventListener('pointerup', (ev) => {
    if (drag?.what === 'pan' && !drag.moved && Math.abs(ev.clientY - drag.cy) < 8) {
      const at = drag.at, now = performance.now();
      drag = null; gesture = null;
      if (!S.open.has(lane.id)) { S.open.add(lane.id); S.lastLane = lane.id; drawLane(lane); return; }
      if (now - lastTap < 350) { const before = snap(); addPoint(lane, snapped(at.x, ev), vOf(lane, at.my, at.h)); remember(before); changed(); lastTap = 0; return; }
      lastTap = now;
      S.sel = null; inspect(); drawAll();                             // (the cursor moves on the ruler only: editing must not make the preview jump)
      return;
    }
    finish(false);
  });
  cv.addEventListener('pointercancel', () => finish(true));
  cv.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    if (!S.open.has(lane.id) || S.draw || ev.pointerType === 'touch' || gesture) return;
    const at = hit(lane, cv, ev), before = snap();
    if (at.what === 'point') removePoint(lane, at.i);
    else if (at.what === 'ring') { const p = S.lanes[lane.id][at.i]; p.s = p.s === 'c' ? 's' : p.s === 's' ? 'h' : 'c'; p.c = 0; S.sel = { lane: lane.id, i: at.i, seg: true }; }
    remember(before); changed();
  });
}

function inspect() {
  const box = $('#inspector'), sel = S.sel, lane = sel && LANES.find((l) => l.id === sel.lane), p = lane && S.lanes[lane.id][sel.i];
  box.classList.toggle('empty', !p);
  if (!p) { box.textContent = 'Select a point or a ring on a lane.'; return; }
  const pct = lane.k !== 'tempo' && lane.k !== 'hp' && lane.k !== 'lp' && lane.k !== 'echo';
  const shown = pct ? Math.round(p.v * 100) : lane.k === 'hp' || lane.k === 'lp' ? Math.round(20 * Math.pow(1000, p.v)) : Math.round(p.v * 10) / 10;
  const unit = pct ? '%' : lane.k === 'hp' || lane.k === 'lp' ? 'Hz' : lane.k === 'tempo' ? 'BPM' : '';
  box.innerHTML = `<b>${lane.label}</b> <span>point ${sel.i + 1} of ${S.lanes[lane.id].length}</span>
    <label>Bar <input type="number" id="inX" step="0.25" value="${Math.round(p.x * 100) / 100}"></label>
    <label>Value <input type="number" id="inV" step="${pct ? 5 : unit === 'Hz' ? 50 : 0.5}" value="${shown}"> ${unit}</label>
    <span class="group">To the next point: ${[['line', 'Line'], ['curve', 'Curve'], ['s', 'S'], ['h', 'Step']].map(([k, n]) => `<button data-shape="${k}" class="${(k === 'line' && p.s === 'c' && !p.c) || (k === 'curve' && p.s === 'c' && p.c) || k === p.s ? 'on' : ''}">${n}</button>`).join('')}</span>
    <button id="delPoint">Delete point</button> <button id="resetLane">Reset this lane</button> <span>${show(lane, p.v)}</span>`;
  const edit = (fn) => { const before = snap(); fn(); remember(before); changed(); };
  box.querySelector('#inX').addEventListener('change', (e) => edit(() => {
    const pts = S.lanes[lane.id], lo = sel.i ? pts[sel.i - 1].x : -64, hi = sel.i + 1 < pts.length ? pts[sel.i + 1].x : 256;
    p.x = clamp(Number(e.target.value) || 0, lo, hi);
  }));
  box.querySelector('#inV').addEventListener('change', (e) => edit(() => {
    const v = Number(e.target.value) || 0, [lo, hi] = range(lane);
    p.v = clamp(pct ? v / 100 : unit === 'Hz' ? Math.log(Math.max(20, v) / 20) / Math.log(1000) : v, lane.k === 'tempo' ? 40 : lo, lane.k === 'tempo' ? 250 : hi);
  }));
  for (const b of box.querySelectorAll('[data-shape]')) b.addEventListener('click', () => edit(() => {
    const k = b.dataset.shape;
    p.s = k === 's' || k === 'h' ? k : 'c';
    p.c = k === 'curve' ? p.c || -0.5 : 0;
  }));
  box.querySelector('#delPoint').addEventListener('click', () => edit(() => removePoint(lane, sel.i)));
  box.querySelector('#resetLane').addEventListener('click', () => edit(() => { S.lanes[lane.id] = clone(S.auto[lane.id]); S.sel = null; }));
}

// ---------------------------------------------------------------- ruler and waveforms
function setCursor(x) {
  S.cursor = Math.round(x * 1000) / 1000;
  if (preview.check) startCheck(preview.check.side, !preview.check.noClicks); else if (preview.playing) play(S.cursor); else { drawRuler(); head(S.cursor); showMoment(); $('#timeA').textContent = fmtTime(Math.max(0, timeA(S.cursor))); $('#timeB').textContent = fmtTime(Math.max(0, timeB(S.cursor))); paintBpm(S.cursor); }
}

function wireRuler() {
  const cv = $('#ruler');
  let drag = null;
  cv.addEventListener('pointerdown', (ev) => {
    const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, w = r.width;
    const onSwap = Math.abs(mx - px(S.layout.sw, w) - 16) < 20 && ev.clientY - r.top < 16;
    if (gesture) return;
    drag = { mx, my: ev.clientY, view: [...S.view], at: barAt(mx, w), swap: onSwap, before: snap(), moved: false, axis: '', follow: steady(ev) };
    cv.setPointerCapture(ev.pointerId);
    gesture = { cancel: () => { if (drag?.swap) { const v = JSON.parse(drag.before); S.layout = v.layout; S.lanes = v.lanes; } drag = null; gesture = null; noFrame(); drawAll(); } };
  });
  cv.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, w = r.width;
    const dy = ev.clientY - drag.my, fx = drag.follow(ev).x - r.left;
    if (!drag.moved && Math.hypot(mx - drag.mx, dy) > 6) { drag.moved = true; drag.axis = Math.abs(mx - drag.mx) >= Math.abs(dy) ? 'x' : 'y'; }
    if (!drag.moved) return;
    if (drag.axis === 'y' && !drag.swap) {
      const was = drag.view[1] - drag.view[0], span = clamp(was * Math.exp(dy / 90), 2, 260), f = (drag.at - drag.view[0]) / was;
      S.view = [drag.at - span * f, drag.at + span * (1 - f)];
    } else if (drag.swap) {                                                  // the knobs move with the flag
      const was = JSON.parse(drag.before), to = snapped(barAt(fx, w) - 16 / (w / (S.view[1] - S.view[0])), ev), r2 = op.moveSwap(was, to - was.layout.sw);
      S.layout = r2.edit ? r2.edit.layout : was.layout; S.lanes = r2.edit ? r2.edit.lanes : was.lanes;
      view.tell();
    } else { const d = ((mx - drag.mx) / w) * (drag.view[1] - drag.view[0]); S.view = [drag.view[0] - d, drag.view[1] - d]; }
    live(drawAll);
  });
  cv.addEventListener('pointerup', (ev) => {
    if (!drag) return;
    const r = cv.getBoundingClientRect();
    noFrame();
    const d = drag;
    drag = null; gesture = null;
    if (!d.moved) setCursor(barAt(ev.clientX - r.left, r.width));
    else if (d.swap) { remember(d.before); changed(); }
    else drawAll();
  });
  cv.addEventListener('pointercancel', () => gesture?.cancel());
}

/** move a song under the automation by whole beats (+ = later on the timeline) */
function slide(side, bars) {
  const l = S.layout;
  const beats = Math.round(bars * l.U);
  if (l.synced) {
    if (side === 'A') { l.nA0 -= beats; l.startA = timeA(0); } else { l.nB0 -= beats / l.f2; l.cueB = timeB(0); }
  } else if (side === 'A') l.startA -= (beats / l.U) * l.bar;
  else l.cueB -= (beats / l.U) * l.bar;
}

function wireWave(side) {
  const cv = $('#wave' + side), A = side === 'A';
  let drag = null;
  const onCue = (x, y, r) => {
    const cue = A ? S.a.out : S.b.intro, cx = cue != null ? px((A ? barOfA : barOfB)(cue), r.width) : -999;
    return x - r.left >= cx - 6 && x - r.left <= cx + 46 && y - r.top < 22;
  };
  cv.addEventListener('touchstart', (ev) => { const t = ev.touches[0]; if (ev.touches.length === 1 && onCue(t.clientX, t.clientY, cv.getBoundingClientRect())) ev.preventDefault(); }, { passive: false });
  cv.addEventListener('dblclick', (ev) => {
    const r = cv.getBoundingClientRect(), t = sideTime(side)(barAt(ev.clientX - r.left, r.width));
    if (ev.clientY - r.top >= 18 && t >= 0 && t < sideTrack(side).duration) setSongGrid(side, { bpm: sideMix(side).bpm, bar0: origTime(loopOf(side), t) });
  });
  cv.addEventListener('pointerdown', (ev) => {
    const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, w = r.width, m = A ? S.a : S.b;
    if (gesture) return;
    const cue = A ? m.out : m.intro, held = onCue(ev.clientX, ev.clientY, r);
    drag = { mx, w, cue: held, pan: !held && ev.pointerType === 'touch', view: [...S.view], before: snap(), from: clone(S.layout), t: cue, follow: steady(ev) };
    cv.setPointerCapture(ev.pointerId);
    gesture = { cancel: () => { if (drag && !drag.pan) { S.layout = drag.from; S.a = cuedMix(S.A); S.b = cuedMix(S.B); } drag = null; gesture = null; noFrame(); drawAll(); } };
  });
  cv.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const left = cv.getBoundingClientRect().left, mx = ev.clientX - left, bars = ((drag.follow(ev).x - left - drag.mx) / drag.w) * (S.view[1] - S.view[0]);
    if (drag.pan) {
      const d = ((mx - drag.mx) / drag.w) * (drag.view[1] - drag.view[0]);
      S.view = [drag.view[0] - d, drag.view[1] - d];
      live(drawAll);
    } else if (drag.cue) {                                                 // the cue flag follows the pointer, on the bar lines of that song
      const m = A ? S.a : S.b, time = A ? timeA : timeB;
      const P = 60 / m.bpm, U = (m.mt || 4) * P, t = time((A ? barOfA : barOfB)(drag.t) + bars);
      drag.value = m.bar0 + Math.round((t - m.bar0) / U) * U;
      if (A) S.a = { ...S.a, out: drag.value }; else S.b = { ...S.b, intro: drag.value };
      drawWave(side);
    } else {
      S.layout = clone(drag.from);
      const step = isFine(ev) ? 1 / S.layout.U : snapStep() || 0.25;                      // (fine: beat by beat)
      slide(side, Math.round(bars / step) * step);
      drawWave(side);
    }
  });
  cv.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag;
    drag = null; gesture = null; noFrame();
    if (d.cue && d.value != null) {
      const edited = LANES.some((l) => isChanged(l.id));
      setCue(real(side), A ? 'out' : 'intro', clamp(origTime(loopOf(side), d.value), 0, real(side).duration - 1));
     
      if (!edited) load(true); else { summary(); status('Cue point saved. “Plan again” builds the mix around it (your lane changes are replaced).'); }
    } else if (d.pan) drawAll(); else if (!d.cue) { remember(d.before); changed(); }
  });
  cv.addEventListener('pointercancel', () => gesture?.cancel());
}

/** put the cursor on a bar, scrolling there if it is out of sight */
function jumpTo(x) {
  const span = S.view[1] - S.view[0];
  if (x < S.view[0] + span * 0.05 || x > S.view[1] - span * 0.05) S.view = [x - span / 3, x + (2 * span) / 3];
  setCursor(x);
  drawAll();
}

/** without a place to zoom around: the playhead or the cursor when it is in sight, else the middle */
const zoomSpot = () => { const x = S.playX ?? S.cursor; return x > S.view[0] && x < S.view[1] ? x : (S.view[0] + S.view[1]) / 2; };
function zoom(k, at = zoomSpot()) {
  const span = clamp((S.view[1] - S.view[0]) * k, 2, 260), f = (at - S.view[0]) / (S.view[1] - S.view[0]);
  S.view = [at - span * f, at + span * (1 - f)];
  drawAll();
}

/** two fingers anywhere on the timeline: pinch to zoom, move them to scroll */
function wirePinch() {
  const box = $('#stage');
  let pinch = null;
  const two = (e) => { const [p, q] = e.touches; return { d: Math.max(24, Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY)), mid: (p.clientX + q.clientX) / 2 }; };
  box.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2 || !S.layout) return;
    e.preventDefault();
    gesture?.cancel();
    bubble(null);
    const r = $('#ruler').getBoundingClientRect(), t = two(e);
    pinch = { d: t.d, bar: barAt(t.mid - r.left, r.width), span: S.view[1] - S.view[0] };
    gesture = { cancel: () => {} };                                   // (nothing else starts while two fingers are down)
  }, { passive: false, capture: true });
  box.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const r = $('#ruler').getBoundingClientRect(), t = two(e), span = clamp((pinch.span * pinch.d) / t.d, 2, 260), f = (t.mid - r.left) / r.width;
    S.view = [pinch.bar - span * f, pinch.bar + span * (1 - f)];
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; drawAll(); });
  }, { passive: false });
  const end = (e) => { if (pinch && !e.touches.length) { pinch = null; gesture = null; } };
  box.addEventListener('touchend', end);
  box.addEventListener('touchcancel', end);
}

function setDraw(on) {
  S.draw = on;
  $('#drawMode').classList.toggle('on', on);
  $('#drawMode').setAttribute('aria-pressed', on);
  $('#stage').classList.toggle('drawing', on);
  if (on) for (const id of ['volA', 'volB', 'loA', 'loB']) S.open.add(id);
  S.sel = null;
  drawAll(); inspect();
  tell(on ? 'Draw mode: drag across a lane and the line takes that shape. Press Draw again for points.' : 'Back to moving points.');
}

/** the Move row: one song (or its knobs, or its audio) against the other, one lane, or the whole mix */
function moveBy(sign) {
  const what = $('#mvWhat').value, d = sign * (Math.abs(Number($('#mvN').value)) || 1) * Number($('#mvUnit').value);
  if (what === 'mix') controls.run.shift(d);
  else if (what === 'lane') { const id = S.sel?.lane || S.lastLane; if (id && id !== 'tempo') controls.run.knob(d, id); else tell('Touch a knob lane first, then move it.', false); }
  else { const [side, part] = what.split(':'); controls.run.track(side, d, part); }
}

// ---------------------------------------------------------------- preview
const preview = { ctx: null, decks: [], loading: [], playing: false, timer: 0, I: 0, ef: 0, echo: false, token: 0, last: 0 };
const NEUTRAL = { vol: 1, lo: 0, mi: 0, hi: 0, hp: 20, lp: 20000, trim: 1, cf: 1 };

function audio() {
  if (preview.ctx) return preview;
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const bus = ctx.createGain(), lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
  bus.gain.value = Prefs.get('volume') ?? 0.9;
  bus.connect(lim); lim.connect(ctx.destination);
  preview.decks = [0, 1].map((i) => { const el = new Audio(); el.preload = 'auto'; return new Deck(ctx, el, ctx.createMediaElementSource(el), bus, i); });
  preview.ctx = ctx;
  preview.bus = bus;
  loadAudio();
  return preview;
}
function loadAudio() {
  if (!preview.ctx || !S.RA) return Promise.resolve();
  return Promise.all(['A', 'B'].map((side, i) => {
    const t = real(side), loop = loopOf(side), el = preview.decks[i].el, key = t.id + '|' + loopKey(loop), had = preview.loading[i];
    if (had?.key === key) return had.done;
    const use = (url) => { if (el.dataset.blob) URL.revokeObjectURL(el.dataset.blob); el.dataset.blob = url.startsWith('blob:') && loop ? url : ''; el.src = url; el.load(); };
    let done = Promise.resolve();
    if (!loop) use(t.url);
    else {
      el.pause(); el.removeAttribute('src'); el.load();
      status('Building the loop…');
      done = bufferOf(t).then((buf) => {
        if (preview.loading[i].key !== key) return;
        use(URL.createObjectURL(wavOf(loopBuffer((c, n, r) => preview.ctx.createBuffer(c, n, r), buf, loop, 0, buf.duration + shiftOf(loop)))));
        status('');
      }).catch(() => { preview.loading[i] = null; status('Could not build the loop for this song.'); });
    }
    preview.loading[i] = { key, done };
    return done;
  }));
}
const ready = (el) => (el.readyState >= 1 ? Promise.resolve() : new Promise((ok, no) => { el.addEventListener('loadedmetadata', ok, { once: true }); el.addEventListener('error', () => no(new Error('could not load the song')), { once: true }); }));

const bStart = () => (synced() ? Math.floor(extent()[0] + 1e-6) : S.layout.sw);     // B starts with the mix, as in the Auto-DJ

function knobs(x, tc) {
  const cv = editCurves({ layout: S.layout, lanes: S.lanes }, x), solos = solo[0] || solo[1];
  preview.decks.forEach((d, i) => {
    d.p = { ...NEUTRAL, ...(i ? cv.n : cv.o) };
    if (mute[i] || (solos && !solo[i])) d.p.vol = 0;
    d.apply(tc);
  });
  if (cv.echo !== preview.echo) { preview.echo = cv.echo; preview.decks[0].echo(cv.echo, (0.75 * 60) / Math.max(60, tempoOf(x))); }
}

function rates(x) {
  if (!synced()) {
    const l = S.layout, stopping = l.type === 'brake' && !l.slam;                       // a tape stop: the record slows down, pitch and all
    preview.decks[0].pitchFollows(stopping);
    return [stopping ? Math.max(0.0625, Math.pow(1 - clamp((x * l.bar) / l.brakeT, 0, 1), 1.6)) : 1, l.rB];
  }
  preview.decks[0].pitchFollows(false);
  const T = tempoOf(x);
  return [clamp(T / S.a.bpm, 0.5, 2), clamp(T / S.layout.T1, 0.5, 2)];
}

async function play(x) {
  endCheck();
  audio();
  const token = ++preview.token, [a, b] = preview.decks;
  preview.ctx.resume();
  try { await loadAudio(); await Promise.all([ready(a.el), ready(b.el)]); } catch (e) { status(e.message); return; }
  if (token !== preview.token) return;
  const from = Math.max(x, barOfA(0));
  a.el.pause(); b.el.pause();
  a.el.currentTime = clamp(timeA(from), 0, S.A.duration - 0.5);
  [a.el.playbackRate, b.el.playbackRate] = rates(from);
  preview.I = 0; preview.ef = 0; preview.last = performance.now();
  knobs(from, 0.005);
  const tb = timeB(from);
  b.el.currentTime = clamp(tb, 0, S.B.duration - 0.5);
  try {
    await a.el.play();
    if (from >= bStart() && tb >= 0) await b.el.play();
  } catch (e) { status('The browser did not start the audio: press play again (' + e.name + ')'); return; }
  if (token !== preview.token) { return; }
  preview.playing = true; S.playX = from;
  $('#play').innerHTML = '&#9632; Stop';
  clearInterval(preview.timer);
  preview.timer = setInterval(tick, 30);
}

function tick() {
  const [a, b] = preview.decks, now = performance.now(), dt = clamp((now - preview.last) / 1000, 0, 0.3);
  preview.last = now;
  const x = a.el.ended || a.el.paused ? barOfB(b.el.currentTime) : barOfA(a.el.currentTime);
  S.playX = x;
  const [ra, rb] = rates(x), want = wantPreviewB(x);
  if (b.el.paused && x >= bStart() && want >= 0 && want < S.B.duration - 1 && !b.el.seeking) { b.el.currentTime = want + 0.05; b.el.play().catch(() => {}); }
  a.el.playbackRate = ra;
  let corr = 0;
  if (synced() && !b.el.paused && !a.el.paused && !b.el.seeking && b.el.readyState >= 3 && x < S.layout.sw + 0.5) {   // B stays locked to A's beats
    const e = b.el.currentTime - want;
    if (Math.abs(e) > 0.3) b.el.currentTime = Math.max(0, want + 0.03);
    else {
      preview.ef += (e - preview.ef) * Math.min(1, dt / 0.4);
      if (x < 1) { preview.I = 0; corr = Math.abs(preview.ef) < 0.004 ? 0 : clamp(1.2 * preview.ef, -0.05, 0.05); }       // B is hardly heard yet: on the beat quickly
      else { preview.I = clamp(preview.I + preview.ef * dt, -0.12, 0.12); corr = Math.abs(preview.ef) < 0.006 ? 0 : clamp(0.6 * preview.ef + 0.12 * preview.I, -0.012, 0.012); }
    }
  }
  b.el.playbackRate = rb * (1 - corr);
  knobs(x, 0.03);
  follow(x);
  head(x);
  view.follow(x);
  $('#timeA').textContent = fmtTime(Math.max(0, timeA(x))); $('#timeB').textContent = fmtTime(Math.max(0, timeB(x)));
  paintBpm(x);
  const [, hi] = extent();
  if (x >= hi + 4 || (a.el.ended && b.el.paused)) { if ($('#loop').classList.contains('on')) play(extent()[0] - 4); else stop(); }
}

/** zoomed in, the timeline turns the page with the music (not when you have scrolled somewhere else) */
function follow(x) {
  const [v0, v1] = S.view, span = v1 - v0, inside = x >= v0 && x <= v1;
  if (!gesture && preview.inside && (!inside || x > v1 - span * 0.06)) { S.view = [x - span * 0.15, x + span * 0.85]; drawAll(); }
  preview.inside = x >= S.view[0] && x <= S.view[1];
}

function stop() {
  preview.token++;
  clearInterval(preview.timer);
  endCheck();
  preview.playing = false; S.playX = null;
  for (const d of preview.decks) { d.el.pause(); d.echo(false, 0.4); }
  preview.echo = false;
  $('#play').innerHTML = '&#9654; Play';
  if (S.layout) { head(S.cursor); paintGrids(); showMoment(); }
}

// ---------------------------------------------------------------- the loop controls
let loopSide = 'A';
/** the speed every song plays at, now: its own tempo and how far it is from it */
function paintBpm(x) {
  if (!S.layout) return;
  for (const side of ['A', 'B']) {
    const own = side === 'A' ? S.a.bpm : synced() ? S.layout.T1 : S.b.bpm, now = synced() ? tempoOf(x) : own * (side === 'B' ? S.layout.rB : 1);
    const off = (now / own - 1) * 100, el = $('#bpm' + side), text = now.toFixed(1) + ' BPM' + (Math.abs(off) < 0.05 ? '' : ' (' + (off > 0 ? '+' : '−') + Math.abs(off).toFixed(1) + ' %)');
    if (el.textContent !== text) el.textContent = text;
  }
}
const barsText = (v) => { const r = Math.round(v * 4) / 4; return r + (r === 1 ? ' bar' : ' bars'); };
/** the Auto-DJ starts to loop A at the earliest when the mix starts */
function loopTooEarly() {
  const loop = loopOf('A');
  if (!loop || barOfA(loop.from) >= extent()[0] - 0.05) return false;
  tell('The loop of A starts before the mix does. Move the mix earlier (or the loop later), then save.', false);
  return true;
}
function setLoop(side, loop, say) {
  const before = snap();
  if (loop) S.layout['loop' + side] = loop; else delete S.layout['loop' + side];
  commit(before, say);
}
/** a loop of the chosen length from the cursor (or, while it plays, from the playhead), on the beat; an existing one keeps its place */
function addLoop(keepPlace = false) {
  const side = loopSide, U = sideMix(side).mt || 4, v = $('#loopBeats').value, beats = v[0] === 'b' ? Number(v.slice(1)) : Number(v) * U, n = Number($('#loopN').value);
  const g = songGrid(side), old = loopOf(side), barOf = sideBar(side), step = beats >= U ? U : 1;
  let from = old?.from;
  if (!keepPlace || !old) {
    const first = side === 'A' ? extent()[0] : bStart(), x = Math.max(S.playX ?? S.cursor, first);
    let k = Math.round((origTime(old, sideTime(side)(x)) - g.o) / g.P / step) * step;
    while (g.o + k * g.P < 0 || barOf(g.o + k * g.P) < first - 0.05) k += step;
    from = g.o + k * g.P;
  }
  const len = beats * g.P;
  if (from + len > real(side).duration) { tell(`${side} ends before a loop of that length would.`, false); return; }
  const loop = { from, beats, len, n };
  const what = beats >= U ? barsText(beats / U) : beats + (beats === 1 ? ' beat' : ' beats');
  setLoop(side, loop, `${side} plays ${what} from ${fmtTime(from)} ${n} times (${barsText((len * (n - 1)) / (U * g.P))} longer).`);
  // say so when part of it cannot be heard
  const end = sideBar(side)(from + len * n), vol = S.lanes['vol' + side];
  if (side === 'A') for (let x = extent()[0]; x < end - 0.25; x += 0.25) if (x > sideBar(side)(from) && evalPts(vol, x) < 0.05) { tell(`A is silent from bar ${Math.round(x * 4) / 4}, before the last pass is over: drag SWAP or the end of Volume A later.`, false); break; }
}
function paintLoop() {
  const loop = loopOf(loopSide);
  for (const b of $$('#loopSide button')) b.classList.toggle('on', b.dataset.s === loopSide);
  if (loop) {
    const U = sideMix(loopSide).mt || 4;
    $('#loopBeats').value = loop.beats < U ? 'b' + loop.beats : String(loop.beats / U);
    $('#loopN').value = String(loop.n);
  }
  $('#loopOff').disabled = !loop;
  $('#loopAdd').textContent = loop ? '↻ Move loop to the cursor' : '↻ Loop from the cursor';
  $('#loopInfo').textContent = ['A', 'B'].map((side) => { const l = loopOf(side); return l ? `${side} loops ${l.beats} beats ×${l.n} at ${fmtTime(l.from)}` : ''; }).filter(Boolean).join(' · ');
}
function wireLoop() {
  $('#loopSide').addEventListener('click', (e) => { const s = e.target.dataset.s; if (s && S.layout) { loopSide = s; paintLoop(); } });
  $('#loopAdd').addEventListener('click', () => { if (S.layout) addLoop(); });
  $('#loopOff').addEventListener('click', () => setLoop(loopSide, null, `The loop of ${loopSide} is gone.`));
  for (const id of ['#loopBeats', '#loopN']) $(id).addEventListener('change', () => { if (loopOf(loopSide)) addLoop(true); });
}

// ---------------------------------------------------------------- tempo and beat grid
const sideTrack = (side) => (side === 'A' ? S.A : S.B);
const sideMix = (side) => (side === 'A' ? S.a : S.b);
const sideTime = (side) => (side === 'A' ? timeA : timeB);
const sideBar = (side) => (side === 'A' ? barOfA : barOfB);
/** the grid of a song as the mix uses it: beats at o + k * P, beat 1 where k is a whole number of bars */
function songGrid(side) {
  if (S.layout.synced) return side === 'A' ? S.layout.gA : S.layout.gB;
  return gridOf(sideMix(side), side === 'A' ? 'out' : 'in');
}
/** the moment of a song the grid controls act around: at the playhead or the cursor, inside the song */
const spot = (side) => clamp(origTime(loopOf(side), sideTime(side)(S.playX ?? S.cursor)), 0, real(side).duration - 1);

/** g = { bpm, bar0: the time of any beat 1 } or null (back to what the analysis found). Saved for the song at once. */
function setSongGrid(side, g) {
  const t = real(side), m = sideMix(side);
  if (g) {
    if (!(g.bpm >= 40 && g.bpm <= 260)) { status('The tempo has to be between 40 and 260 BPM.'); paintGrids(); return; }
    const bar = ((m.mt || 4) * 60) / g.bpm;
    g = { bpm: g.bpm, bar0: g.bar0 - Math.round((g.bar0 - m.bar0) / bar) * bar };            // a small number for the same bar lines
  }
  const edited = S.mine || LANES.some((l) => isChanged(l.id)) || JSON.stringify(S.layout) !== S.autoLayout;
  const mid = (S.view[0] + S.view[1]) / 2, span = S.view[1] - S.view[0], at = sideTime(side)(mid), cur = sideTime(side)(S.cursor);
  saveGrid(t.id, g);
  applyMyGrid(t);
  const a = cuedMix(S.RA), b = cuedMix(S.RB);
  const moved = edited && S.layout.synced ? fitSaved({ layout: S.layout, lanes: S.lanes }, a, b) : null;
  if (moved) {                                                           // your drawn mix stays, on the corrected grid
    S.a = a; S.b = b; S.plan = planPair(S.RA, S.RB);
    const auto = fromPlan(S.plan, a, b);
    S.layout = moved.layout; S.lanes = moved.lanes; S.auto = auto.lanes; S.autoLayout = JSON.stringify(auto.layout);
  } else load(true, true);
  const c = sideBar(side)(at);
  S.view = [c - span / 2, c + span / 2]; S.cursor = Math.round(sideBar(side)(cur) * 1000) / 1000;
  S.history = []; S.redo = []; S.sel = null;
  if (preview.check) preview.check.next = null;
  changed(); paintGrids();
  const what = g ? `Grid of ${side} saved: ${(Math.round(g.bpm * 100) / 100)} BPM.` : `Grid of ${side} is the analysed one again.`;
  status(what + (moved ? ' Your lane changes moved with it.' : edited ? ' That changed too much to keep your lane changes: the mix was planned again.' : ' The mix was planned again.'));
}

function gridButton(side, what, ev) {
  const g = songGrid(side), bpm = sideMix(side).bpm, step = ev.shiftKey ? 0.001 : 0.005;
  if (what === 'half') setSongGrid(side, { bpm: bpm / 2, bar0: g.o });
  else if (what === 'double') setSongGrid(side, { bpm: bpm * 2, bar0: g.o });
  else if (what === 'ms-') setSongGrid(side, { bpm, bar0: g.o - step });
  else if (what === 'ms+') setSongGrid(side, { bpm, bar0: g.o + step });
  else if (what === 'beat-') setSongGrid(side, { bpm, bar0: g.o - g.P });
  else if (what === 'beat+') setSongGrid(side, { bpm, bar0: g.o + g.P });
  else if (what === 'here') setSongGrid(side, { bpm, bar0: spot(side) });
  else if (what === 'reset') setSongGrid(side, null);
  else if (what === 'check') { if (preview.check?.side === side && !preview.check.noClicks) stop(); else startCheck(side, true); }
}

/** a typed tempo keeps the beat next to the cursor where it is */
function typeBpm(side, value) {
  const bpm = Number(String(value).replace(',', '.'));
  if (!bpm || Math.abs(bpm - sideMix(side).bpm) < 0.0005) { paintGrids(); return; }
  const g = songGrid(side), k = Math.round((spot(side) - g.o) / g.P);
  setSongGrid(side, { bpm, bar0: g.o + k * g.P - k * (60 / bpm) });
}

// The click test and tapping play one song from a decoded copy, so the clicks and the taps are placed to the sample.
const buffers = new Map();
async function bufferOf(t) {
  if (!buffers.has(t.id)) {
    if (buffers.size > 1) buffers.delete(buffers.keys().next().value);
    buffers.set(t.id, (async () => preview.ctx.decodeAudioData(await (await fetch(t.url)).arrayBuffer()))());
  }
  try { return await buffers.get(t.id); } catch (e) { buffers.delete(t.id); throw e; }
}
function endCheck() {
  const c = preview.check;
  if (!c) return;
  preview.check = null;
  clearInterval(preview.timer);
  try { c.src.stop(); } catch { /* not started */ }
  c.out.disconnect();
}
async function startCheck(side, clicks) {
  const t = real(side), from = clamp(origTime(loopOf(side), sideTime(side)(S.cursor)), 0, t.duration - 5);
  stop();
  const token = preview.token;
  audio(); preview.ctx.resume();
  status('Loading ' + side + '…');
  let buf;
  try { buf = await bufferOf(t); } catch { status('Could not decode this song.'); return; }
  if (token !== preview.token) return;
  const ctx = preview.ctx, src = ctx.createBufferSource(), out = ctx.createGain(), at = ctx.currentTime + 0.08;
  src.buffer = buf; src.connect(out); out.connect(preview.bus);
  src.start(at, from);
  preview.check = { side, src, out, at, from, next: null, noClicks: !clicks, quiet: 0 };
  preview.playing = true;
  $('#play').innerHTML = '&#9632; Stop';
  preview.timer = setInterval(checkTick, 25);
  paintGrids();
  status(clicks ? 'Click on every beat, higher on beat 1. Nudge the grid until the click sits on the kick.' : 'Tap along with the beat (the Tap button or the T key).');
  checkTick();
}
/** where in the song the sound is that leaves the speakers now */
function heard() {
  const c = preview.check, ctx = preview.ctx, ts = ctx.getOutputTimestamp?.();
  const now = ts?.contextTime ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000 : ctx.currentTime - (ctx.outputLatency || 0);
  return Math.max(c.from, c.from + now - c.at);
}
function click(when, one) {
  const c = preview.check, ctx = preview.ctx, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = one ? 1760 : 1175;
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(one ? 0.6 : 0.35, when + 0.001); g.gain.exponentialRampToValueAtTime(0.001, when + 0.04);
  o.connect(g); g.connect(c.out);
  o.start(when); o.stop(when + 0.05);
}
function checkTick() {
  const c = preview.check;
  if (!c) return;
  const side = c.side, g = songGrid(side), U = sideMix(side).mt || 4, now = c.from + preview.ctx.currentTime - c.at;
  if (now >= c.src.buffer.duration) { stop(); return; }
  let k = Math.ceil((Math.max(now, c.from) - g.o) / g.P);
  if (c.next != null) k = Math.max(k, c.next);
  for (; g.o + k * g.P < now + 0.15; k++) if (!c.noClicks && performance.now() > c.quiet) click(c.at + g.o + k * g.P - c.from, ((k % U) + U) % U === 0);
  c.next = k;
  const loop = loopOf(side), at = heard();
  S.playX = sideBar(side)(loop && at >= loop.from + loop.len ? at + shiftOf(loop) : at);
  head(S.playX);
  view.follow(S.playX);
  $('#time' + side).textContent = fmtTime(heard());
}

const taps = { A: null, B: null };
let tapSide = 'A';
const tapButton = (side) => $(`.gridrow[data-side="${side}"] [data-g="tap"]`);
function tap(side) {
  const i = side === 'A' ? 0 : 1, el = preview.decks[i]?.el, mixing = preview.playing && !preview.check && el && !el.paused;
  tapSide = side;
  $('#gridBox').open = true;
  if (!mixing && preview.check?.side !== side) { taps[side] = null; startCheck(side, false); return; }
  const now = performance.now(), rate = preview.check ? 1 : el.playbackRate;
  const pos = preview.check ? heard() : el.currentTime - (preview.decks[i].kl ? KEYLOCK_DELAY * rate : 0);      // (a deck is heard a moment after it plays)
  let s = taps[side];
  if (!s || now - s.last > 2000) s = taps[side] = { ts: [], ps: [], last: now };
  s.ts.push(now); s.ps.push(pos); s.last = now;
  if (s.ts.length > 16) { s.ts.shift(); s.ps.shift(); }
  if (preview.check) preview.check.quiet = now + 2000;                       // (the old clicks would lead your taps)
  const g = tapGrid(s.ts, s.ps, rate, analysedMix(real(side)), sideMix(side));
  tapButton(side).textContent = g ? g.bpm + ' BPM' : 'Tap ' + s.ts.length;
  clearTimeout(s.timer);
  if (g) s.timer = setTimeout(() => {                                         // taken over when you stop tapping, and then you hear it
    taps[side] = null;
    setSongGrid(side, g);
    if (preview.check?.side === side) { preview.check.noClicks = false; preview.check.quiet = 0; paintGrids(); }
  }, 1500);
}

function buildGrids() {
  $('#grids').innerHTML = ['A', 'B'].map((side) => `<div class="gridrow" data-side="${side}">
    <b class="${side.toLowerCase()}">${side}</b>
    <label>BPM <input type="number" data-bpm min="40" max="260" step="0.1" aria-label="Tempo of ${side}"></label>
    <button data-g="tap" title="Tap on the beat, 4 times or more (key T)">Tap</button>
    <span class="group"><button data-g="half" title="Half the tempo">&divide;2</button><button data-g="double" title="Twice the tempo">&times;2</button></span>
    <button data-g="check" title="Hear this song alone with a click on every beat"></button>
    <span class="group">Grid <button data-g="ms-" title="5 ms earlier (Shift: 1 ms)">&#9666; 5 ms</button><button data-g="ms+" title="5 ms later (Shift: 1 ms)">5 ms &#9656;</button></span>
    <span class="group">Beat 1 <button data-g="beat-" title="One beat earlier">&#9666;</button><button data-g="beat+" title="One beat later">&#9656;</button><button data-g="here" title="Beat 1 exactly at the cursor (or double-click the waveform on a kick)">at cursor</button></span>
    <button data-g="reset" title="Back to what the analysis found">Reset</button>
    <span class="gridinfo"></span></div>`).join('');
  for (const row of $$('.gridrow')) {
    const side = row.dataset.side;
    row.addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b && b.dataset.g !== 'tap') gridButton(side, b.dataset.g, e); });
    const t = row.querySelector('[data-g="tap"]');
    t.addEventListener('pointerdown', () => tap(side));
    t.addEventListener('click', (e) => { if (e.detail === 0) tap(side); });                      // (from the keyboard)
    row.querySelector('[data-bpm]').addEventListener('change', (e) => typeBpm(side, e.target.value));
  }
}
function paintGrids() {
  if (!S.layout) return;
  $('#gridSummary').textContent = '· ' + ['A', 'B'].map((side) => side + ' ' + Math.round(sideMix(side).bpm * 100) / 100 + (myGrid(sideTrack(side).id) ? ' (yours)' : '')).join(' · ') + ' BPM';
  for (const row of $$('.gridrow')) {
    const side = row.dataset.side, t = real(side), own = !!myGrid(t.id), input = row.querySelector('[data-bpm]');
    if (document.activeElement !== input) input.value = Math.round(sideMix(side).bpm * 100) / 100;
    row.querySelector('[data-g="check"]').innerHTML = preview.check?.side === side && !preview.check.noClicks ? '&#9632; Stop' : '&#9654; Click test';
    if (!taps[side]) row.querySelector('[data-g="tap"]').textContent = 'Tap';
    row.querySelector('[data-g="reset"]').disabled = !own;
    row.querySelector('.gridinfo').textContent = own ? 'yours (analysis: ' + Math.round((analysedMix(t)?.bpm || 0) * 100) / 100 + ')' : 'analysed';
  }
}

// ---------------------------------------------------------------- feedback
function status(text) { $('#status').textContent = text; }

function record() {
  const track = (t, m) => ({ id: t.id, file: t.file, title: t.title, bpm: m.bpm, key: m.key });
  const edited = {};
  for (const l of LANES) if (isChanged(l.id)) edited[l.id] = { auto: S.auto[l.id], yours: S.lanes[l.id] };
  const layoutChanged = JSON.stringify(S.layout) !== S.autoLayout;
  return {
    when: new Date().toISOString(), version: VERSION, A: track(S.A, S.a), B: track(S.B, S.b),
    plan: { type: S.plan.type, recipe: S.plan.rec || null, note: S.plan.note || '', bars: S.plan.L || null, swap: S.plan.sw || null },
    layout: S.layout, ...(layoutChanged ? { autoLayout: JSON.parse(S.autoLayout) } : {}),
    rating: S.rating, tags: [...S.tags], comment: $('#comment').value.trim(),
    notes: S.notes.map((n) => ({ bar: n.x, atA: Math.round(timeA(n.x) * 10) / 10, atB: Math.round(timeB(n.x) * 10) / 10, text: n.text })),
    cues: { A: cuesOf(S.A), B: cuesOf(S.B) }, grid: { A: myGrid(S.A.id), B: myGrid(S.B.id) }, edited,
    mix: { extent: extent(), swap: S.layout.sw, lanes: S.lanes },
  };
}

/** keep a record in this browser and, on your own computer, in the project folder. True when it reached the folder. */
async function keep(r) {
  write('feedback', [...(read('feedback') || []), r].slice(-100));
  if (!onThisComputer()) return false;
  try { return (await fetch('__feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) })).ok; } catch { return false; /* a server without the feedback route */ }
}

async function learnMix() {
  if (loopTooEarly()) return;
  if (!differs() && !S.mine) { tell('This is still the Auto-DJ’s own mix. Change it the way you want it first, then press Learn.', false); return; }
  const from = `${S.A.title.slice(0, 28)} → ${S.B.title.slice(0, 28)}`, r = learn({ layout: S.layout, lanes: S.lanes }, extent(), from);
  if (r.say) { tell(r.say, false); return; }
  const example = { ...record(), kind: 'example' };
  saveMix(S.A, S.B, normalizeEdit({ v: 1, saved: new Date().toISOString(), layout: clone(S.layout), lanes: clone(S.lanes) }));
  dropDraft();
  load(false, true);
  tell(`Learned: ${Math.round(r.style.pre)} bars before the swap, ${Math.round(r.style.post)} after. This pair plays exactly like this now; other outro-into-intro mixes take its shape.`);
  if (await keep(example)) status('Your example is also in feedback/mix-feedback.jsonl in the project folder.');
}

async function copyMix() {
  const text = 'WaveCloud mix example\n' + JSON.stringify({ ...record(), kind: 'example' }), box = $('#copyBox');
  try { await navigator.clipboard.writeText(text); box.hidden = true; status('Copied. Paste it into the chat.'); } catch {
    box.hidden = false; box.value = text; box.focus(); box.select(); status('Select all of the text below and copy it.');
  }
}

const onThisComputer = () => ['localhost', '127.0.0.1'].includes(location.hostname);

/** a practice answer: what the Auto-DJ planned and what you made of it, small enough to paste (its own lanes can be planned again) */
function practiceRecord() {
  const r = record(), r3 = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
  const slim = (l) => l && Object.fromEntries(['type', 'synced', 'startA', 'cueB', 'nA0', 'nB0', 'sw', 'L', 'U', 'f2', 'loopA', 'loopB'].filter((k) => l[k] != null).map((k) => [k, r3(l[k])]));
  const lanes = {};
  for (const [id, v] of Object.entries(r.edited)) lanes[id] = v.yours.map((p) => [r3(p.x), r3(p.v), r3(p.c), p.s]);
  return {
    when: r.when, version: r.version, A: { id: S.A.id, bpm: S.a.bpm, bar0: S.a.bar0 }, B: { id: S.B.id, bpm: S.b.bpm, bar0: S.b.bar0 },
    plan: r.plan, auto: slim(JSON.parse(S.autoLayout)), yours: slim(S.layout), lanes, extent: extent().map(r3),
    rating: r.rating, tags: r.tags, comment: r.comment, notes: r.notes, cues: r.cues, grid: r.grid,
  };
}
async function saveFeedback() {
  const r = record();
  if (!r.rating && !r.tags.length && !r.comment && !r.notes.length && !Object.keys(r.edited).length && !r.autoLayout && !r.cues.A && !r.cues.B && !r.grid.A && !r.grid.B) { status('Nothing to save yet: pick a verdict, write something or change a lane.'); return; }
  const sent = await keep(r);
  status(sent ? 'Saved to feedback/mix-feedback.jsonl in the project folder.' : 'Saved in this browser. Use “Export all feedback” to get it as a file.');
  S.rating = ''; S.tags.clear(); S.notes = []; $('#comment').value = '';
  paintVerdict(); drawRuler();
}

function exportAll() {
  const all = read('feedback') || [];
  if (!all.length) { status('No saved feedback yet.'); return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify(all, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'wavecloud-mix-feedback.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  status(all.length + ' feedback entries exported.');
}

function paintVerdict() {
  for (const b of $$('#rating button')) b.classList.toggle('on', b.dataset.r === S.rating);
  for (const b of $$('#tags button')) b.classList.toggle('on', S.tags.has(b.textContent));
  $('#notes').innerHTML = S.notes.map((n, i) => `<li>Bar ${Math.round(n.x * 10) / 10}: ${esc(n.text)} <button data-del="${i}">remove</button></li>`).join('');
}

// ---------------------------------------------------------------- start
function fill(select, value) {
  select.innerHTML = S.tracks.map((t) => `<option value="${esc(t.id)}">${esc(t.title.slice(0, 48))} · ${Math.round(t.mix.bpm)} · ${camelotOf(t.mix.key) || '?'}</option>`).join('');
  select.value = value;
}
const waveform = async (t) => {
  if (S.detail.has(t.id) || !t.dataUrl) return;
  S.detail.set(t.id, null);
  try {
    const wc = await decodeWC(await (await fetch(t.dataUrl)).arrayBuffer());
    S.detail.set(t.id, wc.detail);
    if (t !== S.RA && t !== S.RB) return;
    // with both waveforms here the Auto-DJ checks its plan, as the player does (your own changes come back on top)
    if (S.detail.get(S.RA.id) && S.detail.get(S.RB.id) && !preview.playing) load(); else { view.tell(); drawAll(); }
  } catch { S.detail.delete(t.id); }
};
function pick(A, B) {
  S.RA = A; S.RB = B; S.A = A; S.B = B; S.layout = null;
  $('#songA').value = A.id; $('#songB').value = B.id;
  S.notes = []; S.rating = ''; S.tags.clear(); $('#comment').value = ''; paintVerdict(); status(''); tell('');
  history.replaceState(null, '', '#' + encodeURIComponent(A.id) + '/' + encodeURIComponent(B.id));
  load();
  waveform(A); waveform(B);
}
function randomPair() {
  for (let i = 0; i < 80; i++) {
    const A = S.tracks[Math.floor(Math.random() * S.tracks.length)], B = S.tracks[Math.floor(Math.random() * S.tracks.length)];
    if (A !== B && planPair(A, B).synced) { pick(A, B); return; }
  }
  pick(S.tracks[0], S.tracks[1]);
}

async function start() {
  const lib = await loadLibrary();
  S.tracks = lib.tracks.filter((t) => t.mix && t.mix.bpm && t.duration).sort((x, y) => x.title.localeCompare(y.title));
  if (S.tracks.length < 2) { $('#summary').textContent = 'The Mix lab needs at least two analysed songs.'; return; }
  const byId = (id) => S.tracks.find((t) => t.id === id);
  fill($('#songA'), S.tracks[0].id); fill($('#songB'), S.tracks[1].id);
  $('#tags').innerHTML = TAGS.map((t) => `<button>${t}</button>`).join('');
  $('#songA').addEventListener('change', (e) => pick(byId(e.target.value), S.RB));
  $('#songB').addEventListener('change', (e) => pick(S.RA, byId(e.target.value)));
  $('#swapAB').addEventListener('click', () => pick(S.RB, S.RA));
  wireLoop();
  $('#random').addEventListener('click', randomPair);
  $('#replan').addEventListener('click', () => { load(true); tell('Planned again.'); });
  $('#compare').addEventListener('click', compare);
  $('#hearSwap').addEventListener('click', () => listen('swap'));
  $('#earlier').addEventListener('click', () => controls.run.shift(-4));
  $('#later').addEventListener('click', () => controls.run.shift(4));
  $('#play').addEventListener('click', () => { if (preview.playing) stop(); else play(S.cursor); });
  $('#fromStart').addEventListener('click', () => listen('start'));
  for (const b of $$('[data-mute]')) b.addEventListener('click', () => { const i = +b.dataset.mute; mute[i] = !mute[i]; b.classList.toggle('on', mute[i]); });
  for (const b of $$('[data-solo]')) b.addEventListener('click', () => { const i = +b.dataset.solo; solo[i] = !solo[i]; b.classList.toggle('on', solo[i]); });
  $('#zoomIn').addEventListener('click', () => zoom(0.7));
  $('#zoomOut').addEventListener('click', () => zoom(1.4));
  $('#fit').addEventListener('click', () => { const [lo, hi] = extent(), pad = Math.max(1, (hi - lo) * 0.08); S.view = [lo - pad, hi + pad]; drawAll(); });
  $('#closeUp').addEventListener('click', () => { S.view = [S.layout.sw - 4, S.layout.sw + 4]; drawAll(); });
  $('#drawMode').addEventListener('click', () => setDraw(!S.draw));
  $('#loop').addEventListener('click', () => { const on = $('#loop').classList.toggle('on'); $('#loop').setAttribute('aria-pressed', on); });
  $('#mvBack').addEventListener('click', () => moveBy(-1));
  $('#mvFwd').addEventListener('click', () => moveBy(1));
  $('#learn').addEventListener('click', learnMix);
  $('#learn2').addEventListener('click', learnMix);
  $('#forgetStyle').addEventListener('click', () => { forgetStyle(); load(false, true); status('Forgotten. The Auto-DJ plans with its own shapes again (mixes you saved for single pairs stay).'); });
  $('#copyMix').addEventListener('click', copyMix);
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar', $('#transport').offsetHeight + 'px')).observe($('#transport'));
  if (narrow.matches) { $('#waveA').dataset.h = 58; $('#waveB').dataset.h = 58; $('#result').dataset.h = 44; }
  $('#undo').addEventListener('click', () => travel(S.history, S.redo));
  $('#redo').addEventListener('click', () => travel(S.redo, S.history));
  for (const b of $$('[data-slide]')) b.addEventListener('click', () => { const before = snap(); slide(b.dataset.slide, -Number(b.dataset.d)); remember(before); changed(); });
  $('#cueResetA').addEventListener('click', () => { setCue(S.A, 'out', null); load(true); });
  $('#cueResetB').addEventListener('click', () => { setCue(S.B, 'intro', null); load(true); });
  $('#rating').addEventListener('click', (e) => { const r = e.target.dataset.r; if (r) { S.rating = S.rating === r ? '' : r; paintVerdict(); } });
  $('#tags').addEventListener('click', (e) => { if (e.target.tagName !== 'BUTTON') return; const t = e.target.textContent; if (S.tags.has(t)) S.tags.delete(t); else S.tags.add(t); paintVerdict(); });
  $('#addNote').addEventListener('click', () => { const text = $('#noteText').value.trim(); if (!text) return; S.notes.push({ x: Math.round((S.playX ?? S.cursor) * 100) / 100, text }); $('#noteText').value = ''; paintVerdict(); drawRuler(); });
  $('#noteText').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#addNote').click(); });
  $('#notes').addEventListener('click', (e) => { const i = e.target.dataset.del; if (i != null) { S.notes.splice(+i, 1); paintVerdict(); drawRuler(); } });
  $('#saveFeedback').addEventListener('click', saveFeedback);
  $('#export').addEventListener('click', exportAll);
  const practice = createPractice({
    track: byId, current: () => [S.RA?.id, S.RB?.id], show: pick, local: onThisComputer, record: practiceRecord,
    same: () => !differs() && !S.rating && !S.tags.size && !S.notes.length && !$('#comment').value.trim() && !myGrid(S.A.id) && !myGrid(S.B.id),
    keepMine: () => {
      if (!S.layout.synced || !differs()) return true;                                  // (a verdict or a grid alone is an answer too)
      if (loopTooEarly()) return false;
      saveMix(S.A, S.B, normalizeEdit({ v: 1, saved: new Date().toISOString(), layout: clone(S.layout), lanes: clone(S.lanes) }));
      return true;
    },
    post: async (r) => {
      if (!onThisComputer()) return false;
      try { return (await fetch('__feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) })).ok; } catch { return false; }
    },
    say: (text, ok) => tell(text, ok),
  });
  $('#useMix').addEventListener('click', () => {
    if (loopTooEarly()) return;
    const edit = normalizeEdit({ v: 1, saved: new Date().toISOString(), layout: clone(S.layout), lanes: clone(S.lanes) });
    saveMix(S.A, S.B, edit);
    dropDraft();
    load();
    status('Saved. The Auto-DJ now mixes this pair this way (in this browser).');
  });
  $('#forgetMix').addEventListener('click', () => { saveMix(S.A, S.B, null); load(true); status('Your version is gone: the Auto-DJ plans this pair itself again.'); });
  view = createView({
    S, extent, timeA, timeB, barOfA, barOfB, tempoOf, barSec, bStart, fit, px, barAt, grid,
    curves: (x) => editCurves({ layout: S.layout, lanes: S.lanes }, x),
    edited: () => LANES.some((l) => isChanged(l.id)) || JSON.stringify(S.layout) !== S.autoLayout,
    jump: (x) => jumpTo(x),
  });
  controls = createControls({
    S, extent, apply, tell, stop, snapshot: snap, commit, jump: (x) => jumpTo(x),
    edit: () => clone({ layout: S.layout, lanes: S.lanes }),
    info: () => ({ durA: S.A.duration, durB: S.B.duration, a: S.a, b: S.b, plan: S.plan }),
    preview: listen,
    undo: () => travel(S.history, S.redo), redo: () => travel(S.redo, S.history),
    reset: () => { load(true); tell('Planned again.'); },
    replan: () => load(false, true),
    restore: (before, box) => { const v = JSON.parse(before); S.layout = v.layout; S.lanes = v.lanes; S.view = [...box]; },
    drawAll: () => { view.tell(); drawAll(); },
  });
  buildGrids();
  $('#gridBox').open = !!Prefs.get('labGrid');
  $('#gridBox').addEventListener('toggle', () => { if ($('#gridBox').open !== !!Prefs.get('labGrid')) Prefs.set('labGrid', $('#gridBox').open); });
  wireRuler(); wireWave('A'); wireWave('B'); wirePinch();
  // pointing at the timeline tells what happens there
  const stageBox = $('#stage'), ghost = $('#hoverline');
  stageBox.addEventListener('pointermove', (e) => {
    const cv = $('#ruler'), r = cv.getBoundingClientRect(), p = e.clientX - r.left;
    S.hover = p >= 0 && p <= r.width && e.pointerType !== 'touch' ? barAt(p, r.width) : null;
    ghost.style.display = S.hover == null ? 'none' : 'block';
    ghost.style.left = cv.offsetLeft + p + 'px';
    if (S.playX == null && !e.buttons) view.now(moment(), S.hover == null ? 'At the cursor' : 'At the pointer');
  });
  stageBox.addEventListener('pointerleave', () => { S.hover = null; ghost.style.display = 'none'; if (S.playX == null) view.now(moment(), 'At the cursor'); });
  $('#stage').addEventListener('wheel', (e) => {
    const cv = $('#ruler'), r = cv.getBoundingClientRect(), span = S.view[1] - S.view[0];
    if (e.ctrlKey || e.metaKey || (e.target === cv && !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX))) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, barAt(clamp(e.clientX - r.left, 0, r.width), r.width)); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const d = ((e.deltaX || e.deltaY) / r.width) * span; S.view = [S.view[0] + d, S.view[1] + d]; drawAll(); }
  }, { passive: false });
  addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'checkbox') return;
    if (e.code === 'Space') { e.preventDefault(); $('#play').click(); }
    else if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!e.repeat) tap(preview.check?.side || tapSide); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) $('#redo').click(); else $('#undo').click(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); $('#redo').click(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); $('#delPoint')?.click(); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const d = e.key === 'ArrowLeft' ? -1 : 1; if (e.shiftKey) controls.run.shift(d); else setCursor(S.cursor + d); }
    else if (e.key === '[' || e.key === ']') controls.run.swap(e.key === '[' ? -1 : 1);
    else if (e.key === '-' || e.key === '+' || e.key === '=') controls.run.length(e.key === '-' ? -4 : 4);
    else if (e.key.toLowerCase() === 's') listen('swap');
    else if (e.key.toLowerCase() === 'd') setDraw(!S.draw);
    else if (e.key === 'Home') { e.preventDefault(); listen('start'); }
    else if (e.key === '/') { e.preventDefault(); $('#ask').focus(); }
  });
  new ResizeObserver(() => drawAll()).observe($('#stage'));
  new ResizeObserver(() => drawAll()).observe($('#maps'));
  const [ha, hb] = location.hash.slice(1).split('/').map((v) => { try { return byId(decodeURIComponent(v || '')); } catch { return null; } });
  if (practice.resume()) { /* back at the practice pair you were on */ } else if (ha && hb) pick(ha, hb); else randomPair();
  window.__lab = { S, preview, extent };                                     // for tests
}

start().catch((e) => { console.error(e); $('#summary').textContent = 'The Mix lab could not start: ' + e.message; });
