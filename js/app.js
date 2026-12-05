import { $, $$, esc, fmtTime, fmtBytes, timeAgo, debounce, toast, copyText, clamp, camelotOf, keySortValue } from './util.js';
import { Prefs, AudioCache, idbClear } from './store.js';
import { loadLibrary, Library, manifestUrl } from './library.js';
import { Loader } from './loader.js';
import { Player } from './player.js';
import { Viz } from './viz.js';
import { SheetStage } from './stage.js';
import { coverHTML } from './art.js';
import { drawWave, drawBackdrop, readColors, makeSeekable } from './waveform.js';
import { installState, install, onInstallChange, standalone, saveOffline, storageInfo, trackNewOnes, clearBadge, enableAlerts, disableAlerts, alertsState, alertsAvailable, periodicSupported } from './pwa.js';
import { EQ_BANDS, EQ_PRESETS, EQ_RANGE, eqActive, presetOf, fmtDb } from './eq.js';
import { applyEdits, saveEdit, resetEdit, getEdits, editedCount, pendingIds, isPending, markPublished, parseTags, imageToJpegDataURL } from './edits.js';
import { getToken, setToken, targetRepo, checkToken, publishEdits } from './publish.js';
import { localTracks, allLocal, AUDIO_ACCEPT } from './local.js';
import { LOGOS, logoHTML, logoFile, currentLogo } from './logos.js';
import { I } from './icons.js';
import { CONFIG } from './config.js';

const loader = new Loader();
const player = new Player(loader);
let lib = new Library([], 'none');
let libError = '';
const view = { tracks: [], nav: 'home' };
let likes = new Set(Prefs.get('likes'));
// Your playlists live in this browser (localStorage): [{ id, name, tracks: [trackId, ...], created }]
let myLists = Array.isArray(Prefs.get('playlists')) ? Prefs.get('playlists') : [];
const plSave = () => { Prefs.set('playlists', myLists); renderSide(); };
const plById = (id) => myLists.find((p) => p.id === id);
const plTracks = (p) => p.tracks.map(T).filter(Boolean);

const viewEl = $('#view'), sheet = $('#sheet');
const enc = encodeURIComponent;
const isDesktop = () => matchMedia('(min-width: 900px)').matches;
const T = (id) => lib.get(id) || allLocal().find((t) => t.id === id) || null;
let newIds = new Set();            // tracks added since your last visit (marked "New")
let newBannerHidden = false;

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
  applyLogo();
  const eff = th === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : th;
  $('meta[name=theme-color]')?.setAttribute('content', THEME_COLOR[eff] || '#ff5500');
  redrawAll();
}
/** Header logo + browser-tab icon for the chosen logo, in the colours of the current theme. */
function applyLogo() {
  const slot = $('.logo-slot'), id = currentLogo().id, key = id + '|' + document.documentElement.dataset.theme;
  if (slot && slot.dataset.logo !== key) { slot.dataset.logo = key; slot.innerHTML = logoHTML(id); }
  const cs = getComputedStyle(document.documentElement), v = (n, d) => cs.getPropertyValue(n).trim() || d;
  const fav = $('#favicon');
  if (fav) { fav.type = 'image/svg+xml'; fav.href = 'data:image/svg+xml,' + encodeURIComponent(logoFile(id, { bg: v('--logo-bg', '#ff7a2a'), bg2: v('--logo-bg2', '#ff3300'), fg: v('--logo-fg', '#ffffff'), ac: v('--accent', '#ff5500') })); }
  $$('.logo-opt').forEach((b) => b.classList.toggle('on', b.dataset.logo === id));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => Prefs.get('theme') === 'auto' && applyTheme());

