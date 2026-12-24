// The note fly listens to a whole song, off the page's thread. The page starts a few of these workers, each with the same sound and its own stretch of notes
// (every note has its own copy of the fly, so the notes do not depend on each other): the ears (notewide.js) hear the song, the net reads the notes from..to, and
// what comes back is the note list: pitch, start, end, and how surely it sounds. js/herofly.js shares the work out and puts the answers together.
import { makeNoteNet, noteCurves, decodeNotes } from './notes.js';
import { listen } from './notewide.js';
import { readNet } from './netfile.js';

const nets = new Map();                                                  // url -> promise of { net, level }
const load = (url) => {
  if (!nets.has(url)) nets.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return /\.f16(\?|$)/.test(url) ? r.arrayBuffer().then(readNet) : r.json(); }).then((j) => ({ net: makeNoteNet(j), level: j.info.level || {} })).catch((e) => { nets.delete(url); throw e; }));
  return nets.get(url);
};

/** message: { id, pcm (Float32Array, 44 100 Hz), net (url of the fly's weights), from, to (notes, counted from the lowest note of the wide ears) } */
self.onmessage = async ({ data: { id, pcm, net: url, from, to } }) => {
  try {
    const { net, level } = await load(url), ear = listen(pcm), notes = [];
    pcm = null;
    self.postMessage({ id, progress: 0 });
    for (let k = from; k < to; k += 3) {                                 // three notes at a time: the progress, and the curves stay small
      const hi = Math.min(to, k + 3);
      for (const x of decodeNotes(noteCurves(net, ear, k, hi), level)) notes.push(x);
      self.postMessage({ id, progress: (hi - from) / (to - from) });
    }
    self.postMessage({ id, notes });
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
