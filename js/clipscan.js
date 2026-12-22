// Looks at a video clip (in the page): small pictures all through it, its sound through the beat net, its first and last picture, and from
// that the record of the clip: look, pace, black parts, scratching, the beats of its sound, the grid of its picture and the rhythms.
// The record is what tools/clip-lab.html saves to clips/clips.json (nothing of the video itself) and what the mixer reads.
import { RATE } from '../fly/features.js';
import { gridOf, longOf } from '../fly/eye.js';
import { impactOf } from './giftime.js';
import { gridFromBeats, gridFromImpacts, makeRhythm } from './clipgrid.js';
import { findCuts } from './clipcuts.js';
import { SIDE, lumaOf, signature, lookOf, motionOfPictures, blackRuns, revealScore, scratchScore, cutsOf, paceOf, splitBeats } from './clipstyle.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** a <video> for a Blob or an address, with its size and length known */
export async function openVideo(src) {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto'; video.crossOrigin = 'anonymous';
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  video.src = url;
  await new Promise((res, rej) => { video.onloadedmetadata = res; video.onerror = () => rej(new Error('this video cannot be read here')); });
  // revoke() lets go of the address AND of the video itself (its decoder stays in memory until the element is collected otherwise: 38 clips read one after the other are 38 decoders)
  return { video, url, revoke: () => { if (typeof src !== 'string') URL.revokeObjectURL(url); video.removeAttribute('src'); video.load(); }, duration: video.duration * 1000, w: video.videoWidth, h: video.videoHeight };
}
export async function seek(video, ms) {
  const t = Math.max(0, Math.min(video.duration - 0.001, ms / 1000));
  if (Math.abs(video.currentTime - t) < 0.0005 && video.readyState >= 2) return;
  await new Promise((res) => { const done = () => { video.removeEventListener('seeked', done); res(); }; video.addEventListener('seeked', done); video.currentTime = t; setTimeout(done, 4000); });
}

/** the picture on screen now as SIDE x SIDE RGBA (in two steps so that nothing is skipped over) */
function grabber() {
  const mid = document.createElement('canvas'), small = document.createElement('canvas');
  mid.width = mid.height = SIDE * 4; small.width = small.height = SIDE;
  const mg = mid.getContext('2d', { willReadFrequently: true }), sg = small.getContext('2d', { willReadFrequently: true });
  mg.imageSmoothingQuality = sg.imageSmoothingQuality = 'high';
  return (video) => { mg.drawImage(video, 0, 0, mid.width, mid.height); sg.drawImage(mid, 0, 0, SIDE, SIDE); return new Uint8ClampedArray(sg.getImageData(0, 0, SIDE, SIDE).data); };
}

/** The clip's own frame period (ms) from the times of the pictures it showed: the lower quartile of the gaps (a dropped picture only makes a gap longer), 0 if there are too few. */
export function framePeriod(times) {
  if (times.length < 8) return 0;
  const gaps = []; for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  return gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 4)];
}
/** a pass at the clip's own frame rate is complete when (nearly) no gap is longer than one and a half frames, and the browser says it presented (nearly) no picture that was not written down
 *  (`missed`: the pictures it presented between two that were; a pass that only ever sees every other picture has even gaps and is caught by that count alone) */
export function passComplete(times, missed = 0) {
  const p = framePeriod(times); if (!p) return false;
  let late = 0; for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > 1.5 * p) late++;
  return late <= 0.03 * (times.length - 1) && missed <= 0.03 * times.length;
}

/** The pictures of a clip, as small copies: EVERY picture the clip has (step 0, the default: 30 a second for a 30 a second clip; the lab used to take about 24 and unevenly), or one every `step` ms.
 *  By playing the video fast and writing down each picture shown, or by jumping from picture to picture. @returns [{t, rgba}] */
