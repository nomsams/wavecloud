// The fly as the DJ. Two small spiking nets (fly/): one hears the beats, one turns the knobs.
//
// Both songs are listened to ahead of time, every beat is marked where the fly heard it (no steady tempo is assumed: records drift),
// each mark is moved onto the start of its kick (fly/kicks.js), and
// from that a transition is made in the form dj.js already plays: when to start, where in the new song, and volume and high-pass of both
// on every beat. dj.js keeps the new song on the old one's beats through want() / rate() / bars().
//
// Nothing here is needed unless a fly is chosen in the DJ panel: the brains are only fetched then.
import { RATE } from '../fly/features.js';
import { perBeat, features, marks, hpHz, dropSetup } from '../fly/djfeat.js';
import { matchRate } from '../fly/grid.js';
import { makeDj } from '../fly/djnet.js';
import { cuesOf } from './mixedit.js';
import { MAX_RATE_GAP } from './automix.js';
import { clamp } from './util.js';

/** the DJ brains one can choose; the first is the default */
export const FLIES = [
  { id: 'practised', label: 'Fly DJ', file: 'dj-practised.json', title: 'Practised on its own for a score of how a blend sounds' },
  { id: 'dropmix', label: 'Fly DJ (drop mix)', file: 'dj-dropmix.json', title: 'Learned to copy the drop mix: the new song comes in under the old one and its drop takes over' },
];

const KEEP = 6;                       // songs kept listened to

export class FlyDJ {
  constructor(srcOf = (t) => t.url) {
    this.srcOf = srcOf;
    this.songs = new Map();           // track id -> {ear} when heard, {wait: true} while listening, {failed: when (ms)}
    this.brains = new Map();          // fly id -> net, or null while it is fetched
    this.plans = new Map();
    this.worker = null; this.jobs = new Map(); this.wanted = []; this.busy = false;
  }

