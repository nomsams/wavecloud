// The Mix lab's view of what the Auto-DJ is doing: why it chose this mix, the steps of it, what happens at the moment you look at, where the
// songs have their intro, melody, drop and break, and what the sum of the two will sound like. The words come from mixstory.js, the estimate
// from mixsim.js; this file only puts them on the page.
import { fmtTime, esc, clamp, camelotOf } from './util.js';
import { Prefs } from './store.js';
import { harmonyRel } from './automix.js';
import { stagesOf, eventsOf, reasonsOf, momentAt, partsOf, partAt, singing, PARTS, VOICE } from './mixstory.js';
import { simulate, PROBLEMS } from './mixsim.js';

const $ = (s) => document.querySelector(s);
const COLOR = { a: '#ff8a3d', b: '#3dc7ee' };
const NAMES = { blend: 'Blend', drop: 'Drop swap', cut: 'Clean cut', smooth: 'Smooth crossfade', quick: 'Quick mix', fade: 'Plain fade', brake: 'Tape stop', loop: 'Loop mix' };
const MODE = { rec: '#e0b23c', drop: '#ef5b74', blend: '#46b6d6', cut: '#f08a4a', smooth: '#58c277', loop: '#a98cf0', other: '#9aa4b2', mine: '#ff7fb0' };
const barText = (x) => (Math.round(x * 10) / 10).toString().replace('-', '−');
const clock = (s) => (s < 0 ? '−' : '') + fmtTime(Math.abs(s));

/**
 * lab: { S, curves(x), extent(), timeA, timeB, barOfA, barOfB, tempoOf, barSec(), bStart(), fit(canvas), px, barAt, grid, edited(), jump(x) }
 */
