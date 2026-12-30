// GIFs that dance to the song (Disco mode, the "GIF" button): like the GIFs under an Instagram comment that move with the music.
// You give it GIFs (they stay on this device, never uploaded); the one on screen is retimed to the song's beat grid, so its hits land on
// the beats and it follows every tempo change. How the frame is picked is in js/giftime.js, how a GIF is read in js/gifdecode.js.
import { Prefs } from './store.js';
import { gridAt } from './gridmap.js';
import { clamp, toast } from './util.js';
import { CONFIG } from './config.js';
import { decodeGif } from './gifdecode.js';
import { FEELS, LOOP_CHOICES, cumulative, motionOf, impactOf, pickLoopBeats, suggestMarks, frameAt, phaseAt } from './giftime.js';
import { clipTimeAt, hitTimes, frameAtMs, clipRhythm, sameClip } from './clipgrid.js';
import { openVideo } from './clipscan.js';
import { buildNodes, targetFor, intensity, heading } from './clipwalk.js';
import { fitLoop, pickNext, transitionFor, motherGroups, motherGraph, stepMother, sectionAt, fillerMode, calmPart, slowChoice } from './clipmix.js';
import { clipId } from './clipid.js';
import { parseFileLink, labelOf, parseList, parseSheets, LIST_NAME, mb } from './dropbox.js';
import { NOVELTY_SEC, cutModeOf, trimLoop, segmentsOf, segmentsFree, arrangement, rankOfPass, clipTimeIn, orderCount, phrases } from './clipcuts.js';
import { readVideoLoop } from './clipvideo.js';
import { openDb, sheetKey, saveSheet, loadSheet, hasSheet, dropSheet, freeFrames, parsePack, putSheet } from './framedb.js';
import { VideoLayer } from './clipplay.js';
import { drawBeat } from './clipbeat.js';
import { joinScore } from './clipstyle.js';
import { pickFx, fxProgress, drawFx, neonGrade, floatFilter, drawReeded } from './clipfx.js';

const MAX_SIDE = 320;       // frames are kept at most this big (a dancing sticker is small), so a long GIF stays light on a phone
const MAX_FRAMES = 160;     // a longer GIF loses every other frame, again and again, until it fits (its timing is kept)
const KEEP = 3;             // decoded GIFs kept in memory
const DB = 'wavecloud-gifs', STORE = 'gifs';

// ---------- the GIFs on this device ----------
const db = openDb;          // js/framedb.js: the clips and the picture sheets of the clips are in the same database
async function tx(mode, run) {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode), req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
    });
  } finally { d.close(); }
}
const listAll = () => tx('readonly', (s) => s.getAll());
const putOne = (rec) => tx('readwrite', (s) => s.put(rec));
const delOne = (id) => tx('readwrite', (s) => s.delete(id));

/** reads a GIF into small frames: {frames: canvas[], cum, motion, totalMs, w, h} */
async function readGif(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let full = null, fullG = null, scale = 1, sw = 0, sh = 0, stride = 1;
  let kept = [];                                                   // {c: canvas, ms}
  const info = await decodeGif(bytes, (rgba, i, ms, w, h) => {
    if (!full) {
      full = document.createElement('canvas'); full.width = w; full.height = h; fullG = full.getContext('2d');
      scale = Math.min(1, MAX_SIDE / Math.max(w, h)); sw = Math.max(1, Math.round(w * scale)); sh = Math.max(1, Math.round(h * scale));
    }
    if (i % stride !== 0) { kept[kept.length - 1].ms += ms; return; }
    fullG.putImageData(new ImageData(rgba, w, h), 0, 0);
    const c = document.createElement('canvas'); c.width = sw; c.height = sh;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(full, 0, 0, sw, sh);
    kept.push({ c, ms });
    if (kept.length > MAX_FRAMES) {                                // drop every other frame, give its time to the one before
      const thin = [];
      for (let k = 0; k < kept.length; k += 2) thin.push({ c: kept[k].c, ms: kept[k].ms + (kept[k + 1]?.ms || 0) });
      kept = thin; stride *= 2;
    }
  }, { yieldEvery: 6 });
  const luma = kept.map(({ c }) => {                               // a 24 x 24 grey picture of each frame, to find where the movement is
    const s = document.createElement('canvas'); s.width = s.height = 24;
    const g = s.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#808080'; g.fillRect(0, 0, 24, 24); g.drawImage(c, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data, out = new Uint8Array(576);
    for (let k = 0; k < 576; k++) out[k] = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2];
    return out;
  });
  const corner = kept[0].c.getContext('2d', { willReadFrequently: true }), cw = kept[0].c.width, ch = kept[0].c.height;
  const solid = [[0, 0], [cw - 1, 0], [0, ch - 1], [cw - 1, ch - 1]].every(([x, y]) => corner.getImageData(x, y, 1, 1).data[3] > 200);   // a cut-out GIF is see-through in its corners
  return { solid, frames: kept.map((k) => k.c), cum: cumulative(kept.map((k) => k.ms)), motion: impactOf(motionOf(luma)), totalMs: info.totalMs, w: sw, h: sh, marks: new Map() };
}

/** a small underdamped spring kicked by every beat: 1 on the beat, a little overshoot, settled in a quarter of a second */
const OMEGA = (2 * Math.PI) / 0.26, ZETA = 0.38;
const spring = (sec) => Math.exp(-ZETA * OMEGA * sec) * Math.cos(OMEGA * Math.sqrt(1 - ZETA * ZETA) * sec);

/** 'sfw' (plain GIFs, and what is set so) or 'nssfw' (video clips unless set otherwise in the lab) */
export const contentOf = (item) => (item.clip ? item.clip.content || 'nssfw' : 'sfw');

/** The black between two cuts (what some of the clips do themselves: a picture, a blink of black on the beat, the next picture): about a quarter of a beat, but between 60 and 160 ms. In beats. */
export const blackBeats = (P) => Math.min(160, Math.max(60, 0.25 * P * 1000)) / (P * 1000);

export class GifDancer {
  constructor({ stage, player, onChange }) {
    this.stage = stage; this.player = player; this.onChange = onChange;
    this.sheetEl = stage.sheetEl;
    this.builtin = []; this.hosted = []; this.mine = []; this.ready = false;      // builtin: the GIFs that come with the site (gifs/index.json); mine: the ones you added
    this.cache = new Map();           // id -> decoded GIF, or the promise of it
    this.loops = new Map();           // id -> { P, beats }: the loop length picked for this tempo (kept until the tempo moves by 6 %)
    this.live = null; this.out = null; this.t0 = 0;        // the GIF on the floor, the one that is leaving, and when the change began
    this.warm = new Set();
    this.missed = new Map();                                              // GIFs that could not be read -> when: asked for again after a while, not on every frame
    this.sidecar = {};                // clips/clips.json: what the clip lab found out about video clips (by file name)
    this.segs = []; this.planFor = null; this.partsCache = new Map(); this.trimCache = new Map(); this.layers = new Map(); this.energy = 0.5; this.tDur = 520;      // the visual DJ: which clip plays in which part of the song            // GIFs that were fetched ahead of their turn
    this.shownFrame = -1; this.shownId = null; this.lastBox = '';
    this.dbx = { log: [], state: '', total: 0, here: 0 };       // the Dropbox clips: what is going on (shown in the panel under Clips from Dropbox)
    this.button = document.getElementById('discoGif');
    this.gear = document.getElementById('discoGifSet');
    this.build();
    this.button.addEventListener('click', () => this.setOn(!this.on));
    this.gear.addEventListener('click', () => { this.panel.hidden = !this.panel.hidden; });
    listAll().then((all) => { this.mine = all.sort((a, b) => a.added - b.added); this.ready = true; this.attachClips(); this.fillPanel(); this.onChange(); this.autoDropbox(); }).catch(() => { this.ready = true; });
    this.loadBuiltin();
    this.loadHosted();
    this.loadSidecar();
    this.probeLocal();
    this.sync();
  }

