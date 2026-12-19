// GIFs that dance to the song (Disco mode, the "GIF" button): like the GIFs under an Instagram comment that move with the music.
// You give it GIFs (they stay on this device, never uploaded); the one on screen is retimed to the song's beat grid, so its hits land on
// the beats and it follows every tempo change. How the frame is picked is in js/giftime.js, how a GIF is read in js/gifdecode.js.
import { Prefs } from './store.js';
import { gridAt } from './gridmap.js';
import { clamp, toast } from './util.js';
import { CONFIG } from './config.js';
import { decodeGif } from './gifdecode.js';
import { FEELS, LOOP_CHOICES, cumulative, motionOf, impactOf, pickLoopBeats, suggestMarks, frameAt, phaseAt } from './giftime.js';

const MAX_SIDE = 320;       // frames are kept at most this big (a dancing sticker is small), so a long GIF stays light on a phone
const MAX_FRAMES = 160;     // a longer GIF loses every other frame, again and again, until it fits (its timing is kept)
const KEEP = 3;             // decoded GIFs kept in memory
const DB = 'wavecloud-gifs', STORE = 'gifs';

// ---------- the GIFs on this device ----------
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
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

export class GifDancer {
  constructor({ stage, player, onChange }) {
    this.stage = stage; this.player = player; this.onChange = onChange;
    this.sheetEl = stage.sheetEl;
    this.builtin = []; this.mine = []; this.ready = false;      // builtin: the GIFs that come with the site (gifs/index.json); mine: the ones you added
    this.cache = new Map();           // id -> decoded GIF, or the promise of it
    this.loops = new Map();           // id -> { P, beats }: the loop length picked for this tempo (kept until the tempo moves by 6 %)
    this.live = null; this.out = null; this.t0 = 0;        // the GIF on the floor, the one that is leaving, and when the change began
    this.warm = new Set();            // GIFs that were fetched ahead of their turn
    this.shownFrame = -1; this.shownId = null; this.lastBox = '';
    this.button = document.getElementById('discoGif');
    this.gear = document.getElementById('discoGifSet');
    this.build();
    this.button.addEventListener('click', () => this.setOn(!this.on));
    this.gear.addEventListener('click', () => { this.panel.hidden = !this.panel.hidden; });
    listAll().then((all) => { this.mine = all.sort((a, b) => a.added - b.added); this.ready = true; this.fillPanel(); this.onChange(); }).catch(() => { this.ready = true; });
    this.loadBuiltin();
    this.sync();
  }

  /** every GIF there is: the ones that come with the site first, then yours */
  get items() { return [...this.builtin, ...this.mine]; }
  /** gifs/index.json lists the GIFs that ship with the site; each is only fetched when it is about to dance */
  async loadBuiltin() {
    try {
      const dir = new URL(CONFIG.gifsDir, document.baseURI), res = await fetch(new URL('index.json', dir), { cache: 'no-cache' });
      if (!res.ok) return;
      const list = (await res.json()).gifs || [];
      this.builtin = list.filter((g) => g && /^[\w.-]+\.gif$/i.test(g.file)).map((g) => ({ id: 'b:' + g.file, name: g.name || g.file, url: new URL(g.file, dir).href + '?v=' + (g.bytes || 0), bytes: g.bytes || 0, builtin: true }));
      this.fillPanel(); this.onChange();
      this.pruneStored(dir);
    } catch { /* no list: only your own GIFs */ }
  }
  /** sw.js keeps every GIF it has fetched for good; the copies of a GIF that was replaced or removed are dropped here */
  async pruneStored(dir) {
    try {
      const keep = new Set(this.builtin.map((i) => i.url)), c = await caches.open('wavecloud-media-v1');
      for (const r of await c.keys()) if (r.url.startsWith(dir.href) && /\.gif(\?|$)/i.test(r.url) && !keep.has(r.url)) await c.delete(r);
    } catch { /* ignore */ }
  }
  loopOf(item) { return item.builtin ? (Prefs.get('gifLoops') || {})[item.id] || null : item.loop; }
  setLoopOf(item, v) {
    if (!item.builtin) { item.loop = v; putOne(item).catch(() => {}); return; }
    const m = { ...(Prefs.get('gifLoops') || {}) };
    if (v) m[item.id] = v; else delete m[item.id];
    Prefs.set('gifLoops', m);
  }

  get on() { return Prefs.get('gif') === true; }
  get shown() { return this.on && this.stage.mode === 'disco'; }
  /** the GIF that is on the floor now: the one you picked, or (with auto-switch) the one the song's bar count calls for */
  current(b) {
    const items = this.items;
    if (!items.length) return null;
    const base = Math.max(0, items.findIndex((i) => i.id === Prefs.get('gifCur'))), every = Number(Prefs.get('gifSwitch')) || 0;
    if (!every || items.length < 2 || b == null) return items[base];
    return items[(((base + Math.floor(b / (4 * every))) % items.length) + items.length) % items.length];
  }

