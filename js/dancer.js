// The dancer in the full player (Disco), after FAOSDance (github.com/DeflatedPickle/FAOSDance, MIT): she dances on the beat grid of
// the song, can be dragged anywhere, has a floor reflection, and can be swapped for your own sprite sheet.
import { Prefs } from './store.js';
import { gridAt } from './gridmap.js';
import { getAccent } from './waveform.js';
import { clamp, toast } from './util.js';
import { MOVES, HIGH, CALM, poseOf, idlePose, heldPose, mix, drawFigure } from './dancefig.js';
import { COLS, stored, store, forget, readImage, guessRows, recolour } from './dancesheet.js';

const BLOCK = 8;                 // Auto picks a new move every 8 beats
const FIG_H = 330, FIG_W = 280;  // the drawing box of the built-in dancer (feet 10 units above its bottom)
const REFLECT = 0.3;             // how much of her the floor shows

export class Dancer {
  constructor({ stage, player, onChange }) {
    this.stage = stage; this.player = player; this.onChange = onChange;
    this.sheetEl = stage.sheetEl;
    this.own = null; this.held = null; this.tail = 0; this.lastDraw = 0;
    this.button = document.getElementById('discoDance');
    this.gear = document.getElementById('discoDanceSet');
    this.build();
    this.button.addEventListener('click', () => this.setOn(!this.on));
    this.gear.addEventListener('click', () => { this.panel.hidden = !this.panel.hidden; });
    stored().then((rec) => rec && this.use(rec)).catch(() => {});
    this.sync();
  }

  get on() { return Prefs.get('dancer') === true; }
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
    this.buffer = document.createElement('canvas');
    const panel = this.panel = document.createElement('div');
    panel.className = 'dancer-panel'; panel.hidden = true;
    panel.innerHTML = `
      <label>Move <select data-k="move"></select></label>
      <label>Speed <select data-k="speed"><option value="0.5">Half</option><option value="1">On the beat</option><option value="2">Double</option></select></label>
      <label>Size <input data-k="size" type="range" min="0.4" max="1.6" step="0.05"></label>
      <label class="tick">Floor reflection <input data-k="reflect" type="checkbox"></label>
      <label class="own tick">Match app colours <input data-k="tint" type="checkbox"></label>
      <label class="own">Rows <input data-k="rows" type="number" min="1" max="60"></label>
      <div class="dancer-acts">
        <button data-act2="pick">Use my sprite sheet…</button>
        <button data-act2="builtin" class="own">Built-in dancer</button>
        <button data-act2="home">Reset place</button>
      </div>
      <small>A sheet has 8 frames in each row, one move per row (the FL Studio and FAOSDance layout). Add its .txt too if it has one. It stays on this device.</small>
      <input data-k="files" type="file" accept="image/png,image/webp,image/gif,.txt" multiple hidden>`;
    const top = document.querySelector('#sheet .disco-top');
    top.append(panel);
    this.sheetEl.append(box);

