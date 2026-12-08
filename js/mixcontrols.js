// The Mix lab's ways to change a whole mix: buttons, a box where you type what you want, dragging on the Stage row and on the song maps, and
// the list of variations the estimate likes better. All of them call mixops.js; what is possible one way is possible another way too.
import { fmtTime, esc, clamp } from './util.js';
import * as op from './mixops.js';
import { parse, EXAMPLES } from './mixsay.js';
import { read, write } from './mixedit.js';

const $ = (s) => document.querySelector(s);
const num = (v) => String(Math.round(v * 100) / 100).replace('-', '−');

const ROWS = `
  <span class="lab2">Where in A</span><div class="ctl">
    <button data-do="shift" data-n="-8" title="8 bars earlier">&laquo; 8</button><button data-do="shift" data-n="-4" title="4 bars earlier">&lsaquo; 4</button><button data-do="shift" data-n="-1" title="1 bar earlier (Shift+&larr;)">&lsaquo; 1</button>
    <output id="vStart" title="Where the mix starts in song A"></output>
    <button data-do="shift" data-n="1" title="1 bar later (Shift+&rarr;)">1 &rsaquo;</button><button data-do="shift" data-n="4" title="4 bars later">4 &rsaquo;</button><button data-do="shift" data-n="8" title="8 bars later">8 &raquo;</button>
    <span class="exact"><input type="number" id="moveN" value="16" min="0.25" step="1" aria-label="Number of bars to move"> bars <button data-do="moveBy" data-n="-1">earlier</button><button data-do="moveBy" data-n="1">later</button></span></div>
  <span class="lab2">Length</span><div class="ctl">
    <button data-do="length" data-n="-4" title="4 bars shorter (key -)">&minus; Shorter</button><output id="vLen"></output><button data-do="length" data-n="4" title="4 bars longer (key +)">+ Longer</button>
    <span class="exact"><button data-do="lengthTo" data-n="8">8</button><button data-do="lengthTo" data-n="16">16</button><button data-do="lengthTo" data-n="32">32</button> bars</span></div>
  <span class="lab2">Bass swap</span><div class="ctl">
    <button data-do="swap" data-n="-1" title="1 bar sooner (key [)">&lsaquo; Sooner</button><output id="vSwap"></output><button data-do="swap" data-n="1" title="1 bar later (key ])">Later &rsaquo;</button></div>
  <span class="lab2">Part of B</span><div class="ctl">
    <button data-do="shiftB" data-n="-4" title="B from 4 bars earlier in the song">&lsaquo; 4</button><output id="vB" title="Where B comes in"></output><button data-do="shiftB" data-n="4" title="B from 4 bars further in">4 &rsaquo;</button>
    <button data-do="drop" title="A drop of B lands on the swap. Press again for the next drop.">Drop on the swap</button><button data-do="fromTop" title="B plays from its very beginning">From its start</button></div>
  <span class="lab2">B&rsquo;s bass</span><div class="ctl">
    <button data-do="knob" data-id="loB" data-n="-1">&lsaquo; Sooner</button><button data-do="knob" data-id="loB" data-n="1">Later &rsaquo;</button>
    <span class="lab3">A&rsquo;s fade</span><button data-do="knob" data-id="volA" data-n="-1">&lsaquo; Sooner</button><button data-do="knob" data-id="volA" data-n="1">Later &rsaquo;</button></div>
  <span class="lab2">B&rsquo;s level</span><div class="ctl">
    <button data-do="level" data-n="-1">Quieter</button><output id="vLevel"></output><button data-do="level" data-n="1">Louder</button></div>
  <span class="lab2">Style</span><div class="ctl">${op.STYLES.map((s) => `<button data-do="style" data-id="${s.id}" title="${s.hint}">${s.name}</button>`).join('')}</div>
  <span class="lab2">Every mix</span><div class="ctl">
    <select id="habit" aria-label="Where the Auto-DJ starts every mix">
      <option value="-16">starts 16 bars earlier</option><option value="-8">starts 8 bars earlier</option><option value="-4">starts 4 bars earlier</option>
      <option value="0">starts where the Auto-DJ plans it</option><option value="4">starts 4 bars later</option><option value="8">starts 8 bars later</option>
    </select><span class="muted">your habit, for the player and the controller too</span></div>`;

