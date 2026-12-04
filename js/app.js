import { $, $$, esc, fmtTime, fmtBytes, timeAgo, debounce, toast, copyText, clamp, camelotOf, keySortValue } from './util.js';
import { Prefs, AudioCache, idbClear } from './store.js';
import { loadLibrary, Library, manifestUrl } from './library.js';
import { Loader } from './loader.js';
import { Player } from './player.js';
import { Viz } from './viz.js';
import { SheetStage } from './stage.js';
import { coverHTML } from './art.js';
import { drawWave, drawBackdrop, drawWindowWave, readColors, makeSeekable } from './waveform.js';
import { I } from './icons.js';
import { CONFIG } from './config.js';

const loader = new Loader();
const player = new Player(loader);
let lib = new Library([], 'none');
let libError = '';
const view = { tracks: [], nav: 'home' };
let likes = new Set(Prefs.get('likes'));

const viewEl = $('#view'), bar = $('#bar'), sheet = $('#sheet');
const enc = encodeURIComponent;
const isDesktop = () => matchMedia('(min-width: 900px)').matches;
const T = (id) => lib.get(id);

// ====================================================================== theme
export const THEMES = [
  ['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark'],
  ['mono', 'Black & white'], ['red', 'Red, black & white'],
];
const THEME_COLOR = { light: '#ff5500', dark: '#16161a', mono: '#000000', red: '#0a0a0a' };

function applyTheme() {
  if (Prefs.get('theme') === 'mono-dark') Prefs.set('theme', 'mono');   // the light B&W variant was dropped
  const th = Prefs.get('theme');
  if (th === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', th);
  readColors();
  const eff = th === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : th;
  $('meta[name=theme-color]')?.setAttribute('content', THEME_COLOR[eff] || '#ff5500');
  redrawAll();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => Prefs.get('theme') === 'auto' && applyTheme());

// ====================================================================== templates
const ic = (name) => I[name];

/** Key (Camelot), BPM and tags as small chips; tags filter the stream when tapped. */
function metaChips(t) {
  const cam = camelotOf(t.keyName), bits = [];
  if (t.keyName) bits.push(`<span class="mchip" title="${esc(t.keyName)}">${cam ? cam + ' · ' : ''}${esc(t.keyName)}</span>`);
  if (t.bpm) bits.push(`<span class="mchip" title="Tempo">${Math.round(t.bpm)} BPM</span>`);
  for (const g of t.tags || []) bits.push(`<button class="mchip tagc" data-act="tag-filter" data-tag="${esc(g)}">#${esc(g)}</button>`);
  return bits.length ? `<div class="card-tags">${bits.join('')}</div>` : '';
}

const SORTS = [['time', 'Newest'], ['title', 'Title A–Z'], ['artist', 'Artist A–Z'], ['length', 'Length'], ['bpm', 'BPM'], ['key', 'Key (Camelot)']];
function sortTracks(list, mode) {
  const keys = {
    time: (t) => -(Date.parse(t.added) || 0), title: (t) => t.title.toLowerCase(), artist: (t) => (t.artist || '\uffff').toLowerCase(),
    length: (t) => t.duration || 1e9, bpm: (t) => t.bpm || 1e9, key: (t) => keySortValue(t.keyName),
  };
  const k = keys[mode] || keys.time;
  return [...list].sort((x, y) => { const a = k(x), b = k(y); return typeof a === 'string' ? a.localeCompare(b) : a - b; });
}

function cardHTML(t) {
  const id = esc(t.id);
  return `<article class="card" data-id="${id}">
    <button class="cover" data-act="play-card" data-id="${id}" aria-label="Play ${esc(t.title)}">${coverHTML(t)}<span class="ov"><i class="ov-btn">${I.play}${I.pause}</i></span></button>
    <div class="card-body">
      <div class="card-meta">
        <span class="card-artist">${esc(t.artist || 'Unknown artist')}</span>
        <a class="card-title" href="#/track/${enc(t.id)}">${esc(t.title)}</a>
      </div>
      <canvas class="wave" data-id="${id}" aria-label="Waveform of ${esc(t.title)}"></canvas>
      ${metaChips(t)}
      <div class="card-actions">
        <button class="chip like${likes.has(t.id) ? ' on' : ''}" data-act="like" data-id="${id}" aria-label="Like">${I.heart}${I.heartFill}</button>
        <button class="chip" data-act="share" data-id="${id}" aria-label="Share">${I.share}</button>
        <button class="chip" data-act="queue-add" data-id="${id}" aria-label="Play next">${I.queueAdd}</button>
        <span class="spacer"></span>
        ${t.folder ? `<a class="tag" href="#/playlist/${enc(t.folder)}">${esc(t.folder)}</a>` : ''}
        <span class="dur" data-dur="${id}">${t.duration ? fmtTime(t.duration) : ''}</span>
      </div>
    </div></article>`;
}
const listHTML = (tracks, empty = 'Nothing here yet.') =>
  tracks.length ? `<div class="list">${tracks.map(cardHTML).join('')}</div>` : `<p class="empty-note">${esc(empty)}</p>`;
const tileHTML = (t) => `<button class="tile" data-act="play-card" data-id="${esc(t.id)}">${coverHTML(t)}<b>${esc(t.title)}</b><span>${esc(t.artist || '')}</span></button>`;
const head = (title, sub = '', actions = '') => `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div><div class="head-actions">${actions}</div></div>`;
const playButtons = `<button class="btn primary" data-act="play-all">${I.play}<span>Play</span></button><button class="btn" data-act="shuffle-all">${I.shuffle}<span>Shuffle</span></button>`;

function emptyHTML() {
  return `<div class="empty">
    ${I.logo}
    <h1>Your library is empty</h1>
    <p>Add audio files (mp3, wav, ogg, m4a, flac …) to the <code>songs/</code> folder of this repository, commit and push. GitHub Actions builds <code>songs/index.json</code> automatically and republishes the site.</p>
    <p class="muted small">Naming tip: <code>Artist - Title.mp3</code>. Put tracks in sub-folders to make playlists; a same-named .jpg is used as cover art.</p>
    ${libError ? `<p class="muted small">Details: ${esc(libError)}</p>` : ''}
  </div>`;
}

// ====================================================================== view plumbing
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) { visible.add(e.target); drawCard(e.target); } else visible.delete(e.target);
  }
}, { rootMargin: '200px' });
const visible = new Set();
let heroViz = null;