// ====================================================================== templates
/** Key (Camelot), BPM and tags as small chips; tags filter the stream when tapped. */
function metaChips(t) {
  const cam = camelotOf(t.keyName), bits = [];
  if (isPending(t.id)) bits.push('<span class="mchip pend" title="Saved on this device, not published yet">edited · not published</span>');
  if (t.keyName) bits.push(`<span class="mchip" title="${esc(t.keyName)}">${cam ? cam + ' · ' : ''}${esc(t.keyName)}</span>`);
  if (t.bpm) bits.push(`<span class="mchip" title="Tempo">${Math.round(t.bpm)} BPM</span>`);
  if (t.kbps && t.ext === 'mp3' && t.kbps < 200) bits.push(`<span class="mchip warn" title="This file has a low bitrate, so it can sound softer than the 320 kbps tracks">${t.kbps} kbps</span>`);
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

function cardHTML(t, opts = {}) {
  const id = esc(t.id);
  return `<article class="card" data-id="${id}">
    <button class="cover" data-act="play-card" data-id="${id}" aria-label="Play ${esc(t.title)}">${coverHTML(t)}<span class="ov"><i class="ov-btn">${I.play}${I.pause}</i></span></button>
    <div class="card-body">
      <div class="card-meta">
        <span class="card-artist">${esc(t.artist || (t.local ? 'This device' : 'Unknown artist'))}${newIds.has(t.id) ? ' <span class="new-badge">New</span>' : ''}</span>
        <a class="card-title" href="#/track/${enc(t.id)}">${esc(t.title)}</a>
      </div>
      <canvas class="wave" data-id="${id}" aria-label="Waveform of ${esc(t.title)}"></canvas>
      ${metaChips(t)}
      <div class="card-actions">
        ${t.local ? '' : `<button class="chip like${likes.has(t.id) ? ' on' : ''}" data-act="like" data-id="${id}" aria-label="Like">${I.heart}${I.heartFill}</button>
        <button class="chip" data-act="share" data-id="${id}" aria-label="Share">${I.share}</button>`}
        <button class="chip" data-act="queue-add" data-id="${id}" aria-label="Play next">${I.queueAdd}</button>
        ${t.local ? '' : `<button class="chip" data-act="add-to-playlist" data-id="${id}" aria-label="Add to playlist" title="Add to playlist">${I.plus}</button>
        <button class="chip" data-act="edit" data-id="${id}" aria-label="Edit track" title="Edit title, artwork, tags">${I.edit}</button>`}
        ${opts.plId ? `<span class="pl-ctl"><button class="chip" data-act="pl-up" data-pl="${esc(opts.plId)}" data-id="${id}" aria-label="Move up"${opts.first ? ' disabled' : ''}>${I.up}</button><button class="chip" data-act="pl-down" data-pl="${esc(opts.plId)}" data-id="${id}" aria-label="Move down"${opts.last ? ' disabled' : ''}>${I.down}</button><button class="chip danger" data-act="pl-remove" data-pl="${esc(opts.plId)}" data-id="${id}" aria-label="Remove from playlist" title="Remove from playlist">${I.close}</button></span>` : ''}
        <span class="spacer"></span>
        ${t.folder ? `<a class="tag" href="#/playlist/${enc(t.folder)}">${esc(t.folder)}</a>` : ''}
        <span class="dur" data-dur="${id}">${t.duration ? fmtTime(t.duration) : ''}</span>
      </div>
    </div></article>`;
}
const listHTML = (tracks, empty = 'Nothing here yet.', opts = {}) =>
  tracks.length ? `<div class="list">${tracks.map((t, i) => cardHTML(t, { ...opts, first: i === 0, last: i === tracks.length - 1 })).join('')}</div>` : `<p class="empty-note">${esc(empty)}</p>`;
const tileHTML = (t) => `<button class="tile" data-act="play-card" data-id="${esc(t.id)}">${coverHTML(t)}<b>${esc(t.title)}</b><span>${esc(t.artist || '')}</span></button>`;
const head = (title, sub = '', actions = '') => `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div><div class="head-actions">${actions}</div></div>`;
const playButtons = `<button class="btn primary" data-act="play-all">${I.play}<span>Play</span></button><button class="btn" data-act="shuffle-all">${I.shuffle}<span>Shuffle</span></button><button class="btn" data-act="save-offline" title="Save these tracks on this device so they play without internet">${I.download}<span>Offline</span></button>`;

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
    case 'settings': return renderSettings();
    case 'eq': return renderEq();
    case 'likes': return renderLikes();
    case 'playlist': return renderPlaylist(arg || '');
    case 'mylist': return renderMyList(arg || '');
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
  let html = head('Stream', `${list.length} of ${lib.tracks.length} track${lib.tracks.length > 1 ? 's' : ''}`, playButtons) + newBannerHTML() + '<div id="installSlot"></div>';
  html += `<div class="filters"><label>Sort <select id="sortSel">${SORTS.map(([v, l]) => `<option value="${v}"${v === sort ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${lib.tags.length ? `<div class="tagchips"><button class="tchip${tag ? '' : ' on'}" data-act="tag-filter" data-tag="">All</button>${lib.tags.map((g) => `<button class="tchip${g.name === tag ? ' on' : ''}" data-act="tag-filter" data-tag="${esc(g.name)}">#${esc(g.name)} <small>${g.count}</small></button>`).join('')}</div>` : ''}</div>`;
  if (recent.length > 1 && !tag) html += `<h2 class="sec">Recently played</h2><div class="hscroll">${recent.map(tileHTML).join('')}</div>`;
  html += `<h2 class="sec">${tag ? '#' + esc(tag) : sort === 'time' ? 'Latest' : 'All tracks'}</h2>${listHTML(list, 'No tracks with this tag.')}`;
  setView(html, list, 'home');
  updateInstallBanner();
}

function newBannerHTML() {
  if (!newIds.size || newBannerHidden) return '';
  const n = lib.tracks.filter((t) => newIds.has(t.id)).length;
  if (!n) return '';
  return `<div class="new-card"><span class="new-badge">New</span><div><b>${n} new track${n === 1 ? '' : 's'} since your last visit</b></div><button class="btn primary small" data-act="play-new">${I.play}<span>Play</span></button><button class="icon-btn" data-act="new-dismiss" aria-label="Dismiss">${I.close}</button></div>`;
}

/** A small "install the app" card on the home page (phones, until dismissed or installed). */
function updateInstallBanner() {
  const slot = $('#installSlot');
  if (!slot) return;
  const st = installState();
  if (st === 'installed' || Prefs.get('installDismissed') || isDesktop() || st === 'manual') { slot.innerHTML = ''; return; }
  slot.innerHTML = `<div class="install-card">${I.logo}<div><b>Install WaveCloud</b><span>${st === 'prompt' ? 'Add it to your home screen: full screen, lock-screen controls and offline songs.' : 'Tap Share, then “Add to Home Screen”.'}</span></div>${st === 'prompt' ? '<button class="btn primary" data-act="install">Install</button>' : ''}<button class="icon-btn" data-act="install-dismiss" aria-label="Dismiss">${I.close}</button></div>`;
}
onInstallChange(() => { updateInstallBanner(); if (parseHash().parts[0] === 'settings') renderSettings(); });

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

function mosaic4(tracks) {
  return tracks.length >= 4 ? `<span class="mosaic4">${tracks.slice(0, 4).map(coverHTML).join('')}</span>` : mosaic(tracks);
}

function renderMyList(id) {
  const p = plById(id);
  if (!p) return setView(head('Playlist not found') + '<p class="empty-note">This playlist does not exist on this device (playlists are stored per browser). You can restore them from a backup under Settings.</p>', [], 'library');
  const tracks = plTracks(p), total = tracks.reduce((a, t) => a + (t.duration || 0), 0);
  setView(`<div class="pl-head"><div class="pl-cover">${mosaic4(tracks)}</div><div><span class="card-artist">Your playlist</span><h1>${esc(p.name)}</h1><p class="sub">${tracks.length} track${tracks.length === 1 ? '' : 's'}${total ? ' · ' + fmtTime(total) : ''}</p>
    <div class="head-actions left">${tracks.length ? playButtons : ''}<button class="btn" data-act="pl-rename" data-pl="${esc(p.id)}">Rename</button><button class="btn danger" data-act="pl-delete" data-pl="${esc(p.id)}">Delete</button></div></div></div>
    ${listHTML(tracks, 'This playlist is empty. Tap the ＋ button on any track to add it.', { plId: p.id })}`, tracks, 'library');
  $('.tabbar [data-nav=library]')?.classList.add('active');
  document.title = `${p.name} · ${CONFIG.appName}`;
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
  const locals = allLocal();
  const html = `${head('Library')}
    <a class="row-link" href="#/likes">${I.heartFill}<span>Likes</span><em>${likesN}</em></a>
    <h2 class="sec sec-row">Your playlists <button class="btn small" data-act="pl-new">${I.plus}<span>New</span></button></h2>
    ${myLists.length ? `<div class="pl-grid">${myLists.map((p) => { const ts = plTracks(p); return `<a class="pl-tile" href="#/mylist/${esc(p.id)}"><div class="pl-cover">${mosaic4(ts)}</div><b>${esc(p.name)}</b><span>${ts.length} track${ts.length === 1 ? '' : 's'}</span></a>`; }).join('')}</div>` : '<p class="empty-note">No playlists yet. Tap “New”, or use the ＋ button on any track.</p>'}
    ${pls.length ? `<h2 class="sec">Folders</h2><div class="pl-grid">${pls.map((p) => `<a class="pl-tile" href="#/playlist/${enc(p.name)}"><div class="pl-cover">${mosaic(p.tracks)}</div><b>${esc(p.name)}</b><span>${p.tracks.length} tracks</span></a>`).join('')}</div>` : ''}
    ${recent.length ? `<h2 class="sec">Recently played</h2>${listHTML(recent)}` : ''}
    ${locals.length ? `<h2 class="sec">On this device</h2>${listHTML(locals)}` : ''}
    <a class="row-link" href="#/eq">${I.tune}<span>Equalizer</span><em>${eqActive(player.eq) ? 'on' : 'off'}</em></a>
    <button class="row-link" data-act="open-files">${I.folder}<span>Play files from this device</span><em>mp3 · wav · m4a · flac</em></button>
    <a class="row-link" href="#/settings">${I.gear}<span>Settings</span><em>theme · logo · offline · alerts · backup</em></a>`;
  setView(html, recent.length ? recent : [], 'library');
}

function renderSettings() {
  const u = AudioCache.usage(), th = Prefs.get('theme'), logo = currentLogo().id;
  const pend = pendingIds().length, edN = editedCount(), tok = !!getToken(), repoT = targetRepo();
  const st = installState();
  const installRow = st === 'installed' ? '<div class="set-row"><span>WaveCloud is installed on this device<small>Opened from your home screen / app list, it runs full screen.</small></span></div>'
    : st === 'prompt' ? '<div class="set-row"><span>Install WaveCloud<small>Adds an icon, runs full screen and keeps working offline.</small></span><button class="btn primary" data-act="install">Install</button></div>'
    : st === 'ios' ? '<div class="set-row"><span>Install on iPhone / iPad<small>In Safari tap the Share button, then “Add to Home Screen”. (Other iPhone browsers cannot install web apps.)</small></span></div>'
    : '<div class="set-row"><span>Install WaveCloud<small>Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.</small></span></div>';
  const html = `${head('Settings')}
    <h2 class="sec">App</h2>
    <div class="settings">${installRow}</div>
    <h2 class="sec">Appearance</h2>
    <div class="settings">
      <label class="set-row"><span>Theme</span>
        <select id="set-theme">${THEMES.map(([v, label]) => `<option value="${v}"${th === v ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
    </div>
    <h2 class="sec">Logo</h2>
    <div class="logo-grid">${LOGOS.map((l) => `<button class="logo-opt${l.id === logo ? ' on' : ''}" data-act="set-logo" data-logo="${l.id}" aria-label="Use the ${esc(l.name)} logo">${logoHTML(l.id)}<b>${esc(l.name)}</b><small>${esc(l.note)}</small></button>`).join('')}</div>
    <h2 class="sec">Playback &amp; storage</h2>
    <div class="settings">
      ${navigator.wakeLock ? `<label class="set-row"><span>Keep screen on while playing<small>${navigator.getBattery ? 'Choose “Only while charging” for a bedside / dock mode: the screen stays on while the phone is plugged in and locks normally on battery. ' : 'Stops the phone from locking mid-song (uses more battery). '}Disco mode always keeps it on.</small></span><select id="set-wake"><option value="off"${wakeMode() === 'off' ? ' selected' : ''}>Off</option>${navigator.getBattery ? `<option value="charging"${wakeMode() === 'charging' ? ' selected' : ''}>Only while charging</option>` : ''}<option value="always"${wakeMode() === 'always' ? ' selected' : ''}>Always while playing</option></select></label>` : ''}
      <div class="set-row"><span>Sleep timer<small id="sleep-info">Stop the music after a while, or at the end of the song</small></span><button class="btn" data-act="sleep">Set…</button></div>
      <a class="set-row" href="#/eq"><span>Equalizer<small>${eqActive(player.eq) ? 'On: ' + (EQ_PRESETS.find((p) => p[0] === presetOf(player.eq.gains))?.[1] || 'Custom') : 'Off'}</small></span><em class="set-go">Open</em></a>
      ${navigator.vibrate ? `<label class="set-row"><span>Vibrate on the beat<small>Disco mode makes the phone buzz on every kick</small></span><input type="checkbox" id="set-haptic" ${Prefs.get('haptic') !== false ? 'checked' : ''}></label>` : ''}
      <div class="set-row"><span>New-track alerts<small id="alerts-info">Checking…</small></span><button class="btn" id="alerts-btn" data-act="alerts-toggle" hidden>Turn on</button></div>
      <label class="set-row"><span>Data saver<small>No background downloads or preloading</small></span><input type="checkbox" id="set-save" ${Prefs.get('saveData') ? 'checked' : ''}></label>
      <div class="set-row"><span>Save the whole library offline<small>${lib.tracks.length} tracks · about ${fmtBytes(lib.tracks.reduce((a, t) => a + (t.size || 0), 0))}. Songs saved on the device play without internet and start instantly.</small><small id="persist-info"></small></span><button class="btn" data-act="save-offline-all">Save all</button></div>
      <div class="set-row"><span>Offline cache<small id="cache-info">${u.count} track${u.count === 1 ? '' : 's'} · ${fmtBytes(u.bytes)} (max ${CONFIG.audioCacheMaxMB} MB)</small></span><button class="btn" data-act="clear-cache">Clear</button></div>
    </div>
    <h2 class="sec">Editing &amp; publishing</h2>
    <div class="settings">
      <div class="set-row"><span>Edited tracks<small>${edN ? `${edN} track${edN === 1 ? '' : 's'} edited on this device · ${pend ? pend + ' not published yet' : 'all published'}` : 'Tap the pencil on a track to change its title, artist, album, tags or artwork.'}</small></span><span class="set-btns"><button class="btn primary" data-act="publish-edits"${pend && tok ? '' : ' disabled'}>Publish</button>${edN ? '<button class="btn" data-act="edits-discard">Discard</button>' : ''}</span></div>
      <div class="set-row stack"><span>GitHub token<small>${repoT ? `To publish edits to <b>${esc(repoT.owner)}/${esc(repoT.repo)}</b>, create a fine-grained token (GitHub → Settings → Developer settings → Personal access tokens) for just this repository with <b>Contents: Read and write</b>. It is stored only in this browser and sent only to api.github.com.` : 'Publishing works on the live github.io site (it needs to know the repository).'}</small></span>
        <div class="token-field"><input id="gh-token" type="password" autocomplete="off" spellcheck="false" placeholder="${tok ? 'Token saved. Paste a new one to replace it' : 'github_pat_…'}"><button class="btn" data-act="token-save">Save</button>${tok ? '<button class="btn" data-act="token-remove">Remove</button>' : ''}</div></div>
    </div>
    <h2 class="sec">Your data</h2>
    <div class="settings">
      <div class="set-row"><span>Backup<small>Playlists and likes are stored in this browser. Save a copy to keep them safe or move them to another device.</small></span><span class="set-btns"><button class="btn" data-act="backup-export">Export</button><button class="btn" data-act="backup-import">Import</button></span></div>
      <input type="file" id="backup-file" accept="application/json,.json" hidden>
      <div class="set-row"><span>Library<small>${lib.tracks.length} tracks · loaded from ${lib.source === 'manifest' ? 'songs/index.json' : lib.source === 'github' ? 'the GitHub API' : 'nowhere'}</small></span><button class="btn" data-act="refresh-lib">Refresh</button></div>
    </div>`;
  setView(html, [], 'settings');
  syncSleep(); syncAlertsRow();
  storageInfo().then((s) => { const el = $('#persist-info'); if (el) el.textContent = s.persisted ? 'Protected: the browser will not delete saved songs when space is low.' : s.quota ? `Device storage: ${fmtBytes(s.usage)} used of ${fmtBytes(s.quota)}. Saving songs asks the browser to protect them.` : ''; });
}

// ---- equalizer
function renderEq() {
  const e = player.eq, cur = presetOf(e.gains);
  setView(`${head('Equalizer', 'Five bands, on top of Bass Boost')}
    <div class="settings"><label class="set-row"><span>Equalizer<small>${e.on ? 'Shaping the sound of everything you play' : 'Off: the music plays untouched'}</small></span><input type="checkbox" id="eq-on" ${e.on ? 'checked' : ''}></label></div>
    <h2 class="sec">Presets</h2>
    <div class="tagchips eq-presets">${EQ_PRESETS.map(([id, label]) => `<button class="tchip${e.on && cur === id ? ' on' : ''}" data-act="eq-preset" data-preset="${id}">${esc(label)}</button>`).join('')}${cur === 'custom' && e.on ? '<button class="tchip on" disabled>Custom</button>' : ''}</div>
    <div class="eq-bands">${EQ_BANDS.map((b, i) => `<label class="eq-row"><span class="eq-name"><b>${b.label}</b><small>${b.note}</small></span><input type="range" class="eq-slider" data-band="${i}" min="-${EQ_RANGE}" max="${EQ_RANGE}" step="0.5" value="${e.gains[i]}" aria-label="${b.label} gain"><output id="eq-v${i}">${fmtDb(e.gains[i])}</output></label>`).join('')}</div>
    <div class="eq-actions"><button class="btn" data-act="eq-reset">Reset</button></div>
    <p class="empty-note">Boosts lower the overall level a little so loud songs don't distort. Moving a slider switches the equalizer on.</p>`, [], 'eq');
}
function eqSlide(input) {
  const gains = player.eq.gains.slice();
  gains[Number(input.dataset.band)] = Number(input.value);
  player.setEq({ on: true, gains });
  const out = $('#eq-v' + input.dataset.band); if (out) out.textContent = fmtDb(Number(input.value));
  const on = $('#eq-on'); if (on) on.checked = true;
  const cur = presetOf(gains);
  $$('.eq-presets .tchip').forEach((b) => b.classList.toggle('on', b.dataset.preset === cur));
}

// ---- sleep timer
function syncSleep() {
  const on = !!player.sleepMode, left = player.sleepLeft;
  const label = player.sleepMode === 'track' ? 'Track' : left != null ? fmtTime(left / 1000) : '';
  $$('.sleep-chip').forEach((b) => {
    b.classList.toggle('on', on);
    const html = I.moon + (on ? `<small>${label}</small>` : '');
    if (b._html !== html) { b._html = html; b.innerHTML = html; }
  });
  const info = $('#sleep-info');
  if (info) info.textContent = on ? (player.sleepMode === 'track' ? 'Stops at the end of this track' : `Stops in ${label}`) : 'Stop the music after a while, or at the end of the song';
}
player.addEventListener('sleep', syncSleep);
function openSleep() {
  const on = !!player.sleepMode;
  openModal(`<div class="modal-head"><h3>Sleep timer</h3><button class="icon-btn" data-act="close-modal" aria-label="Close">${I.close}</button></div>
    <p class="sub">${on ? (player.sleepMode === 'track' ? 'Stopping at the end of this track.' : 'Stopping in ' + fmtTime(player.sleepLeft / 1000) + '.') : 'Stop the music after…'}</p>
    <div class="sleep-grid">${[10, 15, 20, 30, 45, 60].map((m) => `<button class="btn" data-act="sleep-set" data-min="${m}">${m} min</button>`).join('')}<button class="btn wide-cell" data-act="sleep-set" data-min="track">End of this track</button>${on ? '<button class="btn danger wide-cell" data-act="sleep-set" data-min="off">Turn the timer off</button>' : ''}</div>
    <p class="empty-note">The music fades out over the last 20 seconds (iPhones skip the fade).</p>`, 'sleep');
}

// ---- new-track alerts (Settings)
async function syncAlertsRow() {
  const info = $('#alerts-info'), btn = $('#alerts-btn');
  if (!info || !btn) return;
  if (!alertsAvailable()) { info.textContent = 'Not available in this browser. You will still see a “New” mark when you open WaveCloud.'; return; }
  const st = await alertsState();
  btn.hidden = !periodicSupported() || !st.sw;
  btn.dataset.on = st.periodic ? '1' : '';
  btn.textContent = st.periodic ? 'Turn off' : 'Turn on';
  info.textContent = st.periodic ? 'On: the installed app checks in the background (about twice a day), puts a number on its icon and notifies you.'
    : periodicSupported() && !st.sw ? 'Needs the offline-capable app (open WaveCloud over https). Until then you still get a “New” mark and a banner when you open it.'
    : periodicSupported() ? 'Get a number on the app icon and a notification when new tracks are added. Needs the installed app (Chrome on Android).'
    : 'Background checks are not available here. You will still see a “New” mark and a banner when you open WaveCloud.';
}

// ---- files from this device
function openLocal(files, from = 'picker') {
  const tracks = localTracks(files);
  if (!tracks.length) { toast('Those files are not audio that WaveCloud can play'); return; }
  player.play(tracks[0], { queue: tracks });
  toast(tracks.length === 1 ? `Playing “${tracks[0].title}” from this device` : `Playing ${tracks.length} files from this device`, 2600);
  if (from === 'launch' && !isDesktop()) openSheet();
  if (parseHash().parts[0] === 'library') renderLibrary();
}
document.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); openLocal(e.dataTransfer.files, 'drop'); } });