  brain(which) {
    const fly = FLIES.find((f) => f.id === which);
    if (!fly) return null;
    if (!this.brains.has(which)) {
      this.brains.set(which, null);
      fetch(new URL(`../fly/${fly.file}`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((m) => { this.brains.set(which, makeDj(m)); }).catch(() => { this.brains.delete(which); });
    }
    return this.brains.get(which);
  }

  /** Listen to these two songs, if not done yet. One at a time (the page has other things to do), and always for the pair wanted
   *  now: songs that were skipped past are not worked through first. */
  want(...tracks) { this.wanted = tracks; this.pump(); }
  async pump() {
    if (this.busy) return;
    const track = (this.wanted || []).find((t) => t?.url && t.mix && (!this.songs.has(t.id) || Date.now() - this.songs.get(t.id).failed > 60000));      // (failed: once more after a minute)
    if (!track) return;
    this.busy = true;
    const entry = {};
    this.songs.set(track.id, entry);
    while (this.songs.size > KEEP) this.songs.delete(this.songs.keys().next().value);
    try { entry.ear = await this.listen(track); } catch { entry.failed = Date.now(); }
    this.busy = false;
    this.pump();
  }
  async listen(track) {
    const bytes = await (await fetch(this.srcOf(track))).arrayBuffer();
    const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
    const pcm = new Float32Array(audio.length);
    for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let k = 0; k < pcm.length; k++) pcm[k] += d[k] / audio.numberOfChannels; }
    if (!this.worker) {
      this.worker = new Worker(new URL('../fly/ear.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { const j = this.jobs.get(data.id); if (!j) return; this.jobs.delete(data.id); if (data.error) j.reject(new Error(data.error)); else j.resolve(data); };
      this.worker.onerror = () => { for (const j of this.jobs.values()) j.reject(new Error('the fly could not start')); this.jobs.clear(); this.worker = null; };
    }
    const heard = await new Promise((resolve, reject) => { this.jobs.set(track.id, { resolve, reject }); this.worker.postMessage({ id: track.id, pcm }, [pcm.buffer]); });
    return { song: perBeat(heard.frames, { beats: heard.beats }), oneIn: heard.oneIn, oneOut: heard.oneOut, seconds: audio.duration, frames: heard.frames, kick: heard.kick, shift: heard.shift };     // (the last three: for the fly's own page)
  }

  /** what the console says when a fly is chosen but the Auto-DJ's plan stands */
  state(A, B) {
    const e = [A, B].map((t) => this.songs.get(t.id));
    if (e.some((x) => x?.failed)) return 'the fly cannot hear one of these songs: Auto-DJ mixes';
    return e.some((x) => !x?.ear) ? 'the fly is listening, Auto-DJ stands in until it has heard both' : 'the fly leaves this pair to the Auto-DJ';
  }

  /** The fly's own transition from A to B, in the form of a planner's plan (base: what the Auto-DJ planned, for levels and key).
   *  null while it is still listening, or when the pair cannot be beat matched. */
  plan(base, A, B, { which, now, rA = 1 }) {
    const net = this.brain(which), ea = this.songs.get(A.id)?.ear, eb = this.songs.get(B.id)?.ear;
    if (!net || !ea || !eb || (A.mix.mt || 4) !== 4 || (B.mix.mt || 4) !== 4) return null;
    const a = ea.song, b = eb.song, end = a.beatOf(ea.seconds) - 1, here = a.beatOf(now);
    const outro = cuesOf(A)?.out ?? A.mix.mo, drop = B.mix.md;
    const key = [which, A.id, B.id, outro, drop].join('|');
    const old = this.plans.get(key);
    if (old && old.start > here + 2 && here >= old.from) return this.wrap(base, A, B, old, rA);      // (jumped back: think again)
    const one = ea.oneOut, first = eb.oneIn;
    const { outA } = marks(cuesOf(A)?.out != null ? { mo: cuesOf(A).out } : A.mix, a), { inB } = marks(B.mix, b);
    let zero = 0;
    while (b.secOf(zero) < 0) zero++;
    // both marked: the new song's drop lands on the old song's outro. Otherwise the fly picks the moment itself.
    const set = dropSetup({ outro: outro != null ? a.beatOf(outro) : null, drop: drop != null ? b.beatOf(drop) : null, first: zero, end, soonest: here + 8 });
    let cue = set?.cue;
    if (!set) {
      cue = first + 4 * Math.round((b.beatOf(B.mix.intro ?? 0) - 32 - first) / 4);
      while (b.secOf(cue) < 0) cue += 4;
    }
    const senses = (beat, k, n) => features(a, b, { ia: beat, one, cue, k, n, leftA: end - beat, outA, inB });
    const earliest = Math.max(here + 8, set ? set.start : Math.max(8, Math.min(end - 44, Math.max(outA != null ? outA - 32 : end - 160, end - 256))));
    const latest = set ? set.start : one + 4 * Math.floor((Math.max(end - 33, here + 12) - one) / 4);
    net.reset();
    const trace = new Map();                      // what the neurons did on each beat of A, for the fly's own page
    const think = (beat, k, n) => { const x = senses(beat, k, n), out = net.step(x); trace.set(beat, { x, out, spikes: Uint8Array.from(net.spikes) }); return out; };
    let start = null;
    for (let beat = Math.max(0, earliest - 33); beat <= Math.max(latest, earliest) && start === null; beat++) {
      const out = think(beat, null, 0), onBar = (((beat - one) % 4) + 4) % 4 === 0;
      if (set ? beat >= set.start : beat >= latest || (onBar && beat >= earliest && out[0] > 0.5)) start = beat;
    }
    if (start === null || end - start < 17) return null;
    const n = set ? set.n : clamp(Math.floor((end - start - 1) / 16) * 16, 16, 128);
    const knobs = [];
    for (let k = 0; k <= n; k++) {
      let [, volA, volB, hpA, hpB] = think(start + k, k, n);
      const ending = clamp((k - (n - 8)) / 8, 0, 1);                       // whatever the neurons say, a blend gets finished
      volA -= volA * ending; volB += (1 - volB) * ending; hpB *= 1 - ending;
      knobs.push([volA, volB, hpA, hpB]);
    }
    // records at half or double the tempo are left to the Auto-DJ
    const long = (song, i) => (song.secOf(i + 16) - song.secOf(i)) / 16;
    const ratio = long(b, cue) / long(a, start);
    if (Math.abs(ratio - 1) > MAX_RATE_GAP || Math.abs(matchRate(long(a, start), long(b, cue)) - ratio) > 1e-6) return null;
    const made = { which, from: here, trace, a, b, start, cue, n, knobs, swap: set ? set.lead : Math.round(n * 0.6), ratio, bpmA: 60 / long(a, start), bpmB: 60 / long(b, cue) };
    this.plans.set(key, made);
    while (this.plans.size > 8) this.plans.delete(this.plans.keys().next().value);
    return this.wrap(base, A, B, made, rA);
  }

  wrap(base, A, B, m, rA) {
    const { a, b, start, cue, n, knobs } = m;
    const span = (song, i) => song.secOf(i + 1) - song.secOf(i);
    const beatAt = (sec) => { let i = a.beatOf(sec); if (a.secOf(i) > sec) i--; return i + (sec - a.secOf(i)) / span(a, i); };
    const placeB = (x) => { const i = Math.floor(x); return b.secOf(i) + (x - i) * span(b, i); };
    const fly = {
      name: FLIES.find((f) => f.id === m.which).label,
      /** beats of A until the blend begins (negative: it has begun) */
      until: (ta) => start - beatAt(ta),
      /** what the DJ neurons did on the beat of A at second `ta`: {x (their 27 senses), out (5 answers), spikes}, or undefined */
      thought: (ta) => m.trace.get(Math.floor(beatAt(ta))),
      beats: n,
      /** bars since the blend began, at second `ta` of A */
      bars: (ta) => (beatAt(ta) - start) / 4,
      /** where in B (s) its needle should be then */
      want: (ta) => placeB(cue + beatAt(ta) - start),
      /** B's speed for the beat now running, with A at speed 1 */
      rate: (ta) => { const x = beatAt(ta) - start; return clamp(span(b, Math.floor(cue + x)) / span(a, Math.floor(start + x)), m.ratio - 0.08, m.ratio + 0.08); },
      /** both decks' knobs, x bars into the blend */
      curves: (x) => {
        const at = clamp(x * 4, 0, n), i = Math.floor(at), u = at - i, p = knobs[i], q = knobs[Math.min(n, i + 1)];
        const v = p.map((y, k) => y + (q[k] - y) * u);
        const deck = (vol, hp) => ({ vol, hp: hpHz(hp), cf: 1, lo: 0, mi: 0, hi: 0, lp: 20000 });
        return { o: deck(v[0], v[2]), n: deck(v[1], v[3]), echo: false };
      },
    };
    const startA = a.secOf(start), cueB = b.secOf(cue), rB = m.ratio * rA, barA = a.secOf(start + 4) - startA;
    return {
      ...base, at: performance.now(), A, B, quick: false, synced: true, type: 'fly', fly,
      startA, cueB, rB, lead: clamp(cueB / rB, 0, 1.5), L: n / 4, sw: m.swap / 4, U: 4, f2: 1, barA, D: a.secOf(start + n) - startA,
      T0: m.bpmA * rA, T1: m.bpmB, glide: false, pre: 0, ge: 0, echo: 0, loop: null, myA: null, myB: null, tpl: null, rec: null, edit: null, melodic: false, note: '', why: { ...base.why, check: null },
    };
  }
}
