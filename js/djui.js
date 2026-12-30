// The DJ console (the "DJ" tab of the full player): mode, both decks (waveform lane with beat lines, tempo, high-pass, low / mid / high,
// low-pass, volume), the crossfader and what the next transition will be. The sliders follow the automation while a mix runs and
// can be grabbed at any time.
import { $, $$, fmtTime, clamp } from './util.js';
import { drawWindowWave } from './waveform.js';
import { camelotOf } from './util.js';
import { harmonyRel, FLIES } from './dj.js';
import { gridAt } from './gridmap.js';

// slider value <-> real value
const EQ = { toVal: (s) => (s < 0 ? 40 * s : 6 * s), toSlider: (db) => (db < 0 ? db / 40 : db / 6) };
const KNOBS = [
  { k: 'hp', label: 'High-pass', min: 0, max: 1, step: 0.005, toVal: (s) => 20 * Math.pow(100, s), toSlider: (v) => Math.log(v / 20) / Math.log(100), fmt: (v) => (v < 30 ? 'off' : Math.round(v) + ' Hz') },
  { k: 'lo', label: 'Low', min: -1, max: 1, step: 0.01, ...EQ, fmt: (v) => (v <= -30 ? 'kill' : (v > 0 ? '+' : '') + v.toFixed(0) + ' dB') },
  { k: 'mi', label: 'Mid', min: -1, max: 1, step: 0.01, ...EQ, fmt: (v) => (v <= -30 ? 'kill' : (v > 0 ? '+' : '') + v.toFixed(0) + ' dB') },
  { k: 'hi', label: 'High', min: -1, max: 1, step: 0.01, ...EQ, fmt: (v) => (v <= -30 ? 'kill' : (v > 0 ? '+' : '') + v.toFixed(0) + ' dB') },
  { k: 'lp', label: 'Low-pass', min: 0, max: 1, step: 0.005, toVal: (s) => 20000 * Math.pow(0.025, s), toSlider: (v) => Math.log(v / 20000) / Math.log(0.025), fmt: (v) => (v > 15000 ? 'off' : Math.round(v) + ' Hz') },
  { k: 'vol', label: 'Volume', min: 0, max: 1, step: 0.01, toVal: (s) => s, toSlider: (v) => v, fmt: (v) => Math.round(v * 100) + '%' },
];