  /** every GIF there is: the ones that come with the site first, then yours */
  get items() { return [...this.builtin, ...this.hosted, ...this.mine]; }
  /** gifs/index.json lists the GIFs that ship with the site; each is only fetched when it is about to dance */
  async loadBuiltin() {
    try {
      const dir = new URL(CONFIG.gifsDir, document.baseURI), res = await fetch(new URL('index.json', dir), { cache: 'no-cache' });
      if (!res.ok) return;
      const list = (await res.json()).gifs;
      if (!Array.isArray(list)) return;                                     // not the list (offline): keep what is on the device
      this.builtin = list.filter((g) => g && /^[\w.-]+\.gif$/i.test(g.file)).map((g) => ({ id: 'b:' + g.file, name: g.name || g.file, url: new URL(g.file, dir).href + '?v=' + (g.bytes || 0), bytes: g.bytes || 0, builtin: true }));
      this.fillPanel(); this.onChange();
      this.pruneStored(dir);
      this.loadSidecar();
    } catch { /* no list: only your own GIFs */ }
  }
  /** sw.js keeps every GIF it has fetched for good; the copies of a GIF that was replaced or removed are dropped here */
  async pruneStored(dir) {
    try {
      const keep = new Set(this.builtin.map((i) => i.url)), c = await caches.open('wavecloud-media-v1');
      for (const r of await c.keys()) if (r.url.startsWith(dir.href) && /\.gif(\?|$)/i.test(r.url) && !keep.has(r.url)) await c.delete(r);
    } catch { /* ignore */ }
  }
  /** clips/clips.json (written by tools/clip-lab.html): look, pace, rhythms of the video clips, under an id made from the file name (js/clipid.js). */
  loadSidecar() { return (this.sidecarP ||= this.fetchSidecar()); }          // once, whoever asks first
  async fetchSidecar() {
    try {
      const r = await fetch(new URL('clips/clips.json', document.baseURI), { cache: 'no-cache' });
      if (!r.ok) return;
      this.sidecar = (await r.json()).clips || {}; this.sidecarLoaded = true;
      await this.attachClips();
    } catch { /* none */ }
  }
  /** clips/video/index.json (written by tools/build-clips.mjs): the video clips that come with the site, each with who made it and under which licence */
  async loadHosted() {
    try {
      const dir = new URL(CONFIG.clipsDir, document.baseURI), res = await fetch(new URL('index.json', dir), { cache: 'no-cache' });
      if (!res.ok) return;
      const list = (await res.json()).videos;
      if (!Array.isArray(list)) return;                                     // (as above)
      const videos = list.filter((v) => v && /^[\w.-]+\.mp4$/i.test(v.file)).map((v) => ({
        id: 'v:' + v.file, kind: 'video', builtin: true, name: v.name || v.file, key: v.key || '', bytes: v.bytes || 0, url: new URL(v.file, dir).href + '?v=' + (v.bytes || 0),
        credit: [v.author, v.licence, v.source].filter(Boolean).join(' · '),
      }));
      this.hosted = videos;
      this.pruneHosted(dir, videos);
      await this.attachClips(); this.fillPanel(); this.onChange();
    } catch { /* no hosted clips */ }
  }
  /** the copies of a hosted clip that was replaced or removed are dropped from the device (sw.js keeps every clip it has fetched for good) */
  async pruneHosted(dir, videos) {
    try {
      const keep = new Set(videos.map((v) => v.url)), c = await caches.open('wavecloud-media-v1');
      for (const r of await c.keys()) if (r.url.startsWith(dir.href) && /\.mp4(\?|$)/i.test(r.url) && !keep.has(r.url)) await c.delete(r);
    } catch { /* ignore */ }
  }
  /** what the lab found out about a video, by its file name */
  /** how long a video is, in ms (0 if it cannot be read) */
  async durationOf(blob) { try { const o = await openVideo(blob), d = o.duration; o.revoke(); return d; } catch { return 0; } }
  async sidecarOf(name) { return this.sidecar[await clipId(name)] || this.sidecar[name] || null; }
  /** the videos you added get what the lab set for them (the same file: same name and size); runs when the list of videos and the lab's data are both here */
  async attachClips() {
    if (!this.sidecarLoaded) return;
    for (const it of [...this.hosted, ...this.mine]) {
      if (it.kind !== 'video') continue;
      const c = it.key ? this.sidecar[it.key] : await this.sidecarOf(it.name);
      if (!c) continue;
      if (it.builtin) { it.clip = c; this.cache.delete(it.id); }                                  // a hosted clip is a re-encoded copy: its size is not the scanned file's
      else if (it.clip && it.clip.duration === c.duration && it.clip.size === c.size) { it.clip = c; this.cache.delete(it.id); }     // already matched at an earlier start: no need to open the video again (38 clips opened at once at every start was too much for a tab)
      else if (c.size === it.blob?.size || sameClip(c, it.blob?.size, await this.durationOf(it.blob))) { it.clip = c; this.cache.delete(it.id); putOne(it).catch(() => {}); }
    }
    this.segs.length = 0; this.fillPanel(); this.onChange();
    if (this.on) this.prepare();
  }
  /** the clips on this computer (tools/serve.mjs lists the folder of the clip lab): only there is there something to add from it */
  async probeLocal() {
    try { const r = await fetch('/__clips/list', { cache: 'no-store' }); if (r.ok) { this.localClips = (await r.json()).files.filter((f) => /\.(mp4|webm|mov|m4v)$/i.test(f.file)); this.fillPanel(); } } catch { /* not served from there */ }
  }
  /** adds every clip of that folder that is not here yet, without dialogs */
  async addLocal() {
    await this.addClips((this.localClips || []).filter((f) => !this.hasClip(f)), async (f) => (await fetch('/__clips/file/' + encodeURIComponent(f.file))).blob(), 'on this computer');
  }
  hasClip(f) { return this.items.some((i) => i.name === f.file && i.blob?.size === f.size); }
  /** Clips from the user's own Dropbox (see js/dropbox.js): the link of the list file (clips-list.json) is asked for once and stays on this device (never in the repo); the clips
   *  in that list that are not here yet are downloaded one by one, each from its own link (once; they are then stored on the device like the ones you add). */
  async addDropbox() {
    let link = this.dbxLink;
    if (!link) {
      const text = prompt(`Paste the Dropbox link of ${LIST_NAME} (the list of your clips; it stays on this device only):`);
      if (text == null) return;
      link = parseFileLink(text);
      if (!link) { toast('That is not the link of a Dropbox file (…dropbox.com/scl/fi/…). A folder link does not work in a browser.', 4800); return; }
    }
    let list;
    try { list = await this.dropboxList(link); } catch { toast(`Could not read ${LIST_NAME} from that link (node tools/dropbox-list.mjs makes it; upload it to the Dropbox and link that file).`, 4800); if (!Prefs.get('clipsAuto')) Prefs.set('clipsLink', null); return; }
    Prefs.set('clipsLink', link);
    const todo = list.filter((f) => !this.hasClip(f));
    if (!list.length) { toast(`${LIST_NAME} has no clips`, 3200); this.fillPanel(); return; }
    if (!todo.length) { toast('All the clips of the Dropbox folder are here', 2600); this.fillPanel(); return; }
    const total = todo.reduce((s, f) => s + f.size, 0);
    if (!confirm(`Download ${todo.length} clips (${mb(total)}) from your Dropbox (${labelOf(link)})? They are stored on this device, once.`)) { this.fillPanel(); return; }
    if (typeof Prefs.get('clipsAuto') !== 'string') Prefs.set('clipsAuto', 'auto'); // agreed once: from now on new clips come by themselves (unless a mode was chosen in the panel)
    await this.fetchDropbox(link, todo); this.sheetsP = this.installSheets();
  }
  async dropboxList(link) {
    const res = await fetch(link, { mode: 'cors', redirect: 'follow', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const json = await res.json();
    this.dbx.sheetsUrl = parseSheets(json);                                                // the pack of picture sheets, if the list names one
    return parseList(json);
  }
  /** The pack of picture sheets from the Dropbox (one file, made on a computer by tools/build-sheets.mjs): the clips that have no sheet here get theirs from it, so that no clip
   *  has to be played through on this device. The pack holds the light-size sheets (240 px, 100 pictures): they serve in both modes. */
  async installSheets() {
    const url = this.dbx.sheetsUrl;
    if (!url || this.sheetsBusy || Prefs.get('saveData') || navigator.onLine === false) return;
    this.sheetsBusy = true;
    try {
      const want = [];
      for (const it of this.items) if (it.kind === 'video' && it.clip && it.blob) { const r = clipRhythm(it.clip), key = sheetKey(r, it.blob.size, true); if (!(await hasSheet(it.id, key))) want.push({ it, key }); }
      if (!want.length) return;
      this.dbx.prep = 'getting the picture sheets'; this.dlog(`picture sheets: ${want.length} clips have none, fetching the pack…`); this.showDbx();
      const res = await fetch(url, { mode: 'cors', redirect: 'follow', referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error(`Dropbox answered ${res.status}`);
      const pack = parsePack(await res.arrayBuffer()); let n = 0;
      for (const { it, key } of want) {
        const id = await clipId(it.name), s = pack.sheets.find((x) => x.id === id && sheetKey({ in: x.in, out: x.out }, x.size, true) === key);
        if (s) { await putSheet(it.id, key, s); n++; }
      }
      this.dlog(`picture sheets: ${n} of ${want.length} installed from the pack (${pack.sheets.length} in it)`);
    } catch (e) { this.dlog(`picture sheets: ${e?.message || e}`); }
    finally { this.sheetsBusy = false; this.dbx.prep = ''; this.showDbx(); }
  }
  /** one line of what the Dropbox clips are doing: kept (150 lines) and shown in the panel, so that a download that does not happen can be seen to not happen, and why */
  dlog(msg) { const d = this.dbx; d.log.push(`${new Date().toTimeString().slice(0, 8)} ${msg}`); if (d.log.length > 150) d.log.shift(); this.showDbx(); }
  showDbx() {
    const d = this.dbx, st = this.q?.('dbxstatus'); if (!st) return;
    st.textContent = (d.total ? `Dropbox: ${d.here} of ${d.total} clips are on this device${d.state ? ' · ' + d.state : ''}` : d.state ? `Dropbox: ${d.state}` : 'Dropbox: not checked yet') + (d.prep ? ' · ' + d.prep : '');
    const lg = this.q('dbxlog'); if (lg) { lg.textContent = d.log.join('\n'); lg.scrollTop = lg.scrollHeight; }
  }
  async fetchDropbox(link, todo, quiet) {
    try { await navigator.storage?.persist?.(); } catch { /* ignore */ }
    await this.addClips(todo, async (f) => {
      const res = await fetch(f.url, { mode: 'cors', redirect: 'follow', referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error(`Dropbox answered ${res.status}`);
      const blob = await res.blob();
      if (blob.size !== f.size) throw new Error(`got ${blob.size} bytes, the list says ${f.size}`);        // cut off, or not the file
      return blob;
    }, 'from Dropbox', quiet);
  }
  /** Once the link is saved and the size was agreed to, every start looks at the folder's list and quietly fetches the clips that are not here yet (not on data saver, not offline). */
  get dbxMode() { const v = Prefs.get('clipsAuto'); return v === true || v === 'auto' ? 'auto' : v === 'off' ? 'off' : 'ask'; }
  /** the link of the list: the one saved on this device, else the site's own (js/config.js clipsLink) */
  get dbxLink() { return Prefs.get('clipsLink') || parseFileLink(CONFIG.clipsLink || '') || null; }
  /** `nssfw`: NSSFW was just chosen (or the GIFs were just switched on with it chosen): the clips are wanted, so they come by themselves even where the mode is only "tell me" ("Never" stays never). At start the mode decides, as before. With the site's own link and no
   *  NSSFW chosen, nothing happens: a visitor who never asks for NSSFW is not told about it. */
  async autoDropbox(nssfw) {
    const link = this.dbxLink, own = !!Prefs.get('clipsLink'), want = nssfw === true || this.contentMode === 'nssfw';
    let mode = this.dbxMode; const why = (s) => { this.dbx.state = s; this.dlog(`not downloading: ${s}`); };
    this.dlog(`check (${nssfw === true ? 'NSSFW was chosen' : 'start'}): content ${this.contentMode}, mode ${mode}, link ${link ? (own ? 'saved on this device' : "the site's own") : 'none'}`);
    if (!link) return why('no link to a list of clips');
    if (mode === 'off') return why('"Never" is chosen in Clips from Dropbox');
    if (navigator.onLine === false) return why('offline');
    if (this.dbxBusy) return this.dlog('already busy with a download');
    if (!own && !want) return why('NSSFW is not chosen (Show: NSSFW only)');
    if (nssfw === true && mode === 'ask') mode = 'auto';
    // WaveCloud's own Data saver (Settings) holds it back; the browser's flag does not: it can say "on" when you never turned anything on (a phone's data saver, a metered connection), and here you asked for the download
    if (mode === 'auto' && Prefs.get('saveData')) { if (nssfw === true) toast('Data saver is on in WaveCloud Settings: GIF settings → Clips from Dropbox… gets the NSSFW clips', 4200); return why("Data saver is on in WaveCloud's Settings"); }
    if (mode === 'auto' && navigator.connection?.saveData) this.dlog('the browser reports a data saver; going on because you chose to download');
    this.dbxBusy = true; this.dbx.state = 'reading the list';
    try {
      this.dlog('reading the list from Dropbox…');
      const list = await this.dropboxList(link), todo = list.filter((f) => !this.hasClip(f));
      this.dbx.total = list.length; this.dbx.here = list.length - todo.length; this.dbx.state = '';
      this.dlog(`the list has ${list.length} clips, ${this.dbx.here} are here, ${todo.length} to get (${mb(todo.reduce((s, f) => s + f.size, 0))})`);
      if (!todo.length) { this.sheetsP = this.installSheets(); return; }
      if (mode === 'auto') { if (nssfw === true) toast(`Getting the NSSFW clips from Dropbox (${mb(todo.reduce((s, f) => s + f.size, 0))}), once…`, 3600); await this.fetchDropbox(link, todo, true); this.sheetsP = this.installSheets(); }
      else { this.dbx.state = 'new clips wait (mode: only tell)'; this.dlog(this.dbx.state); toast(`${todo.length} new clips in your Dropbox (${mb(todo.reduce((s, f) => s + f.size, 0))}). GIF settings → Clips from Dropbox… gets them`, 5200); }
    } catch (e) { this.dbx.state = 'stopped'; this.dlog(`stopped: ${e?.message || e}`); }          // offline, or the list is not reachable now: the clips already here keep working
    finally { this.dbxBusy = false; }
  }
  /** adds these clips ({file, size}), the bytes of each from getBlob(f) */
  async addClips(todo, getBlob, where, quiet) {
    if (!todo.length) { if (!quiet) toast(`All the clips ${where} are here`); return; }
    let n = 0, bad = 0; const d = this.dbx;
    for (const f of todo) {
      ++n; if (!quiet || n === 1 || n === todo.length) toast(`Adding clips… ${n} of ${todo.length}`, 4000);
      d.state = `getting clip ${n} of ${todo.length}`; this.dlog(`${f.file}: downloading (${mb(f.size)})`);
      try {
        const blob = await getBlob(f); d.state = `reading clip ${n} of ${todo.length}`; this.lastAddError = null;
        const had = this.items.length; await this.add([new File([blob], f.file, { type: 'video/mp4' })], { quiet: true });
        if (this.items.length === had && !this.hasClip(f)) throw new Error(this.lastAddError || 'it could not be read');
        d.here = Math.min(d.total || Infinity, d.here + 1); this.dlog(`${f.file}: added`);
        this.fillPanel(); this.onChange();                                               // each clip shows up as soon as it is here, not after the last one
      } catch (e) { bad++; this.dlog(`${f.file}: FAILED: ${e?.message || e}`); }
    }
    d.state = bad ? `${bad} failed, tried again next start` : 'all here'; this.dlog(`done: ${todo.length - bad} added, ${bad} failed`);
    this.fillPanel(); this.onChange();
    toast(`${todo.length - bad} clips added${bad ? `, ${bad} could not be read (they are tried again next time)` : ''}`, 3200);
    if (!quiet && !this.on && todo.length > bad) this.setOn(true);
    else if (this.on) this.prepare();
  }
  loopOf(item) { return item.builtin ? (Prefs.get('gifLoops') || {})[item.id] || null : item.loop; }
  setLoopOf(item, v) {
    if (!item.builtin) { item.loop = v; putOne(item).catch(() => {}); return; }
    const m = { ...(Prefs.get('gifLoops') || {}) };
    if (v) m[item.id] = v; else delete m[item.id];
    Prefs.set('gifLoops', m);
  }

  get on() { return Prefs.get('gif') === true; }
  /** Light mode (the default): less CPU and memory. Smaller kept pictures (240 px, 100 of them, not 320 px and 160), two clips in memory instead of three, no soft glows,
   *  fewer hearts and stars, no scan-line grade, never the sharp second video. */
  get light() { return Prefs.get('gifLight') !== 'off'; }
  /** the shortest shot of a clip that is cut into parts: one bar (the default), two beats, or as cut */
  get minShot() { const v = Prefs.get('gifShot'); return v === 'off' ? 0 : v === 'beats2' ? 2 : 4; }
  get shown() { return this.on && this.stage.mode === 'disco'; }
  /** the GIF that is on the floor now: the one you picked, or (with auto-switch) the one the song's bar count calls for */
  /** the items that may be shown: all of them, or only the SFW ones */
  get contentMode() { const m = Prefs.get('gifContent'); return m === 'sfw' || m === 'all' || m === 'nssfw' ? m : 'nssfw'; }          // unless you say otherwise: NSSFW only
  get allowed() { const m = this.contentMode; return m === 'all' ? this.items : this.items.filter((i) => contentOf(i) === (m === 'sfw' ? 'sfw' : 'nssfw')); }

  /** How many bars a clip stays before the next one is cut in. Cutting is fine: a clip is not played through again and again. What it is
   *  set to (in the panel, or in the clip lab) wins; otherwise about two to three passes of its loop (a calm clip, like a cat, more; a busy one, less),
   *  at least 2 bars, and never more than the Switch setting. */
  /** half speed for this clip: as marked in the lab, for all, or never (Half speed in the panel); only where it fits (see clipmix.slowOk) */
  /** half speed for this clip now: what its stretch of the song decided (a calm part slows more clips), else the setting */
  slowOf(item, over = (this.slowSeg ||= new Map()).get(item.id)) { if (over !== undefined) return over; const m = Prefs.get('gifSlow') || 'marked'; return m === 'all' || (m === 'marked' && item.clip?.slow === true); }
  holdBars(item, slow = undefined, calm = false, kind = '') {
    const set = (Prefs.get('gifHold') || {})[item.id] ?? item.clip?.hold;
    if (set > 0) return Math.max(1, Math.round(set));
    const max = Number(Prefs.get('gifSwitch')) || 8, P = this.songBeatMs || 500;
    const loopBeats = item.clip ? fitLoop(clipRhythm(item.clip), P, this.slowOf(item, slow)).songBeats : this.loopOf(item) || 8;
    const passes = 1.5 + 2 * (1 - clamp(item.clip ? item.clip.pace : 0.3, 0, 1));
    let bars = Math.round((loopBeats / 4) * passes);
    if (bars >= 4) bars = Math.round(bars / 2) * 2;                                       // whole phrases
    const minBars = Math.max(2, Math.ceil(5 / ((4 * P) / 1000)));                          // never under about 5 seconds on one clip, however fast the song is (at 176 BPM two bars are 2.7 s)
    bars = Math.max(bars, minBars); if (bars >= 4) bars = Math.round(bars / 2) * 2;
    if (calm) bars = Math.round((bars * 2) / 2) * 2;                                        // a calm part (melody): stay on a clip twice as long
    else if (kind === 'drop') bars = Math.max(minBars, Math.round((bars * 0.75) / 2) * 2);   // a drop: quicker changes
    return Math.max(2, Math.min(max, bars));
  }

  /** The stretch of the song (counted in bars from the first bar line) that beat `b` lies in: which item plays and from which bar. Each stretch is
   *  chosen once, from the one before it (a join that fits, a look that is alike, a pace that suits how loud the song is, a tempo that fits), and kept,
   *  so that redrawing or jumping back shows the same clip. A new clip always comes in on a bar line and starts from its own beginning. */
  segAt(b) {
    const items = this.allowed;
    if (!items.length) return null;
    const every = Number(Prefs.get('gifSwitch')) || 0, base = items[Math.max(0, items.findIndex((i) => i.id === Prefs.get('gifCur')))];
    if (!every || items.length < 2 || b == null) return { item: base, bar: null };
    const t = this.stage.track?.id, segs = this.segs;
    if (this.planFor !== t || segs.some((x) => !items.includes(x.item))) { segs.length = 0; this.planFor = t; }
    const clips = Prefs.get('gifMix') !== false ? items.filter((i) => i.clip) : [], use = clips.length > 1 ? clips : null;
    const bar = Math.floor(b / 4);
    const sig = use ? use.map((i) => i.id + (i.clip?.mother || '')).join('|') : '', same = Prefs.get('gifMother') !== 'off' && use;
    if (use && this.walkSig !== sig) { this.walkSig = sig; this.nodes = buildNodes(use); }
    if (same && this.motherSig !== sig) { this.motherSig = sig; this.motherOf = motherGroups(use); this.motherNear = motherGraph(use, this.motherOf); }
    const sizeOf = (key) => { let n = 0; for (const v of this.motherOf.values()) if (v === key) n++; return n; };
    if (!segs.length) { const first = use && !use.includes(base) ? use[0] : base; segs.push({ item: first, bar: 0, bars: this.holdBars(first), e: this.energy, mom: same ? stepMother(null, this.motherOf.get(first.id) || first.id, sizeOf(this.motherOf.get(first.id) || first.id), 0) : null }); }
    for (let guard = 0; segs[segs.length - 1].bar + segs[segs.length - 1].bars <= bar && guard < 400; guard++) {
      const last = segs[segs.length - 1], recent = [], plays = new Map();         // what was shown lately is old news, and how often each clip has played in this song
      for (let i = segs.length - 1; i >= 0; i--) { const id = segs[i].item.id; plays.set(id, (plays.get(id) || 0) + 1); if (!recent.includes(id) && recent.length < Math.min(10, Math.max(6, (use || items).length - 2))) recent.push(id); }
      const dirNow = clamp((this.energy - (last.e ?? this.energy)) * 5, -1, 1), startBeat = (last.bar + last.bars) * 4, P = this.songBeatMs || 500;
      const section = sectionAt(this.stage.track?.mix, this.player.heardTime + ((startBeat - b) * P) / 1000, { barSec: (4 * P) / 1000, energy: this.energy, trend: dirNow });      // build-up, drop, breakdown or flow
      const fromNode = this.nodes?.get(last.item.id), walk = use && Prefs.get('gifWalk') !== 'off' && fromNode ? { nodes: this.nodes, target: targetFor(section, this.energy, intensity(fromNode)), heading: last.heading ?? null } : null;      // the clips as points: close by, the intensity of this part of the song, and a spiral
      const mother = same && last.mom ? { ...last.mom, groups: this.motherOf, graph: this.motherNear, dir: walk ? clamp((walk.target - intensity(fromNode)) * 3, -1, 1) : clamp((this.energy - (last.e ?? this.energy)) * 5, -1, 1) } : null;                  // the source video of the clips so far: a few clips from it, then another one
      const next = use ? pickNext(last.item, use, { energy: this.energy, songBeatMs: this.songBeatMs || 500, recent, plays, slow: Prefs.get('gifSlow') || 'marked', mother, section, walk }, segs.length) || last.item
        : items[(items.indexOf(last.item) + 1) % items.length];
      const nk = same ? this.motherOf.get(next.id) || next.id : null;
      const calm = calmPart(section, this.energy), slow = slowChoice(segs.length * 13 + [...next.id].reduce((a, c) => a + c.charCodeAt(0), 0), next.clip, calm, Prefs.get('gifSlow') || 'marked', section.kind === 'break'), nbars = this.holdBars(next, slow, calm, section.kind), fresh = !same || !last.mom || last.mom.key !== nk, mom = same ? stepMother(last.mom, nk, sizeOf(nk), segs.length) : null;
      const mode = same && Prefs.get('gifFill') !== 'off' ? fillerMode(segs.length * 7 + [...next.id].reduce((a, c) => a + c.charCodeAt(0), 0), { first: fresh, total: fresh ? 0 : last.mom.total || 0, fill: fresh ? 0 : last.mom.fill || 0, bars: nbars, kind: section.kind }) : 'normal';
      if (mom) { mom.total = (fresh ? 0 : last.mom.total || 0) + nbars; mom.fill = (fresh ? 0 : last.mom.fill || 0) + (mode === 'normal' ? 0 : nbars); }
      const nn = this.nodes?.get(next.id), hd = walk && nn ? heading(fromNode, nn) : null;
      segs.push({ item: next, bar: last.bar + last.bars, bars: nbars, e: this.energy, mode, section: section.kind, slow, mom, heading: hd ?? last.heading ?? null });
    }
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].bar <= bar) return segs[i];
    return segs[0];
  }
  current(b) { return this.segAt(b)?.item || null; }

  setOn(on) {
    Prefs.set('gif', on);
    this.sync();
    if (on && this.contentMode === 'nssfw') this.autoDropbox(true);
    if (on) this.prepare();
    if (on && !this.allowed.length) { this.panel.hidden = false; toast(this.contentMode === 'nssfw' && this.items.length ? 'No NSSFW clips on this device yet: add your clips' : 'Add some GIFs: they dance on the beat', 2800); }
    this.onChange();
  }
  sync() {
    this.button.classList.toggle('on', this.on);
    this.button.textContent = this.on ? 'GIF · on' : 'GIF · off';
    this.gear.hidden = !this.on;
    this.box.hidden = !this.shown;
    if (!this.shown) { this.panel.hidden = true; this.dropLayers(); }
  }

  // ---------- markup ----------
  build() {
    const box = this.box = document.createElement('div');
    box.className = 'gifdancer'; box.hidden = true; box.title = 'Drag to move. Drop GIFs here to add them';
    this.canvas = document.createElement('canvas');
    this.empty = document.createElement('div'); this.empty.className = 'gifdancer-empty'; this.empty.textContent = 'Drop a GIF here';
    this.canvasOut = document.createElement('canvas');          // the GIF that is on its way out while the next one comes in
    box.append(this.canvasOut, this.canvas, this.empty);
    const panel = this.panel = document.createElement('div');
    panel.className = 'dancer-panel gif-panel'; panel.hidden = true;
    panel.innerHTML = `
      <label>GIF <select data-k="cur"></select></label>
      <label>Switch <select data-k="switch"><option value="0">Stay on this one</option><option value="4">Cut after up to 4 bars</option><option value="8">Cut after up to 8 bars</option><option value="16">Cut after up to 16 bars</option><option value="32">Cut after up to 32 bars</option></select></label>
      <label>This one plays <select data-k="hold"></select></label>
      <label>One loop is <select data-k="loop"></select></label>
      <label>Feel <select data-k="feel"><option value="even">As it was drawn</option><option value="smooth">Lingers on the hits</option><option value="snap">Snaps through the hits</option></select></label>
      <label>Hits land <input data-k="shift" type="range" min="-0.5" max="0.5" step="0.05" title="Left: later. Right: earlier"></label>
      <label>Timing <input data-k="nudge" type="range" min="-250" max="250" step="10" title="Left: later. Right: earlier"></label>
      <label>Size <input data-k="size" type="range" min="0.4" max="1.8" step="0.05"></label>
      <label class="tick">Bounce on the beat <input data-k="bounce" type="checkbox"></label>
      <label class="tick">Mix by look, pace and tempo <input data-k="mix" type="checkbox"></label>
      <label class="tick">Clips behind the bars, not the cover <input data-k="bg" type="checkbox"></label>
      <label class="tick">Rearrange the parts of a clip <input data-k="shuffle" type="checkbox"></label>
      <label class="tick" title="The backdrop plays the video itself, as sharp as the video is. Off (the default): the small kept pictures, lighter on a phone and on the battery">Sharp backdrop, plays the video (heavier) <input data-k="hq" type="checkbox"></label>
      <label>Bouncing layers over the back <select data-k="beat"><option value="soft">Soft: hearts, rings, stars</option><option value="full">Full: and grid floor, bars</option><option value="off">Off</option></select></label>
      <label>Things that rise <select data-k="shape"><option value="heart">Hearts</option><option value="diamond">Diamonds</option><option value="note">Notes</option><option value="dot">Glow dots</option><option value="symbols">Symbols: stars, hearts, spades, clubs…</option><option value="none">None</option></select></label>
      <label class="tick">Bars that jump at the bottom (Full) <input data-k="jbars" type="checkbox"></label>
      <label title="Less CPU and memory: smaller kept pictures, two clips in memory, no soft glows, fewer hearts and stars, no scan-line grade, no sharp backdrop video. On by default.">Light mode <select data-k="light"><option value="on">On: saves memory and CPU</option><option value="off">Off: sharper</option></select></label>
      <label title="A clip that is cut into parts: the shortest time one shot stays on. One bar: short shots are joined and every cut falls on beat 1.">Shortest shot <select data-k="shot"><option value="bar">One bar (cuts on beat 1)</option><option value="beats2">Two beats</option><option value="off">As cut</option></select></label>
      <label class="tick" title="The clip seen through fluted glass: thin horizontal strips that bend the picture a little (very subtle)">Reeded glass blur (very subtle) <input data-k="glass" type="checkbox"></label>
      <label class="tick" title="A very subtle pink bloom round the bright parts of the picture">Neon glow (very subtle) <input data-k="glow" type="checkbox"></label>
      <label title="Mostly clips play as they are. Of the bars of one source video up to half are fillers: a clip mirrored, or played backwards (backwards more in build-ups and breakdowns).">Mirrored and backwards fillers <select data-k="fill"><option value="on">Some (about 2 clips in 7)</option><option value="off">None</option></select></label>
      <label title="The clips are points in a space (how they look, their pace and their energy). The next clip is one close by; melody gets the calm ones for twice as long, a build-up climbs from calm to fast one clip at a time, a drop gets the fastest and changes quicker.">Walk through the clips <select data-k="walk"><option value="on">By look, pace and energy</option><option value="off">Off</option></select></label>
      <label>Effects at the cuts <select data-k="fx"><option value="full">Full neon</option><option value="subtle">Subtle</option><option value="off">Off</option></select></label>
      <label class="tick">Neon grade (violet corners, scan lines) <input data-k="grade" type="checkbox"></label>
      <label>Black between cuts <select data-k="black"><option value="cuts">At the cuts</option><option value="beat2">At the cuts and every 2nd beat</option><option value="off">Off (fade instead)</option></select></label>
      <label title="Slow motion: a clip plays at half the speed it would otherwise have (the same loop spread over twice the beats of the song). The clips you marked in the lab, all of them, or none. Only where it fits the tempo (not slower than 0.3x of the clip's own speed).">Slow motion ×2 <select data-k="slow"><option value="marked">Clips marked in the lab</option><option value="all">All clips, 2x slower</option><option value="off">Never</option></select></label>
      <label title="Most of these clips are short pieces cut from longer videos. On: a few clips from the same source video play one after the other, then it moves to another source video (set which clips belong together in the clip lab: Source video; clips without one are grouped by size and look).">Same source together <select data-k="mother"><option value="on">A few clips from one video, then another</option><option value="off">Any clip</option></select></label>
      <label>Show <select data-k="content"><option value="nssfw">NSSFW only (your clips behind the bars)</option><option value="all">SFW + NSSFW</option><option value="sfw">SFW only (GIFs)</option></select></label>
      <div class="dancer-acts">
        <button data-act="local" hidden>Add the clips from this computer</button>
        <button data-act="dbx" title="Your own clips from your own Dropbox: the link stays on this device only, each clip is downloaded once">Clips from Dropbox…</button>
        <button data-act="dbxforget" hidden>Forget the Dropbox link</button>
        <button data-act="pick">Add GIFs or videos…</button>
        <button data-act="folder">Add a folder…</button>
        <button data-act="remove">Remove this one</button>
        <button data-act="home">Reset place</button>
      </div>
      <label title="What happens at start when your Dropbox clip list (Clips from Dropbox…) has clips that are not on this device yet. Clips already here are never downloaded again.">Clips from Dropbox <select data-k="dbxmode"><option value="auto">Download new clips by themselves</option><option value="ask">Only tell me there are new ones</option><option value="off">Never, only with the button</option></select></label>
      <small data-k="dbxstatus"></small>
      <details data-k="dbxdet"><summary>Dropbox log</summary><pre data-k="dbxlog" style="max-height:9em;overflow:auto;white-space:pre-wrap;font-size:11px;margin:4px 0 0"></pre></details>
      <small data-k="info"></small>
      <small data-k="credit"></small>
      <input data-k="files" type="file" accept="image/gif,.gif,video/*" multiple hidden>
      <input data-k="dir" type="file" webkitdirectory multiple hidden>`;
    document.querySelector('#sheet .disco-top').append(panel);
    this.sheetEl.append(box);

    const q = this.q = (k) => panel.querySelector(`[data-k=${k}]`);
    panel.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (k === 'shift') Prefs.set('gifShift', Number(e.target.value));
      else if (k === 'nudge') Prefs.set('beatNudge', Number(e.target.value));
      else if (k === 'size') Prefs.set('gifSize', Number(e.target.value));
      else if (k === 'bounce') Prefs.set('gifBounce', e.target.checked);
      else if (k === 'mix') { Prefs.set('gifMix', e.target.checked); this.segs.length = 0; }
      else if (k === 'bg') Prefs.set('gifBg', e.target.checked);
      else if (k === 'shuffle') Prefs.set('gifShuffle', e.target.checked);
      else if (k === 'grade') Prefs.set('gifGrade', e.target.checked);
      else if (k === 'jbars') Prefs.set('gifBars', e.target.checked);
      else if (k === 'glow') Prefs.set('gifGlow', e.target.checked);
      else if (k === 'glass') Prefs.set('gifGlass', e.target.checked);
      else if (k === 'hq') { Prefs.set('gifHq', e.target.checked); if (!e.target.checked) this.dropLayers(); }
      else return;
      this.onChange();
    });
    panel.addEventListener('change', (e) => {
      const k = e.target.dataset.k, v = e.target.value;
      if (k === 'files' || k === 'dir') { this.add([...e.target.files]); e.target.value = ''; return; }
      if (k === 'cur') { Prefs.set('gifCur', v); this.loops.clear(); this.segs.length = 0; }
      else if (k === 'switch') { Prefs.set('gifSwitch', Number(v)); this.segs.length = 0; }
      else if (k === 'feel') Prefs.set('gifFeel', v);
      else if (k === 'black') Prefs.set('gifBlack', v);
      else if (k === 'fx') Prefs.set('gifFx', v);
      else if (k === 'slow') { Prefs.set('gifSlow', v); this.loops.clear(); this.segs.length = 0; this.slowSeg?.clear(); }
      else if (k === 'mother') { Prefs.set('gifMother', v); this.segs.length = 0; }
      else if (k === 'dbxmode') { Prefs.set('clipsAuto', v); toast(v === 'auto' ? 'New Dropbox clips are downloaded at start' : v === 'ask' ? 'You are told about new Dropbox clips' : 'No download at start', 2600); if (v === 'auto') this.autoDropbox(); }
      else if (k === 'beat') Prefs.set('gifBeat', v);
      else if (k === 'shape') Prefs.set('gifShape', v);
      else if (k === 'fill') { Prefs.set('gifFill', v); this.segs.length = 0; }
      else if (k === 'walk') { Prefs.set('gifWalk', v); this.segs.length = 0; }
      else if (k === 'shot') Prefs.set('gifShot', v);
      else if (k === 'light') { Prefs.set('gifLight', v); this.cache.clear(); this.dropLayers(); }
      else if (k === 'content') { Prefs.set('gifContent', v); this.segs.length = 0; if (v === 'nssfw') this.autoDropbox(true); }
      else if (k === 'hold') { const it = this.items.find((i) => i.id === this.shownId); if (it) { const m = { ...(Prefs.get('gifHold') || {}) }; if (v === 'auto') delete m[it.id]; else m[it.id] = Number(v); Prefs.set('gifHold', m); this.segs.length = 0; } }
      else if (k === 'loop') { const it = this.items.find((i) => i.id === this.shownId); if (it) { this.setLoopOf(it, v === 'auto' ? null : Number(v)); this.loops.delete(it.id); } }
      this.fillPanel(); this.onChange();
    });
    panel.addEventListener('click', (e) => {
      const a = e.target.dataset.act;
      if (a === 'local') this.addLocal();
      if (a === 'dbx') this.addDropbox();
      if (a === 'dbxforget') { Prefs.set('clipsLink', null); Prefs.set('clipsAuto', false); this.fillPanel(); toast('Dropbox link forgotten (the clips stay on this device)'); }
      if (a === 'pick') q('files').click();
      if (a === 'folder') q('dir').click();
      if (a === 'remove') this.remove(this.mine.find((i) => i.id === this.shownId));
      if (a === 'home') { Prefs.set('gifPos', null); Prefs.set('gifSize', 1); this.fillPanel(); this.onChange(); }
    });

    box.addEventListener('pointerdown', (e) => {
      const r = box.getBoundingClientRect(), s = this.sheetEl.getBoundingClientRect();
      this.held = { dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), s };
      try { box.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.preventDefault(); this.onChange();
    });
    box.addEventListener('pointermove', (e) => {
      const h = this.held;
      if (!h) return;
      Prefs.set('gifPos', { x: clamp((e.clientX - h.dx - h.s.left) / h.s.width, 0.05, 0.95), y: clamp((e.clientY - h.dy - h.s.top) / h.s.height, 0.12, 0.95) });
      this.onChange();
    });
    const drop = () => { if (this.held) { this.held = null; this.onChange(); } };
    box.addEventListener('pointerup', drop);
    box.addEventListener('pointercancel', drop);
    box.addEventListener('dragover', (e) => e.preventDefault());
    box.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); this.add([...e.dataTransfer.files]); });
    this.fillPanel();
  }

  fillPanel() {
    const q = this.q, options = (el, pairs) => el.replaceChildren(...pairs.map(([v, t]) => Object.assign(document.createElement('option'), { value: v, textContent: t })));
    const list = this.allowed;
    options(q('cur'), list.length ? list.map((i) => [i.id, i.name.replace(/\.(gif|mp4|webm|mov|m4v)$/i, '')]) : [['', this.contentMode === 'nssfw' ? 'no NSSFW clips here yet' : 'none yet']]);
    const cur = list.find((i) => i.id === Prefs.get('gifCur')) || list[0];
    q('cur').value = cur?.id || '';
    q('switch').value = String(Prefs.get('gifSwitch') ?? 16);
    q('feel').value = Prefs.get('gifFeel') || 'even';
    q('shift').value = String(Prefs.get('gifShift') || 0);
    q('nudge').value = String(Prefs.get('beatNudge') || 0);
    q('size').value = String(Prefs.get('gifSize') || 1);
    q('bounce').checked = Prefs.get('gifBounce') !== false;
    q('mix').checked = Prefs.get('gifMix') !== false;
    q('bg').checked = Prefs.get('gifBg') !== false;
    q('shuffle').checked = Prefs.get('gifShuffle') !== false;
    q('black').value = Prefs.get('gifBlack') || 'cuts';
    q('fx').value = Prefs.get('gifFx') || 'full';
    q('slow').value = Prefs.get('gifSlow') || 'marked';
    q('dbxmode').value = this.dbxMode; this.showDbx();
    q('mother').value = Prefs.get('gifMother') === 'off' ? 'off' : 'on';
    q('hq').checked = Prefs.get('gifHq') === true;
    q('beat').value = Prefs.get('gifBeat') || 'soft';
    q('glass').checked = Prefs.get('gifGlass') !== false; q('glow').checked = Prefs.get('gifGlow') !== false; q('fill').value = Prefs.get('gifFill') === 'off' ? 'off' : 'on'; q('walk').value = Prefs.get('gifWalk') === 'off' ? 'off' : 'on';
    q('shape').value = Prefs.get('gifShape') || 'heart'; q('jbars').checked = Prefs.get('gifBars') !== false;
    q('light').value = this.light ? 'on' : 'off'; q('shot').value = Prefs.get('gifShot') || 'bar';
    q('grade').checked = Prefs.get('gifGrade') !== false;
    q('content').value = this.contentMode;
    this.panel.querySelector('[data-act=dbxforget]').hidden = !Prefs.get('clipsLink');
    const local = this.panel.querySelector('[data-act=local]'); local.hidden = !(this.localClips || []).some((f) => !this.items.some((i) => i.name === f.file && i.blob?.size === f.size));
    const shown = this.items.find((i) => i.id === this.shownId) || cur;
    options(q('loop'), [['auto', 'Auto (fits the tempo)'], ...LOOP_CHOICES.map((c) => [String(c), c < 1 ? 'half a beat' : c === 1 ? '1 beat' : `${c} beats`])]);
    q('loop').value = shown && this.loopOf(shown) ? String(this.loopOf(shown)) : 'auto';
    options(q('hold'), [['auto', 'for as long as suits it'], ...[1, 2, 3, 4, 6, 8, 12, 16, 32].map((n) => [String(n), n === 1 ? '1 bar' : `${n} bars`])]);
    q('hold').value = shown && (Prefs.get('gifHold') || {})[shown.id] ? String((Prefs.get('gifHold') || {})[shown.id]) : 'auto';
    this.panel.querySelector('[data-act=remove]').hidden = !shown || !!shown.builtin;               // the GIFs that come with the site stay
    this.panel.querySelector('.dancer-acts').hidden = false;
  }

  // ---------- the GIFs ----------
  async add(files, { quiet = false } = {}) {
    const isVideo = (f) => /^video\//i.test(f.type) || /\.(mp4|webm|mov|m4v)$/i.test(f.name);
    const gifs = files.filter((f) => /gif$/i.test(f.type) || /\.gif$/i.test(f.name) || isVideo(f));
    if (!gifs.length) { toast('Pick GIF or video files'); return; }
    let added = 0, bad = 0;
    for (const f of gifs) {
      if (this.items.some((i) => i.name === f.name && i.blob?.size === f.size)) continue;
      try {
        const rec = { id: (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`), name: f.name, blob: f, loop: null, added: Date.now() + added };
        let probe;
        if (isVideo(f)) {                                                // a video: its rhythm comes from the clip lab (by file name), or is found now
          rec.kind = 'video';
          const known = await this.sidecarOf(f.name);
          if (known && (known.size === f.size || sameClip(known, f.size, await this.durationOf(f)))) rec.clip = known;
          else { toast('Reading the clip…', 1800); rec.clip = await (await import('./clipscan.js')).analyseClip({ src: f, file: f.name, size: f.size }); }
          probe = quiet && known ? null : await readVideoLoop(f, clipRhythm(rec.clip));
        } else probe = await readGif(f);                                 // is it a GIF this can read? (the same work is kept for playing it)
        if (!quiet) { this.cache.set(rec.id, probe); this.trim(); }
        const old = rec.kind === 'video' ? this.mine.find((i) => i.kind === 'video' && i.name === f.name) : null;       // the same clip again (a smaller copy of it): it takes the old one's place
        this.mine.push(rec); added++;
        await putOne(rec).catch((e) => { this.lastAddError = 'could not be saved on this device: ' + (e?.message || e); toast('It could not be saved: it is gone after a reload'); });
        if (old) { this.mine = this.mine.filter((i) => i !== old); this.cache.delete(old.id); await delOne(old.id).catch(() => {}); if (Prefs.get('gifCur') === old.id) Prefs.set('gifCur', rec.id); }
        if (!Prefs.get('gifCur') || !this.items.some((i) => i.id === Prefs.get('gifCur'))) Prefs.set('gifCur', rec.id);
      } catch (e) { bad++; this.lastAddError = e?.message || String(e); }
    }
    if (quiet) return;
    this.fillPanel(); this.onChange();
    toast(added ? `${added} clip${added > 1 ? 's' : ''} added${bad ? `, ${bad} could not be read` : ''}` : bad ? 'That file could not be read' : 'They are already here');
    if (added && !this.on) this.setOn(true);
  }
  async remove(item) {
    if (!item) return;
    this.mine = this.mine.filter((i) => i !== item); this.cache.delete(item.id);
    await delOne(item.id).catch(() => {}); dropSheet(item.id);
    if (Prefs.get('gifCur') === item.id) Prefs.set('gifCur', this.items[0]?.id || '');
    this.dropLayers(item.id);
    this.shownId = null; this.live = this.out = null; this.fillPanel(); this.onChange();
  }
  trim() {
    while (this.cache.size > (this.light ? 2 : KEEP)) {
      const [k, v] = this.cache.entries().next().value; this.cache.delete(k);
      if (v && !(v instanceof Promise)) setTimeout(() => { if (this.live?.gif !== v && this.out?.gif !== v && ![...this.cache.values()].includes(v)) freeFrames(v); }, 4000);      // the memory of its pictures back, once nothing shows them
    }
  }
  /** The small pictures of a video clip: from the sheet kept on this device when there is one (one image to decode), else the clip is played through once (5 to 14 seconds of
   *  decoding, one clip at a time, never two) and the sheet is kept for next time. */
  async readClip(item, blob) {
    const r = clipRhythm(item.clip), key = sheetKey(r, blob.size, this.light);
    try { const hit = await loadSheet(item.id, key); if (hit) return hit; } catch { /* read it again */ }
    if (!this.light) { try { const small = await loadSheet(item.id, sheetKey(r, blob.size, true)); if (small) return small; } catch { /* read it */ } }      // the ready-made small sheet is better than a play-through that drops pictures
    const g = await this.queued(() => readVideoLoop(blob, r, this.light ? { maxSide: 240, maxFrames: 100, maxFps: 20 } : undefined));
    saveSheet(item.id, key, g).catch(() => {});
    return g;
  }
  /** one video is played through at a time (each one is a decoder in memory) */
  queued(job) { const p = (this.readQ || Promise.resolve()).catch(() => {}).then(job); this.readQ = p; return p; }
  /** In the background, once it is quiet: every clip that has no sheet yet is played through (one at a time, a pause between) and its sheet kept, so that no clip has to be
   *  played through while the song is on. Shows how far it is in the line under Clips from Dropbox. */
  async prepare() {
    if (this.preparing) return; this.preparing = true;
    try {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(3000); await this.sheetsP;                                                // the sheets that come ready-made first: only what is still missing is played through here
      for (let guard = 0; guard < 400; guard++) {
        await wait(guard ? 1500 : 12000);
        if (document.hidden || Prefs.get('saveData')) continue;
        const todo = [];
        for (const it of this.items) if (it.kind === 'video' && it.clip && it.blob && !(await hasSheet(it.id, sheetKey(clipRhythm(it.clip), it.blob.size, this.light))) && !(await hasSheet(it.id, sheetKey(clipRhythm(it.clip), it.blob.size, true)))) todo.push(it);
        this.dbx.prep = todo.length ? `getting ${todo.length} clip${todo.length > 1 ? 's' : ''} ready to play` : ''; this.showDbx();
        if (!todo.length) break;
        if ([...this.cache.values()].some((v) => v instanceof Promise)) continue;                  // a clip is being read for the song right now: it goes first
        const it = todo[0]; try { await this.readClip(it, it.blob).then((g) => freeFrames(g)); } catch { /* next time */ }
      }
    } finally { this.preparing = false; this.dbx.prep = ''; this.showDbx(); }
  }
  /** the decoded GIF, or null while it is being read (and it is asked for) */
  get(item) {
    const hit = this.cache.get(item.id);
    if (hit && !(hit instanceof Promise)) { this.cache.delete(item.id); this.cache.set(item.id, hit); return hit; }   // most recently used last
    if (!hit && performance.now() - (this.missed.get(item.id) ?? -1e9) > 20000) {
      const p = (item.kind === 'video' ? (item.blob ? Promise.resolve(item.blob) : fetch(item.url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then((b) => { item.blob = new Blob([b], { type: 'video/mp4' }); return item.blob; })).then((b) => this.readClip(item, b)) : item.blob ? readGif(item.blob) : fetch(item.url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(readGif)).then((g) => { this.missed.delete(item.id); this.cache.set(item.id, g); this.trim(); this.onChange(); }).catch(() => { this.cache.delete(item.id); if (!this.missed.has(item.id)) toast(`${item.name} could not be read`); this.missed.set(item.id, performance.now()); });
      this.cache.set(item.id, p);
    }
    return null;
  }

  // ---------- time ----------
  /** where the music is, in beats from the first bar line (null: nothing is playing) */
  beat() {
    const st = this.stage, t = st.track;
    if (!t || !this.player.playing || !st.isCurrent) return null;
    const sec = this.player.heardTime, m = t.mix;
    if (m?.bpm) { const g = gridAt(m, sec, st.duration); return { b: (sec - g.o) / g.P, P: g.P }; }
    const bpm = st.disco.bpm || t.bpm;
    return bpm ? { b: ((sec - (t.beatOffset || 0)) * bpm) / 60, P: 60 / bpm } : { b: sec * 2, P: 0.5 };
  }
  /** beats per loop for this GIF: yours, or the one that suits the tempo (and stays put while the tempo only wobbles) */
  loopFor(item, gif, P) {
    if (this.loopOf(item)) return this.loopOf(item);
    const l = this.loops.get(item.id);
    if (l && Math.abs(P / l.P - 1) < 0.06) return l.beats;
    const beats = pickLoopBeats(gif.totalMs, P);
    this.loops.set(item.id, { P, beats });
    return beats;
  }

  // ---------- drawing ----------
  /** the frame this GIF shows at this moment of the song, and the loop it was cut into */
  pose(item, gif, at, rev = false) {
    const rhythm = item.clip && gif.t0 !== undefined ? clipRhythm(item.clip) : null;
    if (rhythm) return this.poseRhythm(item, gif, rhythm, at, rev);
    if (!at) return { frame: suggestMarks(gif.frames.length, 1, gif.motion)[0] || 0 };       // nothing playing: the GIF waits on its best frame
    const loop = this.loopFor(item, gif, at.P);
    let marks = gif.marks.get(loop);
    if (!marks) { marks = suggestMarks(gif.frames.length, Math.max(1, Math.round(loop)), gif.motion); gif.marks.set(loop, marks); }
    const u = phaseAt(at.b, loop, marks.length, Prefs.get('gifShift') || 0);
    return { frame: frameAt(marks, gif.cum, u, FEELS[Prefs.get('gifFeel')] || FEELS.even), loop, marks };
  }
  /** A video clip with a rhythm (js/clipgrid.js): the loop is spread over whole beats of the song so that its hits (the grid of the clip) fall on
   *  the beats: the clip's own time runs through the loop in step with the song's beat position. */
  /** the player of a clip's own video (sharp, for the backdrop); at most three are kept */
  layerFor(item) {
    let l = this.layers.get(item.id);
    if (l) this.layers.delete(item.id);
    else l = new VideoLayer(item.blob);
    this.layers.set(item.id, l);
    while (this.layers.size > 3) { const [k, v] = this.layers.entries().next().value; v.dispose(); this.layers.delete(k); }
    return l;
  }
  dropLayers(id = null) {
    for (const [k, v] of [...this.layers]) if (id == null || k === id) { v.dispose(); this.layers.delete(k); }
  }
  /** a clip whose last picture is (nearly) its first: the jump back of its loop is not seen */
  seamless(item) {
    const e = item.clip?.loopEdges || item.clip?.edges;
    return !!e && joinScore(e.last, e.first) >= 0.85;
  }
  /** the clip's rhythm with its loop trimmed to the cuts at its ends (see trimLoop), so that a cut inside the clip and the jump back do not come right after each other */
  trimmed(item, r) {
    const cuts = item.clip?.picture?.cuts;
    if (!cuts?.length) return r;
    const off = item.clip.cutOffset || 0, own = cutModeOf(cuts, r, item.clip.cutMode, off) === 'own', key = `${r.in}|${r.out}|${r.grid.start}|${r.grid.period}|${r.grid.every}|${r.anchors?.length || 0}|${cuts.length}|${cuts.reduce((s, c) => s + c.t, 0)}|${own}|${off}`;
    let e = this.trimCache.get(item.id);
    if (!e || e.key !== key) { e = { key, val: trimLoop(cuts, r, { free: own, offset: off }) }; this.trimCache.set(item.id, e); }
    return e.val;
  }
  /** the parts a clip is made of (cut on the beat grid), or null when it is one piece */
  partsOf(item, r, L = 0) {
    const c = item.clip;
    if (!c?.picture?.cuts?.length || Prefs.get('gifShuffle') === false) return null;
    const off = c.cutOffset || 0, own = cutModeOf(c.picture.cuts, r, c.cutMode, off) === 'own', key = `${r.in}|${r.out}|${r.grid.start}|${r.grid.period}|${r.grid.every}|${r.anchors?.length || 0}|${c.picture.cuts.length}|${c.picture.cuts.reduce((s, k) => s + k.t, 0)}|${own}|${off}`;
    let e = this.partsCache.get(item.id);
    if (!e || e.key !== key) { e = { key, val: own ? segmentsFree(c.picture.cuts, r) : segmentsOf(c.picture.cuts, r, { offset: off }) }; this.partsCache.set(item.id, e); }
    const raw = e.val.segments.length > 1 ? e.val : null;
    if (!raw || !L || !this.minShot) return raw;
    const pk = L + '|' + this.minShot;                                                    // shots of at least a bar, every cut on beat 1 (see phrases)
    if (e.ph?.key !== pk) e.ph = { key: pk, val: phrases(raw, L, { min: this.minShot }) };
    return e.ph.val;
  }
  poseRhythm(item, gif, r0, at, rev = false) {
    const r = this.trimmed(item, r0);
    const hits = hitTimes(r), first = hits[0] ?? r.in, last = gif.frames.length - 1;
    if (!at) return { frame: clamp(frameAtMs(gif.cum, first - gif.t0), 0, last) };
    const fit = fitLoop(r, at.P * 1000, this.slowOf(item)), L = this.loopOf(item) || fit.songBeats;
    const parts = this.partsOf(item, r, L), u0 = parts || r.anchors?.length ? 0 : (first - r.in) / Math.max(1, r.out - r.in);
    const x = (at.b - (Prefs.get('gifShift') || 0)) / L + u0, pass = Math.floor(x), u = x - pass;
    let tClip;
    let black = 0, since = null;                                        // since: song beats since the last cut (the join of two parts, or the jump back of the loop)
    if (parts) {                                                       // each time through the loop the parts come in another order, and a blink of black hides the join
      const k = parts.segments.length, order = arrangement(k, rankOfPass(k, pass)), pos = u * parts.total, gap = (blackBeats(at.P) * parts.total) / L;
      tClip = clipTimeIn(parts.segments, order, pos);
      let acc = 0; for (const i of order) { const nb = parts.segments[i].beats; if (pos >= acc && pos < acc + nb) { since = ((pos - acc) * L) / parts.total; if (pos < acc + gap) black = 1; break; } acc += nb; }
    } else {
      tClip = clipTimeAt(r, u);
      if (!this.seamless(item)) { since = u * L; if (since < blackBeats(at.P)) black = 1; }        // a loop that does not join itself: the jump back is a cut as well
    }
    if (rev) tClip = clamp(r.in + r.out - tClip, r.in, r.out);                              // backwards: the loop mirrored in time about its middle (its hits fall on the beats again when the loop is a whole number of beats)
    const msPerBeat = parts ? (parts.clipMs ?? parts.total * r.grid.period) / L : (r.out - (r.anchors?.length ? r.in : r.in)) / L;          // ms of the clip that go by in one beat of the song
    return { frame: clamp(frameAtMs(gif.cum, tClip - gif.t0), 0, last), loop: L, marks: hits, rhythm: r, speed: fit.speed, black, since, t: tClip, rate: msPerBeat / (at.P * 1000), msPerBeat };
  }
  /** one GIF's frame on one canvas (only redrawn when something changed) */
  paint(c, item, gif, frame, w, h) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const cw = Math.max(1, Math.round(Math.min(gif.w, w * dpr, (h * dpr * gif.w) / gif.h))), ch = Math.max(1, Math.round((cw * gif.h) / gif.w));
    let dirty = c._id !== item.id || c._f !== frame;
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; dirty = true; }
    if (dirty) {
      const g = c.getContext('2d');
      g.clearRect(0, 0, cw, ch); g.imageSmoothingQuality = 'high'; g.drawImage(gif.frames[frame], 0, 0, cw, ch);
      c._id = item.id; c._f = frame;
    }
    c.classList.toggle('solid', gif.solid);
  }
  /** what is read ahead: the GIF the song comes to next is decoded long before its bar line, the one after it is only fetched (the
   *  service worker keeps it, so that is free later). Nothing is announced: a GIF that is not ready yet simply is not shown yet. */
  readAhead(at, want) {
    const every = Number(Prefs.get('gifSwitch')) || 0;
    if (!at || !want || !every || this.items.length < 2 || Prefs.get('saveData')) return;
    const next = this.current(at.b + 32);
    if (!next || next === want) return;
    this.get(next);
    const after = this.current(at.b + 32 + 4 * every);
    if (after && after !== next && after !== want && !after.blob && !this.warm.has(after.id)) {
      this.warm.add(after.id);
      fetch(after.url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).catch(() => this.warm.delete(after.id));
    }
  }
  draw(now = performance.now()) {
    if (!this.shown) return;
    const at = this.beat();
    if (at) this.songBeatMs = at.P * 1000;
    const dsc = this.stage.disco;
    if (dsc?.bands?.length) {                                         // how loud the song is now, slowly: what pace of clip it asks for
      let m = 0; for (const v of dsc.bands) m += v; m /= dsc.bands.length;
      const dt = Math.min(0.1, (now - (this.eT || now)) / 1000); this.eT = now;
      this.energy += (clamp(m * 2.2, 0, 1) - this.energy) * Math.min(1, dt / 3);
    }
    const seg = this.segAt(at?.b), want = seg?.item || null, segBeat = seg?.bar != null ? seg.bar * 4 : null;
    if (want) (this.slowSeg ||= new Map()).set(want.id, seg.slow);                  // half speed or not for the stretch that plays now
    const gif = want ? this.get(want) : null;                       // null while it is still being read (it is asked for)
    this.empty.hidden = !!want;
    if (!want) this.live = this.out = null;
    else if (gif && this.live?.item.id !== want.id) { this.out = this.live; this.live = { item: want, gif, s: segBeat, mode: seg?.mode || 'normal' }; this.t0 = now; this.tDur = (Prefs.get('gifBlack') || 'cuts') === 'off' ? transitionFor(want, this.energy).ms : 1; }   // the old one stays up until the new one is ready
    else if (gif) { this.live.gif = gif; this.live.s = segBeat; this.live.mode = seg?.mode || 'normal'; }
    this.readAhead(at, want);
    const live = this.live, atOf = (l) => (at && l.s != null ? { b: at.b - l.s, P: at.P } : at);      // time counted from the bar line the clip came in on
    // the change from one GIF to the next: the old one shrinks away while the new one grows in, in half a second
    const T = clamp((now - this.t0) / this.tDur, 0, 1), ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
    if (this.out && T >= 1) this.out = null;
    const out = this.out, inP = live ? (out ? ease((T - 0.2) / 0.8) : ease(T / 0.6)) : 0, outP = out ? ease(T / 0.55) : 1;

    // where and how big
    const s = this.sheetEl, W = s.clientWidth, H = s.clientHeight, full = s.classList.contains('immersive');
    const edge = (qs, side) => { const el = document.querySelector(qs); return el ? el.getBoundingClientRect()[side] - s.getBoundingClientRect().top : null; };
    const top = full ? H * 0.08 : edge('#sheet .disco-btns', 'bottom') || 120, floor = full ? H * 0.9 : edge('#sheet .sheet-info', 'top') ?? H * 0.55;
    const rIn = live ? live.gif.w / live.gif.h : 1, ratio = out ? rIn * ease(T / 0.8) + (out.gif.w / out.gif.h) * (1 - ease(T / 0.8)) : rIn, size = Prefs.get('gifSize') || 1;
    let h = clamp((floor - top) * 0.62, 110, full ? 460 : 340) * size, w = h * ratio;
    if (w > W * 0.62) { w = W * 0.62; h = w / ratio; }
    const pos = Prefs.get('gifPos'), withDancer = Prefs.get('dancer') === true;
    const x = pos ? pos.x * W : withDancer ? W * 0.24 : W / 2, y = pos ? pos.y * H : top + (floor - top) * (full ? 0.5 : 0.52);

    // the frames
    let pulse = 0, blk = 0, fx = null, sharp = null;
    const blackMode = Prefs.get('gifBlack') || 'cuts', gb = at ? blackBeats(at.P) : 0.25;
    if (live) {
      const p = this.pose(live.item, live.gif, atOf(live), live.mode === 'reverse');
      if (blackMode !== 'off') {
        if (p.black) blk = 1;                                                                                    // the join of two parts of a clip
        if (at && live.s != null && at.b >= live.s && at.b - live.s < gb) blk = 1;                               // a new clip comes in after a blink of black
        if (blackMode === 'beat2' && at && Math.floor(at.b) % 2 === 0 && at.b - Math.floor(at.b) < gb) blk = 1;  // on every second beat
      }
      if (at) {
        pulse = Prefs.get('gifBounce') !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches ? spring((((at.b % 1) + 1) % 1) * at.P) : 0;
        if (this.shownId !== live.item.id || now - (this.infoAt || 0) > 800) { this.infoAt = now; this.info(live.item, live.gif, p.loop, p.marks, at.P); }
      }
      this.paint(this.canvas, live.item, live.gif, p.frame, w, h);
      if (Prefs.get('gifBg') !== false && Prefs.get('gifHq') === true && !this.light && live.mode !== 'reverse' && live.item.clip && live.item.blob && at && p.t != null) {
        const base = atOf(live), it = live.item, r0 = clipRhythm(it.clip);
        sharp = this.layerFor(it);
        sharp.update((d) => this.poseRhythm(it, live.gif, r0, { b: base.b + d, P: base.P }).t, p.rate, p.msPerBeat);
      }
      const fxMode = Prefs.get('gifFx') || 'full';
      let since = at && live.s != null ? at.b - live.s : null;
      if (p.since != null) since = since == null || since < 0 ? p.since : Math.min(since, p.since);
      const prog = fxMode !== 'off' && at ? fxProgress(since, at.P) : null;
      if (prog != null) {
        const idx = Math.floor(at.b - since), seed = idx * 31 + [...live.item.id].reduce((a, c) => a + c.charCodeAt(0), 0);
        fx = { kind: pickFx(seed, 0.6 * (live.item.clip?.pace ?? 0.3) + 0.4 * this.energy, this.lastFx), p: prog, level: fxMode === 'subtle' ? 0.55 : 1, seed: seed % 997 };
        this.lastFx = fx.kind;
      }
    }
    if (out) this.paint(this.canvasOut, out.item, out.gif, this.pose(out.item, out.gif, atOf(out), out.mode === 'reverse').frame, w, h);
    const box = this.box.style;
    box.width = `${Math.round(w)}px`; box.height = `${Math.round(h)}px`;
    box.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h / 2)}px) scale(${(1 + 0.035 * pulse).toFixed(3)})`;
    const bgMode = Prefs.get('gifBg') !== false && !!live?.item.clip;          // video clips fill the backdrop in place of the cover; plain GIFs stay on the floor
    box.opacity = live ? (blk ? '0' : '1') : '0'; box.visibility = bgMode ? 'hidden' : '';
    if (!bgMode && live?.mode === 'mirror') box.transform += ' scaleX(-1)';
    box.filter = !bgMode && fx ? floatFilter(fx.kind, fx.p, fx.level) : '';
    if (bgMode && live) this.paintBackground(inP, !!out, blk, fx, sharp?.video || null, at, live.mode === 'mirror', out?.mode === 'mirror');
    else if (!bgMode && this.layers.size) this.dropLayers();
    this.canvas.style.opacity = inP.toFixed(3); this.canvas.style.transform = `scale(${(0.9 + 0.1 * inP).toFixed(3)})`;
    this.canvasOut.style.opacity = out ? (1 - outP).toFixed(3) : '0'; this.canvasOut.style.transform = `scale(${(1 - 0.1 * outP).toFixed(3)})`;
    if (live && this.shownId !== live.item.id) { this.shownId = live.item.id; this.fillPanel(); }
  }
/** the clip through reeded, frosted glass (strength 0.65): the strips are drawn at half size and scaled up smooth (which also softens the roughness of the small pictures), with a hair of blur where the browser can (not in light mode) */
  glassDraw(g, c, W, H, x0, y0, w, h) {
    const f = this.light ? 3 : 2, sw = Math.max(2, Math.round(W / f)), sh = Math.max(2, Math.round(H / f)), s = (this.glassC ||= document.createElement('canvas'));
    if (s.width !== sw || s.height !== sh) { s.width = sw; s.height = sh; }
    const sg = s.getContext('2d'); sg.clearRect(0, 0, sw, sh); sg.imageSmoothingQuality = 'high';
    drawReeded(sg, c, sw, sh, x0 / f, y0 / f, w / f, h / f, { t: performance.now() / 1000, strength: 0.65, light: this.light, lookH: H });
    g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    if (!this.light && 'filter' in g) g.filter = `blur(${Math.max(1.5, W / 320).toFixed(1)}px)`;
    g.drawImage(s, 0, 0, W, H);
    g.filter = 'none'; g.fillStyle = 'rgba(210,225,255,.045)'; g.fillRect(0, 0, W, H); g.restore();      // a faint cool veil: the glass itself
  }
/** a very subtle neon bloom: the picture shrunk to a few pixels, tinted pink, and added back over itself, smoothed by the scaling (cheap: no blur filter) */
  glow(g, W, H, neon = true, haze = false) {
    const gw = Math.max(8, Math.round(W / 16)), gh = Math.max(8, Math.round(H / 16)), s = (this.glowC ||= document.createElement('canvas'));
    if (s.width !== gw || s.height !== gh) { s.width = gw; s.height = gh; }
    const sg = s.getContext('2d'); sg.globalCompositeOperation = 'source-over'; sg.imageSmoothingQuality = 'medium'; sg.drawImage(g.canvas, 0, 0, gw, gh);
    if (haze) { g.save(); g.globalAlpha = 0.22; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, gw, gh, 0, 0, W, H); g.restore(); }      // the haze of the glass: the whole picture, very soft, laid faintly over itself
    if (!neon) return;
    sg.globalCompositeOperation = 'multiply'; sg.fillStyle = 'rgb(255,150,215)'; sg.fillRect(0, 0, gw, gh);
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.13; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, gw, gh, 0, 0, W, H); g.restore();
  }
  /** the clip fills the whole backdrop in place of the cover art (the bars and effects are drawn over it): cover-fitted, the old clip held while the new one fades in, and the same dark fades at the top and the bottom as the cover has */
  paintBackground(inP, hasOut, black = 0, fx = null, src = null, at = null, mirrorIn = false, mirrorOut = false) {
    const bg = this.stage.bg, g = bg.getContext('2d'), W = bg.width, H = bg.height;
    if (!W || !H) return;
    g.save(); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = this.light ? 'low' : 'high';
    const glass = Prefs.get('gifGlass') !== false;                                  // reeded glass over the clip: horizontal flutes, very subtle
    const cover = (c, a, flip) => { const cw = c.videoWidth || c.width, ch = c.videoHeight || c.height; if (!cw || !ch || a <= 0) return; const k = Math.max(W / cw, H / ch); g.globalAlpha = a; if (flip) { g.save(); g.translate(W, 0); g.scale(-1, 1); } if (glass) this.glassDraw(g, c, W, H, (W - cw * k) / 2, (H - ch * k) / 2, cw * k, ch * k); else g.drawImage(c, (W - cw * k) / 2, (H - ch * k) / 2, cw * k, ch * k); if (flip) g.restore(); };
    if (hasOut) cover(this.canvasOut, 1, mirrorOut);
    cover(src || this.canvas, hasOut ? inP : 1, mirrorIn);
    g.globalAlpha = 1;
    const neon = Prefs.get('gifGlow') !== false;
    if ((neon || glass) && !black) this.glow(g, W, H, neon, glass);
    if (black) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
    else if (fx) drawFx(g, fx.kind, fx.p, fx);                                       // the effect of the cut: a scan line, blinds, a glitch, a heartbeat...
    const sc = g.createLinearGradient(0, 0, 0, H);
    sc.addColorStop(0, 'rgba(0,0,0,.32)'); sc.addColorStop(0.14, 'rgba(0,0,0,0)'); sc.addColorStop(0.5, 'rgba(0,0,0,0)'); sc.addColorStop(0.74, 'rgba(0,0,0,.5)'); sc.addColorStop(1, 'rgba(0,0,0,.85)');
    g.fillStyle = sc; g.fillRect(0, 0, W, H);
    if (Prefs.get('gifGrade') !== false && (Prefs.get('gifFx') || 'full') !== 'off' && !this.light) neonGrade(g);      // dark violet corners, fine scan lines, a little pink from below
    const shapeSel = Prefs.get('gifShape') || 'heart', beatMode = (Prefs.get('gifBeat') || 'soft') !== 'off' ? (Prefs.get('gifBeat') || 'soft') : shapeSel !== 'none' ? 'rise' : 'off';      // with the layers off the rising things still rise
    if (at && !black && beatMode !== 'off') drawBeat(g, beatMode, at.b - (Prefs.get('gifShift') || 0), { level: 0.55 + 0.45 * Math.min(1, this.energy * 1.4), bands: this.stage.disco?.bands, shape: Prefs.get('gifShape') || 'heart', bars: Prefs.get('gifBars') !== false, light: this.light });   // hearts, rings, stars... that bounce with the beat
    g.restore();
  }
  info(item, gif, loop, marks, P) {
    { const el = this.q('credit'), text = item.credit ? 'Clip: ' + item.credit : ''; if (el && el.textContent !== text) el.textContent = text; }
    if (item.clip && gif.t0 !== undefined) {
      const r = this.trimmed(item, clipRhythm(item.clip)), f = fitLoop(r, P * 1000, this.slowOf(item)), text = `${Math.round(60000 / r.grid.period)} BPM clip (${r.source}) → ${Math.round(60 / P)} BPM song, ${f.speed.toFixed(2)}x speed${f.slow ? ' (half speed)' : ''}${(() => { const pt = this.partsOf(item, r, loop); return pt ? `, ${pt.segments.length} parts in ${orderCount(pt.segments.length)} orders` : ''; })()}, ${loop} beats, ${marks.length} hits`;
      const el = this.q('info'); if (el.textContent !== text) el.textContent = text; return;
    }
    const text = `${(gif.totalMs / 1000).toFixed(1)} s, ${gif.frames.length} frames → ${loop < 1 ? 'half a beat' : `${loop} beat${loop > 1 ? 's' : ''}`} = ${(loop * P).toFixed(2)} s at ${Math.round(60 / P)} BPM, ${marks.length} hit${marks.length > 1 ? 's' : ''}`;
    const el = this.q('info');
    if (el.textContent !== text) el.textContent = text;
  }
}