// ---- editing tracks after they are published (title, artist, album, tags, artwork)
let editArt = 'keep';
const thumbHTML = (t, url) => coverHTML({ ...t, coverUrl: url });
function openEdit(id) {
  const t = T(id);
  if (!t) return;
  if (t.local) { toast('Files from this device cannot be edited'); return; }
  editArt = 'keep';
  const edited = !!t.orig, token = !!getToken();
  openModal(`<div class="modal-head"><h3>Edit track</h3><button class="icon-btn" data-act="close-modal" aria-label="Close">${I.close}</button></div>
    <form class="edit-form" data-form="edit" data-id="${esc(t.id)}">
      <div class="edit-art"><span class="edit-thumb" id="ed-thumb">${coverHTML(t)}</span>
        <div class="edit-art-btns"><button type="button" class="btn small" data-act="edit-art">Change artwork…</button><button type="button" class="btn small" data-act="edit-art-remove">Remove</button>${edited ? `<button type="button" class="btn small" data-act="edit-art-reset" data-id="${esc(t.id)}">Undo</button>` : ''}</div></div>
      <label>Title<input id="ed-title" type="text" maxlength="160" value="${esc(t.title)}" required autocomplete="off"></label>
      <label>Artist<input id="ed-artist" type="text" maxlength="160" value="${esc(t.artist)}" autocomplete="off"></label>
      <label>Album<input id="ed-album" type="text" maxlength="160" value="${esc(t.album)}" autocomplete="off"></label>
      <label>Tags<input id="ed-tags" type="text" maxlength="200" value="${esc((t.tags || []).join(', '))}" placeholder="house, deep house, 2025" autocomplete="off"></label>
      <input type="file" id="ed-file" accept="image/*" hidden>
      <div class="edit-actions"><button class="btn${token ? '' : ' primary'}" type="submit">Save</button>${token ? '<button class="btn primary" type="submit" data-publish="1">Save &amp; publish</button>' : ''}${edited ? `<button type="button" class="btn danger" data-act="edit-revert" data-id="${esc(t.id)}">Revert</button>` : ''}</div>
      <p class="empty-note small">${token ? 'Save keeps the change on this device. Save &amp; publish also commits it to GitHub so everyone sees it (the site rebuilds in about a minute).' : 'Saved on this device. To publish for everyone, add a GitHub token under Settings → Editing &amp; publishing.'}</p>
    </form>`, 'edit');
  setTimeout(() => $('#ed-title')?.focus(), 80);
}
const setEditThumb = (t, url) => { const el = $('#ed-thumb'); if (el) el.innerHTML = thumbHTML(t, url); };

