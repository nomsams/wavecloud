// The note fly for the Hero view: it listens to a song in the background (a few workers, fly/notes.worker.js) and finds every note, and when it is done the
// TUNE and LEAD lanes of Hero are made from its notes instead of from the peaks of the spectrogram (js/hero.js extractNotes). Until then, and for a song it
// cannot hear, the lanes stay as they were. What it heard is kept in the browser's cache, so a song is only listened to once.
// It runs on the graphics card where the browser gives one (fly/notegpu.js: a song in seconds), else on the processor. The big fly (384 + 384 neurons, fly/notes-big3.f16, with its second look notes-second2.f16 and the judge notes-judge.f16 that decides which hunches are notes, fly/notejudge.js: 3.3 MB together, half-precision numbers, fly/netfile.js; the JSON next to it is the exact copy) is used when the device has the cores and memory for it, else the small one
// (128 + 128, fly/notes-wide.json). Only the notes people play are listened for (E1 to E7), which saves a third of the work.
export const RATE = 44100;
export const HERO_LO = 28, HERO_HI = 100;                              // MIDI notes: E1 to E7
const WIDE_LO = 16;                                                     // the lowest note of the wide ears (fly/notewide.js)
const BIG = 'notes-big3.f16', SMALL = 'notes-wide.json';
const SECOND = { [BIG]: 'notes-second2.f16' }, JUDGE = 'notes-judge.f16';                                          // the second look that belongs to a fly (fly/notes.worker.js): a small fly that has seen what was heard on all notes and drops the overtones
const CACHE = 'wavecloud-meta-v1';
const READING = 'r7';                                                   // how the curves are read (info.level in the fly's file, decodeNotes): change it with them, so that songs heard before are listened to again

/** the fly for this device: [file name, workers] */
export function pickNet(nav = typeof navigator === 'undefined' ? {} : navigator) {
  const cores = nav.hardwareConcurrency || 2, mem = nav.deviceMemory || 4;
  return cores >= 4 && mem >= 4 ? [BIG, Math.min(3, cores - 1)] : [SMALL, Math.max(1, Math.min(2, cores - 1))];
}

/** the notes from..to (MIDI) shared out in n stretches of about the same size */
export function share(n, lo = HERO_LO, hi = HERO_HI) {
  const out = [], total = hi - lo + 1; let at = lo;
  for (let i = 0; i < n; i++) { const next = lo + Math.round((total * (i + 1)) / n); out.push([at - WIDE_LO, next - WIDE_LO]); at = next; }
  return out;
}

/** the curves of the stretches of notes put together to one table for the second look. parts: [{ on, start, n, from, to }] in order, from and to counted from the lowest note of the wide ears */
export function joinCurves(parts) {
  const n = parts[0].n, notes = parts.reduce((s, p) => s + p.to - p.from, 0), on = new Float32Array(notes * n), start = new Float32Array(notes * n), first = parts[0].from;
  for (const p of parts) { on.set(p.on, (p.from - first) * n); start.set(p.start, (p.from - first) * n); }
  return { n, on, start, notes, noteLo: WIDE_LO + first, dt: 0.02 };
}

export class HeroFly {
  /** @param onChange called when the progress or the answer changes */
  constructor({ onChange = () => {}, base = new URL('../fly/', import.meta.url), srcOf = (t) => t.url } = {}) {
    this.srcOf = srcOf;                                                 // where to read a song (loader.srcOf: past an old stored copy when the song was replaced)
    this.onChange = onChange; this.base = base; this.songs = new Map(); this.job = null;
  }
  /** the notes of a track [{ midi, on, off, p }], or null while the fly is still listening (or could not hear it) */
  notes(track) { return this.songs.get(track?.id)?.notes || null; }
  /** { status: 'idle' | 'listening' | 'ready' | 'failed', progress 0..1 } */
  state(track) { const s = this.songs.get(track?.id); return s ? { status: s.notes ? 'ready' : s.failed ? 'failed' : 'listening', progress: s.progress || 0 } : { status: 'idle', progress: 0 }; }

  /** start listening to this track (if it has not been heard); a track that is wanted drops the one the workers were busy with. kept: only take what was heard on an earlier visit, do not listen now */
  want(track, kept = false) {
    if (!track?.id || !track.url || typeof Worker === 'undefined') return;
    const had = this.songs.get(track.id);
    if (had && !(had.failed && Date.now() - had.failed > 30000)) return;                       // (failed: tried again after a while, the network may be back)
    const entry = { progress: 0, notes: null, failed: false };
    this.songs.set(track.id, entry);
    if (this.job) this.job.cancel();
    this.job = this.run(track, entry, kept);
  }

  /** stop listening for now (on a phone, while Drive needs the same chip); want() starts again */
  rest() { if (this.job) { this.job.cancel(); this.job = null; } }

