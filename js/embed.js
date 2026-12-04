// Compact SoundCloud-style embeddable player (embed.html?track=<id>).
import { $, esc, fmtTime } from './util.js';
import { Prefs } from './store.js';
import { loadLibrary } from './library.js';
import { Loader } from './loader.js';
import { Player } from './player.js';
import { Viz } from './viz.js';
import { coverHTML } from './art.js';
import { readColors } from './waveform.js';
import { I } from './icons.js';

const q = new URLSearchParams(location.search);
const root = $('#embed');

(async function main() {
  const th = q.get('theme') || Prefs.get('theme');
  if (th && th !== 'auto') document.documentElement.setAttribute('data-theme', th);
  readColors();
  let lib;
  try { lib = await loadLibrary(); }
  catch (e) { root.innerHTML = `<div class="loading">Could not load library.</div>`; return; }

  const list = q.get('list');
  const queue = list ? lib.tracks.filter((t) => t.folder === list) : lib.tracks;
  const track = lib.get(q.get('track')) || queue[0];
  if (!track) { root.innerHTML = `<div class="loading">Track not found.</div>`; return; }
  Prefs.set('viz', ['wave', 'spec', 'art'].includes(q.get('mode')) ? q.get('mode') : 'art');

  const loader = new Loader();
  const player = new Player(loader);
  const page = new URL('./', location.href).href;

  root.innerHTML = `<div class="embed-card">
    <div class="e-cover">${coverHTML(track)}</div>
    <div class="e-main">
      <div class="e-top">
        <button class="icon-btn play-btn" data-act="toggle" aria-label="Play"></button>
        <div class="e-text"><a class="e-artist" target="_blank" rel="noopener"></a><a class="e-title" target="_blank" rel="noopener"></a></div>
        <a class="e-brand" href="${esc(page)}" target="_blank" rel="noopener">${I.logo}<span>WaveCloud</span></a>
      </div>
      <div id="eViz"></div>
      <div class="e-foot">
        <button class="bass-btn" data-act="bass" aria-pressed="false" title="Bass Boost">${I.bass}<span>Bass</span></button>
        <span class="times"><span class="t-cur">0:00</span> / <span class="t-dur">–:––</span></span>
      </div>
    </div></div>`;

  const viz = new Viz($('#eViz'), { loader, player, tabs: false, compact: true, onPlayAt: (t, at, frac) => player.play(t, { queue, at, atFrac: at ? 0 : frac }) });
  const setTrack = (t) => {
    $('.e-artist').textContent = t.artist || 'Unknown artist';
    $('.e-title').textContent = t.title;
    $('.e-title').href = $('.e-artist').href = `${page}#/track/${encodeURIComponent(t.id)}`;
    $('.e-cover').innerHTML = coverHTML(t);
    viz.setTrack(t);
  };
  setTrack(track);
  if (q.get('t')) player.play(track, { queue, at: Number(q.get('t')) || 0, autoplay: false });
  else player.setQueue(queue, track);

  const sync = () => {
    const b = $('[data-act=toggle]');
    b.innerHTML = player.loading && !player.playing ? I.spinner : player.playing ? I.pause : I.play;
    $('[data-act=bass]').classList.toggle('on', player.bass);
    $('[data-act=bass]').setAttribute('aria-pressed', player.bass);
    document.body.classList.toggle('is-playing', player.playing);
    if (player.track && viz.track?.id !== player.track.id) setTrack(player.track);
  };
  let raf = 0;
  const frame = () => {
    raf = 0;
    $('.t-cur').textContent = fmtTime(player.time);
    $('.t-dur').textContent = player.duration ? fmtTime(player.duration) : (viz.track.duration ? fmtTime(viz.track.duration) : '–:––');
    viz.draw();
    if (player.playing) raf = requestAnimationFrame(frame);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
  for (const ev of ['state', 'track', 'fx']) player.addEventListener(ev, () => { sync(); schedule(); });
  player.addEventListener('time', schedule);
  loader.addEventListener('peaks', schedule);
  addEventListener('resize', schedule);

  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'toggle') {
      if (!player.track) player.play(track, { queue });
      else if (player.track.id !== viz.track.id) player.play(viz.track, { queue });
      else player.toggle();
    }
    if (a.dataset.act === 'bass') player.toggleBass();
  });
  sync(); schedule();
  if (q.get('autoplay') === '1') player.play(track, { queue }).catch(() => {});
})();