/** Redraw everything that shows a track after its title / artwork changed. */
function afterEdit(t) {
  const y = window.scrollY;
  uiTrackId = null; syncUI();
  player.updateMediaSession();
  if (t && sheet.classList.contains('open') && player.track?.id === t.id) { stage.track = null; stage.setTrack(t); }
  route(); window.scrollTo(0, y);
}

async function submitEdit(f, submitter) {
  const t = T(f.dataset.id);
  if (!t) return;
  const val = (id) => $('#' + id).value;
  const changed = await saveEdit(t, { title: val('ed-title'), artist: val('ed-artist'), album: val('ed-album'), tags: parseTags(val('ed-tags')), art: editArt });
  closeModal();
  afterEdit(t);
  if (submitter?.dataset.publish && (changed || pendingIds().length)) await publishNow();
  else toast(changed ? 'Saved on this device' : 'Nothing changed', 1800);
}

let publishing = false;
async function publishNow() {
  if (publishing) return;
  const tracks = pendingIds().map(T).filter(Boolean);
  if (!tracks.length) { toast('Nothing to publish', 1600); return; }
  if (!getToken()) { toast('Add a GitHub token first', 3000); location.hash = '#/settings'; return; }
  publishing = true;
  try {
    await publishEdits(tracks, (s) => toast(s, 60000));
    markPublished(tracks.map((t) => t.id));
    toast(`Published ${tracks.length} edit${tracks.length === 1 ? '' : 's'}. The site updates in a minute or two.`, 6000);
  } catch (e) { toast('Could not publish: ' + e.message, 8000); console.warn(e); }
  finally { publishing = false; if (parseHash().parts[0] === 'settings') renderSettings(); }
}