  run(track, entry, kept = false) {
    // what was heard on an earlier visit counts, unless the song was replaced since (another size)
    const [file, count] = pickNet(), key = new Request(`${location.origin}/__herofly/${encodeURIComponent(track.id)}/${file}/${READING}`), workers = [];
    let dead = false;
    const job = { cancel: () => { dead = true; for (const w of workers) w.terminate(); if (!entry.notes) this.songs.delete(track.id); } };
    (async () => {
      try {
        const cache = await caches.open(CACHE).catch(() => null), hit = cache && await cache.match(key).catch(() => null), heardSize = Number(hit?.headers.get('X-Size')) || 0;
        if (hit && (!heardSize || !track.size || heardSize === track.size)) { entry.notes = await hit.json(); entry.progress = 1; this.onChange(); return; }
        if (kept) { if (this.songs.get(track.id) === entry) this.songs.delete(track.id); return; }
        const bytes = await (await fetch(this.srcOf(track))).arrayBuffer();
        const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
        if (dead) return;
        let pcm = new Float32Array(audio.length);
        for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let k = 0; k < pcm.length; k++) pcm[k] += d[k] / audio.numberOfChannels; }
        const parts = share(count), done = parts.map(() => 0), url = new URL(file, this.base).href;
        const pair = SECOND[file] || null, finish = (list) => {
          const notes = list.filter((n) => n.on < audio.duration).sort((a, b) => a.on - b.on || a.midi - b.midi);
          entry.notes = notes; entry.progress = 1;
          if (cache) cache.put(key, new Response(JSON.stringify(notes), { headers: { 'Content-Type': 'application/json', 'X-Size': String(track.size || 0) } })).catch(() => {});
          this.onChange();
        };
        if (pair && typeof navigator !== 'undefined' && navigator.gpu) {                              // the graphics card first: one worker, seconds instead of minutes
          const w = new Worker(new URL('../fly/notes.worker.js', import.meta.url), { type: 'module' }); workers.push(w);
          const got = await new Promise((resolve, reject) => {
            w.onmessage = ({ data }) => { if (data.notes || data.noCard) resolve(data); else { entry.progress = data.progress; if (!dead) this.onChange(); } }; w.onerror = () => reject(new Error('the fly could not start'));
            w.postMessage({ id: track.id, card: true, pcm, net: url, second: new URL(pair, this.base).href, judge: new URL(JUDGE, this.base).href, from: HERO_LO - WIDE_LO, to: HERO_HI - WIDE_LO + 1 }, [pcm.buffer]);
          });
          if (dead) return;
          if (got.notes) { finish(got.notes); return; }
          pcm = got.pcm; w.terminate(); workers.length = 0; entry.progress = 0;                         // no card here: the old way
        }
        let results = await Promise.all(parts.map(([from, to], i) => new Promise((resolve, reject) => {
          const w = new Worker(new URL('../fly/notes.worker.js', import.meta.url), { type: 'module' }); workers[i] = w;
          w.onmessage = ({ data }) => {
            if (data.error) { reject(new Error(data.error)); return; }
            if (data.notes || data.curves) { resolve(data.notes || data.curves); return; }
            done[i] = data.progress; entry.progress = done.reduce((a, b) => a + b, 0) / done.length; if (!dead) this.onChange();
          };
          w.onerror = () => reject(new Error('the fly could not start'));
          const mine = i === parts.length - 1 ? pcm : pcm.slice();                                  // each worker gets its own copy (the last one the original)
          w.postMessage({ id: track.id, pcm: mine, net: url, from, to, pair: !!pair }, [mine.buffer]);
        })));
        if (dead) return;
        if (pair) {
          const said = joinCurves(results), second = new URL(pair, this.base).href;
          results = await Promise.all(parts.map(([from, to], i) => new Promise((resolve, reject) => {
            const w = workers[i]; w.onmessage = ({ data }) => { if (data.error) reject(new Error(data.error)); else if (data.curves) resolve(data.curves); };
            w.postMessage({ id: track.id, said, net: second, from, to });
          })));
          if (dead) return;
          const last = joinCurves(results), w = workers[0];                                          // the judge sees all notes at once
          results = [await new Promise((resolve, reject) => { w.onmessage = ({ data }) => { if (data.error) reject(new Error(data.error)); else if (data.notes) resolve(data.notes); }; w.postMessage({ id: track.id, last, judge: new URL(JUDGE, this.base).href }); })];
          if (dead) return;
        }
        finish(results.flat());
      } catch {
        if (!dead) { entry.failed = Date.now(); this.onChange(); }
      } finally {
        for (const w of workers) w.terminate();
      }
    })();
    return job;
  }
}