/**
 * lab: { S, edit(), info(), extent(), apply(result, { moved }), preview(from), stop(), undo(), redo(), reset(), jump(x), drawAll(),
 *        snapshot(), restore(snapshot, view), commit(before, say), tell(text, ok), replan() }
 */
export function createControls(lab) {
  const S = lab.S;
  let timer = 0, asked = [], askAt = 0;

  const run = {
    shift: (n) => lab.apply(op.shiftMix(lab.edit(), n, lab.info()), { moved: true }),
    length: (n) => { const [lo, hi] = lab.extent(); return lab.apply(op.setLength(lab.edit(), hi - lo + n, lab.info())); },
    lengthTo: (n) => lab.apply(op.setLength(lab.edit(), n, lab.info())),
    swap: (n) => lab.apply(op.moveSwap(lab.edit(), n)),
    shiftB: (n) => lab.apply(op.shiftB(lab.edit(), n, lab.info())),
    knob: (n, id) => lab.apply(op.moveKnob(lab.edit(), id, n)),
    track: (side, n, what) => lab.apply(op.moveTrack(lab.edit(), side, n, what, lab.info())),
    level: (n) => lab.apply(op.level(lab.edit(), n)),
    style: (id) => lab.apply(op.restyle(lab.edit(), id, lab.info())),
    drop: () => {
      const all = S.b.drops || [], drops = all.filter((t) => t < S.B.duration - 45), now = op.timeB(S.layout, S.layout.sw);
      if (!drops.length) return lab.tell(all.length ? `The only drop the analysis found in B is near its end (${fmtTime(all[0])}): the song would be over right after the mix.` : 'The analysis found no drop in B.', false);
      // the nearest drop first; when one is there already, the next one
      const here = drops.findIndex((t) => Math.abs(t - now) < 2);
      const pick = here >= 0 ? drops[(here + 1) % drops.length] : drops.reduce((p, q) => (Math.abs(q - now) < Math.abs(p - now) ? q : p));
      const r = op.bAt(lab.edit(), pick, 'swap', lab.info());
      if (!r.edit && r.say === 'B is already there.') return lab.tell(`B’s drop at ${fmtTime(pick)} already lands on the swap.`, true);
      return lab.apply(r.edit ? { ...r, say: `B’s drop at ${fmtTime(pick)} now lands on the swap.` } : r);
    },
    fromTop: () => {
      const r = op.bAt(lab.edit(), 0, 'start', lab.info());
      return lab.apply(r.edit ? { ...r, say: 'B now plays from its beginning.' } : r);
    },
  };

  // ---------------------------------------------------------------- typed requests
  function obey(a) {
    const [lo, hi] = lab.extent(), len = hi - lo;
    switch (a.op) {
      case 'shift': return run.shift(a.bars);
      case 'shiftB': return run.shiftB(a.bars);
      case 'swap': return run.swap(a.bars);
      case 'knob': return run.knob(a.bars, a.id);
      case 'track': return run.track(a.side, a.bars, a.what);
      case 'level': return run.level(a.db);
      case 'style': return run.style(a.id);
      case 'bAt': return a.part === 'drop' ? run.drop() : run.fromTop();
      case 'length': return run.lengthTo(a.bars ?? (a.factor ? len * a.factor : len + a.add));
      case 'play': return lab.preview(a.from);
      case 'stop': return lab.stop();
      case 'undo': return lab.undo();
      case 'redo': return lab.redo();
      case 'reset': return lab.reset();
      default: return false;
    }
  }
  function ask(text) {
    if (!text.trim()) return;
    asked.push(text); askAt = asked.length;
    const { actions, unknown } = parse(text), said = [];
    let failed = false;
    $('#reply').dataset.text = '';
    for (const a of actions) {
      if (obey(a) === false) failed = true;
      said.push($('#reply').dataset.text || '');
      $('#reply').dataset.text = '';
    }
    const lines = [...new Set(said.filter(Boolean))];
    if (unknown.length) { failed = true; lines.push(`I did not understand “${unknown.join('”, “')}”. Try things like “${EXAMPLES.slice(0, 4).join('”, “')}”.`); }
    if (lines.length) lab.tell(lines.join(' '), !failed);
    if (!unknown.length) $('#ask').value = '';
  }
  $('#askForm').addEventListener('submit', (e) => { e.preventDefault(); ask($('#ask').value); });
  $('#ask').addEventListener('keydown', (e) => {                       // up / down: what you asked before
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    askAt = clamp(askAt + (e.key === 'ArrowUp' ? -1 : 1), 0, asked.length);
    $('#ask').value = asked[askAt] || '';
  });
  $('#askChips').innerHTML = EXAMPLES.map((t) => `<button type="button">${esc(t)}</button>`).join('');
  $('#askChips').addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') ask(e.target.textContent); });

  // ---------------------------------------------------------------- buttons
  $('#controls').innerHTML = ROWS;
  $('#controls').addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const what = b.dataset.do, n = Number(b.dataset.n);
    if (what === 'moveBy') run.shift(n * (Math.abs(Number($('#moveN').value)) || 0));
    else if (what === 'style') run.style(b.dataset.id);
    else if (what === 'knob') run.knob(n, b.dataset.id);
    else run[what](n);
  });
  $('#moveN').addEventListener('keydown', (e) => { if (e.key === 'Enter') run.shift(Number($('#moveN').value) || 0); });
  $('#habit').addEventListener('change', (e) => {
    const v = Number(e.target.value);
    write('habit', { shift: v });
    lab.replan();
    lab.tell(v ? `From now on the Auto-DJ starts every mix ${Math.abs(v)} bars ${v < 0 ? 'earlier' : 'later'} where the song allows it.` : 'The Auto-DJ starts its mixes where it plans them again.', true);
  });

  /** the numbers next to the buttons, after every change */
  function paint() {
    const l = S.layout, [lo, hi] = lab.extent(), len = hi - lo;
    $('#vStart').textContent = fmtTime(Math.max(0, op.timeA(l, lo)));
    $('#vLen').textContent = `${num(len)} ${len === 1 ? 'bar' : 'bars'} · ${Math.round(len * op.barSecOf(l))} s`;
    $('#vSwap').textContent = `after ${num(l.sw - lo)}`;
    $('#vB').textContent = `from ${fmtTime(Math.max(0, op.timeB(l, l.synced ? lo : l.sw)))}`;
    const dB = op.levelDb(lab.edit(), S.plan.trimB);
    $('#vLevel').textContent = `${dB > 0 ? '+' : ''}${num(dB)} dB`;
    $('#habit').value = String(read('habit')?.shift ?? 0);
    for (const b of document.querySelectorAll('[data-do="style"]')) b.disabled = !l.synced;
    clearTimeout(timer);
    timer = setTimeout(options, 250);
  }

  // ---------------------------------------------------------------- better options
  let found = [];
  function options() {
    const box = $('#options'), detA = S.detail.get(S.A.id), detB = S.detail.get(S.B.id);
    found = detA && detB && S.layout.type !== 'brake' ? op.betterOptions(lab.edit(), { ...lab.info(), detA, detB }) : [];
    $('#optCount').textContent = found.length ? String(found.length) : '';
    if (!detA || !detB) { box.innerHTML = '<p class="muted">Looking&hellip;</p>'; return; }
    const warn = (v) => (v ? `${num(v)} ${v === 1 ? 'bar' : 'bars'} with a warning` : 'no warnings');
    box.innerHTML = (found.length
      ? found.map((o, i) => `<button class="option" data-i="${i}"><b>${esc(o.label)}</b><span>${warn(o.wasFaulty)} &rarr; ${warn(o.faulty)}</span></button>`).join('')
      : '<p class="ok">&#10003; None of the variations tried scores clearly better than this.</p>') +
      '<p class="muted">Variations of this mix are tried (moved, longer or shorter, other swap, other part of B, other style) and judged by the estimate of bass, level and voices. It cannot hear taste: listen before you keep one.</p>';
  }
  $('#options').addEventListener('click', (e) => {
    const b = e.target.closest('.option'), o = b && found[Number(b.dataset.i)];
    if (o) lab.apply({ edit: o.edit, done: 0, say: `${o.label}: done. Undo takes it back.` });
  });

  // ---------------------------------------------------------------- dragging: the Stage row and the song maps
  /** one drag: make(d) gives the result of moving by d bars from where it started */
  function dragging(el, begin) {
    let drag = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button || !S.layout) return;
      const what = begin(ev, el.getBoundingClientRect());
      if (!what) return;
      el.setPointerCapture(ev.pointerId);
      drag = { ...what, x: ev.clientX, before: lab.snapshot(), edit: lab.edit(), view: [...S.view], d: 0, moved: false, say: '' };
    });
    el.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      if (Math.abs(ev.clientX - drag.x) > 3) drag.moved = true;
      if (!drag.moved) return;
      const step = ev.shiftKey ? 0.25 : 1, d = Math.round(((ev.clientX - drag.x) / drag.perBar) / step) * step;
      if (d === drag.d) return;
      drag.d = d;
      const r = d ? drag.make(drag.edit, d) : null;
      lab.restore(drag.before, drag.view);
      if (r?.edit) { S.layout = r.edit.layout; S.lanes = r.edit.lanes; if (drag.slides) S.view = [drag.view[0] - r.done, drag.view[1] - r.done]; }
      drag.say = r ? r.say : '';
      lab.drawAll(true);
    });
    const end = (ev) => {
      if (!drag) return;
      const done = drag;
      drag = null;
      if (done.moved) lab.commit(done.before, done.say); else if (done.click && ev.type === 'pointerup') done.click();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    return () => !!drag;
  }

  const stages = $('#stages');
  const zone = (ev, r) => {
    const [lo, hi] = lab.extent(), per = r.width / (S.view[1] - S.view[0]), at = (x) => (x - S.view[0]) * per, mx = ev.clientX - r.left;
    const kind = Math.abs(mx - at(S.layout.sw)) < 7 ? 'swap' : Math.abs(mx - at(lo)) < 9 ? 'left' : Math.abs(mx - at(hi)) < 9 ? 'right' : mx > at(lo) && mx < at(hi) ? 'move' : 'out';
    return { kind, per, bar: S.view[0] + mx / per };
  };
  dragging(stages, (ev, r) => {
    const { kind, per, bar } = zone(ev, r), click = () => lab.jump(bar);
    const make = {
      move: (e, d) => op.shiftMix(e, d, lab.info()),
      swap: (e, d) => op.moveSwap(e, d),
      left: (e, d) => { const [lo, hi] = op.extentOf(e.lanes); return op.setSides(e, e.layout.sw - lo - d, hi - e.layout.sw, lab.info()); },
      right: (e, d) => { const [lo, hi] = op.extentOf(e.lanes); return op.setSides(e, e.layout.sw - lo, hi - e.layout.sw + d, lab.info()); },
    }[kind];
    return { perBar: per, make: make || (() => null), slides: kind === 'move', click };
  });
  stages.addEventListener('pointermove', (ev) => {
    if (ev.buttons || !S.layout) return;
    const k = zone(ev, stages.getBoundingClientRect()).kind;
    stages.style.cursor = k === 'move' ? 'grab' : k === 'out' ? 'pointer' : k === 'swap' ? 'col-resize' : 'ew-resize';
  });

  for (const side of ['A', 'B']) {
    const cv = $('#map' + side), A = side === 'A';
    dragging(cv, (ev, r) => {
      const dur = (A ? S.A : S.B).duration, time = A ? op.timeA : op.timeB, [lo, hi] = lab.extent(), mx = ev.clientX - r.left;
      const at = (t) => (t / dur) * r.width, barSec = time(S.layout, 1) - time(S.layout, 0);
      const m0 = at(clamp(time(S.layout, A || !S.layout.synced ? lo : Math.floor(lo)), 0, dur)), m1 = at(clamp(time(S.layout, hi), 0, dur));
      const click = () => lab.jump((A ? op.barOfA : op.barOfB)(S.layout, clamp(mx / r.width, 0, 1) * dur));
      const inside = mx > m0 - 10 && mx < Math.max(m1, m0 + 4) + 10;
      const make = A ? (e, d) => op.shiftMix(e, d, lab.info()) : (e, d) => op.shiftB(e, d, lab.info());
      return { perBar: (barSec / dur) * r.width, make: inside ? make : () => null, click };
    });
  }

  return { paint, ask, run, options };
}
