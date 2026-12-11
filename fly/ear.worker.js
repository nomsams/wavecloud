// The fly listens to a whole song ahead of time (as a DJ cues the next record), off the page's thread: what each 20 ms sounds like,
// where every beat falls, and which beats start a bar. Each beat is then put on the start of its kick (kicks.js).
import { makeFly } from './net.js';
import { BANDS, FPS, RATE, makeAnalyser, allFrames } from './features.js';
import { trackBeats, barStart } from './beats.js';
import { findKicks } from './kicks.js';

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
    // which beats there are and which one is the 1 stay the brain's own finding; only where each one sits is taken from its kick
    const on = findKicks(pcm, RATE, beats.map((f) => f / FPS));
    self.postMessage({ id, frames, beats: on.times.map((t) => t * FPS), kick: on.kick, shift: on.moved, oneIn: barStart(beats, bar, 0, 90 * FPS), oneOut: barStart(beats, bar, n - 90 * FPS) }, [frames.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