function setView(html, tracks = [], nav = 'home') {
  io.disconnect(); visible.clear();
  heroViz?.destroy(); heroViz = null;
  viewEl.innerHTML = html;
  view.tracks = tracks; view.nav = nav;
  hydrate(viewEl);
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
  syncUI();
}

function hydrate(root) {
  $$('canvas.wave', root).forEach((c) => {
    io.observe(c);
    makeSeekable(c, {
      onScrub: (f) => { c._scrub = f; drawCard(c); },
      onSeek: (f) => {
        const t = T(c.dataset.id);
        if (!t) return;
        if (player.track?.id === t.id) player.seekFrac(f);
        else player.play(t, { queue: view.tracks.length ? view.tracks : lib.tracks, at: t.duration ? f * t.duration : 0, atFrac: t.duration ? 0 : f });
      },
    });
  });
}

function drawCard(c) {
  const t = T(c.dataset.id);
  if (!t) return;
  const cur = player.track?.id === t.id;
  const prog = c._scrub ?? (cur ? player.time / (player.duration || t.duration || 1) : 0);
  drawWave(c, loader.peaks(t), clamp(prog || 0, 0, 1), { barW: 2, gap: 1 });
}
const redrawCards = () => visible.forEach(drawCard);

// ====================================================================== routes
function parseHash() {
  const [p, qs = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { parts: p.split('/').filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(qs) };
}

function route() {
  const { parts, params } = parseHash();
  const [name, arg] = parts;
  document.title = CONFIG.appName;
  window.scrollTo(0, 0);
  switch (name) {
    case 'search': return renderSearch(params.get('q') || '');
    case 'library': return renderLibrary();
    case 'likes': return renderLikes();
    case 'playlist': return renderPlaylist(arg || '');
    case 'track': return renderTrack(arg, Number(params.get('t')) || 0);
    default: return renderHome();
  }
}

function renderHome() {
  if (!lib.tracks.length) return setView(emptyHTML(), [], 'home');
  const recent = Prefs.get('recent').map(T).filter(Boolean).slice(0, 12);
  const sort = Prefs.get('sort'), tag = lib.tags.some((g) => g.name === Prefs.get('tag')) ? Prefs.get('tag') : '';
  let list = tag ? lib.tracks.filter((t) => (t.tags || []).includes(tag)) : lib.tracks;
  list = sortTracks(list, sort);
  let html = head('Stream', `${list.length} of ${lib.tracks.length} track${lib.tracks.length > 1 ? 's' : ''}`, playButtons);
  html += `<div class="filters"><label>Sort <select id="sortSel">${SORTS.map(([v, l]) => `<option value="${v}"${v === sort ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${lib.tags.length ? `<div class="tagchips"><button class="tchip${tag ? '' : ' on'}" data-act="tag-filter" data-tag="">All</button>${lib.tags.map((g) => `<button class="tchip${g.name === tag ? ' on' : ''}" data-act="tag-filter" data-tag="${esc(g.name)}">#${esc(g.name)} <small>${g.count}</small></button>`).join('')}</div>` : ''}</div>`;
  if (recent.length > 1 && !tag) html += `<h2 class="sec">Recently played</h2><div class="hscroll">${recent.map(tileHTML).join('')}</div>`;
  html += `<h2 class="sec">${tag ? '#' + esc(tag) : sort === 'time' ? 'Latest' : 'All tracks'}</h2>${listHTML(list, 'No tracks with this tag.')}`;
  setView(html, list, 'home');
}

function renderSearch(q) {
  setView(`<div class="searchbox">${I.search}<input id="q2" type="search" value="${esc(q)}" placeholder="Search tracks, artists, playlists" autocomplete="off" enterkeyhint="search"></div><div id="results"></div>`, [], 'search');
  const topQ = $('#q'); if (topQ && topQ !== document.activeElement) topQ.value = q;
  renderResults(q);
  if (!isDesktop() && !q) $('#q2').focus();
}
function renderResults(q) {
  io.disconnect(); visible.clear();
  const res = q.trim() ? lib.search(q) : [];
  view.tracks = res;
  const box = $('#results');
  if (!box) return;
  box.innerHTML = q.trim()
    ? `<p class="sub">${res.length} result${res.length === 1 ? '' : 's'}</p>${listHTML(res, 'No tracks match your search.')}`
    : `<p class="empty-note">Type to search your ${lib.tracks.length} tracks.</p>`;
  hydrate(box); syncUI();
}
function onSearchInput(q, from) {
  const other = from === 'top' ? $('#q2') : $('#q');
  if (other) other.value = q;
  const onSearch = parseHash().parts[0] === 'search';
  if (!onSearch) { location.hash = '#/search?q=' + enc(q); return; }
  history.replaceState(null, '', '#/search?q=' + enc(q));
  renderResults(q);
}

function renderLikes() {
  const tracks = Prefs.get('likes').map(T).filter(Boolean);
  setView(head('Likes', `${tracks.length} liked`, tracks.length ? playButtons : '') + listHTML(tracks, 'Tap the heart on any track to save it here.'), tracks, 'library');
}

function mosaic(tracks) {
  const t = tracks[0];
  return t ? coverHTML(t) : '<span class="art"></span>';
}

function renderPlaylist(name) {
  const tracks = lib.tracks.filter((t) => t.folder === name);
  if (!tracks.length) return setView(head('Playlist not found') + '<p class="empty-note">No tracks in this folder.</p>', [], 'library');
  setView(`<div class="pl-head"><div class="pl-cover">${mosaic(tracks)}</div><div><span class="card-artist">Playlist</span><h1>${esc(name)}</h1><p class="sub">${tracks.length} tracks · ${fmtTime(tracks.reduce((a, t) => a + (t.duration || 0), 0))}</p><div class="head-actions left">${playButtons}</div></div></div>${listHTML(tracks)}`, tracks, 'library');
}

function renderLibrary() {
  const likesN = Prefs.get('likes').filter((id) => T(id)).length;
  const pls = lib.playlists;
  const recent = Prefs.get('recent').map(T).filter(Boolean).slice(0, 8);
  const u = AudioCache.usage();
  const th = Prefs.get('theme');
  const html = `${head('Library')}
    <a class="row-link" href="#/likes">${I.heartFill}<span>Likes</span><em>${likesN}</em></a>
    <h2 class="sec">Playlists</h2>
    ${pls.length ? `<div class="pl-grid">${pls.map((p) => `<a class="pl-tile" href="#/playlist/${enc(p.name)}"><div class="pl-cover">${mosaic(p.tracks)}</div><b>${esc(p.name)}</b><span>${p.tracks.length} tracks</span></a>`).join('')}</div>` : '<p class="empty-note">Create sub-folders inside <code>songs/</code> and they show up here as playlists.</p>'}
    ${recent.length ? `<h2 class="sec">Recently played</h2>${listHTML(recent)}` : ''}
    <h2 class="sec">Settings</h2>
    <div class="settings">
      <label class="set-row"><span>Theme</span>
        <select id="set-theme">${THEMES.map(([v, label]) => `<option value="${v}"${th === v ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
      <label class="set-row"><span>Data saver<small>No background downloads or preloading</small></span><input type="checkbox" id="set-save" ${Prefs.get('saveData') ? 'checked' : ''}></label>
      <div class="set-row"><span>Offline cache<small id="cache-info">${u.count} track${u.count === 1 ? '' : 's'} · ${fmtBytes(u.bytes)} (max ${CONFIG.audioCacheMaxMB} MB)</small></span><button class="btn" data-act="clear-cache">Clear</button></div>
      <div class="set-row"><span>Library<small>${lib.tracks.length} tracks · loaded from ${lib.source === 'manifest' ? 'songs/index.json' : lib.source === 'github' ? 'the GitHub API' : 'nowhere'}</small></span><button class="btn" data-act="refresh-lib">Refresh</button></div>
    </div>`;
  setView(html, recent.length ? recent : [], 'library');
}

function renderTrack(id, startAt) {
  const t = T(id);
  if (!t) return setView(head('Track not found') + '<p class="empty-note">This link points to a track that is not in the library.</p>', [], 'home');
  document.title = `${t.title}${t.artist ? ' – ' + t.artist : ''} · ${CONFIG.appName}`;
  const more = lib.tracks.filter((x) => x.id !== t.id);
  setView(`<section class="hero" data-id="${esc(t.id)}">
      <div class="hero-head">
        <button class="cover hero-cover" data-act="hero-play" aria-label="Play">${coverHTML(t)}<span class="ov"><i class="ov-btn">${I.play}${I.pause}</i></span></button>
        <div class="hero-info">
          <span class="card-artist">${esc(t.artist || 'Unknown artist')}</span>
          <h1>${esc(t.title)}</h1>
          <p class="sub">${[t.folder && `<a href="#/playlist/${enc(t.folder)}">${esc(t.folder)}</a>`, t.duration && fmtTime(t.duration), t.ext.toUpperCase(), t.added && timeAgo(t.added)].filter(Boolean).join(' · ')}</p>
          <div class="hero-actions">
            <button class="btn primary" data-act="hero-play"><span class="hp-icon">${I.play}</span><span class="hp-label">Play</span></button>
            <button class="chip like${likes.has(t.id) ? ' on' : ''}" data-act="like" data-id="${esc(t.id)}" aria-label="Like">${I.heart}${I.heartFill}</button>
            <button class="chip" data-act="share" data-id="${esc(t.id)}" aria-label="Share">${I.share}</button>
            <button class="chip" data-act="queue-add" data-id="${esc(t.id)}" aria-label="Play next">${I.queueAdd}</button>
          </div>
        </div>
      </div>
      <div id="heroViz"></div>
    </section>
    ${more.length ? `<h2 class="sec">More tracks</h2>${listHTML(more)}` : ''}`, more, 'home');
  const v = new Viz($('#heroViz'), {
    loader, player,
    onPlayAt: (tr, at, frac) => player.play(tr, { queue: lib.tracks, at, atFrac: at ? 0 : frac }),
  });
  v.setTrack(t);
  heroViz = v;
  viewEl.dataset.heroStart = startAt || '';
  viewEl.dataset.heroId = t.id;
  schedule();
}

function renderSide() {
  const pls = lib.playlists;
  $('#side-pl').innerHTML = pls.map((p) => `<a href="#/playlist/${enc(p.name)}" class="side-link" data-nav="pl:${esc(p.name)}">${I.queue}<span>${esc(p.name)}</span></a>`).join('');
}

// ====================================================================== player UI
let uiTrackId = null;
const els = {
  barTitle: $('.bar-title'), barArtist: $('.bar-artist'), barArt: $('.bar-art'),
  sTitle: $('.s-title'), sArtist: $('.s-artist'),
  barCanvas: $('#barWave'), vol: $('#vol'),
};

function syncUI() {
  const t = player.track;
  document.body.classList.toggle('has-track', !!t);
  if (t && uiTrackId !== t.id) {
    uiTrackId = t.id;
    els.barTitle.textContent = t.title; els.barArtist.textContent = t.artist || 'Unknown artist';
    els.barArt.innerHTML = coverHTML(t);
    els.sTitle.textContent = t.title; els.sArtist.textContent = t.artist || 'Unknown artist';
    $$('[data-bind=track-id]').forEach((b) => { b.dataset.id = t.id; });
    $('.s-title').href = `#/track/${enc(t.id)}`;
    if (sheet.classList.contains('open')) stage.setTrack(t);
    redrawCards();
  }
  const playing = player.playing;
  document.body.classList.toggle('is-playing', playing);
  $$('[data-act=toggle]').forEach((b) => { b.innerHTML = player.loading && !playing ? I.spinner : playing ? I.pause : I.play; b.setAttribute('aria-label', playing ? 'Pause' : 'Play'); });
  $$('[data-act=shuffle]').forEach((b) => { b.innerHTML = I.shuffle; b.classList.toggle('on', player.shuffle); b.setAttribute('aria-pressed', player.shuffle); });
  $$('[data-act=repeat]').forEach((b) => { b.classList.toggle('on', player.repeat !== 'off'); b.innerHTML = player.repeat === 'one' ? I.repeatOne : I.repeat; b.setAttribute('aria-pressed', player.repeat !== 'off'); });
  $$('[data-act=bass]').forEach((b) => { b.classList.toggle('on', player.bass); b.setAttribute('aria-pressed', player.bass); });
  $$('[data-act=mute]').forEach((b) => { b.innerHTML = player.audio.muted || player.audio.volume === 0 ? I.mute : I.volume; });
  if (els.vol && document.activeElement !== els.vol) els.vol.value = player.audio.muted ? 0 : player.audio.volume;
  $$('[data-act=like]').forEach((b) => b.classList.toggle('on', likes.has(b.dataset.id)));
  $$('.card, .hero').forEach((c) => {
    const cur = !!t && c.dataset.id === t.id;
    c.classList.toggle('current', cur); c.classList.toggle('playing', cur && playing);
  });
  const hp = $('.hero [data-act=hero-play]');
  if (hp) {
    const cur = !!t && viewEl.dataset.heroId === t.id;
    const lab = $('.hp-label', viewEl); if (lab) lab.textContent = cur && playing ? 'Pause' : 'Play';
    const icn = $('.hp-icon', viewEl); if (icn) icn.innerHTML = cur && playing ? I.pause : I.play;
    $('.hero')?.classList.toggle('current', cur); $('.hero')?.classList.toggle('playing', cur && playing);
  }
  if (t) document.title = playing ? `▶ ${t.title}${t.artist ? ' – ' + t.artist : ''} · ${CONFIG.appName}` : (parseHash().parts[0] === 'track' ? document.title : CONFIG.appName);
  schedule();
}

let lastCur = '', lastDur = '', lastLeft = '';
function updateTimes() {
  const left = player.duration ? '-' + fmtTime(Math.max(0, player.duration - player.time)) : '–:––';
  if (left !== lastLeft) { lastLeft = left; $$('.t-left').forEach((e) => { e.textContent = left; }); }
  const cur = fmtTime(player.time), dur = player.duration ? fmtTime(player.duration) : '–:––';
  if (cur !== lastCur) { lastCur = cur; $$('.t-cur').forEach((e) => { e.textContent = cur; }); }
  if (dur !== lastDur) { lastDur = dur; $$('.t-dur').forEach((e) => { e.textContent = dur; }); }
  $('.bar-progress i').style.transform = `scaleX(${player.duration ? clamp(player.time / player.duration, 0, 1) : 0})`;
}

let barScrub = null;
function drawBar() {
  const c = els.barCanvas;
  if (!isDesktop() || !player.track) return;
  const prog = barScrub ?? (player.duration ? player.time / player.duration : 0);
  drawWave(c, loader.peaks(player.track), clamp(prog, 0, 1), { barW: 2, gap: 1 });
}
makeSeekable(els.barCanvas, { onScrub: (f) => { barScrub = f; schedule(); }, onSeek: (f) => player.seekFrac(f) });

let raf = 0;
const stage = new SheetStage({ loader, player, onChange: () => schedule() });

// Mobile mini player: artwork backdrop + a small waveform window scrolling under a fixed playhead.
let miniBg = 0;
function drawMini() {
  if (isDesktop() || !player.track) return;
  const t = player.track, dur = player.duration, prog = dur ? clamp(player.time / dur, 0, 1) : 0;
  const now = performance.now();
  if (now - miniBg > 120) { miniBg = now; drawBackdrop($('#barBg'), t, prog, { flat: 0.5, onReady: () => { miniBg = 0; schedule(); } }); }
  drawWindowWave($('#barMini'), loader.peaks(t), player.smoothTime, dur, { windowSec: 14, barW: 2, gap: 1.5 });
}
function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0;
  updateTimes();
  drawBar();
  if (sheet.classList.contains('open')) stage.draw();
  drawMini();
  heroViz?.draw();
  visible.forEach((c) => { if (c._scrub != null || (player.track && c.dataset.id === player.track.id)) drawCard(c); });
  if ((player.playing || barScrub != null) && !document.hidden) schedule();
}
function redrawAll() { redrawCards(); heroViz?.draw(); miniBg = 0; stage.lastBg = 0; schedule(); }
addEventListener('resize', debounce(redrawAll, 100));
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

for (const ev of ['track', 'state', 'mode', 'fx', 'volume', 'queue']) player.addEventListener(ev, () => { syncUI(); if (ev === 'queue' || ev === 'track') renderQueue(); });
player.addEventListener('time', schedule);
player.addEventListener('duration', () => {
  const t = player.track;
  $$(`[data-dur="${CSS.escape(t.id)}"]`).forEach((e) => { e.textContent = fmtTime(t.duration); });
  schedule();
});
loader.addEventListener('peaks', (e) => {
  const t = e.detail.track;
  $$(`[data-dur="${CSS.escape(t.id)}"]`).forEach((el) => { el.textContent = fmtTime(t.duration); });
  visible.forEach((c) => { if (c.dataset.id === t.id) drawCard(c); });
  if (player.track?.id === t.id) schedule();
});

// ---- sheet (full-screen player) ----
function openSheet() {
  if (!player.track || sheet.classList.contains('open')) return;
  sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false');
  document.body.classList.add('noscroll');
  history.pushState({ sheet: 1 }, '', location.href);
  stage.setTrack(player.track);
  renderQueue(); schedule();
}
function closeSheet(fromPop = false) {
  if (!sheet.classList.contains('open')) return;
  sheet.classList.remove('open', 'show-queue'); sheet.setAttribute('aria-hidden', 'true');
  stage.suspend();
  document.body.classList.remove('noscroll');
  if (!fromPop && history.state?.sheet) history.back();
}
addEventListener('popstate', (e) => { if (sheet.classList.contains('open') && !e.state?.sheet) closeSheet(true); });

function renderQueue() {
  const box = $('#queueList');
  if (!box || !sheet.classList.contains('open')) return;
  const items = player.upcoming;
  box.innerHTML = items.slice(0, 300).map((t, i) => `<li><button class="q-item${i === player.pos ? ' current' : ''}" data-act="jump" data-pos="${i}">
      <span class="q-art">${coverHTML(t)}</span><span class="q-text"><b>${esc(t.title)}</b><small>${esc(t.artist || 'Unknown artist')}</small></span><span class="q-dur">${t.duration ? fmtTime(t.duration) : ''}</span></button></li>`).join('')
    || '<li class="empty-note">Queue is empty</li>';
  $('.q-item.current', box)?.scrollIntoView({ block: 'nearest' });
}

// ====================================================================== likes / share
function toggleLike(id) {
  if (!T(id)) return;
  if (likes.has(id)) likes.delete(id); else likes.add(id);
  // newest like first
  const arr = Prefs.get('likes').filter((x) => x !== id);
  if (likes.has(id)) arr.unshift(id);
  Prefs.set('likes', arr);
  syncUI();
  toast(likes.has(id) ? 'Added to Likes' : 'Removed from Likes', 1400);
  if (parseHash().parts[0] === 'likes') renderLikes();
}

function openModal(html, cls = '') {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-back" data-act="close-modal"></div><div class="modal-card ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  m.classList.add('open');
}
const closeModal = () => { $('#modal').classList.remove('open'); $('#modal').innerHTML = ''; };

function openShare(id) {
  const t = T(id);
  if (!t) return;
  const base = new URL('./', location.href).href;
  const page = (at) => `${base}#/track/${enc(t.id)}${at ? '?t=' + Math.floor(at) : ''}`;
  const embed = `<iframe src="${base}embed.html?track=${enc(t.id)}" width="100%" height="166" style="border:0" allow="autoplay" loading="lazy"></iframe>`;
  const cur = player.track?.id === t.id ? Math.floor(player.time) : 0;
  const row = (label, id2, val) => `<div class="share-row"><label>${label}</label><div class="share-field"><input id="${id2}" readonly value="${esc(val)}"><button class="btn" data-act="copy" data-target="${id2}">${I.copy}</button></div></div>`;
  openModal(`<div class="modal-head"><h3>Share “${esc(t.title)}”</h3><button class="icon-btn" data-act="close-modal" aria-label="Close">${I.close}</button></div>
    ${row('Page link', 'sh-page', page(0))}
    ${cur > 3 ? `<label class="check"><input type="checkbox" id="sh-at"> Start at ${fmtTime(cur)}</label>` : ''}
    ${row('Direct audio URL (stream from any app)', 'sh-file', t.url)}
    ${row('Embed code', 'sh-embed', embed)}
    ${row('Library API (JSON)', 'sh-json', manifestUrl())}
    ${navigator.share ? `<button class="btn primary wide" data-act="native-share" data-id="${esc(t.id)}">Share…</button>` : ''}`, 'share');
  $('#sh-at')?.addEventListener('change', (e) => { $('#sh-page').value = page(e.target.checked ? cur : 0); });
}

// ====================================================================== events
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const act = a.dataset.act, id = a.dataset.id;
  switch (act) {
    case 'play-card': {
      const t = T(id); if (!t) return;
      if (player.track?.id === t.id) player.toggle();
      else player.play(t, { queue: view.tracks.length ? view.tracks : lib.tracks });
      break;
    }
    case 'hero-play': {
      const t = T(viewEl.dataset.heroId); if (!t) return;
      if (player.track?.id === t.id) player.toggle();
      else player.play(t, { queue: lib.tracks, at: Number(viewEl.dataset.heroStart) || 0 });
      break;
    }
    case 'play-all': player.playAll(view.tracks, false); break;
    case 'shuffle-all': player.playAll(view.tracks, true); break;
    case 'toggle': player.toggle(); break;
    case 'prev': player.prev(); break;
    case 'next': player.next(); break;
    case 'shuffle': player.setShuffle(!player.shuffle); break;
    case 'repeat': player.cycleRepeat(); break;
    case 'bass': player.toggleBass(); toast(player.bass ? 'Bass Boost on' : 'Bass Boost off', 1200); break;
    case 'mute': player.toggleMute(); break;
    case 'like': toggleLike(id); break;
    case 'tag-filter': Prefs.set('tag', a.dataset.tag || ''); if (parseHash().parts.length) location.hash = '#/'; else renderHome(); break;
    case 'share': openShare(id); break;
    case 'queue-add': { const t = T(id); if (t) player.addNext(t); break; }
    case 'open-sheet': openSheet(); break;
    case 'close-sheet': closeSheet(); break;
    case 'queue-toggle': sheet.classList.toggle('show-queue'); renderQueue(); break;
    case 'jump': player.jumpTo(Number(a.dataset.pos)); break;
    case 'close-modal': closeModal(); break;
    case 'copy': { const el = $('#' + a.dataset.target); el.select(); toast((await copyText(el.value)) ? 'Copied' : 'Press Ctrl+C to copy', 1400); break; }
    case 'native-share': { const t = T(id); try { await navigator.share({ title: t.title, text: `${t.title}${t.artist ? ' – ' + t.artist : ''}`, url: $('#sh-page').value }); } catch { /* cancelled */ } break; }
    case 'clear-cache': await AudioCache.clear(); await idbClear(); toast('Offline cache cleared'); renderLibrary(); break;
    case 'refresh-lib': await refreshLibrary(); break;
    default: return;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'vol') player.setVolume(Number(t.value));
  else if (t.id === 'q') onSearchInput(t.value, 'top');
  else if (t.id === 'q2') onSearchInput(t.value, 'view');
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'sortSel') { Prefs.set('sort', e.target.value); renderHome(); return; }
  if (e.target.id === 'set-theme') { Prefs.set('theme', e.target.value); applyTheme(); }
  if (e.target.id === 'set-save') { Prefs.set('saveData', e.target.checked); toast(e.target.checked ? 'Data saver on' : 'Data saver off'); }
});
$('#bar-search')?.addEventListener('submit', (e) => e.preventDefault());
$('#themeBtn')?.addEventListener('click', () => {
  const i = THEMES.findIndex(([v]) => v === Prefs.get('theme'));
  const [v, label] = THEMES[(i + 1) % THEMES.length];
  Prefs.set('theme', v); applyTheme(); toast('Theme: ' + label, 1400);
  const sel = $('#set-theme'); if (sel) sel.value = v;
});

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select'].includes(tag) && !(tag === 'input' && e.target.type === 'range')) { if (e.key === 'Escape') e.target.blur(); return; }
  switch (e.key) {
    case 'Escape': if ($('#modal').classList.contains('open')) closeModal(); else closeSheet(); break;
    case ' ': e.preventDefault(); player.toggle(); break;
    case 'ArrowRight': player.skip(5); break;
    case 'ArrowLeft': player.skip(-5); break;
    case 'ArrowUp': e.preventDefault(); player.setVolume(player.audio.volume + 0.05); break;
    case 'ArrowDown': e.preventDefault(); player.setVolume(player.audio.volume - 0.05); break;
    case 'n': case 'N': player.next(); break;
    case 'p': case 'P': player.prev(); break;
    case 'b': case 'B': player.toggleBass(); toast(player.bass ? 'Bass Boost on' : 'Bass Boost off', 1200); break;
    case 'm': case 'M': player.toggleMute(); break;
    case 'd': case 'D': if (sheet.classList.contains('open')) stage.setMode(stage.mode === 'disco' ? 'wave' : 'disco'); break;
    case 's': case 'S': if (sheet.classList.contains('open')) { stage.toggleMode(); break; } Prefs.set('viz', { art: 'wave', wave: 'spec', spec: 'art' }[Prefs.get('viz')] || 'wave'); document.dispatchEvent(new Event('wc-viz')); break;
    case '/': e.preventDefault(); (isDesktop() ? $('#q') : (location.hash = '#/search')); $('#q')?.focus(); break;
    default:
  }
});