async function saveToken() {
  const v = ($('#gh-token')?.value || '').trim();
  if (!v) { toast('Paste the token first'); return; }
  try {
    toast('Checking the token…', 20000);
    const i = await checkToken(v);
    if (!i.canWrite) throw new Error('This token can only read the repository: give it “Contents: Read and write”');
    setToken(v);
    toast(`Connected to ${i.owner}/${i.repo}. You can publish edits now.`, 4000);
  } catch (e) { toast(e.message, 7000); return; }
  renderSettings();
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
          <p class="sub">${[t.folder && `<a href="#/playlist/${enc(t.folder)}">${esc(t.folder)}</a>`, t.duration && fmtTime(t.duration), t.ext.toUpperCase() + (t.kbps ? ' · ' + t.kbps + ' kbps' : ''), t.added && timeAgo(t.added)].filter(Boolean).join(' · ')}</p>
          <div class="hero-actions">
            <button class="btn primary" data-act="hero-play"><span class="hp-icon">${I.play}</span><span class="hp-label">Play</span></button>
            <button class="chip like${likes.has(t.id) ? ' on' : ''}" data-act="like" data-id="${esc(t.id)}" aria-label="Like">${I.heart}${I.heartFill}</button>
            <button class="chip" data-act="share" data-id="${esc(t.id)}" aria-label="Share">${I.share}</button>
            <button class="chip" data-act="queue-add" data-id="${esc(t.id)}" aria-label="Play next">${I.queueAdd}</button>
            <button class="chip" data-act="add-to-playlist" data-id="${esc(t.id)}" aria-label="Add to playlist">${I.plus}</button>
            <button class="chip" data-act="edit" data-id="${esc(t.id)}" aria-label="Edit track" title="Edit title, artwork, tags">${I.edit}</button>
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
  $('#side-my').innerHTML = myLists.map((p) => `<a href="#/mylist/${esc(p.id)}" class="side-link" data-nav="my:${esc(p.id)}">${I.queue}<span>${esc(p.name)}</span></a>`).join('');
  $('#side-pl-sep').style.display = pls.length ? '' : 'none';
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
  syncSleep();
  schedule();
}