export function createView(lab) {
  const S = lab.S;
  let story = null, shownEvent = -1, last = 0;

  const preBars = () => {
    const t = S.lanes.tempo, [lo] = lab.extent();
    return t.some((p) => Math.abs(p.v - t[0].v) > 0.3) ? Math.max(0, lo - t[0].x) : 0;
  };

  /** the stages, the steps and the estimate of the mix as it is now (planned or drawn) */
  function tell() {
    const l = S.layout, [lo, hi] = lab.extent(), pre = preBars(), trimB = l.trimB || 1;
    const untouched = !S.mine && !lab.edited();
    const ctx = { curves: lab.curves, from: lo, to: hi, sw: l.sw, pre, synced: !!l.synced, trimB };
    const stages = stagesOf({ ...ctx, rec: untouched ? S.plan.rec : null, brake: l.type === 'brake' });
    const events = eventsOf({ ...ctx, tempo: lab.tempoOf, cueB: lab.timeB(lab.bStart()) });
    for (const [deck, m, track, barOf] of [['a', S.a, S.A, lab.barOfA], ['b', S.b, S.B, lab.barOfB]]) {
      const from = deck === 'a' ? lo - pre : lo, name = deck.toUpperCase();
      for (const p of partsOf(m, track.duration)) {
        const x = barOf(p.from);
        if (x > from + 0.05 && x < hi - 0.05) events.push({ x, deck, found: p.color, text: `${name}: ${p.name} begins` });
      }
      for (const t of m.drops || []) { const x = barOf(t); if (x > from - 0.05 && x < hi + 0.05) events.push({ x, deck, found: PARTS.d.color, text: `${name}: drop` }); }
    }
    events.sort((p, q) => p.x - q.x || (q.key ? 1 : 0) - (p.key ? 1 : 0));
    const detA = S.detail.get(S.A.id), detB = S.detail.get(S.B.id);
    const sim = detA && detB && l.type !== 'brake'
      ? simulate({ detA, detB, timeA: lab.timeA, timeB: lab.timeB, curves: lab.curves, from: lo, to: hi, sw: l.sw, trimB, vxA: S.a.vx, vxB: S.b.vx })
      : null;
    story = { stages, events, sim, pre, lo, hi };
    shownEvent = -1;
    paintSteps();
    paintChecks();
    return story;
  }

  // ---------------------------------------------------------------- the cards
  function paintPlan() {
    const l = S.layout, a = S.a, b = S.b, pl = S.plan, [lo, hi] = lab.extent(), mine = S.mine, edited = lab.edited();
    const kind = pl.tpl ? 'mine' : pl.rec ? 'rec' : MODE[pl.type] ? pl.type : 'other';
    const name = mine && !S.compare ? 'Your saved version' : edited ? 'Your changes' : pl.tpl ? 'Your style' : pl.rec ? 'Staged bass hand-over' : pl.slam ? 'Slam' : NAMES[l.type] || l.type;
    const badge = $('#mode');
    badge.textContent = name;
    badge.style.background = MODE[(mine && !S.compare) || edited ? 'mine' : kind];
    const rel = harmonyRel(a, b), cam = (m) => (m.keyConf >= 0.5 ? camelotOf(m.key) : '') || '?';
    $('#summary').innerHTML = `${Math.round(hi - lo)} ${Math.round(hi - lo) === 1 ? 'bar' : 'bars'} (${Math.round((hi - lo) * lab.barSec())} s) &middot; ${Math.round(a.bpm)} &rarr; ${Math.round(b.bpm)} BPM &middot; ${cam(a)} &rarr; ${cam(b)}${rel ? ' (' + esc(rel.label) + ')' : ''}${l.synced ? '' : ' &middot; <b>not beat-matched</b>'}`;
    const why = reasonsOf(pl, a, b, { barSec: pl.barA || lab.barSec(), settings: { length: Prefs.get('djLength') || 'normal' } });
    $('#why').innerHTML = (mine || edited ? '<li class="info">The lines below are about what the Auto-DJ itself would plan.</li>' : '') +
      why.map((r) => `<li class="${r.tone}"><b>${r.topic}</b> ${esc(r.text)}</li>`).join('');
  }

  function paintChecks() {
    const box = $('#checks'), sim = story.sim;
    if (!sim) { box.innerHTML = S.layout.type === 'brake' ? '' : '<span class="muted">Estimating the sound&hellip;</span>'; return; }
    box.innerHTML = sim.problems.length
      ? sim.problems.map((p) => `<button class="chip ${PROBLEMS[p.kind].by}" data-x="${p.from}" title="Estimated from the waveforms. Click to go there.">${esc(PROBLEMS[p.kind].text)} &middot; bar ${barText(p.from)}&ndash;${barText(p.to)}</button>`).join('')
      : '<span class="ok">&#10003; The estimate finds nothing wrong with level, bass or voices</span>';
  }

  function paintSteps() {
    const { events, lo } = story;
    $('#steps').innerHTML = events.map((e, i) => `<li data-i="${i}" data-x="${e.x}" class="${e.key ? 'key ' : ''}${e.found ? 'found' : ''}">
      <span class="at">${barText(e.x)}</span><span class="when">${clock((e.x - lo) * lab.barSec())}</span>
      <i style="background:${e.found || (e.deck ? COLOR[e.deck] : '#d7dbe2')}"></i><span>${esc(e.text)}</span></li>`).join('');
  }

  // ---------------------------------------------------------------- the moment
  const meter = (id, v, moving) => {
    $('#' + id).style.width = clamp(v / 1.25, 0, 1) * 100 + '%';
    $('#' + id + 'n').textContent = Math.round(v * 100) + ' %' + (moving ? (moving.up ? ' ↑' : ' ↓') : '');
  };
  const NOUN = { volume: 'volume', bass: 'bass', 'high-pass': 'high-pass filter', 'low-pass': 'low-pass filter' };

  /** everything about bar x: the stage, both songs, what is moving and what comes next */
  function now(x, source) {
    if (!story) return;
    const { stages, events, pre, lo, hi } = story, started = x >= lab.bStart() - 1e-3, bs = lab.barSec();
    const m = momentAt(lab.curves, x, S.layout.trimB || 1);
    const stage = stages.find((s) => x >= s.from - 1e-3 && x < s.to - 1e-3);
    const el = $('#nowStage');
    el.textContent = stage ? stage.name : x < lo - pre ? 'Only A is playing' : x >= hi - 1e-3 ? 'Only B is playing' : 'Mixing';
    el.style.background = stage ? stage.color : '#3a414d';
    $('#nowPos').textContent = `${source} · bar ${barText(x)}${x >= lo && x <= hi ? ' of ' + barText(hi) : ''} · ${clock((x - lo) * bs)}`;
    for (const [deck, mix, track, time] of [['A', S.a, S.A, lab.timeA], ['B', S.b, S.B, lab.timeB]]) {
      const t = time(x), key = deck.toLowerCase(), on = (deck === 'A' ? t < track.duration : started && t >= 0), h = m[key];
      const part = on ? partAt(mix, t, track.duration) : null, chip = $('#nowPart' + deck);
      $('#nowTime' + deck).textContent = fmtTime(clamp(t, 0, track.duration));
      chip.textContent = part ? part.name + (singing(mix, t) ? ' · singing' : '') : on ? '' : deck === 'B' ? 'waiting' : 'ended';
      chip.style.background = part ? part.color : 'transparent';
      chip.classList.toggle('voice', on && singing(mix, t));
      meter('vol' + deck, on ? h.vol : 0, m.moving.find((v) => v.deck === key && v.what === 'volume'));
      meter('low' + deck, on ? h.bass : 0, m.moving.find((v) => v.deck === key && v.what === 'bass'));
    }
    const doing = [];
    for (const deck of ['a', 'b']) for (const up of [true, false]) {
      const what = m.moving.filter((v) => v.deck === deck && v.up === up && (deck === 'a' || started)).map((v) => NOUN[v.what]);
      if (what.length) doing.push(`${deck.toUpperCase()}: ${what.join(' and ')} ${up ? 'going up' : 'going down'}`);
    }
    if (m.echo) doing.push('echo on A');
    $('#nowDoing').textContent = doing.length ? doing.join(' · ') : stage?.id === 'glide' ? `Tempo gliding: ${lab.tempoOf(x).toFixed(1)} BPM` : 'Knobs hold still';
    const i = events.findIndex((e) => e.x > x + 0.05), next = events[i];
    $('#nowNext').textContent = !next ? 'Nothing more to come' : next.x - x < 0.25 ? `Next, right away: ${next.text}` : `Next: ${next.text} — in ${barText(next.x - x)} ${barText(next.x - x) === '1' ? 'bar' : 'bars'} (${Math.round((next.x - x) * bs)} s)`;
    // the step list follows
    const cur = (i < 0 ? events.length : i) - 1;
    if (cur !== shownEvent) {
      const list = $('#steps');
      list.children[shownEvent]?.classList.remove('now');
      const li = list.children[cur];
      if (li) { li.classList.add('now'); list.scrollTop = Math.max(0, li.offsetTop - list.clientHeight / 2); }
      shownEvent = cur;
    }
  }
  /** the same, at most 12 times a second (for playback) */
  function follow(x) {
    const t = performance.now();
    if (t - last < 80) return;
    last = t;
    now(x, 'Playing');
    map('A', x); map('B', x);
  }

  // ---------------------------------------------------------------- song maps: the whole song, coloured by what the analysis found in it
  function map(side, x) {
    const cv = $('#map' + side), A = side === 'A', { g, w, h } = lab.fit(cv);
    const track = A ? S.A : S.B, m = A ? S.a : S.b, time = A ? lab.timeA : lab.timeB, dur = track.duration, at = (t) => (t / dur) * w;
    const det = S.detail.get(track.id), parts = partsOf(m, dur), top = 11, base = h - 6, mid = (top + base) / 2, half = (base - top) / 2;
    for (const p of parts) { g.fillStyle = p.color + '33'; g.fillRect(at(p.from), top, at(p.to) - at(p.from), base - top); }
    if (det) {
      let k = 0;
      for (let q = 0; q < w; q++) {
        const t = (q / w) * dur, i0 = Math.floor(t * det.perSec), i1 = Math.min(det.cols, Math.ceil(((q + 1) / w) * dur * det.perSec));
        let peak = 0;
        for (let i = i0; i < i1; i++) if (det.data[i * 4] > peak) peak = det.data[i * 4];
        while (k + 1 < parts.length && t >= parts[k].to) k++;
        g.fillStyle = parts[k]?.color || '#6b7280';
        const s = (peak / 255) * half;
        g.fillRect(q, mid - s, 1, s * 2);
      }
    } else for (const p of parts) { g.fillStyle = p.color; g.fillRect(at(p.from), top, at(p.to) - at(p.from) - 1, base - top); }
    g.font = '9px system-ui, sans-serif';
    for (const p of parts) if (at(p.to) - at(p.from) > 30) { g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(at(p.from) + 1, base - 11, g.measureText(p.name).width + 4, 11); g.fillStyle = '#fff'; g.fillText(p.name, at(p.from) + 3, base - 2); }
    if (m.vx) { g.fillStyle = VOICE; for (let s = 0; s < m.vx.length; s++) if (m.vx.charCodeAt(s) - 48 >= 4) g.fillRect(at(s), h - 4, Math.max(1, at(s + 1) - at(s)), 3); }
    for (const t of m.drops || []) { const p = at(t); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(p - 4, 2); g.lineTo(p + 4, 2); g.lineTo(p, 10); g.fill(); g.fillRect(p - 0.5, 9, 1, base - 9); }
    // the stretch of the song the mix uses
    const [lo, hi] = lab.extent(), color = COLOR[side.toLowerCase()];
    const m0 = at(clamp(time(A ? lo : lab.bStart()), 0, dur)), m1 = at(clamp(time(hi), 0, dur));
    g.strokeStyle = color; g.lineWidth = 2; g.strokeRect(m0, top - 1, Math.max(3, m1 - m0), base - top + 2);
    g.fillStyle = color + '30'; g.fillRect(m0, top, Math.max(3, m1 - m0), base - top);
    g.fillStyle = color; g.font = '600 9px system-ui, sans-serif'; g.fillText('MIX', clamp(m0 + 2, 0, w - 22), 9);
    const c = at(time(x));
    if (c >= 0 && c <= w) { g.fillStyle = '#fff'; g.fillRect(c - 0.75, 0, 1.5, h); }
  }

  // ---------------------------------------------------------------- the two rows over the lanes
  function stageRow() {
    const { g, w, h } = lab.fit($('#stages'));
    lab.grid(g, w, h);
    g.font = '600 10px system-ui, sans-serif';
    for (const s of story.stages) {
      const x0 = lab.px(s.from, w), x1 = lab.px(s.to, w);
      if (x1 < 0 || x0 > w) continue;
      g.fillStyle = s.color; g.fillRect(x0 + 0.5, 1, Math.max(1, x1 - x0 - 1), h - 2);
      g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, h); g.clip();
      g.fillStyle = '#fff'; g.fillText(s.name, Math.max(x0, 0) + 4, h - 6);
      g.restore();
    }
  }

  function resultRow() {
    const { g, w, h } = lab.fit($('#result')), sim = story.sim;
    lab.grid(g, w, h);
    g.font = '10px system-ui, sans-serif';
    if (!sim) { g.fillStyle = '#98a0ad'; g.fillText(S.layout.type === 'brake' ? 'No estimate for a tape stop' : 'estimating…', 8, h / 2); return; }
    const top = 15, y = (v) => h - 2 - clamp(v / 1.5, 0, 1) * (h - top - 2);             // bass: 1 = as much as a song has where it is full
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, Math.round(y(1)), w, 1);
    const x = sim.x, step = x.length > 1 ? x[1] - x[0] : 0.25;
    for (const [vals, color] of [[sim.a, COLOR.a], [sim.b, COLOR.b]]) {
      g.beginPath(); g.moveTo(lab.px(x[0], w), h);
      for (let i = 0; i < x.length; i++) g.lineTo(lab.px(x[i] + step / 2, w), y(vals[i]));
      g.lineTo(lab.px(x[x.length - 1] + step, w), h); g.closePath();
      g.fillStyle = color + '66'; g.fill();
    }
    // the loudness of the sum against the songs themselves: the middle of the row is "unchanged", the edges are 12 dB more or less
    const mid = top + (h - top) / 2;
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath();
    for (let i = 0; i < x.length; i++) { const p = lab.px(x[i] + step / 2, w), q = mid - (clamp(sim.level[i], -12, 12) / 12) * ((h - top) / 2 - 2); if (i) g.lineTo(p, q); else g.moveTo(p, q); }
    g.stroke();
    for (const p of sim.problems) {
      const x0 = lab.px(p.from, w), x1 = lab.px(p.to, w), color = PROBLEMS[p.kind].by === 'songs' ? '#e6b450' : '#ff5d5d';
      g.fillStyle = color + '22'; g.fillRect(x0, 0, x1 - x0, h);
      g.fillStyle = color; g.fillRect(x0, 0, x1 - x0, 13);
      g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, 13); g.clip();
      g.fillStyle = '#160b0b'; g.fillText(PROBLEMS[p.kind].text, Math.max(x0, 0) + 3, 10);
      g.restore();
    }
  }

  /** everything that is drawn on canvases (after a scroll, zoom or edit) */
  function draw(x) {
    if (!story) return;
    stageRow(); resultRow(); map('A', x); map('B', x);
  }

  // ---------------------------------------------------------------- wiring
  for (const id of ['#checks', '#steps']) $(id).addEventListener('click', (e) => { const el = e.target.closest('[data-x]'); if (el) lab.jump(Number(el.dataset.x)); });
  // the card on the right shows one thing at a time
  $('#tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]')?.dataset.tab;
    if (!tab) return;
    for (const b of document.querySelectorAll('#tabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
    for (const id of ['why', 'steps', 'options']) $('#' + id).hidden = id !== tab;
    shownEvent = -1;
  });
  $('#legend').innerHTML = Object.values(PARTS).map((p) => `<span><i style="background:${p.color}"></i>${p.name}</span>`).join('') +
    `<span><i style="background:${VOICE}"></i>singing</span><span>&#9660; drop</span><span class="sepl"></span><span>Waveform:</span><span><i style="background:#ff5a36"></i>bass</span><span><i style="background:#46d17a"></i>mids</span><span><i style="background:#e8f4ff"></i>highs</span>`;

  return { tell, paintPlan, now, follow, draw };
}