  setOn(on) {
    Prefs.set('gif', on);
    this.sync();
    if (on && !this.items.length) { this.panel.hidden = false; toast('Add some GIFs: they dance on the beat', 2400); }
    this.onChange();
  }
  sync() {
    this.button.classList.toggle('on', this.on);
    this.button.textContent = this.on ? 'GIF · on' : 'GIF · off';
    this.gear.hidden = !this.on;
    this.box.hidden = !this.shown;
    if (!this.shown) this.panel.hidden = true;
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
      <label>Switch <select data-k="switch"><option value="0">Stay on this one</option><option value="8">Every 8 bars</option><option value="16">Every 16 bars</option><option value="32">Every 32 bars</option></select></label>
      <label>One loop is <select data-k="loop"></select></label>
      <label>Feel <select data-k="feel"><option value="even">As it was drawn</option><option value="smooth">Lingers on the hits</option><option value="snap">Snaps through the hits</option></select></label>
      <label>Hits land <input data-k="shift" type="range" min="-0.5" max="0.5" step="0.05" title="Left: later. Right: earlier"></label>
      <label>Timing <input data-k="nudge" type="range" min="-250" max="250" step="10" title="Left: later. Right: earlier"></label>
      <label>Size <input data-k="size" type="range" min="0.4" max="1.8" step="0.05"></label>
      <label class="tick">Bounce on the beat <input data-k="bounce" type="checkbox"></label>
      <div class="dancer-acts">
        <button data-act="pick">Add GIFs…</button>
        <button data-act="folder">Add a folder…</button>
        <button data-act="remove">Remove this one</button>
        <button data-act="home">Reset place</button>
      </div>
      <small data-k="info"></small>
      <input data-k="files" type="file" accept="image/gif,.gif" multiple hidden>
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
      else return;
      this.onChange();
    });
    panel.addEventListener('change', (e) => {
      const k = e.target.dataset.k, v = e.target.value;
      if (k === 'files' || k === 'dir') { this.add([...e.target.files]); e.target.value = ''; return; }
      if (k === 'cur') { Prefs.set('gifCur', v); this.loops.clear(); }
      else if (k === 'switch') Prefs.set('gifSwitch', Number(v));
      else if (k === 'feel') Prefs.set('gifFeel', v);
      else if (k === 'loop') { const it = this.items.find((i) => i.id === this.shownId); if (it) { this.setLoopOf(it, v === 'auto' ? null : Number(v)); this.loops.delete(it.id); } }
      this.fillPanel(); this.onChange();
    });
    panel.addEventListener('click', (e) => {
      const a = e.target.dataset.act;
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
    options(q('cur'), this.items.length ? this.items.map((i) => [i.id, i.name.replace(/\.gif$/i, '')]) : [['', 'none yet']]);
    const cur = this.items.find((i) => i.id === Prefs.get('gifCur')) || this.items[0];
    q('cur').value = cur?.id || '';
    q('switch').value = String(Prefs.get('gifSwitch') ?? 16);
    q('feel').value = Prefs.get('gifFeel') || 'even';
    q('shift').value = String(Prefs.get('gifShift') || 0);
    q('nudge').value = String(Prefs.get('beatNudge') || 0);
    q('size').value = String(Prefs.get('gifSize') || 1);
    q('bounce').checked = Prefs.get('gifBounce') !== false;
    const shown = this.items.find((i) => i.id === this.shownId) || cur;
    options(q('loop'), [['auto', 'Auto (fits the tempo)'], ...LOOP_CHOICES.map((c) => [String(c), c < 1 ? 'half a beat' : c === 1 ? '1 beat' : `${c} beats`])]);
    q('loop').value = shown && this.loopOf(shown) ? String(this.loopOf(shown)) : 'auto';
    this.panel.querySelector('[data-act=remove]').hidden = !shown || !!shown.builtin;               // the GIFs that come with the site stay
    this.panel.querySelector('.dancer-acts').hidden = false;
  }

  // ---------- the GIFs ----------
  async add(files) {
    const gifs = files.filter((f) => /gif$/i.test(f.type) || /\.gif$/i.test(f.name));
    if (!gifs.length) { toast('Pick GIF files'); return; }
    let added = 0, bad = 0;
    for (const f of gifs) {
      if (this.items.some((i) => i.name === f.name && i.blob?.size === f.size)) continue;
      try {
        const rec = { id: (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`), name: f.name, blob: f, loop: null, added: Date.now() + added };
        const probe = await readGif(f);                                  // is it a GIF this can read? (the same work is kept for playing it)
        this.cache.set(rec.id, probe); this.trim();
        this.mine.push(rec); added++;
        await putOne(rec).catch(() => toast('It could not be saved: it is gone after a reload'));
        if (!Prefs.get('gifCur') || !this.items.some((i) => i.id === Prefs.get('gifCur'))) Prefs.set('gifCur', rec.id);
      } catch { bad++; }
    }
    this.fillPanel(); this.onChange();
    toast(added ? `${added} GIF${added > 1 ? 's' : ''} added${bad ? `, ${bad} could not be read` : ''}` : bad ? 'That GIF could not be read' : 'They are already here');
    if (added && !this.on) this.setOn(true);
  }
  async remove(item) {
    if (!item) return;
    this.mine = this.mine.filter((i) => i !== item); this.cache.delete(item.id);
    await delOne(item.id).catch(() => {});
    if (Prefs.get('gifCur') === item.id) Prefs.set('gifCur', this.items[0]?.id || '');
    this.shownId = null; this.live = this.out = null; this.fillPanel(); this.onChange();
  }
  trim() { while (this.cache.size > KEEP) this.cache.delete(this.cache.keys().next().value); }
  /** the decoded GIF, or null while it is being read (and it is asked for) */
  get(item) {
    const hit = this.cache.get(item.id);
    if (hit && !(hit instanceof Promise)) { this.cache.delete(item.id); this.cache.set(item.id, hit); return hit; }   // most recently used last
    if (!hit) {
      const p = (item.blob ? readGif(item.blob) : fetch(item.url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(readGif)).then((g) => { this.cache.set(item.id, g); this.trim(); this.onChange(); }).catch(() => { this.cache.delete(item.id); toast(`${item.name} could not be read`); });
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
  pose(item, gif, at) {
    if (!at) return { frame: suggestMarks(gif.frames.length, 1, gif.motion)[0] || 0 };       // nothing playing: the GIF waits on its best frame
    const loop = this.loopFor(item, gif, at.P);
    let marks = gif.marks.get(loop);
    if (!marks) { marks = suggestMarks(gif.frames.length, Math.max(1, Math.round(loop)), gif.motion); gif.marks.set(loop, marks); }
    const u = phaseAt(at.b, loop, marks.length, Prefs.get('gifShift') || 0);
    return { frame: frameAt(marks, gif.cum, u, FEELS[Prefs.get('gifFeel')] || FEELS.even), loop, marks };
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
      fetch(after.url).then((r) => r.blob()).catch(() => this.warm.delete(after.id));
    }
  }
  draw(now = performance.now()) {
    if (!this.shown) return;
    const at = this.beat(), want = this.current(at?.b);
    const gif = want ? this.get(want) : null;                       // null while it is still being read (it is asked for)
    this.empty.hidden = !!want;
    if (!want) this.live = this.out = null;
    else if (gif && this.live?.item.id !== want.id) { this.out = this.live; this.live = { item: want, gif }; this.t0 = now; }   // the old one stays up until the new one is ready
    else if (gif) this.live.gif = gif;
    this.readAhead(at, want);
    const live = this.live;
    // the change from one GIF to the next: the old one shrinks away while the new one grows in, in half a second
    const T = clamp((now - this.t0) / 520, 0, 1), ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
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
    let pulse = 0;
    if (live) {
      const p = this.pose(live.item, live.gif, at);
      if (at) {
        pulse = Prefs.get('gifBounce') !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches ? spring((((at.b % 1) + 1) % 1) * at.P) : 0;
        if (this.shownId !== live.item.id || now - (this.infoAt || 0) > 800) { this.infoAt = now; this.info(live.item, live.gif, p.loop, p.marks, at.P); }
      }
      this.paint(this.canvas, live.item, live.gif, p.frame, w, h);
    }
    if (out) this.paint(this.canvasOut, out.item, out.gif, this.pose(out.item, out.gif, at).frame, w, h);
    const box = this.box.style;
    box.width = `${Math.round(w)}px`; box.height = `${Math.round(h)}px`;
    box.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h / 2)}px) scale(${(1 + 0.035 * pulse).toFixed(3)})`;
    box.opacity = live ? '1' : '0';
    this.canvas.style.opacity = inP.toFixed(3); this.canvas.style.transform = `scale(${(0.9 + 0.1 * inP).toFixed(3)})`;
    this.canvasOut.style.opacity = out ? (1 - outP).toFixed(3) : '0'; this.canvasOut.style.transform = `scale(${(1 - 0.1 * outP).toFixed(3)})`;
    if (live && this.shownId !== live.item.id) { this.shownId = live.item.id; this.fillPanel(); }
  }
  info(item, gif, loop, marks, P) {
    const text = `${(gif.totalMs / 1000).toFixed(1)} s, ${gif.frames.length} frames → ${loop < 1 ? 'half a beat' : `${loop} beat${loop > 1 ? 's' : ''}`} = ${(loop * P).toFixed(2)} s at ${Math.round(60 / P)} BPM, ${marks.length} hit${marks.length > 1 ? 's' : ''}`;
    const el = this.q('info');
    if (el.textContent !== text) el.textContent = text;
  }
}