let lastCur = '', lastDur = '', lastLeft = '', miniScrub = null;
function updateTimes() {
  const left = player.duration ? '-' + fmtTime(Math.max(0, player.duration - player.time)) : '–:––';
  if (left !== lastLeft) { lastLeft = left; $$('.t-left').forEach((e) => { e.textContent = left; }); }
  const cur = fmtTime(player.time), dur = player.duration ? fmtTime(player.duration) : '–:––';
  if (cur !== lastCur) { lastCur = cur; $$('.t-cur').forEach((e) => { e.textContent = cur; }); }
  if (dur !== lastDur) { lastDur = dur; $$('.t-dur').forEach((e) => { e.textContent = dur; }); }
  const frac = miniScrub ?? (player.duration ? clamp(player.time / player.duration, 0, 1) : 0);
  $('.bar-progress i').style.transform = `scaleX(${frac})`;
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

// Mobile mini player: artwork backdrop behind a compact bar (no waveform: the thin line is the scrubber).
let miniBg = 0;
function drawMini() {
  if (isDesktop() || !player.track) return;
  const t = player.track, dur = player.duration, prog = dur ? clamp(player.time / dur, 0, 1) : 0;
  const now = performance.now();
  if (now - miniBg > 120) { miniBg = now; drawBackdrop($('#barBg'), t, prog, { flat: 0.5, onReady: () => { miniBg = 0; schedule(); } }); }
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

// ---- gestures ----
// Mini bar: drag the thin line to scrub; swipe the bar up to open the full player.
(() => {
  const line = $('#barScrub'), bar = $('#bar');
  const frac = (e) => { const r = line.getBoundingClientRect(); return clamp((e.clientX - r.left - 12) / Math.max(1, r.width - 24), 0, 1); };
  let on = false;
  line.addEventListener('pointerdown', (e) => { on = true; line.setPointerCapture(e.pointerId); line.classList.add('active'); miniScrub = frac(e); schedule(); e.stopPropagation(); });
  line.addEventListener('pointermove', (e) => { if (on) { miniScrub = frac(e); schedule(); } });
  const end = (e, commit) => { if (!on) return; on = false; line.classList.remove('active'); const f = frac(e); miniScrub = null; if (commit) player.seekFrac(f); schedule(); };
  line.addEventListener('pointerup', (e) => end(e, true));
  line.addEventListener('pointercancel', (e) => end(e, false));
  let sx = 0, sy = 0, go = false;
  bar.addEventListener('touchstart', (e) => { go = e.touches.length === 1 && !e.target.closest('#barScrub'); sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  bar.addEventListener('touchmove', (e) => {
    if (!go) return;
    const dy = e.touches[0].clientY - sy, dx = e.touches[0].clientX - sx;
    if (dy < -22 && Math.abs(dy) > Math.abs(dx) * 1.2) { go = false; openSheet(); }
  }, { passive: true });
})();

// Full player: drag down anywhere (not on the waveform / seek bar) to minimise. The sheet follows the finger.
(() => {
  let sy = 0, sx = 0, dy = 0, t0 = 0, mode = null;
  const body = $('.sheet-body', sheet);
  sheet.addEventListener('touchstart', (e) => {
    const tg = e.target;
    mode = e.touches.length !== 1 || tg.closest('#sheetSeek, #sheetWave, input, select, .modal') || (tg.closest('.sheet-body') && body.scrollTop > 0) ? 'ignore' : null;
    sy = e.touches[0].clientY; sx = e.touches[0].clientX; dy = 0; t0 = performance.now();
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (mode === 'ignore') return;
    dy = e.touches[0].clientY - sy;
    const dx = e.touches[0].clientX - sx;
    if (mode === null) {
      if (Math.abs(dy) < 10 && Math.abs(dx) < 10) return;
      mode = dy > 0 && dy > Math.abs(dx) * 1.3 ? 'drag' : 'ignore';
      if (mode === 'drag') sheet.style.transition = 'none';
    }
    if (mode === 'drag') { e.preventDefault(); sheet.style.transform = `translateY(${Math.max(0, dy)}px)`; }
  }, { passive: false });
  const finish = (cancel) => {
    if (mode !== 'drag') { mode = null; return; }
    mode = null;
    const fast = dy / Math.max(1, performance.now() - t0) > 0.6;      // px per ms
    sheet.style.transition = ''; sheet.style.transform = '';
    if (!cancel && (dy > 120 || (fast && dy > 40))) closeSheet();
  };
  sheet.addEventListener('touchend', () => finish(false));
  sheet.addEventListener('touchcancel', () => finish(true));
})();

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

/** Save tracks for offline use with a running count in the toast. */
async function saveTracks(tracks) {
  tracks = tracks.filter((t) => !t.local);
  if (!tracks.length) return;
  await saveOffline(tracks, (i, n, t) => toast(`Saving ${i} of ${n}: ${t.title}`, 30000));
  if (parseHash().parts[0] === 'settings') renderSettings();
}

// ====================================================================== playlists
function newPlaylist(name, firstId) {
  const p = { id: 'pl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name.trim() || 'Untitled', tracks: firstId ? [firstId] : [], created: Date.now() };
  myLists.unshift(p); plSave();
  return p;
}

/** Re-render the current page without jumping to the top (used after list changes). */
function refreshView() {
  const y = window.scrollY, name = parseHash().parts[0];
  if (['library', 'mylist'].includes(name)) { route(); window.scrollTo(0, y); }
}

function openNameModal(title, value, form, extra = '') {
  openModal(`<div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-act="close-modal" aria-label="Close">${I.close}</button></div>
    <form class="pl-new" data-form="${form}" ${extra}><input id="pl-name" type="text" maxlength="60" value="${esc(value)}" placeholder="Playlist name" autocomplete="off"><button class="btn primary" type="submit">Save</button></form>`, 'pl');
  setTimeout(() => { const i = $('#pl-name'); i?.focus(); i?.select(); }, 60);
}

function openAddToPlaylist(tid) {
  const t = T(tid);
  if (!t) return;
  const rows = myLists.map((p) => { const has = p.tracks.includes(tid); return `<button class="pl-row${has ? ' has' : ''}" data-act="pl-toggle" data-pl="${esc(p.id)}" data-id="${esc(tid)}"><span class="pl-check">${has ? '✓' : ''}</span><span class="pl-name">${esc(p.name)}</span><small>${plTracks(p).length}</small></button>`; }).join('');
  openModal(`<div class="modal-head"><h3>Add “${esc(t.title)}” to…</h3><button class="icon-btn" data-act="close-modal" aria-label="Close">${I.close}</button></div>
    <div class="pl-rows">${rows || '<p class="empty-note">No playlists yet. Create one below.</p>'}</div>
    <form class="pl-new" data-form="pl-create" data-id="${esc(tid)}"><input id="pl-name" type="text" maxlength="60" placeholder="New playlist name" autocomplete="off"><button class="btn primary" type="submit">Create</button></form>`, 'pl');
}

function plToggle(pid, tid) {
  const p = plById(pid);
  if (!p) return;
  const i = p.tracks.indexOf(tid);
  if (i >= 0) p.tracks.splice(i, 1); else p.tracks.push(tid);
  plSave();
  toast(i >= 0 ? `Removed from “${p.name}”` : `Added to “${p.name}”`, 1400);
  openAddToPlaylist(tid); refreshView();
}

function plMove(pid, tid, dir) {
  const p = plById(pid);
  if (!p) return;
  let i = p.tracks.indexOf(tid), j = i + dir;
  while (j >= 0 && j < p.tracks.length && !T(p.tracks[j])) j += dir;      // skip tracks that no longer exist
  if (i < 0 || j < 0 || j >= p.tracks.length) return;
  [p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]];
  plSave(); refreshView();
}

function exportBackup() {
  const data = { app: 'WaveCloud', version: 1, exported: new Date().toISOString(), likes: Prefs.get('likes'), playlists: myLists };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = 'wavecloud-backup.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup saved');
}

async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'WaveCloud') throw new Error('not a WaveCloud backup');
    const liked = Prefs.get('likes').slice();
    let addedLikes = 0, addedLists = 0, mergedLists = 0;
    for (const id of d.likes || []) if (typeof id === 'string' && !liked.includes(id)) { liked.push(id); addedLikes++; }
    Prefs.set('likes', liked); likes = new Set(liked);
    for (const p of d.playlists || []) {
      if (!p || typeof p.id !== 'string' || !Array.isArray(p.tracks)) continue;
      const mine = plById(p.id);
      if (!mine) { myLists.push({ id: p.id, name: String(p.name || 'Untitled').slice(0, 60), tracks: p.tracks.filter((x) => typeof x === 'string'), created: p.created || Date.now() }); addedLists++; }
      else { const before = mine.tracks.length; for (const t of p.tracks) if (typeof t === 'string' && !mine.tracks.includes(t)) mine.tracks.push(t); if (mine.tracks.length > before) mergedLists++; }
    }
    plSave(); syncUI(); refreshView();
    toast(`Imported: ${addedLists} new playlist${addedLists === 1 ? '' : 's'}, ${mergedLists} merged, ${addedLikes} new like${addedLikes === 1 ? '' : 's'}`, 3500);
  } catch (e) { toast('That file is not a WaveCloud backup', 3500); console.warn(e); }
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
      else player.play(t, { queue: t.local ? allLocal() : view.tracks.length ? view.tracks : lib.tracks });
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
    case 'like': if (T(id)?.local) { toast('Likes are for songs in the library'); break; } toggleLike(id); break;
    case 'tag-filter': Prefs.set('tag', a.dataset.tag || ''); if (parseHash().parts.length) location.hash = '#/'; else renderHome(); break;
    case 'share': if (T(id)?.local) { toast('Files from this device cannot be shared'); break; } openShare(id); break;
    case 'queue-add': { const t = T(id); if (t) player.addNext(t); break; }
    case 'add-to-playlist': if (T(id)?.local) { toast('Playlists are for songs in the library'); break; } openAddToPlaylist(id); break;
    case 'pl-toggle': plToggle(a.dataset.pl, id); break;
    case 'pl-new': openNameModal('New playlist', '', 'pl-create'); break;
    case 'pl-up': plMove(a.dataset.pl, id, -1); break;
    case 'pl-down': plMove(a.dataset.pl, id, 1); break;
    case 'pl-remove': { const p = plById(a.dataset.pl); if (p) { p.tracks = p.tracks.filter((x) => x !== id); plSave(); toast(`Removed from “${p.name}”`, 1400); refreshView(); } break; }
    case 'pl-rename': { const p = plById(a.dataset.pl); if (p) openNameModal('Rename playlist', p.name, 'pl-rename', `data-pl="${esc(p.id)}"`); break; }
    case 'pl-delete': { const p = plById(a.dataset.pl); if (p && confirm(`Delete the playlist “${p.name}”?\nThe tracks themselves stay in your library.`)) { myLists = myLists.filter((x) => x !== p); plSave(); toast('Playlist deleted'); location.hash = '#/library'; } break; }
    case 'save-queue': openNameModal('Save the queue as a playlist', player.track ? `${player.track.title} + queue` : 'My queue', 'pl-queue'); break;
    case 'backup-export': exportBackup(); break;
    case 'backup-import': $('#backup-file')?.click(); break;
    case 'install': if (await install()) toast('Installing…'); break;
    case 'install-dismiss': Prefs.set('installDismissed', true); updateInstallBanner(); break;
    case 'save-offline': saveTracks(view.tracks); break;
    case 'save-offline-all': saveTracks(lib.tracks); break;
    case 'sleep': openSleep(); break;
    case 'sleep-set': {
      const v = a.dataset.min; closeModal();
      if (v === 'off') { player.setSleep(null); toast('Sleep timer off', 1400); }
      else if (v === 'track') { player.setSleep('track'); toast('Stopping at the end of this track', 2000); }
      else { player.setSleep('time', Number(v)); toast(`Sleep timer: ${v} minutes`, 2000); }
      break;
    }
    case 'eq-preset': { const p = EQ_PRESETS.find((x) => x[0] === a.dataset.preset); if (p) { player.setEq({ on: p[0] !== 'flat', gains: p[2].slice() }); renderEq(); } break; }
    case 'eq-reset': player.setEq({ on: false, gains: EQ_BANDS.map(() => 0) }); renderEq(); break;
    case 'open-files': $('#localFile')?.click(); break;
    case 'play-new': { const n = lib.tracks.filter((t) => newIds.has(t.id)); if (n.length) player.playAll(n, false); break; }
    case 'new-dismiss': newBannerHidden = true; renderHome(); break;
    case 'alerts-toggle': {
      if (a.dataset.on) { await disableAlerts(); Prefs.set('alerts', false); toast('New-track alerts off', 1600); }
      else {
        const r = await enableAlerts(); Prefs.set('alerts', r.periodic);
        toast(r.periodic ? 'On: WaveCloud will check for new tracks in the background' : r.notify ? 'Notifications are allowed, but background checks need the installed app on Android Chrome' : 'Could not turn alerts on (notifications are blocked or the app is not installed)', 4200);
      }
      syncAlertsRow(); break;
    }
    case 'edit': openEdit(id); break;
    case 'edit-art': $('#ed-file')?.click(); break;
    case 'edit-art-remove': { const t = T($('.edit-form')?.dataset.id); editArt = 'remove'; if (t) setEditThumb(t, null); break; }
    case 'edit-art-reset': { const t = T(id); editArt = 'reset'; if (t) setEditThumb(t, t.orig?.coverUrl ?? t.coverUrl); break; }
    case 'edit-revert': { const t = T(id); if (t) { await resetEdit(t); closeModal(); afterEdit(t); toast('Back to the published version', 1800); } break; }
    case 'publish-edits': publishNow(); break;
    case 'edits-discard': {
      if (!confirm('Throw away all edits that are saved on this device?\nPublished edits are not affected.')) break;
      for (const t of lib.tracks) if (getEdits()[t.id]) await resetEdit(t);
      toast('Edits discarded', 1800); afterEdit(player.track); break;
    }
    case 'token-save': saveToken(); break;
    case 'token-remove': setToken(''); toast('Token removed', 1600); renderSettings(); break;
    case 'open-sheet': openSheet(); break;
    case 'close-sheet': closeSheet(); break;
    case 'queue-toggle': sheet.classList.toggle('show-queue'); renderQueue(); break;
    case 'jump': player.jumpTo(Number(a.dataset.pos)); break;
    case 'close-modal': closeModal(); break;
    case 'copy': { const el = $('#' + a.dataset.target); el.select(); toast((await copyText(el.value)) ? 'Copied' : 'Press Ctrl+C to copy', 1400); break; }
    case 'native-share': { const t = T(id); try { await navigator.share({ title: t.title, text: `${t.title}${t.artist ? ' – ' + t.artist : ''}`, url: $('#sh-page').value }); } catch { /* cancelled */ } break; }
    case 'clear-cache': await AudioCache.clear(); await idbClear(); toast('Offline cache cleared'); renderSettings(); break;
    case 'set-logo': Prefs.set('logo', a.dataset.logo); applyLogo(); toast(`Logo: ${currentLogo().name}`, 1400); break;
    case 'refresh-lib': await refreshLibrary(); break;
    default: return;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'vol') player.setVolume(Number(t.value));
  else if (t.id === 'q') onSearchInput(t.value, 'top');
  else if (t.id === 'q2') onSearchInput(t.value, 'view');
  else if (t.classList?.contains('eq-slider')) eqSlide(t);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'backup-file') { const f = e.target.files[0]; if (f) importBackup(f); e.target.value = ''; return; }
  if (e.target.id === 'sortSel') { Prefs.set('sort', e.target.value); renderHome(); return; }
  if (e.target.id === 'set-theme') { Prefs.set('theme', e.target.value); applyTheme(); }
  if (e.target.id === 'set-wake') { Prefs.set('wake', e.target.value); syncWake(); toast({ always: 'Screen stays on while playing', charging: 'Screen stays on only while charging', off: 'Screen may lock normally' }[e.target.value], 2200); }
  if (e.target.id === 'set-haptic') { Prefs.set('haptic', e.target.checked); if (e.target.checked) navigator.vibrate?.(40); toast(e.target.checked ? 'Disco will buzz on the beat' : 'Haptics off', 1600); }
  if (e.target.id === 'eq-on') { player.setEq({ on: e.target.checked, gains: player.eq.gains }); renderEq(); }
  if (e.target.id === 'localFile') { openLocal(e.target.files); e.target.value = ''; }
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

