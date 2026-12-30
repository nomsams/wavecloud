// The DJ controller screen: a landscape, full-screen, multi-touch surface (two decks, mixer, waveforms side by side), the track picker
// and the sequencer view for recordings. Everything is positioned in "design units" of a 1000 x 440 stage that is scaled to the screen.
import { $, $$, esc, toast, camelotOf, clamp } from './util.js';
import { harmonyRel } from './dj.js';
import { Prefs } from './store.js';
import { Controller, RANGES, REV_SEC, KEYS } from './ctl-engine.js';
import { sendRecording } from './recsend.js';

const COLORS = ['#29b6ff', '#ff4d94'];
const HOT = ['#ff5252', '#ffb020', '#3ddc84', '#a778ff'];
const LOOPS = [1, 2, 4, 8];
const LEADS = [4, 8, 16, 32];                                                              // pre-roll: beats before the point
const KEYNAMES = { gain: 'Gain', hi: 'High', mi: 'Mid', lo: 'Low', filt: 'Filter', vol: 'Volume', tempo: 'Tempo' };
const pos = (x, y, w, h, extra = '') => `style="--x:${x};--y:${y};--w:${w};--h:${h};${extra}"`;
const mmss = (s) => { s = Math.max(0, s); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
const TAU = Math.PI * 2;

export function initController({ player, loader, library, dj }) {
  const eng = new Controller(player, loader);
  eng.library = library; eng.dj = dj;
  const root = document.createElement('div');
  root.id = 'ctl'; root.className = 'ctl'; root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'DJ controller');
  document.body.appendChild(root);

  // ------------------------------------------------------------------ markup
  const knob = (d, k, label, x, y, def = 0.5, w = 60, h = 66) => `<div class="a c-kn" ${pos(x, y, w, h)} data-ctl="knob" data-d="${d}" data-k="${k}" data-def="${def}"><i></i><b>${label}</b></div>`;
  const Y0 = 146;                                                                           // controls of a deck start here (its waveform sits above, inside the deck)
  const btn = (cls, a, d, x, y, w, h, label, extra = '', n = null) => `<div class="a c-btn ${cls}" ${pos(x, y, w, h, extra)} data-ctl="btn" data-a="${a}" data-d="${d}"${n != null ? ` data-n="${n}"` : ''}><span>${label}</span></div>`;
  const deckHTML = (i) => {
    const X = i ? 642 : 0, tx = i ? X + 298 : X + 4, jx = i ? X + 100 : X + 64, bx = i ? X + 4 : X + 264, c = COLORS[i];
    return `<div class="a c-deckbg" ${pos(X, 38, 358, 402, `--c:${c}`)}></div>
      <div class="a c-wave" ${pos(X + 4, 42, 350, 100, `--c:${c}`)} data-ctl="wave" data-d="${i}"><canvas data-f="wave${i}"></canvas>
        <div class="c-wi"><b data-f="title${i}">Load a song</b><span data-f="info${i}"></span></div><div class="c-wt" data-f="time${i}"></div>
        <div class="c-load" data-ctl="btn" data-a="load" data-d="${i}">LOAD</div>
        ${btn('c-wb', 'gridL', i, 178, 3, 24, 20, '◂')}${btn('c-wb', 'gridR', i, 204, 3, 24, 20, '▸')}${btn('c-wb', 'zout', i, 236, 3, 24, 20, '−')}${btn('c-wb', 'zin', i, 262, 3, 24, 20, '+')}</div>
      ${btn('c-sm', 'range', i, tx, Y0, 56, 26, '±8%')}
      <div class="a c-fd c-tempo" ${pos(tx, Y0 + 30, 56, 100)} data-ctl="fader" data-d="${i}" data-k="tempo" data-def="0.5" data-map="tempo"><u></u><i></i></div>
      ${btn('c-sm c-bend', 'bend-', i, tx, Y0 + 134, 27, 30, '−')}${btn('c-sm c-bend', 'bend+', i, tx + 29, Y0 + 134, 27, 30, '+')}
      <div class="a c-read" ${pos(tx, Y0 + 167, 56, 12)} data-f="tempo${i}">0.0%</div>
      ${btn('c-tap', 'tap', i, tx, Y0 + 182, 56, 34, 'TAP')}
      ${btn('c-sm c-bpm', 'bpm-', i, tx, Y0 + 219, 27, 34, '−')}${btn('c-sm c-bpm', 'bpm+', i, tx + 29, Y0 + 219, 27, 34, '+')}
      ${btn('c-sm c-hd', 'half', i, tx, Y0 + 256, 27, 30, '÷2')}${btn('c-sm c-hd', 'double', i, tx + 29, Y0 + 256, 27, 30, '×2')}
      <div class="a c-jog" ${pos(jx, Y0 + 4, 196, 196, `--c:${c}`)} data-ctl="jog" data-d="${i}"><div class="c-ring"></div><div class="c-plat"><i></i><em>${'AB'[i]}</em></div><canvas class="c-jd" data-f="jd${i}"></canvas></div>
      ${btn('c-sync', 'sync', i, bx, Y0 + 4, 90, 58, 'SYNC')}
      ${btn('c-match', 'match', i, bx, Y0 + 66, 90, 46, 'MATCH')}
      ${btn('c-cue', 'cue', i, bx, Y0 + 116, 90, 50, 'CUE')}
      ${btn('c-play', 'play', i, bx, Y0 + 170, 90, 52, '▶')}
      ${[0, 1, 2, 3].map((n) => btn('c-pad', 'hot', i, jx + n * 50, Y0 + 206, 46, 30, n + 1, `--pc:${HOT[n]}`, n)).join('')}
      ${LEADS.map((b, n) => btn('c-lead', 'lead', i, jx + n * 50, Y0 + 238, 46, 26, '⟲' + b, '', b)).join('')}
      ${LOOPS.map((b, n) => btn('c-pad c-loop', 'loop', i, jx + n * 50, Y0 + 268, 46, 22, b, '--pc:#3ddc84', b)).join('')}
      ${btn('c-sm c-lo', 'loopoff', i, bx, Y0 + 268, 90, 22, 'LOOP OFF')}`;
  };
  const stripHTML = (i) => {
    const x0 = i ? 504 : 366;
    return `${knob(i, 'gain', 'GAIN', x0 + 4, 42)}${knob(i, 'filt', 'FILTER', x0 + 66, 42)}${knob(i, 'hi', 'HIGH', x0 + 4, 112)}${knob(i, 'mi', 'MID', x0 + 66, 112)}${knob(i, 'lo', 'LOW', x0 + 4, 182)}
      ${btn('c-sm c-hp', 'hp', i, x0 + 70, 186, 52, 50, '🎧')}
      <div class="a c-meter" ${pos(x0 + 106, 254, 20, 146)} data-f="vu${i}"><i></i></div>
      <div class="a c-fd c-vol" ${pos(x0 + 14, 254, 80, 146)} data-ctl="fader" data-d="${i}" data-k="vol" data-def="1"><u></u><i></i></div>`;
  };
  root.innerHTML = `
    <div class="ctl-rot"><b>Turn your phone sideways</b><span>The DJ controller is made for landscape.</span><button class="c-x" data-a="close">Close</button></div>
    <div class="ctl-stage">
      <div class="a c-top" ${pos(0, 0, 1000, 36)}></div>
      ${btn('c-sm', 'close', -1, 6, 4, 56, 28, '✕')}
      <div class="a c-logo" ${pos(70, 7, 150, 22)}>WAVECLOUD <b>DJ</b></div>
      ${btn('c-top-b c-split', 'split', -1, 226, 4, 160, 28, '🎧 SPLIT · L cue | R main')}
      <div class="a c-lab" ${pos(392, 12, 66, 14)}>MASTER</div>
      ${knob(-1, 'master', '', 462, 0, 0.75, 46, 36).replace('<b></b>', '')}
      <div class="a c-meter h" ${pos(504, 13, 66, 10)} data-f="vuM"><i></i></div>
      <div class="a c-lab" ${pos(574, 12, 58, 14)}>CUE LVL</div>
      ${knob(-1, 'hp', '', 636, 0, 0.8, 46, 36).replace('<b></b>', '')}
      ${btn('c-top-b', 'auto', -1, 690, 4, 82, 28, 'AUTO')}${btn('c-top-b c-rec', 'rec', -1, 776, 4, 82, 28, '● REC')}${btn('c-top-b', 'seq', -1, 862, 4, 82, 28, 'SEQ')}${btn('c-top-b c-ovl', 'ovl', -1, 948, 4, 48, 28, 'OVL')}
      ${deckHTML(0)}${deckHTML(1)}
      <div class="a c-mixbg" ${pos(362, 38, 276, 402)}></div>
      ${stripHTML(0)}${stripHTML(1)}
      <div class="a c-fd c-xf" ${pos(370, 404, 260, 32)} data-ctl="fader" data-d="-1" data-k="xf" data-def="0.5" data-h="1"><u></u><i></i></div>
    </div>
    <div class="ctl-pick" hidden></div>
    <div class="ctl-seq" hidden></div>`;
  const stage = $('.ctl-stage', root), pickEl = $('.ctl-pick', root), seqEl = $('.ctl-seq', root);
  const fEl = (n) => stage.querySelector(`[data-f="${n}"]`);
  const waves = [fEl('wave0'), fEl('wave1')];

  // ------------------------------------------------------------------ showing the values
  const visuals = new Map();                                                                 // 'd.key' -> element
  for (const el of $$('[data-k]', stage)) visuals.set(el.dataset.d + '.' + el.dataset.k, el);
  const show = (i, key, v) => {
    const el = visuals.get(i + '.' + key);
    if (!el) return;
    if (el.dataset.ctl === 'knob') el.style.setProperty('--r', ((v - 0.5) * 270).toFixed(1));
    else el.style.setProperty('--v', (el.dataset.map === 'tempo' ? (v + 1) / 2 : v).toFixed(4));
  };
  const showAll = () => {
    if (!eng.ready) { for (const el of visuals.values()) { const k = el.dataset.k; show(Number(el.dataset.d), k, k === 'tempo' ? 0 : k === 'vol' ? 1 : k === 'master' ? eng.master : k === 'hp' ? eng.hp : 0.5); } return; }
    for (const d of eng.decks) for (const k of KEYS) show(d.i, k, d.p[k]);
    show(-1, 'xf', eng.xf); show(-1, 'master', eng.master); show(-1, 'hp', eng.hp);
  };
  const tempoText = (d) => { const r = d.baseRate; const pc = (r - 1) * 100; return `${pc >= 0 ? '+' : '−'}${Math.abs(pc).toFixed(1)}%`; };
  function syncState() {
    for (const d of eng.decks) {
      const q = (a, n) => stage.querySelector(`[data-a="${a}"][data-d="${d.i}"]${n != null ? `[data-n="${n}"]` : ''}`);
      q('play').classList.toggle('on', d.playing);
      q('play').firstChild.textContent = d.playing ? '❚❚' : '▶';
      q('sync').classList.toggle('on', d.sync);
      q('range').firstChild.textContent = `±${Math.round(d.range * 100)}%`;
      q('cue').classList.toggle('on', d.preview === true);
      q('hp').classList.toggle('on', d.pfl);

      for (let n = 0; n < 4; n++) { const p = q('hot', n); p.classList.toggle('set', d.hot[n] != null); p.title = d.hot[n] != null ? 'Jump to ' + mmss(d.hot[n]) + ' (hold to clear)' : 'Tap to set a cue here'; }
      for (const b of LOOPS) q('loop', b).classList.toggle('on', !!d.loop && d.loop.beats === b);
      const t = d.track;
      fEl('title' + d.i).textContent = t ? t.title : 'Load a song';
      const m = d.mix;
      fEl('info' + d.i).textContent = t ? [m ? `${(m.bpm * d.el.playbackRate).toFixed(1)} BPM` : '', m && m.keyConf >= 0.5 ? camelotOf(m.key) : '', t.artist || ''].filter(Boolean).join(' · ') : '';
    }
    $('[data-a="auto"]', stage).classList.toggle('on', eng.auto.on);
    { const ap = eng.auto.plan, nm = { blend: 'BLEND', drop: 'DROP', cut: 'CUT', fade: 'FADE', brake: 'BRAKE', smooth: 'SMOOTH' };            // what the Auto-DJ is doing right now
      $('[data-a="auto"] span', stage).textContent = eng.auto.on && ap && eng.auto.state === 'mix' ? (nm[ap.type] || 'MIX') + (ap.jerk ? '+J' : '') + (ap.echo ? '+E' : '') : 'AUTO'; }
    $('[data-a="ovl"]', stage).classList.toggle('on', overlayOn);
    $('[data-a="split"]', stage).classList.toggle('on', eng.split);
    stage.classList.toggle('split', eng.split);
    $('[data-a="rec"]', stage).classList.toggle('on', eng.rec.on);
    $('[data-a="seq"]', stage).classList.toggle('on', !seqEl.hidden);
  }
  eng.addEventListener('param', (e) => { const { i, key, v } = e.detail; if (key === 'range') syncState(); else show(i, key, v); });
  for (const t of ['state', 'load', 'rec', 'auto', 'seq']) eng.addEventListener(t, () => { if (!root.hidden) syncState(); });

  // ------------------------------------------------------------------ touch handling (every finger is its own pointer)
  const touches = new Map();
  const FS_SLOW = 28, FS_LEAVE = 260, FS_DWELL = 0.45, FS_RAMP = 0.9;                              // fine search: resting speed (design units/s), speed that ends it, seconds to rest before it starts, seconds to reach full magnification
  const fsWait = [0, 0];                                                                         // 0..1: how far the resting finger is from starting the magnification
  const zf = [1, 1], zmode = ['', ''], zAnchor = [{ t: 0, fx: 0 }, { t: 0, fx: 0 }];                // magnification while a finger holds still on a waveform / the overview strip (1 = normal)
  const waveTouch = (d) => { for (const t of touches.values()) if (t.kind === 'wave' && t.d === d && t.moved && !t.pinch) return t; return null; };
  const pinch = new Map();                                                                 // pointerId -> what it is doing
  const px = () => stage.getBoundingClientRect().width / 1000;
  stage.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-ctl]');
    if (!el || !eng.ready) return;
    e.preventDefault();
    const kind = el.dataset.ctl, d = Number(el.dataset.d);
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (kind === 'knob' || kind === 'fader') {
      const key = el.dataset.k, now = performance.now();
      if (now - (el._tap || 0) < 480) { reset(el); el._tap = 0; flash(el); return; }          // double tap: back to the resting value
      const horiz = !!el.dataset.h, cur = eng.get(d, key), val = key === 'tempo' ? (cur + 1) / 2 : cur;
      touches.set(e.pointerId, { kind, el, d, key, x: e.clientX, y: e.clientY, v0: val, horiz, tempo: key === 'tempo', moved: false });
      el.classList.add('hold');
    } else if (kind === 'wave') {
      const dk = eng.decks[d];
      if (!dk?.track) return;
      const r = el.getBoundingClientRect(), over = (e.clientY - r.top) > r.height - 17 * px();
      const tc = { kind, el, d, x: e.clientX, t0: dk.pos, w: r.width, over, moved: false, wasPlaying: dk.playing, last: 0, to: dk.pos, px: e.clientX, py: e.clientY, ax: e.clientX, left: r.left, lastX: e.clientX, lastT: performance.now(), vel: 0 };
      touches.set(e.pointerId, tc);
      const other = [...touches.values()].find((x) => x.kind === 'wave' && x.d === d && x !== tc && !x.over);
      if (other && !over) { pinch.set(d, { dist0: Math.hypot(other.px - tc.px, other.py - tc.py) || 1, w0: wz[d], a: other, b: tc }); other.pinch = tc.pinch = true; return; }   // two fingers on one waveform: pinch to zoom
      if (over) { tc.to = clamp((e.clientX - r.left) / r.width, 0, 1) * dk.dur; tc.moved = true; if (tc.wasPlaying) eng.pause(d); eng.seek(d, tc.to, { quiet: true }); }
    } else if (kind === 'jog') {
      const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = Math.hypot(e.clientX - cx, e.clientY - cy) / (r.width / 2);
      const zone = rad < 0.7 ? 'scratch' : 'bend';
      eng.jogStart(d, zone);
      touches.set(e.pointerId, { kind, el, d, cx, cy, a: Math.atan2(e.clientY - cy, e.clientX - cx), t: performance.now(), zone });
      el.classList.add('hold', zone);
    } else if (kind === 'btn') {
      const a = el.dataset.a, n = el.dataset.n != null ? Number(el.dataset.n) : null;
      el.classList.add('down');
      const tc = { kind, el, d, a, n, t: performance.now() };
      tc.pid = e.pointerId;
      touches.set(e.pointerId, tc);
      press(a, d, n, tc);
    }
  });
  const flash = (el) => { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 260); };
  const reset = (el) => {
    const d = Number(el.dataset.d), key = el.dataset.k, def = Number(el.dataset.def);
    eng.set(d, key, key === 'tempo' ? (def * 2 - 1) : def);
    if (key === 'tempo' && eng.decks[d]?.sync) eng.setSync(d, false);
  };
  stage.addEventListener('pointermove', (e) => {
    const tc = touches.get(e.pointerId);
    if (!tc) return;
    if (tc.kind === 'knob' || tc.kind === 'fader') { if (!tc.moved && Math.hypot(e.clientX - tc.x, e.clientY - tc.y) > 7) tc.moved = true; }
    if (tc.kind === 'knob') {
      const v = clamp(tc.v0 + (tc.y - e.clientY) / (130 * px()), 0, 1);
      eng.set(tc.d, tc.key, v);
    } else if (tc.kind === 'fader') {
      const r = tc.el.getBoundingClientRect(), cap = (tc.horiz ? 40 : 26) * px();
      const span = (tc.horiz ? r.width : r.height) - cap, dv = tc.horiz ? (e.clientX - tc.x) / span : (tc.y - e.clientY) / span;
      const v = clamp(tc.v0 + dv, 0, 1);
      eng.set(tc.d, tc.key, tc.tempo ? v * 2 - 1 : v);
    } else if (tc.kind === 'wave') {
      const dk = eng.decks[tc.d], dx = e.clientX - tc.x;
      tc.px = e.clientX; tc.py = e.clientY;
      const pn = pinch.get(tc.d);
      if (tc.pinch) { if (pn && pn.a.pinch && pn.b.pinch) wz[tc.d] = clamp(pn.w0 * pn.dist0 / (Math.hypot(pn.a.px - pn.b.px, pn.a.py - pn.b.py) || 1), 1.2, 40); return; }
      const nowM = performance.now();
      if (nowM - tc.lastT >= 90) { tc.vel = (Math.abs(e.clientX - tc.lastX) / (nowM - tc.lastT)) * 1000 / px(); tc.lastX = e.clientX; tc.lastT = nowM; }       // how fast the finger moves (design units / s), measured over ~90 ms so the jitter of a resting thumb does not count
      if (!tc.moved && Math.abs(dx) < 4 * px()) return;
      if (!tc.moved) { tc.moved = true; if (tc.wasPlaying) eng.pause(tc.d); }
      const dur = dk.dur || 1, mv = e.clientX - tc.ax; tc.ax = e.clientX;
      // the song follows the finger by the distance moved, at the magnification of the moment (so holding still and moving a little searches finely)
      tc.to = clamp(tc.to + (tc.over ? 1 : -1) * (mv / tc.w) * (tc.over ? dur * zf[tc.d] : wz[tc.d] * zf[tc.d] * (dk.el.playbackRate || 1)), 0, dur);
      const now = performance.now();
      if (now - tc.last > 45) { tc.last = now; eng.seek(tc.d, tc.to, { quiet: true }); }
    } else if (tc.kind === 'jog') {
      const a = Math.atan2(e.clientY - tc.cy, e.clientX - tc.cx), now = performance.now();
      let da = a - tc.a; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
      eng.jogMove(tc.d, da, (now - tc.t) / 1000);
      tc.a = a; tc.t = now;
    }
  });
  const release = (e) => {
    const tc = touches.get(e.pointerId);
    if (!tc) return;
    touches.delete(e.pointerId);
    tc.el.classList.remove('hold', 'down', 'scratch', 'bend');
    if ((tc.kind === 'knob' || tc.kind === 'fader') && !tc.moved) tc.el._tap = performance.now();
    if (tc.kind === 'wave') { if (tc.pinch) pinch.delete(tc.d); else if (tc.moved) { eng.seek(tc.d, tc.to); if (tc.wasPlaying) eng.play(tc.d); } }
    else if (tc.kind === 'jog') eng.jogEnd(tc.d);
    else if (tc.kind === 'btn') unpress(tc.a, tc.d, tc.n, tc);
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  let hintCue = false, hintLead = false;
  const wz = [9, 9];                                                                          // seconds across a waveform (zoom)
  let overlayOn = !!Prefs.get('ctlOverlay');
  const zoomBy = (d, k) => { wz[d] = clamp(wz[d] * k, 1.2, 40); };
  function press(a, d, n, tc) {
    if (a === 'close') return close();
    if (a === 'load') return;                                                               // opens on release (see unpress)
    if (a === 'auto') { eng.setAuto(!eng.auto.on); if (eng.auto.on) toast('Auto: the controller picks songs and mixes them', 2200); return; }
    if (a === 'rec') { if (eng.rec.on) { eng.stopRec(); } else { eng.startRec(); toast('Recording: every move is saved with its place in the song', 2400); } return; }
    if (a === 'seq') return toggleSeq();
    if (a === 'ovl') { overlayOn = !overlayOn; Prefs.set('ctlOverlay', overlayOn); syncState(); if (overlayOn) toast('Overlay: the other deck\'s waveform is drawn over this one', 2200); return; }
    if (a === 'zin' || a === 'zout') { const go = (k) => { zoomBy(d, a === 'zin' ? 1 / 1.12 : 1.12); tc.rep = setTimeout(() => go(k + 1), k > 0 ? 45 : 380); }; go(0); return; }
    if (a === 'gridL' || a === 'gridR') { const step = a === 'gridL' ? -0.005 : 0.005; const go = (k) => { const s = eng.shiftGrid(d, step * (k > 14 ? 3 : 1)); if (s != null) toast('Grid ' + (s >= 0 ? '+' : '−') + Math.abs(Math.round(s * 1000)) + ' ms', 600); if (s != null) tc.rep = setTimeout(() => go(k + 1), k > 0 ? 70 : 380); }; go(0); return; }
    if (a === 'split') { eng.setSplit(!eng.split); if (eng.split) toast('Split on: left ear = preview of the deck that is not playing live (or the HEAD buttons), right ear = main mix. Use headphones.', 4200); return; }
    if (a === 'hp') { eng.togglePfl(d); return; }
    const dk = eng.decks[d];
    if (a === 'range') { const k = RANGES.indexOf(dk.range); eng.setRange(d, RANGES[(k + 1) % RANGES.length]); return; }
    if (!dk?.track) { if (a !== 'bend-' && a !== 'bend+') toast('Load a song on this deck first'); return; }
    if (a === 'loopoff') { eng.setLoop(d, 0); return; }
    if (a === 'match') { eng.matchTempo(d); return; }
    if (a === 'tap') { const r = eng.tapTempo(d); if (r) { const sp = tc.el.firstChild; sp.textContent = r.bpm ? r.bpm.toFixed(1) : 'TAP ' + r.n; clearTimeout(tc.el._rt); tc.el._rt = setTimeout(() => { sp.textContent = 'TAP'; }, 2500); } return; }
    if (a === 'half' || a === 'double') { const was = dk.mix?.bpm, b = eng.scaleBpm(d, a === 'half' ? 0.5 : 2); if (b != null) toast(was.toFixed(1) + ' → ' + b.toFixed(1) + ' BPM (the grid, not the speed)', 1600); return; }
    if (a === 'bpm-' || a === 'bpm+') { const step = a === 'bpm-' ? -0.1 : 0.1; const go = (k) => { const b = eng.adjustBpm(d, step); if (b != null) toast(b.toFixed(1) + ' BPM', 700); tc.rep = setTimeout(() => go(k + 1), k > 8 ? 60 : 130); }; go(0); return; }
    if (a === 'lead') { if (eng.leadIn(d, n) && !hintLead) { hintLead = true; toast('Pre-roll: jumps ' + n + ' beats before this point, on the grid, so the song reaches it after ' + n + ' beats', 3400); } return; }
    if (a === 'play') eng.toggle(d);
    else if (a === 'cue') eng.cueDown(d);
    else if (a === 'sync') eng.setSync(d, !dk.sync);
    else if (a === 'hot') {                                                                 // empty pad: store a cue here; set pad: jump there, HOLD to remove it
      const had = dk.hot[n] != null; tc.prev = { pos: dk.pos, playing: dk.playing };
      eng.hotDown(d, n);
      if (!had) { if (!hintCue) { hintCue = true; toast('Cue saved. Hold a cue pad to remove it', 2600); } }
      else {
        tc.vis = setTimeout(() => tc.el.classList.add('clearing'), 220);
        tc.long = setTimeout(() => {
          if (touches.get(tc.pid) !== tc) return;
          eng.hotClear(d, n); tc.cleared = true; tc.el.classList.remove('clearing');
          dk.preview = false; if (!tc.prev.playing) eng.pause(d); eng.seek(d, tc.prev.pos, { quiet: true });           // as if the pad had not been touched
          toast('Cue ' + (n + 1) + ' removed', 1400); navigator.vibrate?.(30);
        }, 650);
      }
    }
    else if (a === 'loop') eng.setLoop(d, n);
    else if (a === 'bend-') eng.nudge(d, -1);
    else if (a === 'bend+') eng.nudge(d, 1);
    if (navigator.vibrate && a !== 'bend-' && a !== 'bend+') navigator.vibrate(6);
  }
  function unpress(a, d, n, tc) {
    if (a === 'load') { openPicker(d); return; }
    if (a === 'cue') eng.cueUp(d);
    else if (a === 'hot') { clearTimeout(tc.long); clearTimeout(tc.vis); tc.el.classList.remove('clearing'); eng.hotUp(d); }
    else if (a === 'bpm-' || a === 'bpm+' || a === 'zin' || a === 'zout' || a === 'gridL' || a === 'gridR') clearTimeout(tc.rep);
    else if (a === 'bend-' || a === 'bend+') eng.nudge(d, 0);
  }

  // ------------------------------------------------------------------ the frame loop
  let raf = 0;
  const dpr = () => Math.min(2.5, window.devicePixelRatio || 1);
  let lastF = 0, awakeUntil = 0;                                                                        // awakeUntil: keep drawing at full speed until this time (after the engine changed something)
  for (const ev of ['state', 'load', 'param', 'auto', 'rec']) eng.addEventListener(ev, () => { awakeUntil = performance.now() + 700; });
  addEventListener('resize', () => { awakeUntil = performance.now() + 700; });
  function frame() {
    raf = requestAnimationFrame(frame);
    if (root.hidden || !eng.ready) return;
    const nowF = performance.now();
    // Nothing plays, nobody touches the screen and no animation is running: the picture can only change when the engine says so, so run at
    // 4 frames a second instead of 60 (this is most of the time a phone sits on the DJ page, and what keeps it cool and the battery alive)
    const busy = touches.size > 0 || eng.decks.some((x) => x.playing) || zf[0] < 0.999 || zf[1] < 0.999 || eng.rec.on || eng.auto?.on || nowF < awakeUntil;
    if (!busy && nowF - lastF < 250) return;
    const dtF = Math.min(0.1, (nowF - (lastF || nowF)) / 1000); lastF = nowF;
    for (const d of eng.decks) {
      const ft = waveTouch(d.i);                                                                 // hold still while dragging: more detail around the finger; let go: back to normal
      let tgt = 1;
      if (ft) {
        ft.vel *= Math.exp(-dtF / 0.15);
        const mn = ft.over ? 0.04 : 0.1, deep = zf[d.i] < 0.9;
        // only a finger that rests (or crawls) for FS_DWELL seconds magnifies, so scrubbing through a song at normal speed never starts it;
        // once magnified it stays while the finger crawls, and falls back (and has to dwell again) when it speeds up
        if (ft.vel < FS_SLOW) ft.dwell = (ft.dwell || 0) + dtF; else if (ft.vel > (deep ? FS_LEAVE : FS_SLOW)) ft.dwell = 0;
        let g = clamp(((ft.dwell || 0) - FS_DWELL) / FS_RAMP, 0, 1); g = g * g * (3 - 2 * g);                // 0 → 1 eased
        g *= 1 - clamp((ft.vel - FS_SLOW) / (FS_LEAVE - FS_SLOW), 0, 1);                                   // crawling a little: only partly
        fsWait[d.i] = ft.vel < FS_SLOW && !deep ? clamp((ft.dwell || 0) / (FS_DWELL + 0.15), 0, 1) : 0;
        tgt = Math.pow(mn, g);                                                                           // magnification steps are equal on a log scale: ×1 → ×10 feels even
        zmode[d.i] = ft.over ? 'o' : 'w'; zAnchor[d.i] = { t: ft.to, fx: clamp((ft.px - ft.left) / ft.w, 0, 1) };
      }
      if (!ft) fsWait[d.i] = 0;
      zf[d.i] += (tgt - zf[d.i]) * (1 - Math.exp(-dtF / (tgt < zf[d.i] ? 0.12 : 0.2)));
      if (!ft && zf[d.i] > 0.995) { zf[d.i] = 1; zmode[d.i] = ''; }
      drawWave(d); drawJog(d);
      const jog = stage.querySelector(`.c-jog[data-d="${d.i}"]`);
      const rot = d.track ? (d.pos / REV_SEC) * 360 : 0;
      jog.style.setProperty('--rot', (rot % 360).toFixed(1));
      const m = d.mix, left = d.dur - d.pos;
      fEl('time' + d.i).textContent = d.track ? `${mmss(d.pos)}  −${mmss(left)}` : '';
      fEl('tempo' + d.i).textContent = d.track ? tempoText(d) : '';
      if (d.track) fEl('info' + d.i).textContent = [m ? `${(m.bpm * d.el.playbackRate).toFixed(1)} BPM` : '', m && m.keyConf >= 0.5 ? camelotOf(m.key) : '', d.track.artist || ''].filter(Boolean).join(' · ');
      const lv = d.playing ? clamp(Math.sqrt(d.level()) * 1.6, 0, 1) : 0;
      fEl('vu' + d.i).style.setProperty('--lv', lv.toFixed(3));
      stage.querySelector('[data-a="hp"][data-d="' + d.i + '"]').classList.toggle('mon', eng.cueOn(d.i));
    }
    fEl('vuM').style.setProperty('--lv', clamp(Math.sqrt(eng.masterLevel()) * 1.6, 0, 1).toFixed(3));
    const rb = $('[data-a="rec"] span', stage);
    rb.textContent = eng.rec.on ? '● ' + mmss((performance.now() - eng.rec.t0) / 1000) : '● REC';
    if (!seqEl.hidden) drawSeq();
  }

  /** amplitude 0..1 of a song's peaks at time t (linear between the bars) */
  const peakAt = (peaks, dur, t) => { const n = peaks.length, f = (t / dur) * n - 0.5, i = Math.floor(f), k = f - i; const a = peaks[clamp(i, 0, n - 1)] / 255, b = peaks[clamp(i + 1, 0, n - 1)] / 255; return a + (b - a) * k; };

  /**
   * Colour of a detailed column from what is in it (like the Serato colour waveform): the spectral centre of low / mid / high picks the hue,
   * red for bass and kicks, through yellow and green for the mids, to blue for hats and cymbals. A brighter core grows with the bass.
   */
  const detHue = (lo, mi, hi) => {
    const a = 2 * lo * lo, b = mi * mi, c = hi * hi, s = a + b + c || 1;
    return Math.round(((b * 0.5 + c) / s) * 215);
  };
  // every colour of the waveform is one of 216 hues in 5 variants: built once as strings (building them per column, 2000 times a frame, is
  // what made the detailed waveform heavy on phones: it made garbage for the collector every frame)
  const HUES = Array.from({ length: 216 }, (_, h) => ({
    full: 'hsl(' + h + ',85%,46%)', fullDim: 'hsl(' + h + ',50%,27%)', core: 'hsl(' + h + ',90%,66%)', coreDim: 'hsl(' + h + ',55%,38%)', strip: 'hsl(' + h + ',85%,50%)',
  }));
  const drawCol = (c, x, mid, amp, wd, dcol, dim) => {
    const v = Math.pow(dcol[0] / 255, 0.95) * amp, hp = HUES[detHue(dcol[1], dcol[2], dcol[3])];
    c.fillStyle = dim ? hp.fullDim : hp.full; c.fillRect(x, mid - v, wd, 2 * v);                                                              // the whole sound
    const q = v * (0.22 + 0.55 * dcol[1] / 255);                                                                                            // the core grows with the bass: kicks stand out
    c.fillStyle = dim ? hp.coreDim : hp.core; c.fillRect(x, mid - q, wd, 2 * q);
  };
  /**
   * The overview strip of the whole song never changes while nothing magnifies it, so it is drawn ONCE into an off-screen bitmap
   * (OffscreenCanvas where the browser has it, a detached canvas elsewhere) and every frame only copies that bitmap: about half of the
   * drawing work of a deck gone. Redrawn when the song, the width or the detail data change.
   */
  const ovCache = [null, null];
  function overviewBitmap(d, det, w, oh, r, step) {
    const key = d.track.id + '|' + w + '|' + oh + '|' + step, hit = ovCache[d.i];
    if (hit && hit.key === key) return hit.cv;
    const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, oh) : Object.assign(document.createElement('canvas'), { width: w, height: oh });
    const oc = cv.getContext('2d'), dur = d.dur || d.track.duration || 1, tmp = [0, 0, 0, 0];
    for (let x = 0; x < w; x += step) {
      const t1 = (x / w) * dur;
      if (!detMax(det, t1, t1 + (step / w) * dur, tmp)) continue;
      const v = Math.pow(tmp[0] / 255, 0.95) * (oh - 3 * r);
      oc.fillStyle = HUES[detHue(tmp[1], tmp[2], tmp[3])].strip; oc.fillRect(x, oh - 3 * r - v, step, v);
    }
    ovCache[d.i] = { key, cv };
    return cv;
  }
  /** strongest peak and the average [low, mid, high] of the detailed columns between t1 and t2 (a few are sampled when many fall in one pixel) */
  const detMax = (det, t1, t2, out) => {
    const i0 = Math.max(0, Math.floor(t1 * det.perSec) - 1), i1 = Math.min(det.cols - 1, Math.max(i0 + 2, Math.ceil(t2 * det.perSec)));
    out[0] = out[1] = out[2] = out[3] = 0;
    if (i0 > det.cols - 1) return false;
    const st = Math.max(1, Math.ceil((i1 - i0 + 1) / 10)), dd = det.data;
    let n = 0;
    for (let i = i0; i <= i1; i += st) { const o = i * 4; if (dd[o] > out[0]) out[0] = dd[o]; out[1] += dd[o + 1]; out[2] += dd[o + 2]; out[3] += dd[o + 3]; n++; }
    out[1] /= n; out[2] /= n; out[3] /= n;
    return true;
  };
  const SEC = { i: ['INTRO', '#6aa9ff'], d: ['MAIN', '#ff5a5a'], m: ['MELODY', '#b58cff'], b: ['BREAK', '#3ddc84'], o: ['OUTRO', '#ffb347'] };
  const dcol = [0, 0, 0, 0];

  /**
   * the scrolling waveform of a deck: `wz` seconds around the playhead (zoomable), the beat grid, cue points, loop, and the whole song underneath.
   * With OVL on, the other deck's waveform (and its beat ticks) is drawn over it, each song at its own speed, so you can see the kicks of the
   * song you are cueing in against the one that plays.
   */
  function drawWave(d) {
    const cv = waves[d.i], r = dpr(), w = cv.clientWidth * r, h = cv.clientHeight * r;
    if (!w) return;
    if (cv.width !== Math.round(w) || cv.height !== Math.round(h)) { cv.width = Math.round(w); cv.height = Math.round(h); }
    const c = cv.getContext('2d');
    c.clearRect(0, 0, w, h);
    const col = COLORS[d.i];
    if (!d.track) return;
    const peaks = loader.peaks(d.track), dur = d.dur || d.track.duration || 1, p = d.pos;
    const ovH = 16 * r, top = 26 * r, mid = top + (h - ovH - top) / 2, amp = (h - ovH - top) / 2 * 0.95, ph = 0.4;
    const rate = d.el.playbackRate || 1, zw = zmode[d.i] === 'w' ? zf[d.i] : 1, win = wz[d.i] * zw * rate;                                 // seconds of the song across the window (wz is real time)
    const t0 = p - win * ph, tx = (t) => ((t - t0) / win) * w;
    const det = loader.detail(d.track), mixi = d.mix;
    const step = Math.max(1, Math.round(r)), bot = h - ovH;
    if (det) {
      for (let x = 0; x < w; x += step) {
        const t = t0 + (x / w) * win;
        if (t < 0 || t > dur || !detMax(det, t, t + (step / w) * win, dcol)) continue;
        drawCol(c, x, mid, amp, step, dcol, x < w * ph);
      }
    } else if (peaks) {
      c.lineWidth = Math.max(1, r);
      for (let x = 0; x < w; x += 2 * r) {
        const t = t0 + (x / w) * win;
        if (t < 0 || t > dur) continue;
        const v = Math.pow(peakAt(peaks, dur, t), 0.9);
        c.strokeStyle = x < w * ph ? col + '77' : col;
        c.beginPath(); c.moveTo(x, mid - v * amp); c.lineTo(x, mid + v * amp); c.stroke();
      }
    } else { c.fillStyle = '#ffffff55'; c.font = (11 * r) + 'px sans-serif'; c.fillText('Loading waveform…', 12 * r, mid); }
    const g = d.grid(p);
    if (g) {
      const b0 = Math.ceil((t0 - g.o) / g.P), b1 = Math.floor((t0 + win - g.o) / g.P);
      if (b1 - b0 < 400) for (let b = b0; b <= b1; b++) {
        const x = tx(g.o + b * g.P), bar = ((b % (d.mix?.mt || 4)) + (d.mix?.mt || 4)) % (d.mix?.mt || 4) === 0;
        c.fillStyle = bar ? '#ffffff88' : '#ffffff30';
        c.fillRect(x, top, bar ? 1.5 * r : r, h - ovH - top);
      }
    }
    // the other deck on top of it
    const o = eng.decks[1 - d.i];
    if (overlayOn && o.track && o.track !== d.track) {
      const oc = COLORS[o.i], orate = o.el.playbackRate || 1, owin = wz[d.i] * zw * orate, ot0 = o.pos - owin * ph, opeaks = loader.peaks(o.track), odur = o.dur || o.track.duration || 1;
      if (opeaks) {
        c.lineWidth = Math.max(1, 1.2 * r); c.strokeStyle = oc + 'dd';
        c.beginPath();
        for (let x = 0; x < w; x += 2 * r) {
          const t = ot0 + (x / w) * owin;
          if (t < 0 || t > odur) continue;
          const v = Math.pow(peakAt(opeaks, odur, t), 0.9) * 0.8;
          c.moveTo(x, mid - v * amp); c.lineTo(x, mid + v * amp);
        }
        c.stroke();
      }
      const og = o.grid(o.pos);
      if (og) {
        const b0 = Math.ceil((ot0 - og.o) / og.P), b1 = Math.floor((ot0 + owin - og.o) / og.P);
        if (b1 - b0 < 400) for (let b = b0; b <= b1; b++) {
          const x = ((og.o + b * og.P - ot0) / owin) * w, bar = ((b % (o.mix?.mt || 4)) + (o.mix?.mt || 4)) % (o.mix?.mt || 4) === 0;
          c.fillStyle = oc; c.fillRect(x - r, h - ovH - (bar ? 12 : 7) * r, 2 * r, (bar ? 12 : 7) * r);
        }
      }
    }
    // what is happening in the song: the parts (intro, main, melody, break, outro) as a ribbon, drops, and how long until the next part
    if (mixi?.secs?.length) {
      const secs = mixi.secs;
      c.font = '600 ' + (8 * r) + 'px sans-serif'; c.textBaseline = 'top';
      for (let n = 0; n < secs.length; n++) {
        const s0 = n === 0 ? 0 : secs[n][0], s1 = n + 1 < secs.length ? secs[n + 1][0] : dur;
        if (s1 < t0 || s0 > t0 + win) continue;
        const x0 = tx(s0), x1 = tx(s1), info = SEC[secs[n][1]] || SEC.d;
        c.fillStyle = info[1] + 'cc'; c.fillRect(Math.max(0, x0), top, Math.min(w, x1) - Math.max(0, x0) - r, 3 * r);
        if (x1 - Math.max(0, x0) > 46 * r) { c.fillStyle = info[1]; c.fillText(info[0], Math.max(x0, 0) + 3 * r, top + 5 * r); }
      }
      for (const t of mixi.drops || []) if (t >= t0 && t <= t0 + win) {
        const x = tx(t); c.fillStyle = '#ff5a5a'; c.beginPath(); c.moveTo(x - 4 * r, bot - 8 * r); c.lineTo(x + 4 * r, bot - 8 * r); c.lineTo(x, bot - 1 * r); c.fill();
        c.fillStyle = '#ffd0d0'; c.fillText('DROP', x + 5 * r, bot - 10 * r);
      }
      let cur = 0; while (cur + 1 < secs.length && secs[cur + 1][0] <= p) cur++;
      const nx = secs[cur + 1], bar = g ? (mixi?.mt || 4) * g.P : (mixi.bpm ? ((mixi.mt || 4) * 60) / mixi.bpm : 0);
      if (nx && bar) {
        const nb = Math.round((nx[0] - p) / bar), nm = (SEC[nx[1]] || SEC.d)[0];
        if (nb >= 1 && nb <= 64) { c.textAlign = 'left'; c.fillStyle = '#ffffffcc'; c.font = '600 ' + (9 * r) + 'px sans-serif'; c.fillText(nm + ' in ' + nb + (nb === 1 ? ' bar' : ' bars'), 4 * r, bot - 11 * r); c.textAlign = 'left'; }
      }
      c.textBaseline = 'alphabetic';
    }
    if (d.loop) { c.fillStyle = '#3ddc8433'; c.fillRect(tx(d.loop.a), top, tx(d.loop.b) - tx(d.loop.a), h - ovH - top); }
    const mark = (t, color) => { if (t == null || t < t0 || t > t0 + win) return; const x = tx(t); c.fillStyle = color; c.beginPath(); c.moveTo(x - 5 * r, top); c.lineTo(x + 5 * r, top); c.lineTo(x, top + 8 * r); c.fill(); c.fillRect(x - 0.5 * r, top, r, h - ovH - top); };
    mark(d.cue, '#ff9a1f');
    d.hot.forEach((t, n) => mark(t, HOT[n]));
    c.fillStyle = '#fff'; c.fillRect(w * ph - r, top, 2 * r, h - ovH - top);
    // overview of the whole song. While a finger drags it and stays in one place it magnifies around that place (like searching in a video)
    const oy = h - ovH + 2 * r, oh = ovH - 4 * r, zo = zmode[d.i] === 'o' && zf[d.i] < 0.995;
    const span = zo ? dur * zf[d.i] : dur, tA = zo ? zAnchor[d.i].t - zAnchor[d.i].fx * span : 0, ox = (t) => ((t - tA) / span) * w;
    c.fillStyle = zo ? '#ffffff1f' : '#ffffff12'; c.fillRect(0, oy, w, oh);
    if (det && !zo) c.drawImage(overviewBitmap(d, det, Math.round(w), Math.round(oh), r, step), 0, oy);
    else if (det) {
      for (let x = 0; x < w; x += step) {
        const t1 = tA + (x / w) * span;
        if (t1 < 0 || t1 > dur || !detMax(det, t1, t1 + (step / w) * span, dcol)) continue;
        const v = Math.pow(dcol[0] / 255, 0.95) * (oh - 3 * r);
        c.fillStyle = HUES[detHue(dcol[1], dcol[2], dcol[3])].strip; c.fillRect(x, oy + oh - 3 * r - v, step, v);
      }
    } else if (peaks) { const n = peaks.length; for (let x = 0; x < w; x += 2 * r) { const t1 = tA + (x / w) * span; if (t1 < 0 || t1 > dur) continue; const v = peaks[Math.min(n - 1, Math.floor((t1 / dur) * n))] / 255; c.fillStyle = col + '88'; c.fillRect(x, oy + oh * (1 - v), r, oh * v); } }
    if (mixi?.secs?.length) for (let n = 0; n < mixi.secs.length; n++) {
      const s0 = n === 0 ? 0 : mixi.secs[n][0], s1 = n + 1 < mixi.secs.length ? mixi.secs[n + 1][0] : dur;
      c.fillStyle = (SEC[mixi.secs[n][1]] || SEC.d)[1]; c.fillRect(ox(s0), oy + oh - 2.5 * r, Math.max(r, ((s1 - s0) / span) * w - r), 2.5 * r);
    }
    if (zo) {                                                                                  // beat ticks make the magnified strip readable
      const gg = d.grid(p);
      if (gg) { const b0 = Math.ceil((tA - gg.o) / gg.P), b1 = Math.floor((tA + span - gg.o) / gg.P); if (b1 - b0 < 300) for (let b = b0; b <= b1; b++) { c.fillStyle = ((b % (d.mix?.mt || 4)) + (d.mix?.mt || 4)) % (d.mix?.mt || 4) === 0 ? '#ffffff99' : '#ffffff40'; c.fillRect(ox(gg.o + b * gg.P), oy, r, oh); } }
    }
    d.hot.forEach((t, n) => { if (t != null) { c.fillStyle = HOT[n]; c.fillRect(ox(t), oy, 2 * r, oh); } });
    c.fillStyle = '#fff'; c.fillRect(ox(p) - r, oy - r, 2 * r, oh + 2 * r);
    if (fsWait[d.i] > 0.02 && zf[d.i] >= 0.9) {                                                // the finger is resting: a little ring fills up before the magnification starts
      c.strokeStyle = '#ffd24a'; c.lineWidth = 2 * r; c.globalAlpha = 0.85; c.beginPath(); c.arc(w - 12 * r, top + 12 * r, 6 * r, -Math.PI / 2, -Math.PI / 2 + TAU * fsWait[d.i]); c.stroke(); c.globalAlpha = 1;
    }
    if (zf[d.i] < 0.9) {                                                                       // the magnification
      c.font = '700 ' + (9 * r) + 'px sans-serif'; c.textAlign = 'right'; c.textBaseline = 'top'; c.fillStyle = '#ffd24a';
      c.fillText('×' + Math.round(1 / zf[d.i]) + (zmode[d.i] === 'o' ? '  FINE SEARCH' : '  FINE'), w - 4 * r, top + 5 * r); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    }
  }

  /** the platter of a deck: progress ring with cues, beat dots, BPM, key, time (the spoke and the deck letter turn with the platter below it) */
  const jds = [stage.querySelector('[data-f="jd0"]'), stage.querySelector('[data-f="jd1"]')];
  function drawJog(d) {
    const cv = jds[d.i], r = dpr(), s = Math.round(cv.clientWidth * r);
    if (!s) return;
    if (cv.width !== s) { cv.width = cv.height = s; }
    const c = cv.getContext('2d'), k = s / 196, cx = s / 2;
    c.clearRect(0, 0, s, s);
    if (!d.track) return;
    const col = COLORS[d.i], dur = d.dur || 1, p = d.pos, a0 = -Math.PI / 2, ang = (t) => a0 + (clamp(t, 0, dur) / dur) * TAU, m = d.mix;
    const b = m ? d.beat(p) : 0, bi = Math.floor(b), frac = b - bi, pulse = d.playing && m ? Math.pow(1 - frac, 3) : 0;
    const rr = 85 * k;
    c.lineWidth = 5 * k; c.lineCap = 'butt';
    c.strokeStyle = '#ffffff16'; c.beginPath(); c.arc(cx, cx, rr, 0, TAU); c.stroke();
    if (m?.secs) for (let n = 0; n < m.secs.length; n++) {                                     // the parts of the song, on the outside of the ring
      const s0 = n === 0 ? 0 : m.secs[n][0], s1 = n + 1 < m.secs.length ? m.secs[n + 1][0] : dur;
      c.strokeStyle = (SEC[m.secs[n][1]] || SEC.d)[1] + 'aa'; c.lineWidth = 2 * k; c.beginPath(); c.arc(cx, cx, rr + 5 * k, ang(s0), ang(s1) - 0.012); c.stroke();
    }
    c.lineWidth = 5 * k;
    c.shadowColor = col; c.shadowBlur = (4 + 12 * pulse) * k;
    c.strokeStyle = col; c.beginPath(); c.arc(cx, cx, rr, a0, ang(p)); c.stroke();             // played
    c.shadowBlur = 0;
    if (d.loop) { c.strokeStyle = '#3ddc84'; c.lineWidth = 8 * k; c.beginPath(); c.arc(cx, cx, rr, ang(d.loop.a), ang(d.loop.b)); c.stroke(); }
    const tick = (t, color, len) => { const a = ang(t); c.strokeStyle = color; c.lineWidth = 3 * k; c.beginPath(); c.moveTo(cx + Math.cos(a) * (rr - len * k), cx + Math.sin(a) * (rr - len * k)); c.lineTo(cx + Math.cos(a) * (rr + len * k), cx + Math.sin(a) * (rr + len * k)); c.stroke(); };
    d.hot.forEach((t, n) => { if (t != null) tick(t, HOT[n], 7); });
    if (d.cue != null) tick(d.cue, '#ff9a1f', 5);
    const pa = ang(p); c.fillStyle = '#fff'; c.beginPath(); c.arc(cx + Math.cos(pa) * rr, cx + Math.sin(pa) * rr, 4.2 * k, 0, TAU); c.fill();
    // the centre
    c.fillStyle = '#080a0ed0'; c.beginPath(); c.arc(cx, cx, 52 * k, 0, TAU); c.fill();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const MT = m?.mt || 4;
    if (m) for (let n = 0; n < MT; n++) {                                                      // the beats of the bar
      const on = n === ((bi % MT) + MT) % MT && d.playing;
      c.fillStyle = on ? (n === 0 ? '#ff9a1f' : '#fff') : '#ffffff30'; c.beginPath(); c.arc(cx + (n - (MT - 1) / 2) * 9 * k, cx - 36 * k, (on ? 3 + 1.2 * pulse : 2.4) * k, 0, TAU); c.fill();
    }
    c.fillStyle = d.sync ? col : '#fff'; c.font = '800 ' + 21 * k + 'px ui-monospace, monospace';
    c.fillText(m ? (m.bpm * d.el.playbackRate).toFixed(1) : '—', cx, cx - 17 * k);
    const cam = m && m.keyConf >= 0.5 ? camelotOf(m.key) : '';
    c.font = '700 ' + 10 * k + 'px sans-serif'; c.fillStyle = '#ffffff90'; c.fillText('BPM', cx - (cam ? 18 : 0) * k, cx - 1 * k);
    if (cam) { c.fillStyle = 'hsl(' + ((parseInt(cam, 10) - 1) * 30) + ',80%,62%)'; c.fillText(cam, cx + 16 * k, cx - 1 * k); }
    c.fillStyle = '#fff'; c.font = '700 ' + 17 * k + 'px ui-monospace, monospace'; c.fillText(mmss(p), cx, cx + 19 * k);
    c.fillStyle = '#9aa4b0'; c.font = '600 ' + 10.5 * k + 'px ui-monospace, monospace'; c.fillText('−' + mmss(dur - p), cx, cx + 35 * k);
  }

  // ------------------------------------------------------------------ choosing a song
  let pickDeck = 0, pickSort = 'match', pickQ = '';
  function openPicker(i) {
    pickDeck = i; pickQ = ''; pickEl.hidden = false; pickEl._t = performance.now();
    pickEl.innerHTML = `<div class="cp-head"><b>Load on deck ${'AB'[i]}</b><input type="search" class="cp-q" placeholder="Search" autocomplete="off">
      <select class="cp-s"><option value="match">Best match</option><option value="bpm">BPM</option><option value="key">Key</option><option value="title">Title</option></select><button class="c-x" data-x>Close</button></div><div class="cp-list"></div>`;
    $('[data-x]', pickEl).onclick = () => { pickEl.hidden = true; };
    $('.cp-q', pickEl).oninput = (e) => { pickQ = e.target.value.toLowerCase(); fillPicker(); };
    $('.cp-s', pickEl).onchange = (e) => { pickSort = e.target.value; fillPicker(); };
    $('.cp-s', pickEl).value = pickSort;
    fillPicker();
  }
  function fillPicker() {
    const other = eng.decks[1 - pickDeck], om = other?.track?.mix, ocam = om && om.keyConf >= 0.5 ? camelotOf(om.key) : '', otempo = other?.track ? other.tempo : 0;
    const rows = library().filter((t) => !pickQ || (t.title + ' ' + (t.artist || '')).toLowerCase().includes(pickQ)).map((t) => {
      const m = t.mix, cam = m && m.keyConf >= 0.5 ? camelotOf(m.key) : '', rel = ocam && cam ? harmonyRel(om, m) : null;
      let gap = 9;
      if (otempo && m) { const k = Math.round(Math.log2(otempo / m.bpm)); gap = Math.abs(otempo / (m.bpm * Math.pow(2, k)) - 1); }
      const score = (rel ? rel.score : 0) + (otempo ? Math.max(-3, 2.5 - gap * 40) : 0);
      return { t, m, cam, rel, gap, score };
    });
    const by = { match: (a, b) => b.score - a.score, bpm: (a, b) => (a.m?.bpm || 0) - (b.m?.bpm || 0), key: (a, b) => (parseInt(a.cam) || 99) - (parseInt(b.cam) || 99), title: (a, b) => a.t.title.localeCompare(b.t.title) }[pickSort];
    rows.sort(by);
    $('.cp-list', pickEl).innerHTML = rows.slice(0, 200).map((r, i) => `<button class="cp-row" data-i="${i}"><span class="cp-dot ${r.rel ? (r.rel.score >= 2.5 ? 'g' : r.rel.score >= 1 ? 'y' : 'r') : ''}"></span><span class="cp-t"><b>${esc(r.t.title)}</b><small>${esc(r.t.artist || '')}</small></span><span class="cp-m">${r.m ? Math.round(r.m.bpm) : '–'}<small>BPM</small></span><span class="cp-m">${r.cam || '–'}<small>${r.rel ? esc(r.rel.label.replace(/\(.*\)/, '')) : 'key'}</small></span><span class="cp-m">${mmss(r.t.duration || 0)}</span></button>`).join('');
    $('.cp-list', pickEl).onclick = (e) => {
      const b = e.target.closest('.cp-row');
      if (!b || performance.now() - pickEl._t < 450) return;                                 // the tail of the tap that opened the list
      const t = rows[Number(b.dataset.i)].t;
      pickEl.hidden = true;
      eng.load(pickDeck, t);
    };
  }

  // ------------------------------------------------------------------ the sequencer: recordings on a timeline
  let seqSel = null, seqLog = false, zoom = 0, seqDrag = null;
  const LANES = [];
  for (const i of [0, 1]) for (const k of ['track', 'tempo', 'vol', 'hi', 'mi', 'lo', 'filt']) LANES.push({ i, k });
  LANES.push({ i: -1, k: 'xf' }, { i: -1, k: 'master' });
  function toggleSeq() {
    if (!seqEl.hidden) { seqEl.hidden = true; syncState(); return; }
    if (eng.rec.on) eng.stopRec();
    seqEl.hidden = false;
    seqSel = seqSel && eng.sessions.find((s) => s.id === seqSel.id) || eng.sessions[0] || null;
    buildSeq(); syncState();
  }
  eng.addEventListener('sessions', () => { if (!seqEl.hidden) { seqSel = eng.sessions.find((s) => seqSel && s.id === seqSel.id) || eng.sessions[0] || null; buildSeq(); } });
  function buildSeq() {
    const opts = eng.sessions.map((s) => `<option value="${s.id}" ${seqSel && s.id === seqSel.id ? 'selected' : ''}>${esc(s.name)} · ${mmss(s.dur / 1000)}</option>`).join('');
    seqEl.innerHTML = `<div class="cs-head"><button class="c-x" data-q="back">◀ Controller</button>
      <button class="c-x" data-q="start" title="To the start">⏮</button><button class="c-x go" data-q="play">▶</button><span class="cs-time">0:00 / 0:00</span>
      <select class="cs-sel">${opts || '<option>No recordings yet: press REC on the controller</option>'}</select>
      <button class="c-x" data-q="zout">−</button><button class="c-x" data-q="zin">+</button><button class="c-x" data-q="log">Log</button><button class="c-x" data-q="send" title="Send the mixes in this recording to learn from">Send</button><button class="c-x" data-q="name">Rename</button><button class="c-x" data-q="del">Delete</button></div>
      <div class="cs-body"><canvas class="cs-cv"></canvas><div class="cs-log" hidden></div></div>`;
    $('.cs-sel', seqEl).onchange = (e) => { seqSel = eng.sessions.find((s) => s.id === e.target.value) || null; eng.stopSeq(); zoom = 0; fillLog(); };
    seqEl.onclick = async (e) => {
      const q = e.target.closest('[data-q]')?.dataset.q;
      if (!q) return;
      if (q === 'back') toggleSeq();
      else if (q === 'start') { eng.stopSeq(); if (seqSel) { await eng.seqSeek(0); } }
      else if (q === 'play') { if (!seqSel) return; if (eng.seq.playing) { eng.seq.at = eng.seqTime; eng.stopSeq(); } else await eng.playSession(seqSel, eng.seq.at || 0); }
      else if (q === 'zin') zoom = Math.min(3, zoom + 1);
      else if (q === 'zout') zoom = Math.max(-1, zoom - 1);
      else if (q === 'log') { seqLog = !seqLog; $('.cs-log', seqEl).hidden = !seqLog; $('.cs-cv', seqEl).hidden = seqLog; fillLog(); }
      else if (q === 'send') { if (seqSel) await sendRecording(seqSel, library()); else toast('Nothing recorded yet: press REC on the controller'); }
      else if (q === 'name' && seqSel) { const n = prompt('Name of this recording', seqSel.name); if (n) eng.renameSession(seqSel.id, n.slice(0, 40)); }
      else if (q === 'del' && seqSel) { if (confirm('Delete this recording?')) { eng.deleteSession(seqSel.id); } }
    };
    const cv = $('.cs-cv', seqEl);
    const tAt = (e) => { const r = cv.getBoundingClientRect(); return Math.max(0, (e.clientX - r.left - 76) / (pxPerSec()) + viewStart()); };
    cv.onpointerdown = (e) => { if (!seqSel) return; cv.setPointerCapture(e.pointerId); seqDrag = tAt(e); eng.seq.at = Math.min(seqSel.dur / 1000, seqDrag); };
    cv.onpointermove = (e) => { if (seqDrag != null && seqSel) { seqDrag = tAt(e); eng.seq.at = Math.min(seqSel.dur / 1000, seqDrag); } };
    cv.onpointerup = async () => { if (seqDrag != null && seqSel) { const t = Math.min(seqSel.dur / 1000, seqDrag); seqDrag = null; await eng.seqSeek(t); } };
    fillLog();
  }
  const sessionNow = () => (eng.rec.on ? { id: 'live', ev: eng.rec.ev, init: eng.rec.init, dur: performance.now() - eng.rec.t0 } : seqSel);
  const pxPerSec = () => { const s = seqSel; const cv = $('.cs-cv', seqEl); if (!s || !cv) return 10; const fit = (cv.clientWidth - 84) / Math.max(10, s.dur / 1000); return fit * Math.pow(2, zoom); };
  const viewStart = () => { const s = seqSel, cv = $('.cs-cv', seqEl); if (!s || !cv || zoom <= 0) return 0; const t = seqDrag != null ? seqDrag : eng.seq.playing ? eng.seqTime : eng.seq.at || 0; const vis = (cv.clientWidth - 84) / pxPerSec(); return clamp(t - vis * 0.3, 0, Math.max(0, s.dur / 1000 - vis)); };
  function laneData(s) {
    const lanes = new Map(), segs = [[], []], marks = [[], []];
    for (const l of LANES) if (l.k !== 'track') lanes.set(l.i + '.' + l.k, [[0, l.i < 0 ? (l.k === 'xf' ? s.init.xf : s.init.master) : s.init.decks[l.i].p[l.k]]]);
    const cur = [s.init.decks[0].tid ? { t: 0, id: s.init.decks[0].tid, pl: s.init.decks[0].playing, pos: s.init.decks[0].pos } : null, s.init.decks[1].tid ? { t: 0, id: s.init.decks[1].tid, pl: s.init.decks[1].playing, pos: s.init.decks[1].pos } : null];
    const play = [s.init.decks[0].playing ? 0 : null, s.init.decks[1].playing ? 0 : null];
    const runs = [[], []];
    for (const e of s.ev) {
      const [t, i, key, v, p] = e;
      if (lanes.has(i + '.' + key)) { lanes.get(i + '.' + key).push([t, v]); continue; }
      if (i < 0) continue;
      if (key === 'load') { if (cur[i]) segs[i].push({ ...cur[i], end: t }); cur[i] = { t, id: v, pos: 0 }; if (play[i] != null) { runs[i].push([play[i], t]); play[i] = null; } }
      else if (key === 'play') { if (play[i] == null) play[i] = t; marks[i].push({ t, k: 'play', p }); }
      else if (key === 'pause') { if (play[i] != null) { runs[i].push([play[i], t]); play[i] = null; } marks[i].push({ t, k: 'pause', p }); }
      else if (['seek', 'cue', 'hot', 'hotset', 'sync', 'loop'].includes(key)) { if (key !== 'seek' || !marks[i].length || t - marks[i][marks[i].length - 1].t > 400 || marks[i][marks[i].length - 1].k !== 'seek') marks[i].push({ t, k: key, p, v }); }
    }
    for (const i of [0, 1]) { if (cur[i]) segs[i].push({ ...cur[i], end: s.dur }); if (play[i] != null) runs[i].push([play[i], s.dur]); }
    return { lanes, segs, runs, marks };
  }
  let ldCache = { id: null, n: -1, data: null };
  function drawSeq() {
    const s = sessionNow(), cv = $('.cs-cv', seqEl);
    if (!cv || cv.hidden) return;
    const r = dpr(), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) { cv.width = Math.round(W * r); cv.height = Math.round(H * r); }
    const c = cv.getContext('2d');
    c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, W, H);
    const tm = $('.cs-time', seqEl), ph = $('[data-q="play"]', seqEl);
    if (ph) ph.textContent = eng.seq.playing ? '❚❚' : '▶';
    if (!s) { c.fillStyle = '#ffffff88'; c.font = '14px sans-serif'; c.fillText('Record a set with REC on the controller, then open it here.', 20, 40); return; }
    if (ldCache.id !== s.id || ldCache.n !== s.ev.length) ldCache = { id: s.id, n: s.ev.length, data: laneData(s) };
    const D = ldCache.data, lib = library(), name = (id) => lib.find((t) => t.id === id)?.title || id;
    const L = 76, top = 18, rowH = (H - top) / LANES.length, durS = Math.max(10, s.dur / 1000), pps = pxPerSec() || 10, v0 = viewStart();
    const X = (ms) => L + (ms / 1000 - v0) * pps;
    c.font = '10px sans-serif'; c.textBaseline = 'middle';
    const step = pps > 60 ? 5 : pps > 25 ? 10 : pps > 10 ? 30 : 60;
    c.fillStyle = '#ffffff66'; c.strokeStyle = '#ffffff14';
    for (let t = Math.ceil(v0 / step) * step; X(t * 1000) < W; t += step) { const x = X(t * 1000); c.fillText(mmss(t), x + 2, 8); c.beginPath(); c.moveTo(x, top - 4); c.lineTo(x, H); c.stroke(); }
    LANES.forEach((l, n) => {
      const y = top + n * rowH, col = l.i < 0 ? '#c9d1d9' : COLORS[l.i];
      c.fillStyle = n % 2 ? '#ffffff08' : '#ffffff04'; c.fillRect(0, y, W, rowH);
      c.fillStyle = col; c.fillText((l.i < 0 ? '' : 'AB'[l.i] + ' ') + (l.k === 'xf' ? 'Crossfader' : l.k === 'track' ? 'Song' : KEYNAMES[l.k] || l.k), 6, y + rowH / 2);
      if (l.k === 'track') {
        for (const sg of D.segs[l.i]) { const x0 = Math.max(L, X(sg.t)), x1 = Math.min(W, X(sg.end)); if (x1 > x0) { c.fillStyle = col + '30'; c.fillRect(x0, y + 2, x1 - x0, rowH - 4); c.fillStyle = '#fff'; c.fillText(name(sg.id), x0 + 4, y + rowH / 2, x1 - x0 - 6); } }
        for (const [a, b] of D.runs[l.i]) { const x0 = Math.max(L, X(a)), x1 = Math.min(W, X(b)); if (x1 > x0) { c.fillStyle = col + '88'; c.fillRect(x0, y + rowH - 5, x1 - x0, 3); } }
        for (const m of D.marks[l.i]) { const x = X(m.t); if (x < L || x > W) continue; c.fillStyle = m.k === 'play' ? '#3ddc84' : m.k === 'pause' ? '#ff5252' : '#ffd23f'; c.fillRect(x - 1, y + 2, 2, rowH - 6); if (pps > 14) { c.fillStyle = '#ffffffcc'; c.fillText(`${m.k}${m.k === 'sync' ? (m.v ? ' on' : ' off') : m.k === 'loop' ? ' ' + m.v : ''} @${mmss(m.p)}`, x + 3, y + 6); } }
      } else {
        const pts = D.lanes.get(l.i + '.' + l.k) || [], map = (v) => (l.k === 'tempo' ? (v + 1) / 2 : v);
        c.strokeStyle = col; c.lineWidth = 1.4; c.beginPath();
        let started = false;
        pts.forEach(([t, v], k) => { const x = Math.max(L, X(t)), yy = y + rowH - 3 - map(v) * (rowH - 6); if (!started) { c.moveTo(x, yy); started = true; } else { const prev = pts[k - 1]; c.lineTo(x, y + rowH - 3 - map(prev[1]) * (rowH - 6)); c.lineTo(x, yy); } });
        if (pts.length) { const last = pts[pts.length - 1]; c.lineTo(W, y + rowH - 3 - map(last[1]) * (rowH - 6)); }
        c.stroke();
      }
    });
    const now = seqDrag != null ? seqDrag : eng.seq.playing ? eng.seqTime : eng.rec.on ? s.dur / 1000 : eng.seq.at || 0;
    c.fillStyle = '#fff'; c.fillRect(X(now * 1000) - 1, top - 4, 2, H);
    if (tm) tm.textContent = `${mmss(now)} / ${mmss(durS)}${eng.seq.busy ? ' · loading…' : ''}`;
  }
  function fillLog() {
    const box = $('.cs-log', seqEl);
    if (!box || !seqSel) return;
    const lib = library();
    const lines = seqSel.ev.filter((e) => !KEYS.includes(e[2]) && !['xf', 'master', 'bend', 'pos', 'auto'].includes(e[2])).slice(0, 600).map((e) => {
      const [t, i, k, v, p, rate] = e, nm = k === 'load' ? (lib.find((x) => x.id === v)?.title || v) : '';
      return `<div><i>${mmss(t / 1000)}.${String(t % 1000).padStart(3, '0').slice(0, 1)}</i><b style="color:${COLORS[i] || '#ccc'}">Deck ${'AB'[i]}</b> ${k}${nm ? ' ' + esc(nm) : ''}${k === 'seek' || k === 'cue' ? ' → ' + mmss(v) : ''}${k === 'hot' || k === 'hotset' ? ' ' + (v + 1) : ''}${k === 'sync' ? (v ? ' on' : ' off') : ''}${k === 'loop' ? ' ' + (v || 'off') : ''} <small>at ${mmss(p)} in the song · ${(rate * 100 - 100).toFixed(1)}% speed</small></div>`;
    });
    box.innerHTML = lines.join('') || '<p>Nothing to list yet.</p>';
  }

  // ------------------------------------------------------------------ opening and closing (full screen, landscape)
  let wake = null, asking = false;
  async function keepOn() {                                                                  // the screen stays on while the controller is open
    if (wake || asking || root.hidden || !navigator.wakeLock) return;
    asking = true;
    try { const w = await navigator.wakeLock.request('screen'); if (root.hidden) w.release().catch(() => {}); else { wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); } } catch { /* refused */ }
    asking = false;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepOn(); });    // (the browser takes the lock away from a hidden page)
  const fit = () => { const w = root.clientWidth, h = root.clientHeight, u = Math.min(w / 1000, h / 440); stage.style.setProperty('--u', u.toFixed(4) + 'px'); stage.style.width = 1000 * u + 'px'; stage.style.height = 440 * u + 'px'; };
  addEventListener('resize', () => { if (!root.hidden) fit(); });
  addEventListener('orientationchange', () => setTimeout(() => { if (!root.hidden) fit(); }, 200));
  function open() {
    if (!eng.open()) return;
    root.hidden = false; document.body.classList.add('ctl-open');
    stage.classList.toggle('loops', !!Prefs.get('ctlLoops'));
    fit(); showAll(); syncState();
    if (!raf) frame();
    // full screen and landscape are best effort (an iPhone allows neither): nothing waits for them
    const fs = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : Promise.reject(new Error('no fullscreen'));
    Promise.resolve(fs).catch(() => {}).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}).then(fit);
    keepOn();
  }
  function close() {
    if (root.hidden) return;
    eng.close();
    pickEl.hidden = true; seqEl.hidden = true;
    root.hidden = true; document.body.classList.remove('ctl-open');
    cancelAnimationFrame(raf); raf = 0;
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    try { wake?.release?.(); } catch { /* ignore */ }
    wake = null;
    syncState();
  }
  addEventListener('keydown', (e) => { if (!root.hidden && e.key === 'Escape') { if (!pickEl.hidden) pickEl.hidden = true; else if (!seqEl.hidden) toggleSeq(); else close(); } });
  document.addEventListener('fullscreenchange', () => { if (!root.hidden) setTimeout(fit, 100); });
  $('.c-x[data-a="close"]', root).onclick = close;
  showAll();
  return { open, close, engine: eng, root };
}