// Warm up a track as soon as the user shows intent (hover / touch) – this is what makes plays feel instant.
let intentTimer;
const intent = (e) => {
  const c = e.target.closest?.('.card, .tile');
  if (!c) return;
  const t = T(c.dataset.id || c.querySelector('[data-id]')?.dataset.id);
  if (!t || loader.isCached(t) || loader.saveData) return;
  clearTimeout(intentTimer);
  intentTimer = setTimeout(() => loader.preload(t), 250);
};
document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') intent(e); });
document.addEventListener('touchstart', intent, { passive: true });

addEventListener('hashchange', route);

async function refreshLibrary() {
  try {
    const fresh = await loadLibrary();
    const old = lib;
    lib = new Library(fresh.tracks.map((t) => (old.byId.has(t.id) ? Object.assign(old.get(t.id), t, { peaks: t.peaks || old.get(t.id).peaks }) : t)), fresh.source);
    libError = '';
    renderSide(); route(); toast(`Library refreshed · ${lib.tracks.length} tracks`);
  } catch (err) { toast('Could not refresh library'); console.warn(err); }
}

// ====================================================================== boot
async function boot() {
  $$('.sheet .like').forEach((b) => { b.innerHTML = I.heart + I.heartFill; });
  $$('.sheet [data-act=share]').forEach((b) => { b.innerHTML = I.share; });
  applyTheme();
  viewEl.innerHTML = '<div class="loading">Loading library…</div>';
  try { lib = await loadLibrary(); }
  catch (e) { libError = e.message; console.warn('[WaveCloud] library failed', e); }
  renderSide();

  const { parts, params } = parseHash();
  const entry = parts[0] === 'track' ? T(parts[1]) : null;
  if (entry) player.play(entry, { queue: lib.tracks, at: Number(params.get('t')) || 0, autoplay: false });
  else {
    const last = Prefs.get('last'), t = last && T(last.id);
    if (t) {
      const q = (last.q || []).map(T).filter(Boolean);
      player.play(t, { queue: q.length ? q : lib.tracks, at: last.t || 0, autoplay: false });
    }
  }
  route();
  syncUI();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.info('[WaveCloud] SW not registered', e.message));
  }
  window.wavecloud = { player, loader, get lib() { return lib; } }; // handy for debugging / external scripting
}
boot();
