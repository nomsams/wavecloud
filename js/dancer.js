// The dancer in the full player (Disco), after FAOSDance (github.com/DeflatedPickle/FAOSDance, MIT): she dances on the beat grid of
// the song, can be dragged anywhere, has a floor reflection, and can be swapped for your own sprite sheet.
import { Prefs } from './store.js';
import { gridAt } from './gridmap.js';
import { getAccent } from './waveform.js';
import { clamp, toast } from './util.js';
import { MOVES, POOLS, SLOW, SPECIALS, INTENSITY, HIT_BEATS, DROPS, STUNTS, buildUp, bounceOf, poseOf, idlePose, heldPose, mix } from './dancemoves.js';
import { readMood, fromSections, dropsOf, fallsOf, phrases } from './dancemood.js';
import { drawDancer, skeleton, muzzleOf } from './dancerig.js';
import { drawPortalScene } from './dancefx.js';
import { CHAN } from './dancechan.js';
import { Cloth } from './dancecloth.js';
import { CLASSIC } from './dancefig.js';
import { drawStage, STAGE_STYLES, SEE, stackOf } from './dancestage.js';
import { COLS, stored, store, forget, readImage, guessRows, recolour, isOpaque, keyOut, cutPoses } from './dancesheet.js';

const CARAMELL = ['caramell', 'bunny', 'clapfling', 'flail'];        // these bring the party stage with them
const CHARACTERS = { anime: CHAN, classic: CLASSIC };    // a new character goes here (the shape is described in js/dancerig.js)
const BLOCK = 8;                 // your own sheet changes row every 8 beats
const FIG_H = 330, FIG_W = 280;  // the box the built-in dancer is sized and placed by (feet 10 units above its bottom)
// what she is drawn on, in the same units: pigtails, flung arms and jumps reach well past that box and must not be cut off
const ART_W = 430, ART_UP = 400, ART_H = 416;
const REFLECT = 0.3;             // how much of her the floor shows

export class Dancer {
  constructor({ stage, player, onChange }) {
    this.stage = stage; this.player = player; this.onChange = onChange;
    this.sheetEl = stage.sheetEl;
    this.own = null; this.held = null; this.tail = 0; this.lastDraw = 0; this.cloth = new Cloth();
    this.move = null; this.from = null; this.since = 0; this.lastPose = null; this.party = 0; this.bounce = 0; this.drop = null; this.plan = null; this.asked = 0; this.span = null;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.button = document.getElementById('discoDance');
    this.gear = document.getElementById('discoDanceSet');
    this.build();
    this.button.addEventListener('click', () => this.setOn(!this.on));
    this.gear.addEventListener('click', () => { this.panel.hidden = !this.panel.hidden; });
    stored().then((rec) => rec && this.use(rec)).catch(() => {});
    this.sync();
  }

  get on() { return Prefs.get('dancer') === true; }
  /** a key of CHARACTERS ('anime' is the standard), or 'own' once you loaded a sheet */
  get look() { const p = Prefs.get('dancerLook'); return Object.hasOwn(CHARACTERS, p) ? p : this.own ? 'own' : 'anime'; }
  /** your sheet, when it is the one she wears */
  get sheet() { return this.look === 'own' ? this.own : null; }
  lookOptions() { return [...Object.entries(CHARACTERS).map(([id, ch]) => [id, ch.name]), ...(this.own ? [['own', 'My sprite sheet']] : [])]; }
  setLook(v) {
    Prefs.set('dancerLook', v);
    Prefs.set('dancerMove', 'auto');
    this.fillPanel();
    this.onChange();
  }
  get shown() { return this.on && this.stage.mode === 'disco'; }
  setOn(on) {
    Prefs.set('dancer', on);
    if (!on) this.panel.hidden = true;
    this.sync();
    this.onChange();
    if (on) toast('Drag her anywhere. The ⚙ button has her moves.', 2200);
  }
  sync() {
    this.button.classList.toggle('on', this.on);
    this.button.textContent = this.on ? 'Dancer · on' : 'Dancer · off';
    this.gear.hidden = !this.on;
    this.box.hidden = !this.shown;
    this.stageEl.hidden = !this.shown;
    if (!this.shown) this.fxEl.hidden = true;
    if (!this.shown) { this.party = 0; this.bounce = 0; }
    if (!this.shown) this.panel.hidden = true;
  }