export function initDjUi({ dj, player, loader, stage, getTrack }) {
  const panel = $('#djPanel');
  if (!panel) return;
  const deckHTML = (i) => `<section class="dj-deck" data-d="${i}">
      <header><b class="dj-name">Deck ${'AB'[i]}</b><span class="dj-title" data-f="title">–</span></header>
      <div class="dj-stats"><span data-f="bpm">– BPM</span><span data-f="key"></span><span data-f="time"></span></div>
      <canvas class="dj-lane" data-f="lane"></canvas>
      <label class="dj-k"><span>Tempo</span><input type="range" data-k="rate" min="0.88" max="1.12" step="0.001"><output data-o="rate">0%</output></label>
      ${KNOBS.map((n) => `<label class="dj-k"><span>${n.label}</span><input type="range" data-k="${n.k}" min="${n.min}" max="${n.max}" step="${n.step}"><output data-o="${n.k}"></output></label>`).join('')}
    </section>`;
  panel.innerHTML = `
    <div class="dj-top">
      <div class="seg" id="djMode" role="group" aria-label="DJ mode"><button data-m="off">Off</button><button data-m="smooth" title="Tempo-matched, beat-aligned crossfade">Smooth</button><button data-m="full" title="Bass swaps, drop swaps, key-aware ordering">Full DJ</button></div>
      <label class="dj-order" title="Pick the next song from the queue by key (Camelot wheel), tempo and rising energy"><input type="checkbox" id="djOrder"> Auto-DJ order</label>
      <button class="btn small" id="djMix">Mix now</button>
      <a class="btn small" href="mixlab.html" target="_blank" rel="noopener" title="See a mix as automation lanes, change it, set cue points and give feedback">Mix lab</a>
    </div>
    <div class="dj-opts">
      <label title="Who makes the transitions: a fruit-fly style spiking net that listens for the beats itself, or the Auto-DJ planner. Mixes and Mix in only change the Auto-DJ"><span>Mixed by</span><select id="djMixer">${FLIES.map((x) => `<option value="${x.id}" title="${x.title}">${x.label}</option>`).join('')}<option value="">Auto-DJ</option></select></label>
      <a class="btn small" href="#/fly" title="The fly's own page: watch it mix, with its brains, ears and eyes">Watch the fly</a>
      <label title="How the energy moves from song to song: a wave builds up and comes back down"><span>Energy</span><select id="djStyle"><option value="wave">Wave</option><option value="rising">Keep rising</option><option value="steady">Steady</option></select></label>
      <label title="How long the overlap between two songs is"><span>Mixes</span><select id="djLength"><option value="short">Short</option><option value="normal">Normal</option><option value="long">Long</option></select></label>
      <label title="Start every mix earlier or later than the Auto-DJ would, where the song allows it"><span>Mix in</span><select id="djShift"><option value="-16">16 bars earlier</option><option value="-8">8 bars earlier</option><option value="-4">4 bars earlier</option><option value="0">As planned</option><option value="4">4 bars later</option><option value="8">8 bars later</option></select></label>
      <label class="dj-order" title="When the queue runs out, Auto-DJ adds songs from the library that follow on well"><input type="checkbox" id="djEndless"> Endless</label>
    </div>
    <p class="dj-info" id="djInfo"></p>
    <div class="dj-set" id="djSet" aria-label="Next songs, with key and tempo"></div>
    <div class="dj-decks">${deckHTML(0)}${deckHTML(1)}</div>
    <div class="dj-cf"><b>A</b><input type="range" id="djCf" min="0" max="1" step="0.005" aria-label="Crossfader"><b>B</b></div>`;

  const decks = [0, 1].map((i) => panel.querySelector(`.dj-deck[data-d="${i}"]`));
  const f = (d, name) => d.querySelector(`[data-f=${name}]`);
  // the slider that is being moved: held down, or changed a moment ago (with the keys). A slider keeps the focus after it was let go, which would leave it standing still for the rest of the mix
  let held = null, last = null, lastAt = 0;
  panel.addEventListener('pointerdown', (e) => { held = e.target.closest('input[type=range]'); });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { held = null; }, true);
  panel.addEventListener('input', (e) => { last = e.target; lastAt = performance.now(); });
  const active = () => held || (performance.now() - lastAt < 800 ? last : null);

  // ---- controls
  $('#djMode', panel).addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) dj.setMode(b.dataset.m); });
  $('#djOrder', panel).addEventListener('change', (e) => dj.setOrder(e.target.checked));
  $('#djMixer', panel).addEventListener('change', (e) => dj.setMixer(e.target.value));
  $('#djStyle', panel).addEventListener('change', (e) => dj.setStyle(e.target.value));
  $('#djLength', panel).addEventListener('change', (e) => dj.setLength(e.target.value));
  $('#djShift', panel).addEventListener('change', (e) => dj.setShift(Number(e.target.value)));
  $('#djEndless', panel).addEventListener('change', (e) => dj.setEndless(e.target.checked));
  $('#djMix', panel).addEventListener('click', () => { if (!dj.mixNext()) player.skipTrack(); });
  panel.addEventListener('input', (e) => {
    const input = e.target;
    if (input.id === 'djCf') { dj.setCrossfader(Number(input.value)); return; }
    const d = input.closest('.dj-deck'), k = input.dataset.k;
    if (!d || !k) return;
    const i = Number(d.dataset.d), v = Number(input.value);
    if (k === 'rate') dj.setRate(i, v);
    else dj.setParam(i, k, KNOBS.find((n) => n.k === k).toVal(v));
  });
  panel.addEventListener('dblclick', (e) => {                              // double tap a slider: back to its resting position
    const input = e.target.closest('input[data-k]');
    if (!input) return;
    const i = Number(input.closest('.dj-deck').dataset.d), k = input.dataset.k;
    if (k === 'rate') dj.setRate(i, 1); else dj.setParam(i, k, { hp: 20, lp: 20000, vol: 1 }[k] ?? 0);
  });

  function sync() {
    $$('#djMode [data-m]', panel).forEach((b) => b.classList.toggle('on', b.dataset.m === dj.mode));
    $('#djOrder', panel).checked = dj.order; $('#djOrder', panel).disabled = dj.mode === 'off';
    const off = dj.mode === 'off';
    $('#djMixer', panel).value = dj.mixer;
    $('#djStyle', panel).value = dj.style; $('#djLength', panel).value = dj.length; $('#djEndless', panel).checked = dj.endless;
    $('#djShift', panel).value = String(dj.shift());
    for (const id of ['#djMixer', '#djStyle', '#djLength', '#djShift']) $(id, panel).disabled = off;
    $('#djEndless', panel).disabled = off || !dj.order;
    syncSet();
    $('#djMix', panel).disabled = dj.mode === 'off';
    $('#djInfo', panel).textContent = dj.mode === 'off' ? 'Turn on Smooth or Full DJ: the next song is lined up on the beat and mixed in while this one plays.' : dj.describe() || 'Waiting for the next song…';
    panel.classList.toggle('off', dj.mode === 'off');
  }
  // the next songs along the circle of fifths: Camelot code (key) and tempo of each, with the step between them
  let setKey = '';
  function syncSet() {
    const el = $('#djSet', panel), list = dj.mode === 'off' ? [] : dj.setList(6);
    const key = list.map((x) => x.t.id).join();
    if (key === setKey) return;
    setKey = key;
    el.innerHTML = list.map((x, i) => {
      const prev = i ? { ...list[i - 1], m: list[i - 1].t.mix } : { cam: player.track?.mix?.keyConf >= 0.5 ? camelotOf(player.track.mix.key) : '', m: player.track?.mix };
      const rel = prev.cam && x.cam ? harmonyRel(prev.m, x.t.mix) : null;
      return `<span class="dj-chip${rel && rel.score < 0 ? ' bad' : ''}" title="${x.t.title.replace(/"/g, '&quot;')}${rel ? ' · ' + rel.label : ''}"><b>${x.cam || '–'}</b> ${x.bpm || ''}<i>${(x.t.title || '').replace(/</g, '&lt;').slice(0, 22)}</i></span>`;
    }).join('<em>›</em>');
  }
  player.addEventListener('queue', () => syncSet());
  player.addEventListener('track', () => syncSet());
  dj.addEventListener('change', sync);
  sync();

  /** Called every animation frame while the DJ tab is open. */
  function frame() {
    if (!dj.ready) { for (const d of decks) { const t = d === decks[0] ? player.track : null; f(d, 'title').textContent = t ? t.title : '–'; } return; }
    const cur = dj.curIdx, tx = dj.tx;
    if (tx) $('#djInfo', panel).textContent = dj.describe();
    decks.forEach((d, i) => {
      const deck = dj.decks[i], el = deck.el;
      const track = i === cur ? player.track : (tx && tx.n === deck ? tx.pl.B : getTrack(el.dataset.tid || '') || null);
      d.classList.toggle('live', i === cur || (!!tx && tx.n === deck));
      d.classList.toggle('on-air', i === cur);
      f(d, 'title').textContent = track ? track.title : '–';
      const m = track?.mix, rate = el.playbackRate || 1;
      f(d, 'bpm').textContent = m ? `${(m.bpm * rate).toFixed(1)} BPM` : '– BPM';
      f(d, 'key').textContent = m?.key && m.keyConf >= 0.5 ? `${camelotOf(m.key)} · ${m.key}` : '';
      f(d, 'time').textContent = track && el.currentTime ? fmtTime(el.currentTime) : '';
      // waveform lane with beat lines (bar lines brighter)
      const lane = f(d, 'lane');
      if (track && lane.clientWidth) {
        const peaks = loader.peaks(track), dur = el.duration || track.duration || 0, time = el.currentTime || 0;
        drawWindowWave(lane, peaks, time, dur, { windowSec: 10, barW: 2, gap: 1.5, played: i === cur ? '#fff' : 'rgba(255,255,255,.9)', unplayed: 'rgba(255,255,255,.4)' });
        if (m) beatLines(lane, m, time, 10, dur);
      } else if (lane.clientWidth) { const g = lane.getContext('2d'); g.clearRect(0, 0, lane.width, lane.height); }
      // sliders follow the automation (but not while a finger is on them)
      for (const n of KNOBS) {
        const inp = d.querySelector(`[data-k=${n.k}]`);
        if (active() !== inp) { inp.value = clamp(n.toSlider(deck.p[n.k]), n.min, n.max); }
        d.querySelector(`[data-o=${n.k}]`).textContent = n.fmt(deck.p[n.k]);
      }
      const r = d.querySelector('[data-k=rate]');
      if (active() !== r) r.value = clamp(rate, 0.88, 1.12);
      d.querySelector('[data-o=rate]').textContent = (rate >= 1 ? '+' : '') + ((rate - 1) * 100).toFixed(1) + '%';
    });
    const cf = $('#djCf', panel);
    if (active() !== cf) cf.value = dj.crossfader;
  }
  stage.onDjFrame = frame;
}

/** Beat lines over a waveform lane (the playhead is the centre line). */
function beatLines(canvas, m, time, windowSec, dur) {
  const g = canvas.getContext('2d'), w = canvas.width, h = canvas.height, pps = w / windowSec, cx = w / 2, P = 60 / m.bpm;
  const t0 = time - cx / pps, t1 = time + (w - cx) / pps;
  const o = gridAt(m, time, dur).o;                                          // the grid as fitted near this part of the song
  const k0 = Math.ceil((t0 - o) / P), k1 = Math.floor((t1 - o) / P);
  g.save();
  for (let k = k0; k <= k1; k++) {
    const t = o + k * P, x = Math.round(cx + (t - time) * pps);
    const bar = k % (m.mt || 4) === 0;
    g.fillStyle = bar ? 'rgba(255,85,0,.95)' : 'rgba(255,255,255,.28)';
    g.fillRect(x, bar ? 0 : h * 0.28, bar ? 2 : 1, bar ? h : h * 0.44);
  }
  g.restore();
}