export async function samplePictures(video, { step = 0, maxSamples = 3000, onProgress, how = 'auto', rate = 2 } = {}) {
  const grab = grabber(), total = video.duration * 1000, native = !(step > 0), every = native ? 12 : Math.max(step, total / maxSamples), out = [];
  // by playing fast, writing down every picture shown. A pass that missed many pictures (a slow machine drops frames at 2x: one clip came back with a picture every 1.1 s)
  // is not accepted: it is done again at normal speed, and then by jumping from picture to picture, which misses nothing
  const need = Math.min(total / 44, (0.85 * total) / every); let seen = 0, missed = 0;
  if (how !== 'seek' && 'requestVideoFrameCallback' in video) {
    for (const r of [rate, 1]) {
      video.currentTime = 0; await seek(video, 0); out.length = 0;
      let last = -1e9, ended = false, stalled = performance.now(), shown = -1; missed = 0;
      video.playbackRate = r; video.muted = true;
      const frame = (now, meta) => {
        stalled = performance.now();
        if (meta.presentedFrames != null) { if (shown >= 0 && meta.presentedFrames - shown > 1) missed += meta.presentedFrames - shown - 1; shown = meta.presentedFrames; }
        if (meta.mediaTime * 1000 - last >= every * 0.9) { last = meta.mediaTime * 1000; out.push({ t: last, rgba: grab(video) }); onProgress?.(last / total); }
        if (!ended) video.requestVideoFrameCallback(frame);
      };
      video.onended = () => { ended = true; };
      video.requestVideoFrameCallback(frame);
      try { await video.play(); } catch { ended = true; }
      while (!ended && performance.now() - stalled < 3000) await wait(40);
      video.pause(); video.onended = null; video.playbackRate = 1;
      if (native ? passComplete(out.map((s) => s.t), missed) : out.length >= need) return out;    // it worked
      seen = native ? framePeriod(out.map((s) => s.t)) || seen : 0;
      if (r === 1) break;
    }
    out.length = 0;
  }
  const hop = native ? Math.max(12, Math.min(100, seen || 1000 / 30)) : every;                // jumping: one stop per picture of the clip (its period as the passes saw it, else 30 a second)
  if (native && total / hop > maxSamples) { for (let t = 0; t < total; t += total / maxSamples) { await seek(video, t); out.push({ t, rgba: grab(video) }); onProgress?.(t / total); } return out; }
  for (let t = 0; t < total; t += hop) { await seek(video, native ? t + hop / 2 : t); out.push({ t, rgba: grab(video) }); onProgress?.(t / total); }
  return out;
}
/** the pictures at an exact time of the clip */
export async function pictureAt(video, ms) { await seek(video, ms); return grabber()(video); }