// playlist name forms (create / rename / save queue)
document.addEventListener('submit', (e) => {
  const f = e.target.closest?.('[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'edit') { submitEdit(f, e.submitter); return; }
  const name = $('#pl-name').value.trim();
  if (!name) { toast('Give the playlist a name'); return; }
  const kind = f.dataset.form;
  if (kind === 'pl-create') {
    const p = newPlaylist(name, f.dataset.id || null);
    closeModal();
    toast(f.dataset.id ? `Created “${p.name}” and added the track` : `Created “${p.name}”`, 1800);
    if (!f.dataset.id) location.hash = '#/mylist/' + p.id; else refreshView();
  } else if (kind === 'pl-rename') {
    const p = plById(f.dataset.pl);
    if (p) { p.name = name; plSave(); }
    closeModal(); refreshView();
  } else if (kind === 'pl-queue') {
    const p = newPlaylist(name);
    p.tracks = [...new Set(player.upcoming.map((t) => t.id))]; plSave();
    closeModal(); toast(`Saved ${p.tracks.length} tracks as “${p.name}”`, 2200);
  }
});

// Screen Wake Lock: Settings picks Off / Only while charging (dock mode) / Always; Disco mode always keeps the screen on
let wakeLock = null, battery = null;
const wakeMode = () => { const w = Prefs.get('wake'); return w === true || w === 'always' ? 'always' : w === 'charging' ? 'charging' : 'off'; };
navigator.getBattery?.().then((b) => { battery = b; b.addEventListener('chargingchange', () => syncWake()); syncWake(); }).catch(() => {});
async function syncWake() {
  if (!navigator.wakeLock) return;
  const want = player.playing && !document.hidden && (wakeMode() === 'always' || (wakeMode() === 'charging' && !!battery?.charging) || (sheet.classList.contains('open') && stage.mode === 'disco'));
  if (want && !wakeLock) {
    try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch { /* refused (low battery etc.) */ }
  } else if (!want && wakeLock) { try { await wakeLock.release(); } catch { /* ignore */ } wakeLock = null; }
}
player.addEventListener('state', syncWake);
document.addEventListener('visibilitychange', syncWake);

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'ed-file') return;
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try { editArt = await imageToJpegDataURL(file); setEditThumb(T($('.edit-form')?.dataset.id) || { id: '', title: '?' }, editArt); }
  catch { toast('That picture could not be read'); }
});

