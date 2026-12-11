// The fly's own page (#/fly): the dancer's party stage, and in the middle of it the fly at its decks, with its two brains, its ears
// and its eyes below. It only watches the DJ engine (dj.js) and the fly (flydj.js); the buttons do what the player's own do.
import { drawStage } from './dancestage.js';
import { bounceOf } from './dancemoves.js';
import { gridAt } from './gridmap.js';
import { getAccent } from './waveform.js';
import { FlyArt } from './flyart.js';
import { beatMap, djMap, drawEars, drawEyes } from './flymind.js';
import { FLIES } from './flydj.js';
import { makeFly } from '../fly/net.js';
import { makeDj } from '../fly/djnet.js';
import { BANDS, FPS } from '../fly/features.js';
import { hpAmount } from '../fly/djfeat.js';
import { I } from './icons.js';
import { esc, clamp } from './util.js';

const json = async (name) => { const r = await fetch(new URL(`../fly/${name}`, import.meta.url)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); };
const mod = (v, n) => ((v % n) + n) % n;

export function initFlyPage({ player, dj, library, onToggle }) {
  let root = null, el = {}, raf = 0, last = 0, openNow = false;
  const art = new FlyArt();
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // the beat brain listening along, live, and the maps of both brains
  const ear = { net: null, map: null, track: null, frame: -1, fired: null, out: [0, 0], loading: false };
  const dm = { map: null, which: null, loading: null };
  const flick = [0, 0];
  let seenTx = null, spin = [0, 0];

  function build() {
    root = document.createElement('div');
    root.id = 'flyPage';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Fly DJ');
    root.innerHTML = `
      <canvas class="fp-stage" aria-hidden="true"></canvas>
      <div class="fp-scroll">
        <header class="fp-top">
          <button class="fp-icon" data-f="close" aria-label="Close the fly page">${I.down}</button>
          <div class="fp-name"><b>Fly DJ</b><small data-f="state" aria-live="polite"></small></div>
          <select data-f="brain" aria-label="Which fly mixes">${FLIES.map((f) => `<option value="${f.id}" title="${esc(f.title)}">${esc(f.label)}</option>`).join('')}<option value="">Auto-DJ</option></select>
        </header>
        <canvas class="fp-scene" data-f="scene" aria-label="A fruit fly mixing on two turntables"></canvas>
        <div class="fp-decks">
          ${[0, 1].map((i) => `<section class="fp-deck d${i}"><small data-f="role${i}">Deck ${i ? 'B' : 'A'}</small><b data-f="title${i}">–</b><span data-f="num${i}"></span></section>`).join('')}
        </div>
        <div class="fp-buttons">
          <button class="btn primary" data-f="go">Let the fly play</button>
          <button class="btn" data-f="skip" disabled>Skip to the blend</button>
          <button class="btn" data-f="next" disabled>Next song</button>
        </div>
        <div class="fp-cards">
          <section class="fp-card"><h3>Beat brain <small>224 neurons, listening along live</small></h3><canvas data-f="beat" class="fp-map"></canvas></section>
          <section class="fp-card"><h3>DJ brain <small>80 neurons, one thought per beat</small></h3><canvas data-f="dj" class="fp-map"></canvas><p data-f="djnote"></p></section>
          <section class="fp-card"><h3>Ears <small>what each record sounds like right now</small></h3><canvas data-f="ears" class="fp-strip"></canvas></section>
          <section class="fp-card"><h3>Eyes <small>what is coming; white ticks are the 1, dots are kicks</small></h3><canvas data-f="eyes" class="fp-strip"></canvas></section>
        </div>
        <p class="fp-note">Front legs: on the faders while it mixes, otherwise one taps the beat its beat brain hears. A wing flicks when it starts a record and buzzes while it nudges one (orange: slower, deck colour: faster). The wings never move just for show.</p>
      </div>`;
    document.body.appendChild(root);
    for (const n of root.querySelectorAll('[data-f]')) el[n.dataset.f] = n;
    el.stage = root.querySelector('.fp-stage');
    el.close.addEventListener('click', close);
    el.brain.addEventListener('change', () => dj.setMixer(el.brain.value));
    el.go.addEventListener('click', go);
    el.skip.addEventListener('click', () => { const pl = dj.plan; if (pl?.fly && !dj.tx) player.seek(Math.max(0, pl.startA - pl.lead - 12)); });
    el.next.addEventListener('click', () => player.next());
  }

  function go() {
    if (player.playing && dj.mode !== 'off') { player.toggle(); return; }
    if (!dj.mixer) dj.setMixer(FLIES[0].id);
    if (dj.mode === 'off' && !dj.setMode('full')) return;
    if (!player.track) { const all = library().filter((t) => t.mix); if (all.length) player.playAll(all, true); }
    else if (!player.playing) player.toggle();
  }

  function close() {
    if (location.hash.startsWith('#/fly')) { if (history.length > 1) history.back(); else location.hash = '#/'; }
  }

  // ---------------------------------------------------------------- what is on the decks
  function look() {
    const tx = dj.ready ? dj.tx : null, plan = dj.ready ? tx?.pl || dj.plan : null;
    const decks = [0, 1].map(() => ({ track: null, deck: null, cued: false }));
    if (dj.ready) {
      if (tx) { decks[tx.o.idx] = { track: plan.A, deck: tx.o }; decks[tx.n.idx] = { track: plan.B, deck: tx.n }; }
      else {
        decks[dj.curIdx] = { track: player.track, deck: dj.cur };
        if (plan?.B && player.track) decks[1 - dj.curIdx] = { track: plan.B, deck: dj.idle, cued: true };
      }
    } else if (player.track) decks[0] = { track: player.track, deck: null };

    for (const d of decks) {
      const au = d.deck ? d.deck.el : d.track ? player.audio : null;
      d.playing = !!d.track && !d.cued && !!au && !au.paused;
      d.heard = au === player.audio;
      d.t = !d.track ? 0 : d.cued ? Math.max(0, plan.cueB) : d.heard ? player.heardTime : au.currentTime;
      d.rate = d.cued ? plan.rB : au?.playbackRate || 1;
      d.vol = !d.track || d.cued ? 0 : d.deck ? d.deck.p.vol * d.deck.p.cf : 1;
      d.hp = d.deck && !d.cued ? d.deck.p.hp : 20;
      d.dur = d.track?.duration || (d.heard ? player.duration : 0) || 0;
      const e = d.track ? dj.fly.songs.get(d.track.id)?.ear : null;
      d.ear = e || null;
      d.frame = null; d.beat = null;
      if (e) {
        const k = Math.round(d.t * FPS);
        if (e.frames && k >= 0 && (k + 1) * BANDS <= e.frames.length) d.frame = e.frames.subarray(k * BANDS, (k + 1) * BANDS);
        let i = e.song.beatOf(d.t);
        if (e.song.secOf(i) > d.t) i--;
        const span = e.song.secOf(i + 1) - e.song.secOf(i) || 1;
        d.one = d.t < e.seconds / 2 ? e.oneIn : e.oneOut;
        d.beat = { i, frac: clamp((d.t - e.song.secOf(i)) / span, 0, 1), bpm: (60 * FPS / e.song.period) * d.rate };
      }
      let sum = 0;
      if (d.frame) for (let b = 0; b < BANDS; b++) sum += Math.max(0, d.frame[b]);
      d.level = d.playing ? clamp((d.frame ? sum / BANDS / 2.6 : 0.5) * d.vol, 0, 1) : 0;
    }
    return { tx, plan, decks };
  }

  /** where the heard song is in its beats, for the stage and the nodding: from the fly where it has listened, else the stored grid */
  function beatNow(decks) {
    const d = decks.find((x) => x.heard && x.track) || decks[0];
    if (d.beat) return d.beat.i - d.one + d.beat.frac;
    const m = d.track?.mix;
    if (!m?.bpm) return null;
    const grid = gridAt(m, d.t, d.dur);
    return (d.t - grid.o) / grid.P;
  }

  // ---------------------------------------------------------------- the beat brain, live
  function listenAlong(d) {
    if (!ear.net) {
      if (ear.loading) return;
      ear.loading = true;
      json('beat.json').then((m) => { ear.net = makeFly(m); ear.map = beatMap(ear.net); ear.fired = new Float32Array(ear.net.A + ear.net.W); }).catch(() => {}).finally(() => { ear.loading = false; });
      return;
    }
    ear.fired.fill(0);
    if (!d?.ear?.frames || !d.playing) { ear.out[0] *= 0.8; ear.out[1] *= 0.8; return; }
    const total = d.ear.frames.length / BANDS, target = Math.min(total - 1, Math.round(d.t * FPS));
    if (ear.track !== d.track.id || target < ear.frame || target - ear.frame > 40) { ear.net.reset(); ear.track = d.track.id; ear.frame = Math.max(-1, target - 100); }   // (a jump: hear the last 2 s again first)
    let top0 = 0, top1 = 0, steps = 0;
    while (ear.frame < target) {
      ear.frame++; steps++;
      const [beat, bar] = ear.net.step(d.ear.frames.subarray(ear.frame * BANDS, (ear.frame + 1) * BANDS));
      if (target - ear.frame < 4) {
        top0 = Math.max(top0, beat); top1 = Math.max(top1, bar);
        for (let i = 0; i < ear.net.A; i++) if (ear.net.spikesA[i]) ear.fired[i] = 1;
        for (let i = 0; i < ear.net.W; i++) if (ear.net.spikesW[i]) ear.fired[ear.net.A + i] = 1;
      }
    }
    if (steps) { ear.out[0] = top0; ear.out[1] = top1; }
  }

  function djBrain() {
    const which = dj.mixer || FLIES[0].id;
    if (dm.which === which || dm.loading === which) return;
    dm.loading = which;
    json(FLIES.find((f) => f.id === which).file).then((m) => { dm.map = djMap(makeDj(m)); dm.which = which; }).catch(() => {}).finally(() => { dm.loading = null; });
  }

  // ---------------------------------------------------------------- one picture
  function words({ tx, plan, decks }) {
    if (!player.track) return 'Press “Let the fly play” and it takes the decks.';
    if (!dj.mixer) return 'The Auto-DJ is mixing. Choose a fly to hand it the decks.';
    if (dj.mode === 'off') return 'DJ mode is off. Press “Let the fly play”.';
    if (!player.playing) return 'Paused.';
    if (tx) return plan.fly ? `Mixing, bar ${Math.max(1, Math.floor(plan.fly.bars(tx.o.el.currentTime)) + 1)} of ${plan.L} · the beats are ${Math.round(Math.abs(dj.sync.err || 0) * 1000)} ms apart` : 'The Auto-DJ is making this one.';
    if (plan?.fly) { const n = Math.ceil(plan.fly.until(decks.find((d) => d.heard)?.t ?? 0)); return n > 0 ? `Blend starts in ${n} beat${n === 1 ? '' : 's'}` : 'Starting the blend'; }
    if (plan?.flyState) return plan.flyState[0].toUpperCase() + plan.flyState.slice(1);
    return 'Waiting for the next song.';
  }

  function paint(now) {
    const dt = Math.min(100, now - (last || now)); last = now;
    const s = look(), { tx, plan, decks } = s, b = beatNow(decks), accent = getAccent();
    const playing = player.playing, bounce = playing && b != null && !calm.matches ? bounceOf(b) : 0;
    const accentCss = `rgb(${accent.map(Math.round).join(',')})`;

    // the stage behind everything
    const W = root.clientWidth, H = root.clientHeight, st = el.stage, dpr = 1;
    if (st.width !== Math.round(W * dpr) || st.height !== Math.round(H * dpr)) { st.width = Math.round(W * dpr); st.height = Math.round(H * dpr); }
    const r = el.scene.getBoundingClientRect(), horizon = Math.round(clamp(r.top + r.height * 0.42, 80, H * 0.6));
    drawStage(st.getContext('2d'), W, H, horizon, b ?? 0, accent, calm.matches || !playing);
    st.style.transformOrigin = `50% ${horizon}px`;
    st.style.transform = `scale(${(1 + 0.05 * bounce).toFixed(3)})`;

    // the beat brain follows what is heard; its beat output is what the free leg taps
    const heard = decks.find((d) => d.heard && d.track);
    listenAlong(heard);
    djBrain();

    if (tx && tx !== seenTx) flick[tx.n.idx] = 1;                            // it has just pressed start
    seenTx = tx;
    flick[0] = Math.max(0, flick[0] - dt / 900); flick[1] = Math.max(0, flick[1] - dt / 900);

    const corr = tx ? dj.sync.corr || 0 : 0;
    const soon = !tx && plan?.fly && heard && plan.fly.until(heard.t) < 16;
    const main = tx ? null : heard ? decks.indexOf(heard) : null;
    decks.forEach((d, i) => { if (d.playing) spin[i] += (dt / 1000) * d.rate; else if (d.cued && soon) spin[i] += Math.sin(now / 150) * 0.004; });

    const tap = clamp((ear.out[0] - 0.15) * 1.5, 0, 1);
    art.draw(el.scene, {
      decks: decks.map((d, i) => ({ on: !!d.track && !d.cued, level: d.level, vol: d.track && !d.cued ? d.vol : 0, hp: d.hp > 20 ? hpAmount(d.hp) : 0, spin: spin[i], progress: d.dur ? clamp(d.t / d.dur, 0, 1) : 0 })),
      cf: dj.ready ? dj.crossfader : 0,
      count: playing && heard?.beat ? mod(heard.beat.i - heard.one, 4) : null,
      bounce, tap, calm: calm.matches, accent: accentCss,
      legs: [0, 1].map((i) => ({ mode: !playing ? 'rest' : tx ? 'fader' : i === main ? 'tap' : soon ? 'cue' : 'rest' })),
      wings: [0, 1].map((i) => ({ flick: flick[i], push: tx && i === tx.n.idx && Math.abs(corr) > 0.002 ? (corr > 0 ? -1 : 1) : 0 })),
      look: tx ? (tx.n.idx ? 1 : -1) * 0.8 : soon ? (decks[0].cued ? -1 : 1) : 0,
    }, now);

    // the maps, ears and eyes
    if (ear.map) ear.map.draw(el.beat, ear.fired, dt, heard?.frame ? Array.from(heard.frame, (v) => v / 4) : null, ear.out);
    const ta = tx ? tx.o.el.currentTime : player.audio.currentTime;
    const thought = plan?.fly && playing ? plan.fly.thought(ta) : null;
    if (dm.map) {
      const senses = thought ? Array.from(thought.x, (v, i) => (i < 12 ? (v + 1.3) / 1.8 : Math.abs(v))) : null;
      dm.map.draw(el.dj, thought?.spikes, dt, senses, thought ? thought.out : null);
    }
    drawEars(el.ears, decks.map((d) => ({ frame: d.frame, heard: d.level })));
    drawEyes(el.eyes, decks.map((d, i) => {
      if (!d.beat) return null;
      const marks = [];
      const m = d.track.mix, at = (sec) => d.ear.song.beatOf(sec);
      if (m?.mo != null) marks.push({ beat: at(m.mo), text: 'outro' });
      if (m?.md != null) marks.push({ beat: at(m.md), text: 'drop' });
      if (plan?.fly && !tx && d.heard) marks.push({ beat: d.beat.i + Math.ceil(plan.fly.until(d.t)), text: 'blend' });
      return { song: d.ear.song, beat: d.beat.i, one: d.one, marks, kick: d.ear.kick };
    }));

    // words
    const text = words(s);
    if (el.state.textContent !== text) el.state.textContent = text;
    el.djnote.textContent = thought ? '' : plan?.fly ? 'It starts thinking a few bars before it may mix.' : 'Quiet until it has a pair of songs to mix.';
    decks.forEach((d, i) => {
      const role = `Deck ${i ? 'B' : 'A'}${!d.track ? '' : d.cued ? ' · next, in the headphones' : tx ? (i === tx.n.idx ? ' · coming in' : ' · on its way out') : ' · playing'}`;
      const title = d.track ? d.track.title : '–';
      const num = !d.track ? '' : !d.ear ? (dj.fly.songs.get(d.track.id)?.failed ? 'the fly cannot hear this one' : dj.fly.songs.has(d.track.id) ? 'the fly is listening…' : 'not heard yet')
        : `${d.beat.bpm.toFixed(1)} BPM · volume ${Math.round(d.vol * 100)} % · high-pass ${d.hp > 25 ? Math.round(d.hp) + ' Hz' : 'off'}${d.ear.kick ? ` · kick found on ${Math.round((100 * d.ear.kick.reduce((n, k) => n + k, 0)) / d.ear.kick.length)} % of beats` : ''}`;
      if (el[`role${i}`].textContent !== role) el[`role${i}`].textContent = role;
      if (el[`title${i}`].textContent !== title) el[`title${i}`].textContent = title;
      if (el[`num${i}`].textContent !== num) el[`num${i}`].textContent = num;
    });
    const goText = player.playing && dj.mode !== 'off' ? 'Pause' : 'Let the fly play';
    if (el.go.textContent !== goText) el.go.textContent = goText;
    el.skip.disabled = !(playing && !tx && plan?.fly && plan.startA - ta > 20);
    el.next.disabled = !player.track;
    if (el.brain.value !== dj.mixer && document.activeElement !== el.brain) el.brain.value = dj.mixer;

    // listen to a song that is played without DJ mode too, so that ears and beat brain have something to show
    if (dj.mode === 'off' && player.track) dj.fly.want(player.track);
  }

  function loop(now) {
    raf = openNow && !document.hidden ? requestAnimationFrame(loop) : 0;
    if (now - last < (player.playing ? 24 : 120)) return;                    // 40 pictures a second at most, a few while paused
    paint(now);
  }
  const run = () => { if (openNow && !raf && !document.hidden) raf = requestAnimationFrame(loop); };
  document.addEventListener('visibilitychange', run);
  addEventListener('keydown', (e) => { if (openNow && e.key === 'Escape') { e.stopPropagation(); close(); } }, true);

  return {
    get isOpen() { return openNow; },
    /** one picture now (the page draws itself while it is in view) */
    draw() { if (openNow) paint(performance.now()); },
    open() {
      if (openNow) return;
      if (!root) build();
      openNow = true; last = 0;
      root.classList.add('open'); document.body.classList.add('flying');
      el.close.focus({ preventScroll: true });
      onToggle?.();
      paint(performance.now()); run();
    },
    shut() {
      if (!openNow) return;
      openNow = false;
      cancelAnimationFrame(raf); raf = 0;
      root.classList.remove('open'); document.body.classList.remove('flying');
      onToggle?.();
    },
  };
}
