// Loader: everything the player needs about a song, with as little work and memory on the device as possible.
//
//  1. Waveform peaks come with index.json; the spectrogram, BPM + beat grid and key come from "<song>.wcdata", a
//     ~100 KB file precomputed at build time and fetched lazily. The browser never decodes a song when that exists.
//  2. Audio for offline/preload is streamed straight into Cache Storage (no ArrayBuffer held in JS).
//  3. Only if a song has no .wcdata (e.g. the GitHub-API fallback) does it fall back to decoding + analysing
//     in the browser, in a worker, and stores the result in IndexedDB.
import { applyMyGrid } from './mixedit.js';
import { CONFIG, MIME } from './config.js';
import { AudioCache, freshUrl, Prefs, Durations, idbGet, idbSet } from './store.js';
import { computePeaks, peakCount } from './peaks.js';
import { decodeWC } from './wcdata.js';
import { computeMix } from './mixinfo.js';

const MAX_SPECTRA = 6;   // spectrograms kept in memory (each ~100-300 KB)

export class Loader extends EventTarget {
  constructor() {
    super();
    this.buffers = new Map();   // trackId -> Promise<ArrayBuffer>   (fallback decode only)
    this.analyses = new Map();  // trackId -> Promise<{peaks,duration,spectro}|null>
    this.pre = new Map();       // trackId -> Promise<wcdata|null>
    this.peaksNow = new Map();  // trackId -> Uint8Array   (sync lookup for rendering)
    this.detailNow = new Map(); // trackId -> detailed waveform (100 columns / s, [peak, low, mid, high]) for the DJ controller
    this.spectroNow = new Map();// trackId -> spectro      (sync lookup, a few recent ones)
    this.progress = new Map();  // trackId -> 0..1
  }

