// The fly listens to a whole song ahead of time (as a DJ cues the next record), off the page's thread: what each 20 ms sounds like,
// where every beat falls, and which beats start a bar.
import { makeFly } from './net.js';
import { BANDS, FPS, makeAnalyser, allFrames } from './features.js';
import { trackBeats, barStart } from './beats.js';

const json = async (name) => { const r = await fetch(new URL(name, import.meta.url)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); };
let parts = null;
const load = () => (parts ||= Promise.all([json('mel.json'), json('beat.json')]).then(([mel, model]) => ({ analyse: makeAnalyser(mel), fly: makeFly(model) })).catch((e) => { parts = null; throw e; }));

self.onmessage = async ({ data: { id, pcm } }) => {
  try {
    const { analyse, fly } = await load();
    const frames = allFrames(analyse, pcm), n = frames.length / BANDS, beat = new Float32Array(n), bar = new Float32Array(n);
    fly.reset();
    for (let k = 0; k < n; k++) [beat[k], bar[k]] = fly.step(frames.subarray(k * BANDS, (k + 1) * BANDS));
    const beats = trackBeats(beat, bar);
    self.postMessage({ id, frames, beats, oneIn: barStart(beats, bar, 0, 90 * FPS), oneOut: barStart(beats, bar, n - 90 * FPS) }, [frames.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