addEventListener('hashchange', route);

// coming back to the app after a while: clear the icon badge and quietly look for new tracks
let lastCheck = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  clearBadge();
  if (Date.now() - lastCheck > 10 * 60 * 1000) { lastCheck = Date.now(); refreshLibrary({ quiet: true }); }
});

async function refreshLibrary({ quiet = false } = {}) {
  try {
    const fresh = await loadLibrary();
    await applyEdits(fresh.tracks);
    const old = lib;
    const added = fresh.tracks.filter((t) => !old.byId.has(t.id)).length;
    lib = new Library(fresh.tracks.map((t) => (old.byId.has(t.id) ? Object.assign(old.get(t.id), t, { peaks: t.peaks || old.get(t.id).peaks }) : t)), fresh.source);
    libError = '';
    if (added) { trackNewOnes(lib.tracks.map((t) => t.id)).forEach((id) => newIds.add(id)); newBannerHidden = false; }
    renderSide();
    if (!quiet || added) route();
    if (added) toast(`${added} new track${added === 1 ? '' : 's'} added`, 3200);
    else if (!quiet) toast(`Library refreshed · ${lib.tracks.length} tracks`);
  } catch (err) { if (!quiet) toast('Could not refresh library'); console.warn(err); }
}

// ====================================================================== boot
async function boot() {
  $$('.sheet .like').forEach((b) => { b.innerHTML = I.heart + I.heartFill; });
  $$('.sheet [data-act=add-to-playlist]').forEach((b) => { b.innerHTML = I.plus; });
  $$('.sheet [data-act=edit]').forEach((b) => { b.innerHTML = I.edit; });
  $$('.sheet [data-act=share]').forEach((b) => { b.innerHTML = I.share; });
  applyTheme();
  viewEl.innerHTML = '<div class="loading">Loading library…</div>';
  try { lib = await loadLibrary(); await applyEdits(lib.tracks); }
  catch (e) { libError = e.message; console.warn('[WaveCloud] library failed', e); }
  renderSide();
  if (lib.tracks.length) newIds = trackNewOnes(lib.tracks.map((t) => t.id));
  clearBadge();
  const lf = $('#localFile'); if (lf) lf.accept = AUDIO_ACCEPT;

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
  // launched from an app shortcut (?play=shuffle) or via the system Share sheet (?title=&text=&url=)
  const qs = new URLSearchParams(location.search);
  if (qs.has('play') || qs.has('title') || qs.has('text') || qs.has('url')) history.replaceState(null, '', location.pathname + location.hash);
  const shared = ['title', 'text', 'url'].map((k) => qs.get(k)).filter(Boolean).join(' ').trim();
  if (shared) location.hash = '#/search?q=' + enc(shared.slice(0, 120));
  route();
  syncUI();
  if (qs.get('play') === 'shuffle' && lib.tracks.length) player.playAll(lib.tracks, true);
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', () => toast('WaveCloud was updated – reload to get the latest version', 5000));
  }
  if (standalone()) navigator.storage?.persist?.();
  // "Open with WaveCloud" from the phone's / computer's file manager (installed app, Chromium)
  if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { if (p.files?.length) openLocal(await Promise.all(p.files.map((h) => h.getFile())), 'launch'); });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.info('[WaveCloud] SW not registered', e.message));
  }
  window.wavecloud = { player, loader, get lib() { return lib; } }; // handy for debugging / external scripting
}
boot();