let worker = null, jobs = new Map(), jobId = 0;
/** the sound of a clip through the beat net: { has, rms, seconds, beats (ms) }. A clip with no sound track says has: false. */
export async function scanAudio(blobOrUrl) {
  const bytes = blobOrUrl instanceof Blob ? await blobOrUrl.arrayBuffer() : await (await fetch(blobOrUrl)).arrayBuffer();
  let audio;
  try { audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes); } catch { return { has: false, rms: 0, seconds: 0, beats: [] }; }
  const pcm = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let k = 0; k < pcm.length; k++) pcm[k] += d[k] / audio.numberOfChannels; }
  let sum = 0; for (let k = 0; k < pcm.length; k += 5) sum += pcm[k] * pcm[k];
  const rms = Math.sqrt(sum / (pcm.length / 5 || 1)), seconds = audio.duration;
  if (rms < 0.004 || seconds < 1.5) return { has: rms >= 0.004, rms, seconds, beats: [] };               // silence: nothing to find
  if (!worker) {
    worker = new Worker(new URL('../fly/ear.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const j = jobs.get(data.id); if (!j) return; jobs.delete(data.id); if (data.error) j.reject(new Error(data.error)); else j.resolve(data); };
    worker.onerror = () => { for (const j of jobs.values()) j.reject(new Error('the beat net could not start')); jobs.clear(); worker = null; };
  }
  const id = ++jobId;
  const heard = await new Promise((resolve, reject) => { jobs.set(id, { resolve, reject }); worker.postMessage({ id, pcm }, [pcm.buffer]); }).catch(() => null);
  const FPS = RATE / 441;
  return { has: true, rms, seconds, beats: heard ? Array.from(heard.beats, (f) => Math.round((f / FPS) * 1000)) : [] };
}

/** the first and last picture of the loop of a rhythm (what a clip shows when it is mixed in and out) */
export async function edgesOf(video, rhythm) {
  if (!rhythm) return null;
  return { first: signature(await pictureAt(video, rhythm.in + 20)), last: signature(await pictureAt(video, rhythm.out - 40)) };
}

const r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;

/** everything about a clip, as a plain record (the pictures themselves are not kept) */
export async function analyseClip({ src, file = '', size = 0, onStep = () => {} }) {
  const open = await openVideo(src), { video, duration } = open;
  try {
    onStep('picture', 0);
    const samples = await samplePictures(video, { onProgress: (p) => onStep('picture', p) });
    const times = samples.map((s) => s.t), lumas = samples.map((s) => lumaOf(s.rgba)), step = (times.at(-1) - times[0]) / Math.max(1, times.length - 1);
    const motion = motionOfPictures(lumas), impact = impactOf(motion);
    const hits = Array.from(impact, (w, i) => ({ t: times[i], w }));
    const peaks = hits.filter((h, i) => h.w > 0.4 && h.w >= (hits[i - 1]?.w ?? 0) && h.w >= (hits[i + 1]?.w ?? 0)).length;
    const cuts = cutsOf(motion), black = blackRuns(lumas);
    const grids = new Uint8Array(samples.length * 108); samples.forEach((s, i) => grids.set(gridOf(s.rgba, SIDE), i * 108));      // the 6 x 6 colour grid of every picture, for the dissolve eyes of the cut fly (fly/eye.js)
    const [gap3, gap6] = longOf(grids);
    const picks = samples.filter((_, i) => i % Math.max(1, Math.floor(samples.length / 24)) === 0).map((s) => s.rgba);
    const look = lookOf(picks);
    const first = signature(samples[0].rgba), last = signature(await pictureAt(video, duration - 60));
    onStep('sound', 0);
    const sound = await scanAudio(typeof src === 'string' ? src : src);
    const audioGrid = sound.beats.length >= 6 ? gridFromBeats(sound.beats) : null;
    const music = !!audioGrid && audioGrid.error < 0.08 * audioGrid.period && sound.rms > 0.02;
    const visualGrid = gridFromImpacts(hits);
    const pace = paceOf({ hitsPerSec: peaks / (duration / 1000), cutsPerSec: cuts.length / (duration / 1000), motion: motion.reduce((a, b) => a + b, 0) / motion.length });
    // the rhythms: the music's (a stretch of steady beats each) when there is music, else the picture's
    const rhythms = [];
    if (music) for (const seg of splitBeats(sound.beats)) {
      const inside = sound.beats.filter((b) => b >= seg.from - 1 && b <= seg.to + 1), g = gridFromBeats(inside);
      if (g && inside.length >= 4) rhythms.push({ ...makeRhythm({ start: g.start, period: g.period, every: 1 }, duration, hits.filter((h) => h.t >= seg.from && h.t <= seg.to), 'audio'), label: `music ${Math.round(60000 / g.period)} BPM` });
    }
    if (!rhythms.length && visualGrid) rhythms.push({ ...makeRhythm(visualGrid, duration, hits, 'visual'), label: `picture ${Math.round(60000 / visualGrid.period)} BPM` });
    const loopEdges = await edgesOf(video, rhythms[0]);
    return {
      file, size, duration: Math.round(duration), w: open.w, h: open.h,
      look: Object.fromEntries(Object.entries(look).map(([k, v]) => [k, r3(v)])), pace: r3(pace),
      style: { reveal: r3(revealScore(lumas)), scratch: r3(scratchScore(lumas, motion)), cuts: cuts.map((i) => Math.round(times[i])), black: black.runs.map(([a, b]) => [Math.round(times[a]), Math.round(times[Math.min(b, times.length - 1)])]), blackFraction: r3(black.fraction) },
      sound: { has: sound.has, music, rms: r3(sound.rms), beats: sound.beats, grid: audioGrid ? { start: Math.round(audioGrid.start), period: r2(audioGrid.period) } : null },
      picture: { step: r2(step), t0: Math.round(times[0]), cuts: findCuts(times, motion).map((c) => ({ t: Math.round(c.t), v: r2(c.v) })), times: times.map(Math.round), motion: Array.from(motion, r2), bright: Array.from(lumas, (l) => Math.round(l.reduce((a, b) => a + b, 0) / l.length * 10) / 10), gap3: Array.from(gap3, r2), gap6: Array.from(gap6, r2), impact: Array.from(impact, r3), grid: visualGrid ? { start: Math.round(visualGrid.start), period: r2(visualGrid.period), strength: r3(visualGrid.strength) } : null, peaks },
      edges: { first, last }, loopEdges,
      rhythms, active: 0,
      content: 'nssfw',                                      // 'sfw' | 'nssfw': set in the lab; the app can show SFW only
    };
  } finally { open.revoke(); video.removeAttribute('src'); video.load(); }
}