    panel.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (k === 'move') Prefs.set('dancerMove', e.target.value);
      else if (k === 'speed') Prefs.set('dancerSpeed', Number(e.target.value));
      else if (k === 'size') Prefs.set('dancerSize', Number(e.target.value));
      else if (k === 'reflect') Prefs.set('dancerReflect', e.target.checked);
      else if (k === 'tint') { Prefs.set('dancerTint', e.target.checked); this.tinted = null; }
      this.onChange();
    });
    panel.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (k === 'files') { this.load([...e.target.files]); e.target.value = ''; }
      if (k === 'rows' && this.own) { this.own.rec.rows = clamp(Math.round(Number(e.target.value)) || 1, 1, 60); store(this.own.rec).catch(() => {}); this.fillPanel(); this.onChange(); }
    });
    panel.addEventListener('click', (e) => {
      const a = e.target.dataset.act2;
      if (a === 'pick') panel.querySelector('[data-k=files]').click();
      if (a === 'builtin') { forget(); this.own = null; this.tinted = null; Prefs.set('dancerMove', 'auto'); this.fillPanel(); this.onChange(); }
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
  fillPanel() {
    const q = (k) => this.panel.querySelector(`[data-k=${k}]`), own = this.own;
    const list = own ? Array.from({ length: own.rec.rows }, (_, i) => [String(i), own.rec.names[i] || `Row ${i + 1}`]) : MOVES;
    const move = q('move');
    move.replaceChildren(...[['auto', 'Auto'], ...list].map(([v, t]) => Object.assign(document.createElement('option'), { value: v, textContent: t })));
    move.value = list.some(([v]) => v === Prefs.get('dancerMove')) ? Prefs.get('dancerMove') : 'auto';
    q('speed').value = String(Prefs.get('dancerSpeed') || 1);
    q('size').value = String(Prefs.get('dancerSize') || 1);
    q('reflect').checked = Prefs.get('dancerReflect') !== false;
    q('tint').checked = Prefs.get('dancerTint') !== false;
    q('rows').value = own ? String(own.rec.rows) : '';
    for (const el of this.panel.querySelectorAll('.own')) el.hidden = !own;
  }

  // ---------- your own sheet ----------
  async load(files) {
    const picture = files.find((f) => /^image\//.test(f.type)), text = files.find((f) => /\.txt$/i.test(f.name));
    if (!picture) { toast('Pick the picture of the sprite sheet (a PNG), with its .txt if it has one'); return; }
    try {
      const names = text ? (await text.text()).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 60) : [];
      const img = await readImage(picture);
      if (img.naturalWidth < COLS * 8) throw new Error('too small');
      const rec = { blob: picture, names, rows: names.length || guessRows(img) };
      await this.use(rec, img);
      Prefs.set('dancerMove', 'auto');
      this.fillPanel();
      await store(rec).catch(() => toast('It could not be saved: it is gone after a reload'));
      toast(`Loaded: ${rec.rows} moves of ${COLS} frames`);
      this.onChange();
    } catch { toast('That picture could not be read as a sprite sheet'); }
  }
  async use(rec, img) {
    this.own = { rec, img: img || await readImage(rec.blob) };
    this.tinted = null;
    this.fillPanel();
    this.onChange();
  }

  // ---------- time ----------
  /** where the music is, in beats from the first bar line (null: nothing is playing) */
  beat() {
    const st = this.stage, t = st.track;
    if (!t || !this.player.playing || !st.isCurrent) return null;
    const sec = this.player.smoothTime, m = t.mix;
    if (m?.bpm) { const g = gridAt(m, sec, st.duration); return { b: (sec - g.o) / g.P, sec }; }
    const bpm = st.disco.bpm || t.bpm;
    return bpm ? { b: ((sec - (t.beatOffset || 0)) * bpm) / 60, sec } : { b: sec * 2, sec };
  }
  /** is this a loud part of the song? (unknown counts as loud) */
  loudAt(sec) {
    const secs = this.stage.track?.mix?.secs;
    if (!secs?.length) return true;
    let kind = secs[0][1];
    for (const [at, k] of secs) { if (at <= sec + 0.05) kind = k; else break; }
    return kind === 'd';
  }
  autoOf(block, sec) {
    const set = this.loudAt(sec) ? HIGH : CALM;
    return set[((block % set.length) + set.length) % set.length];
  }
  figurePose(now) {
    if (this.held) return heldPose();
    const at = this.beat();
    if (!at) return idlePose(now / 1000);
    const speed = Prefs.get('dancerSpeed') || 1, b = at.b * speed, pick = Prefs.get('dancerMove');
    if (pick && pick !== 'auto' && MOVES.some(([v]) => v === pick)) return poseOf(pick, b);
    const block = Math.floor(at.b / BLOCK), into = at.b - block * BLOCK, move = this.autoOf(block, at.sec);
    const here = poseOf(move, b);
    return into < 0.6 ? mix(poseOf(this.autoOf(block - 1, at.sec), b), here, into / 0.6) : here;   // slide from the last move into this one
  }
  /** row and frame of your sheet */
  sheetFrame() {
    const { rec } = this.own, named = (re) => rec.names.findIndex((n) => re.test(n));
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
    const s = this.sheetEl, W = s.clientWidth, H = s.clientHeight;
    const top = (document.querySelector('#sheet .disco-btns')?.getBoundingClientRect().bottom || 120) - s.getBoundingClientRect().top;
    const info = document.querySelector('#sheet .sheet-info'), floor = info ? info.getBoundingClientRect().top - s.getBoundingClientRect().top : H * 0.55;
    const reflect = Prefs.get('dancerReflect') !== false ? REFLECT : 0, size = Prefs.get('dancerSize') || 1;
    const room = clamp((floor - top - 8) / (1 + reflect * 0.6), 140, 380);
    const h = Math.round(room * size), w = Math.round(Math.min(W * 0.96, h * ratio));
    const pos = Prefs.get('dancerPos');
    const x = pos ? pos.x * W : W / 2, y = pos ? pos.y * H : clamp(floor - h * reflect * 0.6, top + h * 0.8, H);
    return { w, h, x, y, reflect };
  }
  draw(now = performance.now()) {
    if (!this.shown) return;
    const sheet = this.own;
    let fw, fh, row = 0, col = 0;
    if (sheet) { fw = sheet.img.naturalWidth / COLS; fh = sheet.img.naturalHeight / sheet.rec.rows; [row, col] = this.sheetFrame(); }
    const ratio = sheet ? fw / fh : FIG_W / FIG_H;
    const { w, h, x, y, reflect } = this.place(ratio);
    const dpr = Math.min(2, devicePixelRatio || 1), feet = sheet ? h : (h * (FIG_H - 10)) / FIG_H, total = Math.round(feet + h * reflect);
    this.feet = feet;
    this.box.style.setProperty('--feet', `${Math.round(feet)}px`);
    const box = this.box.style;
    box.width = `${w}px`; box.height = `${total}px`; box.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - feet)}px)`;

    // her, on her own canvas first (the floor shows the same picture upside down)
    const buf = this.buffer, bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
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
      b.drawImage(img, col * fw, row * fh, fw, fh, 0, 0, bw, bh);
    } else {
      const pose = this.figurePose(now), dt = clamp((now - this.lastDraw) / 1000, 0, 0.1);
      const want = clamp(-pose.tilt * 1.6 - pose.hx * 0.012 + (pose.hy + 104) * 0.018 + pose.lift * 0.008, -0.6, 0.7);   // her hair follows late
      this.tail += (want - this.tail) * Math.min(1, dt * 9);
      const k = bh / FIG_H;
      b.setTransform(k, 0, 0, k, bw / 2, (FIG_H - 10) * k);
      drawFigure(b, pose, getAccent(), { ponytail: this.tail, blink: now % 3600 < 120 });
    }
    this.lastDraw = now;

    const c = this.canvas, cw = bw, ch = Math.max(1, Math.round(total * dpr));
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const g = c.getContext('2d'), foot = Math.round(feet * dpr);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch);
    if (reflect) {
      g.save(); g.translate(0, foot * 2); g.scale(1, -1); g.globalAlpha = 0.34; g.drawImage(buf, 0, 0); g.restore();
      const fade = g.createLinearGradient(0, foot, 0, ch);
      fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in'; g.fillStyle = fade; g.fillRect(0, foot, cw, ch - foot);
      g.globalCompositeOperation = 'source-over';
    }
    g.drawImage(buf, 0, 0);
  }
}