  get saveData() { return Prefs.get('saveData') || navigator.connection?.saveData; }
  isCached(track) { return AudioCache.has(track.url, track.size); }
  /** where to play a song from: its address, which the service worker answers with the stored copy; but not when the site has a newer version of the song */
  srcOf(track) { return navigator.onLine !== false && AudioCache.stale(track.url, track.size) ? freshUrl(track.url, track.size) : track.url; }
  emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }
  mime(track) { return MIME[track.ext] || 'audio/mpeg'; }
  key(track) { return `${track.id}:${track.size || 0}:v7`; }

  /** Blob URL for a cached track (the Blob stays backed by the browser's storage), or null if it has to be streamed. */
  async cachedBlobUrl(track) {
    const r = await AudioCache.get(track.url, track.size);
    if (!r) return null;
    try {
      const b = await r.blob();
      return URL.createObjectURL(b.type ? b : new Blob([b], { type: this.mime(track) }));
    } catch { return null; }
  }

  rememberSpectro(id, spec) {
    if (!spec) return;
    this.spectroNow.delete(id);
    this.spectroNow.set(id, spec);
    while (this.spectroNow.size > MAX_SPECTRA) this.spectroNow.delete(this.spectroNow.keys().next().value);
  }

  /** Synchronous best-known peaks (manifest or earlier analysis). */
  peaks(track) { return track.peaks || this.peaksNow.get(track.id) || null; }

  setPeaks(track, peaks, duration) {
    this.peaksNow.set(track.id, peaks);
    if (duration && !track.duration) { track.duration = duration; Durations.set(track.id, duration); }
    this.emit('peaks', { track });
  }

  /** the detailed waveform of a track, once its .wcdata has been loaded (null before / when there is none) */
  detail(track) { return this.detailNow.get(track.id) || null; }
  /** the same, but fetches it when it is not here: null until it has arrived (the DJ asks again with its next plan) */
  wantDetail(track) {
    const d = this.detailNow.get(track.id);
    if (d) return d;
    this.precomputed(track).then((wc) => {
      if (!wc?.detail || this.detailNow.has(track.id)) return;
      this.detailNow.set(track.id, wc.detail);
      while (this.detailNow.size > 4) this.detailNow.delete(this.detailNow.keys().next().value);
    });
    return null;
  }

  // ---------------------------------------------------------------- precomputed data (.wcdata)
  precomputed(track) {
    if (!track.dataUrl) return Promise.resolve(null);
    if (this.pre.has(track.id)) return this.pre.get(track.id);
    const p = (async () => {
      const r = await fetch(track.dataUrl);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const wc = await decodeWC(await r.arrayBuffer());
      this.setPeaks(track, wc.peaks, wc.header.duration);
      this.rememberSpectro(track.id, wc.spectro);
      if (wc.detail) { this.detailNow.delete(track.id); this.detailNow.set(track.id, wc.detail); while (this.detailNow.size > 4) this.detailNow.delete(this.detailNow.keys().next().value); }
      track.bpm = wc.header.bpm; track.beatOffset = wc.header.beatOffset; track.keyName = wc.header.key;
      this.emit('pre', { track });
      return wc;
    })().catch((e) => { console.info('[WaveCloud] no precomputed data for', track.title, e.message); setTimeout(() => { if (this.pre.get(track.id) === p) this.pre.delete(track.id); }, 10000); return null; });      // (the network may be back in a while: ask again then)
    this.pre.set(track.id, p);
    while (this.pre.size > 8) this.pre.delete(this.pre.keys().next().value);
    return p;
  }

  // ---------------------------------------------------------------- analysis (precomputed first, decode as a fallback)
  analyse(track, { spectro = false } = {}) {
    const mapKey = track.id + (spectro ? ':s' : '');
    if (this.analyses.has(mapKey)) return this.analyses.get(mapKey);
    const p = (async () => {
      if (track.dataUrl) {
        const wc = await this.precomputed(track);
        if (wc) return { peaks: wc.peaks, duration: wc.header.duration, spectro: wc.spectro };
      }
      if (spectro && this.analyses.has(track.id)) {
        const r = await this.analyses.get(track.id);
        if (r?.spectro) return r;
      }
      const stored = await idbGet(this.key(track));
      if (stored) {
        if (stored.peaks) this.setPeaks(track, stored.peaks, stored.duration);
        if (stored.spectro) this.rememberSpectro(track.id, stored.spectro);
        if (stored.bpm) { track.bpm = stored.bpm; track.beatOffset = stored.beatOffset; }
        if (stored.mix) { track.mix = stored.mix; applyMyGrid(track); }
        if (!spectro || stored.spectro) return stored;
      }
      if (!spectro && this.peaks(track)) return { peaks: this.peaks(track), duration: track.duration };

      // fallback: no precomputed data -> download, decode and analyse in the browser (slow, memory hungry, but works)
      const buf = await this.getBuffer(track);
      this.progress.set(track.id, 0.7); this.emit('progress', { track, value: 0.7 });
      const mono = await this.decode(buf);
      if (!mono) return null;
      const peaks = computePeaks(mono.samples, peakCount(mono.duration));
      this.setPeaks(track, peaks, mono.duration);
      const a = await this.runAnalysis(track, mono.samples, mono.rate).catch(() => null);
      // the same beat grid / drops / key data the build precomputes, so DJ mode also works for these songs
      const mix = a ? computeMix({ bpm: a.bpm, beatOffset: a.beatOffset, bpmConf: a.bpmConf, dIn: a.dIn, dOut: a.dOut, gridOk: a.gridOk, gridMs: a.gridMs, key: a.key.name, keyConf: a.key.conf, keyChroma: a.key.chroma, keyVec: a.key.vec, rmsDb: a.rmsDb, lufs: a.lufs, tempoVar: a.tempoVar, wp: a.wp, kl: a.kl, phC: a.phC, phS: a.phS, ph3: a.ph3, meter: a.meter, phLow: a.phLow, phMid: a.phMid, vx: a.vx, vf0: a.vf0 }, a.spectro, mono.duration, a.detail) : null;
      const result = { peaks, duration: mono.duration, spectro: a?.spectro || null, bpm: a?.bpm || 0, beatOffset: a?.beatOffset || 0, mix };
      if (mix) { track.mix = mix; applyMyGrid(track); }
      if (a) { this.rememberSpectro(track.id, a.spectro); track.bpm = a.bpm; track.beatOffset = a.beatOffset; track.keyName = a.key.name; }
      this.progress.delete(track.id);
      await idbSet(this.key(track), result);
      this.emit('analysis', { track, ...result });
      return result;
    })().catch((e) => { console.warn('[WaveCloud] analysis failed for', track.title, e); return null; });
    this.analyses.set(mapKey, p);
    p.then((r) => {
      if (!r) this.analyses.delete(mapKey);                                   // failed: may be tried again
      while (this.analyses.size > MAX_SPECTRA * 2) this.analyses.delete(this.analyses.keys().next().value);
    });
    return p;
  }

  async decode(arrayBuffer) {
    const OAC = self.OfflineAudioContext || self.webkitOfflineAudioContext;
    if (!OAC) return null;
    const ctx = new OAC(1, 1, CONFIG.analysisRate);
    let audio;
    try { audio = await ctx.decodeAudioData(arrayBuffer.slice(0)); }
    catch (e) { console.warn('[WaveCloud] decode failed', e); return null; }
    const n = audio.length, ch = audio.numberOfChannels;
    const mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const d = audio.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / ch;
    }
    return { samples: mono, rate: audio.sampleRate, duration: audio.duration };
  }

  runAnalysis(track, samples, rate) {
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL('./spectro-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') this.emit('progress', { track, value: 0.75 + m.value * 0.25 });
        else if (m.type === 'done') { w.terminate(); resolve(m.result); }
      };
      w.onerror = (e) => { w.terminate(); reject(e); };
      w.postMessage({ samples, sampleRate: rate }, [samples.buffer]);
    });
  }

  // ---------------------------------------------------------------- audio download (fallback decode only)
  getBuffer(track) {
    if (this.buffers.has(track.id)) return this.buffers.get(track.id);
    const p = (async () => {
      if (track.blob) return track.blob.arrayBuffer();           // a file opened from this device
      const hit = await AudioCache.get(track.url, track.size);
      if (hit) return hit.arrayBuffer();
      const r = await fetch(track.url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const total = Number(r.headers.get('content-length')) || track.size || 0;
      if (!r.body) return r.arrayBuffer();
      const reader = r.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        if (total) { const v = Math.min(0.7, (got / total) * 0.7); this.progress.set(track.id, v); this.emit('progress', { track, value: v }); }
      }
      const out = new Uint8Array(got);
      let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.length; }
      return out.buffer;
    })().then(async (buf) => {
      if (track.local) return buf;                               // never store device files in the offline cache
      await AudioCache.put(track.url, buf, this.mime(track));
      this.emit('cached', { track });
      return buf;
    }).catch((e) => { this.buffers.delete(track.id); throw e; });
    this.buffers.set(track.id, p);
    p.then(() => setTimeout(() => this.buffers.delete(track.id), 10000)).catch(() => {});
    return p;
  }

  // ---------------------------------------------------------------- background work
  /** Cache the audio (streamed, nothing held in JS) and fetch the small precomputed data. */
  async warm(track) {
    if (track.local) { await this.analyse(track).catch(() => null); return null; }
    if (this.saveData) return null;
    await this.analyse(track).catch(() => null);
    if (this.isCached(track)) return null;
    if (track.dataUrl || this.peaks(track)) {
      try { await AudioCache.fetchInto(track.url, track.size); this.emit('cached', { track }); } catch { /* offline / quota */ }
      return null;
    }
    return this.getBuffer(track).catch(() => null);
  }

  /** Warm the next track in the queue. */
  preload(track) {
    if (track.local) return this.warm(track);
    if (this.saveData) return Promise.resolve();
    if (this.isCached(track) && (this.peaks(track) || track.dataUrl)) { this.precomputed(track); return Promise.resolve(); }
    return this.warm(track);
  }
}