  // ---------- markup ----------
  build() {
    const box = this.box = document.createElement('div');
    box.className = 'dancer'; box.hidden = true; box.title = 'Drag to move';
    this.canvas = document.createElement('canvas');
    const grip = document.createElement('div');                      // only her body takes the finger, not the reflection or the air beside her
    grip.className = 'grip';
    box.append(this.canvas, grip);
    this.stageEl = document.createElement('canvas');                // the party stage, behind her
    this.stageEl.className = 'dancer-stage'; this.stageEl.hidden = true;
    this.buffer = document.createElement('canvas');
    this.fxEl = document.createElement('canvas');                   // the portals, over the whole player
    this.fxEl.className = 'dancer-fx'; this.fxEl.hidden = true;
    const panel = this.panel = document.createElement('div');
    panel.className = 'dancer-panel'; panel.hidden = true;
    panel.innerHTML = `
      <label>Look <select data-k="look"></select></label>
      <label>Move <select data-k="move"></select></label>
      <label>Party stage <select data-k="stage"><option value="auto">In drops and Caramell moves</option><option value="on">Always</option><option value="off">Off</option></select></label>
      <label class="tick" title="Off: only the party stage and the effects stay (with the party stage on Auto it then stays on all the time)">Show the dancer <input data-k="figure" type="checkbox"></label>
      <div class="backs" title="Pick one or stack up to three: they are drawn on top of each other"><span>Backdrops (stack up to 3)</span><div data-k="backs"><button type="button" data-b="mix">Mix</button>${STAGE_STYLES.map(([v, n]) => `<button type="button" data-b="${v}">${n}</button>`).join('')}</div></div>
      <label title="How much of the video or picture behind the party stage shows through. Old: as it was">Backdrop see-through <select data-k="see"><option value="old">Old (solid)</option><option value="slight">Slightly</option><option value="more">More</option></select></label>
      <label>Speed <select data-k="speed"><option value="0.5">Half</option><option value="1">On the beat</option><option value="2">Double</option></select></label>
      <label>Timing <input data-k="nudge" type="range" min="-250" max="250" step="10" title="Left: later. Right: earlier"></label>
      <label>Size <input data-k="size" type="range" min="0.4" max="1.6" step="0.05"></label>
      <label class="tick">Floor reflection <input data-k="reflect" type="checkbox"></label>
      <label class="own tick">Match app colours <input data-k="tint" type="checkbox"></label>
      <label class="own">Layout <select data-k="layout"><option value="fl">8 per row (FL Studio)</option><option value="poses">3 × 2 poses</option></select></label>
      <label class="own fl">Rows <input data-k="rows" type="number" min="1" max="60"></label>
      <div class="dancer-acts">
        <button data-act2="pick">Use my sprite sheet…</button>
        <button data-act2="remove">Remove my sheet</button>
        <button data-act2="home">Reset place</button>
      </div>
      <small>A sheet is either 3 × 2 poses on a plain background (green is best), or 8 frames in each row like FL Studio’s, with its .txt if it has one. It stays on this device.</small>
      <input data-k="files" type="file" accept="image/png,image/webp,image/gif,.txt" multiple hidden>`;
    const top = document.querySelector('#sheet .disco-top');
    top.append(panel);
    this.sheetEl.append(this.stageEl, box, this.fxEl);

    panel.addEventListener('click', (e) => {                                     // a backdrop chip adds to the stack or takes out of it (three at most, the oldest goes)
      const b = e.target.closest('[data-b]'); if (!b) return;
      let cur = stackOf(Prefs.get('dancerBack') || 'mix'); const id = b.dataset.b;
      cur = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-3);
      Prefs.set('dancerBack', (cur.length ? cur : ['mix']).join('+')); this.syncBacks(); this.onChange();
    });
    panel.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (k === 'move') Prefs.set('dancerMove', e.target.value);
      else if (k === 'speed') Prefs.set('dancerSpeed', Number(e.target.value));
      else if (k === 'stage') Prefs.set('dancerStage', e.target.value);
      else if (k === 'figure') Prefs.set('dancerFigure', e.target.checked);
      else if (k === 'see') Prefs.set('dancerSee', e.target.value);
      else if (k === 'size') Prefs.set('dancerSize', Number(e.target.value));
      else if (k === 'nudge') Prefs.set('beatNudge', Number(e.target.value));
      else if (k === 'reflect') Prefs.set('dancerReflect', e.target.checked);
      else if (k === 'tint') { Prefs.set('dancerTint', e.target.checked); this.tinted = null; }
      else return;
      this.onChange();
    });
    panel.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (k === 'files') { this.load([...e.target.files]); e.target.value = ''; }
      if (k === 'look') this.setLook(e.target.value);
      if (k === 'layout' && this.own) { const rec = { ...this.own.rec, layout: e.target.value }; this.use(rec, this.own.source).then(() => store(rec)).catch(() => toast('That layout does not fit this picture')); }
      if (k === 'rows' && this.own) { this.own.rec.rows = this.own.rows = clamp(Math.round(Number(e.target.value)) || 1, 1, 60); store(this.own.rec).catch(() => {}); this.fillPanel(); this.onChange(); }
    });
    panel.addEventListener('click', (e) => {
      const a = e.target.dataset.act2;
      if (a === 'pick') panel.querySelector('[data-k=files]').click();
      if (a === 'remove') { forget(); this.own = null; this.tinted = null; this.setLook('anime'); }
      if (a === 'home') { Prefs.set('dancerPos', null); Prefs.set('dancerSize', 1); this.fillPanel(); this.onChange(); }
    });
    this.fillPanel();

    box.addEventListener('pointerdown', (e) => {
      const r = box.getBoundingClientRect(), s = this.sheetEl.getBoundingClientRect();
      this.held = { dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + this.feet), s };
      try { e.target.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.preventDefault(); this.onChange();
    });
    box.addEventListener('pointermove', (e) => {
      const h = this.held;
      if (!h) return;
      Prefs.set('dancerPos', { x: clamp((e.clientX - h.dx - h.s.left) / h.s.width, 0.05, 0.95), y: clamp((e.clientY - h.dy - h.s.top) / h.s.height, 0.18, 0.98) });
      this.onChange();
    });
    const drop = () => { if (this.held) { this.held = null; this.onChange(); } };
    box.addEventListener('pointerup', drop);
    box.addEventListener('pointercancel', drop);
    // FAOSDance: drop a sheet on her to wear it
    box.addEventListener('dragover', (e) => e.preventDefault());
    box.addEventListener('drop', (e) => { e.preventDefault(); this.load([...e.dataTransfer.files]); });
  }
  /** the chips of the backdrops: the ones in the stack are lit */
  syncBacks() { const on = stackOf(Prefs.get('dancerBack') || 'mix'); this.panel.querySelectorAll('[data-b]').forEach((b) => b.classList.toggle('on', on.includes(b.dataset.b))); }
  fillPanel() {
    const q = (k) => this.panel.querySelector(`[data-k=${k}]`), own = this.sheet, poses = own?.rec.layout === 'poses';
    const list = !own ? MOVES : poses ? Array.from({ length: own.count }, (_, i) => [String(i), `Pose ${i + 1}`]) : Array.from({ length: own.rec.rows }, (_, i) => [String(i), own.rec.names[i] || `Row ${i + 1}`]);
    const options = (el, pairs) => el.replaceChildren(...pairs.map(([v, t]) => Object.assign(document.createElement('option'), { value: v, textContent: t })));
    options(q('look'), this.lookOptions());
    q('look').value = this.look;
    const move = q('move');
    options(move, [['auto', 'Auto'], ...list]);
    move.value = list.some(([v]) => v === Prefs.get('dancerMove')) ? Prefs.get('dancerMove') : 'auto';
    q('speed').value = String(Prefs.get('dancerSpeed') || 1);
    q('stage').value = Prefs.get('dancerStage') || 'auto'; q('figure').checked = Prefs.get('dancerFigure') !== false; this.syncBacks(); q('see').value = SEE[Prefs.get('dancerSee')] ? Prefs.get('dancerSee') : 'slight';
    q('size').value = String(Prefs.get('dancerSize') || 1);
    q('nudge').value = String(Prefs.get('beatNudge') || 0);
    q('reflect').checked = Prefs.get('dancerReflect') !== false;
    q('tint').checked = Prefs.get('dancerTint') !== false;
    q('rows').value = own ? String(own.rec.rows) : '';
    q('layout').value = poses ? 'poses' : 'fl';
    for (const el of this.panel.querySelectorAll('.own')) el.hidden = !own || (el.classList.contains('fl') && poses);
    this.panel.querySelector('[data-act2=remove]').hidden = !this.own;
  }

  // ---------- your own sheet ----------
  async load(files) {
    const picture = files.find((f) => /^image\//.test(f.type)), text = files.find((f) => /\.txt$/i.test(f.name));
    if (!picture) { toast('Pick the picture of the sprite sheet (a PNG), with its .txt if it has one'); return; }
    try {
      const names = text ? (await text.text()).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 60) : [];
      const img = await readImage(picture);
      if (img.naturalWidth < COLS * 8) throw new Error('too small');
      const layout = !names.length && isOpaque(img) ? 'poses' : 'fl';       // a picture with a background is a set of poses
      const rec = { blob: picture, names, layout, rows: names.length || (layout === 'fl' ? guessRows(img) : 1) };
      await this.use(rec, img);
      Prefs.set('dancerTint', layout === 'fl');                             // generated art already has its colours
      this.setLook('own');
      await store(rec).catch(() => toast('It could not be saved: it is gone after a reload'));
      toast(layout === 'poses' ? `Loaded: ${this.own.count} poses, one per beat` : `Loaded: ${rec.rows} moves of ${COLS} frames`);
      this.onChange();
    } catch { toast('That picture could not be read as a sprite sheet'); }
  }
  async use(rec, img) {
    const source = img || await readImage(rec.blob);
    if (rec.layout === 'poses') {
      const cut = cutPoses(isOpaque(source) ? keyOut(source) : source);
      this.own = { rec, source, img: cut.img, count: cut.count, cols: cut.count, rows: 1 };
    } else {
      if (!(rec.rows > 1) && !rec.names.length) rec.rows = guessRows(source);
      this.own = { rec, source, img: source, cols: COLS, rows: rec.rows };
    }
    this.tinted = null;
    this.fillPanel();
    this.onChange();
  }

  // ---------- time ----------
  /** where the music is, in beats from the first bar line (null: nothing is playing) */
  beat() {
    const st = this.stage, t = st.track;
    if (!t || !this.player.playing || !st.isCurrent) return null;
    const sec = this.player.heardTime, m = t.mix;
    if (m?.bpm) { const g = gridAt(m, sec, st.duration); return { b: (sec - g.o) / g.P, sec, P: g.P }; }
    const bpm = st.disco.bpm || t.bpm;
    return bpm ? { b: ((sec - (t.beatOffset || 0)) * bpm) / 60, sec, P: 60 / bpm } : { b: sec * 2, sec, P: 0.5 };
  }
  /** what she will do through this song: its mood read from the detailed waveform, cut into phrases of 2 to 4 bars. Until the
   *  detail has arrived (or when there is none) the section labels stand in. */
  planFor(t) {
    let plan = this.plan;
    if (plan?.id === t.id && !plan.rough) return plan;
    const m = t.mix, loader = this.stage.loader, now = performance.now();
    if (!m?.bpm) return null;
    let detail = loader.detail(t);
    if (!detail && t.dataUrl && (now - this.asked > 700 || plan?.id !== t.id)) { this.asked = now; detail = loader.wantDetail(t); }
    if (plan?.id === t.id && !detail) return plan;
    const grid = { start: m.bar0 ?? m.off ?? 0, P: 60 / m.bpm }, length = this.stage.duration || t.duration;
    const reading = (detail && readMood(detail, grid, length)) || fromSections(m.secs, grid, length);
    if (!reading) return null;
    let seed = 7;
    for (const ch of String(t.id)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    plan = this.plan = { id: t.id, rough: !detail, drive: reading.drive, drops: dropsOf(reading), falls: fallsOf(reading), list: phrases(reading, { pools: POOLS, rare: SPECIALS, seed, landed: HIT_BEATS, level: INTENSITY, stunts: STUNTS }) };
    return plan;
  }
  /** the phrase at `sec` (half a beat early counts as the next one), or null when nothing is known about the song */
  phraseAt(at) {
    const list = this.stage.track && this.planFor(this.stage.track)?.list;
    if (!list?.length) return null;
    const sec = at.sec + 0.5 * at.P;
    let i = 0;
    while (i + 1 < list.length && list[i + 1].when <= sec) i++;
    return list[i];
  }
  /** the move for this moment (an unknown song counts as loud) */
  autoOf(at) {
    const phrase = this.phraseAt(at);
    if (phrase) return phrase.move;
    const n = Math.floor(at.b / (2 * BLOCK));
    return POOLS.high[((n % POOLS.high.length) + POOLS.high.length) % POOLS.high.length];
  }
  /** the build-up around the next drop (everything coming back after the music let go), or null */
  buildAt(at) {
    const drops = (this.stage.track && this.planFor(this.stage.track)?.drops) || [];
    for (const d of drops) {
      const left = (d.when - at.sec) / at.P;
      if (left <= -HIT_BEATS) continue;
      return left <= d.build && d.build >= 4 ? { left, length: d.build, when: d.when, hush: d.hush } : null;
    }
    return null;
  }
  /** she knows the beat is about to fall away: 0 to 1 through the last two beats before it does, else null */
  fallAt(at) {
    const falls = (this.stage.track && this.planFor(this.stage.track)?.falls) || [];
    const next = falls.find((when) => when > at.sec);
    return next != null && next - at.sec < 2 * at.P ? 1 - (next - at.sec) / (2 * at.P) : null;
  }
  /** how this drop will be celebrated: drawn anew each time you come up to it, never the same twice in a row */
  landingFor({ when, left }) {
    const d = this.drop;
    if (!d || d.when !== when || left > d.left + 1) {
      const others = DROPS.filter((p) => p !== d?.pick);
      this.drop = { when, left, pick: others[Math.floor(Math.random() * others.length)] };
    } else d.left = left;
    return this.drop.pick;
  }
  /** the proportions of the character that dances: the traced moves reach with its own arms and legs */
  bodyNow() { return (CHARACTERS[this.look] || CHAN).body; }
  figurePose(now) {
    this.beatNow = null;
    if (this.held) return heldPose();
    const at = this.beat();
    if (!at) return idlePose(now / 1000);
    this.beatNow = at.b;
    const speed = Prefs.get('dancerSpeed') || 1, b = at.b * speed, pick = Prefs.get('dancerMove');
    if (pick && pick !== 'auto' && MOVES.some(([v]) => v === pick)) { this.move = pick; return poseOf(pick, b, this.bodyNow()); }
    const build = this.buildAt(at), auto = build ? null : this.autoOf(at);
    const calm = SLOW.includes(auto) && at.P < 0.4 ? b / 2 : b;                     // unhurried moves take two of a fast song's beats for one
    const stunt = auto && Object.hasOwn(STUNTS, auto) ? this.stuntAt(auto, at) : null;   // a stunt starts at its own beginning, with its phrase
    const [name, here] = build ? buildUp(build.left, build.length, at.b, this.landingFor(build), build.hush) : [auto, stunt || poseOf(auto, calm, this.bodyNow())];
    if (name !== this.move) { this.from = this.lastPose; this.move = name; this.since = at.b; }
    const u = (at.b - this.since) / (SLOW.includes(name) ? 1.6 : 0.6);   // slide from where she was into the new move (the hit lands at once)
    this.lastPose = this.from && name !== 'hit' && u >= 0 && u < 1 ? mix(this.from, here, u) : here;
    const turn = build ? null : this.fallAt(at);                                     // and sends the beat off with a spin
    return turn == null ? this.lastPose : { ...this.lastPose, sx: this.lastPose.sx * Math.cos(2 * Math.PI * turn * turn * (3 - 2 * turn)) };
  }
  /** the stunt `name` as far into its phrase as the song is, or null when no phrase holds it */
  stuntAt(name, at) {
    const phrase = this.phraseAt(at);
    if (phrase?.move !== name) return null;
    const length = Math.round((phrase.until - phrase.when) / at.P), t = (at.sec - phrase.when) / at.P;
    return STUNTS[name].play(clamp(t, 0, length - 0.001), length);
  }
  /** row and frame of your sheet */
  sheetFrame() {
    const own = this.own;
    if (own.rec.layout === 'poses') {                                      // one pose per beat, then the same six mirrored
      const at = this.beat(), pick = Prefs.get('dancerMove'), fixed = pick && pick !== 'auto' && Number(pick) < own.count ? Number(pick) : -1;
      if (!at || this.held) return [0, Math.max(0, fixed), null];
      const b = at.b * (Prefs.get('dancerSpeed') || 1), n = Math.floor(b), i = ((n % own.count) + own.count) % own.count;
      return [0, fixed >= 0 ? fixed : i, { hit: (Math.cos(2 * Math.PI * b) + 1) / 2, tilt: Math.sin(Math.PI * b), flip: Math.floor(n / own.count) % 2 !== 0 }];
    }
    const { rec } = own, named = (re) => rec.names.findIndex((n) => re.test(n));
    if (this.held) { const r = named(/held|drag/i); if (r >= 0 && r < rec.rows) return [r, Math.floor(performance.now() / 120) % COLS]; }
    const at = this.beat(), pick = Prefs.get('dancerMove'), fixed = pick && pick !== 'auto' && Number(pick) < rec.rows ? Number(pick) : -1;
    if (!at) return [fixed >= 0 ? fixed : Math.max(0, named(/idle|stand/i)), 0];
    const moves = [...Array(rec.rows).keys()].filter((i) => !/held|drag|idle/i.test(rec.names[i] || ''));
    const row = fixed >= 0 ? fixed : (moves.length ? moves[((Math.floor(at.b / BLOCK) % moves.length) + moves.length) % moves.length] : 0);
    const cycle = (at.b * (Prefs.get('dancerSpeed') || 1)) / 2;           // 8 frames in 2 beats
    return [row, Math.floor((cycle - Math.floor(cycle)) * COLS) % COLS];
  }

  // ---------- drawing ----------
  /** size of her box and where it goes: between the buttons at the top and the title, unless you moved her */
  place(ratio) {
    const s = this.sheetEl, W = s.clientWidth, H = s.clientHeight, full = s.classList.contains('immersive');
    const edge = (q, side) => { const el = document.querySelector(q); return el ? el.getBoundingClientRect()[side] - s.getBoundingClientRect().top : null; };
    const want = full ? [H * 0.08, H * 0.9] : [edge('#sheet .disco-btns', 'bottom') || 120, edge('#sheet .sheet-info', 'top') ?? H * 0.55];
    const k = this.span ? Math.min(1, Math.max(0.05, (performance.now() - this.lastDraw) / 220)) : 1;
    this.span = this.span ? this.span.map((v, i) => v + (want[i] - v) * k) : want;
    const [top, floor] = this.span;
    const reflect = Prefs.get('dancerReflect') !== false ? REFLECT : 0, size = Prefs.get('dancerSize') || 1;
    const ringed = Prefs.get('barPlace') === 'ring' ? Math.min(W * 0.76, H * 0.58) : 620;          // inside the ring of bars, in full screen
    const room = clamp((floor - top - 8) / (1 + reflect * 0.6), 140, full ? Math.max(140, Math.min(620, ringed, (W * FIG_H) / 350)) : 380);   // her hair stays on the screen
    const h = Math.round(room * size), w = Math.round(Math.min(W * 0.98, h * ratio));
    const pos = Prefs.get('dancerPos');
    const x = pos ? pos.x * W : W / 2, y = pos ? pos.y * H : clamp(floor - h * reflect * 0.6 - (full ? (floor - top - h * 1.2) / 2 : 0), top + h * 0.8, H);
    return { w, h, x, y, reflect, floor };
  }
  /** the party stage fades in when it is wanted; returns how far the camera pushes in right now */
  drawParty(now, floor) {
    let mode = Prefs.get('dancerStage') || 'auto'; if (mode === 'auto' && Prefs.get('dancerFigure') === false) mode = 'on';      // without her the stage is what is left
    const at = this.beat(), build = at && this.buildAt(at);
    // the lights go down for a build-up and slam back on with the drop
    const wanted = at && mode !== 'off' && (mode === 'on' || (build ? build.left <= 0 : (!this.sheet && CARAMELL.includes(this.move)) || this.phraseAt(at)?.mood === 'high'));
    this.party = clamp(this.party + (wanted ? 1 : -1) * clamp((now - this.lastDraw) / 450, 0.02, 0.34), 0, 1);
    const el = this.stageEl;
    const see = SEE[Prefs.get('dancerSee')] ? Prefs.get('dancerSee') : 'slight';
    el.style.opacity = (this.party * SEE[see].all).toFixed(2);
    this.bounce = at && !this.calm.matches ? bounceOf(at.b) * this.party : 0;    // js/stage.js moves the artwork and the lights with it
    if (!this.party || !at) return 0;
    const W = this.sheetEl.clientWidth, H = this.sheetEl.clientHeight, dpr = Math.min(1.5, devicePixelRatio || 1);
    if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) { el.width = Math.round(W * dpr); el.height = Math.round(H * dpr); }
    const g = el.getContext('2d'), horizon = Math.round(floor * 0.56);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStage(g, W, H, horizon, at.b, getAccent(), this.calm.matches, Prefs.get('dancerBack') || 'mix', see);
    const zoom = 0.06 * this.bounce;                                             // the camera pushes in with the bounce
    el.style.transformOrigin = `50% ${horizon}px`;
    el.style.transform = `scale(${(1 + zoom).toFixed(3)})`;
    return zoom;
  }
  draw(now = performance.now()) {
    if (!this.shown) return;
    const sheet = this.sheet;
    let fw, fh, row = 0, col = 0, motion = null;
    if (sheet) { fw = (sheet.img.naturalWidth || sheet.img.width) / sheet.cols; fh = (sheet.img.naturalHeight || sheet.img.height) / sheet.rows; [row, col, motion] = this.sheetFrame(); }
    const ratio = sheet ? fw / fh : FIG_W / FIG_H;
    const { w, h, x, y, reflect, floor } = this.place(ratio);
    const pose = sheet ? null : this.figurePose(now), zoom = this.drawParty(now, floor), W = this.sheetEl.clientWidth, away = pose ? pose.go * (pose.go > 0 ? W - x + (ART_W * h) / FIG_H / 2 : x + (ART_W * h) / FIG_H / 2) : 0;
    const travel = pose ? (pose.dx * h) / FIG_H + away : 0;     // the moonwalk moves all of her, the ninja run takes her off the screen
    if (Prefs.get('dancerFigure') === false) { this.box.style.visibility = 'hidden'; this.lastDraw = now; return; }       // the stage and the effects without her
    this.box.style.visibility = '';
    const dpr = Math.min(2, devicePixelRatio || 1), feet = sheet ? h : (h * (FIG_H - 10)) / FIG_H, total = Math.round(feet + h * reflect);
    this.feet = feet;
    this.box.style.setProperty('--feet', `${Math.round(feet)}px`);
    const box = this.box.style;
    box.width = `${w}px`; box.height = `${total}px`; box.transformOrigin = `50% ${Math.round(feet)}px`;
    box.transform = `translate(${Math.round(x + travel - w / 2)}px, ${Math.round(y - feet)}px) scale(${(1 + zoom).toFixed(3)})`;

    // her, on her own canvas first (the floor shows the same picture upside down)
    const unit = h / FIG_H, artW = sheet ? w : ART_W * unit, artH = sheet ? h : ART_H * unit, floorAt = sheet ? h : ART_UP * unit;
    const buf = this.buffer, bw = Math.max(1, Math.round(artW * dpr)), bh = Math.max(1, Math.round(artH * dpr));
    if (buf.width !== bw || buf.height !== bh) { buf.width = bw; buf.height = bh; }
    const b = buf.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0); b.clearRect(0, 0, bw, bh);
    if (sheet) {
      let img = sheet.img;
      if (Prefs.get('dancerTint') !== false) {
        const key = getAccent().join();
        if (this.tinted?.key !== key) this.tinted = { key, img: recolour(sheet.img, getAccent()) };
        img = this.tinted.img;
      }
      b.imageSmoothingQuality = 'high';
      if (motion) {                                                          // still poses get a bounce on the beat
        b.translate(bw / 2, bh);
        b.rotate(0.022 * motion.tilt);
        b.scale((motion.flip ? -1 : 1) * (0.95 + 0.025 * motion.hit), 0.97 - 0.045 * motion.hit);
        b.translate(-bw / 2, -bh);
      }
      b.drawImage(img, col * fw, row * fh, fw, fh, 0, 0, bw, bh);
    } else {
      const dt = clamp((now - this.lastDraw) / 1000, 0, 0.1);
      const want = clamp(-pose.tilt * 1.6 - pose.hx * 0.012 + (pose.hy + 104) * 0.018 + pose.lift * 0.008 + (pose.hair || 0), -0.6, 0.7);   // her hair follows late
      this.tail += (want - this.tail) * Math.min(1, dt * 9);
      const k = bh / ART_H;
      b.setTransform(k, 0, 0, k, bw / 2, ART_UP * k);
      const who = CHARACTERS[this.look] || CHAN, cloth = this.cloth;
      // the skirt swings with the hips; light mode and reduced motion keep it still (and cost nothing)
      cloth.on = !!who.skirt && Prefs.get('gifLight') === 'off' && !this.calm.matches;
      cloth.step(dt, pose.hx + pose.dx, -pose.hy + pose.lift + (pose.skirt || 0));
      drawDancer(b, who, pose, getAccent(), { ponytail: this.tail, blink: now % 3600 < 120, beat: this.beatNow, cloth: cloth.on && cloth.last ? cloth : null });
    }
    this.lastDraw = now;

    const c = this.canvas, tall = floorAt + h * reflect, cw = bw, ch = Math.max(1, Math.round(tall * dpr));
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    Object.assign(c.style, { left: `${(w - artW) / 2}px`, top: `${feet - floorAt}px`, width: `${artW}px`, height: `${tall}px` });
    const g = c.getContext('2d'), foot = Math.round(floorAt * dpr);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch);
    if (reflect) {
      g.save(); g.translate(0, foot * 2); g.scale(1, -1); g.globalAlpha = 0.34; g.drawImage(buf, 0, 0); g.restore();
      const fade = g.createLinearGradient(0, foot, 0, ch);
      fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in'; g.fillStyle = fade; g.fillRect(0, foot, cw, ch - foot);
      g.globalCompositeOperation = 'source-over';
    }
    g.drawImage(buf, 0, 0);
    this.drawFx(pose, { W, x: x + travel, y, h }, { canvas: c, w: artW, tall, floor: floorAt }, zoom, now);
  }
  /** while there are portals (or a shot on its way to open one) she is drawn on the big canvas with them, not in her own box */
  drawFx(pose, at, art, zoom, now) {
    const on = !!pose && (pose.gl > 0.01 || pose.gr > 0.01 || (pose.bolt > 0 && pose.gun > 0.5));
    this.canvas.style.visibility = on ? 'hidden' : '';
    this.fxEl.hidden = !on;
    if (!on) return;
    const el = this.fxEl, H = this.sheetEl.clientHeight, dpr = Math.min(1.5, devicePixelRatio || 1);
    if (el.width !== Math.round(at.W * dpr) || el.height !== Math.round(H * dpr)) { el.width = Math.round(at.W * dpr); el.height = Math.round(H * dpr); }
    let muzzle = null;
    if (pose.bolt > 0) {
      const body = this.bodyNow(), m = muzzleOf(skeleton(pose, body), pose), unit = at.h / FIG_H;
      muzzle = { x: at.x + m.x * pose.sx * unit, y: at.y + (m.y - pose.lift) * unit };
    }
    const g = el.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, el.width, el.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPortalScene(g, { art, at, pose, muzzle, zoom, time: this.beatNow ?? now / 500 });
  }
}
