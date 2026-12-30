// The note fly listens to a whole song, off the page's thread. The page starts a few of these workers, each with the same sound and its own stretch of notes
// (every note has its own copy of the fly, so the notes do not depend on each other): the ears (notewide.js) hear the song, the net reads the notes from..to, and
// what comes back is the note list: pitch, start, end, and how surely it sounds. js/herofly.js shares the work out and puts the answers together.
// The big fly has a second look: the first message (pair: true) gives back the curves of the stretch; when the page has the curves of all notes it sends them to every worker (said), and a small second fly
// goes over the worker's own stretch, seeing what was heard on the other notes; the page puts those curves together too, and one worker lets the judge (notejudge.js) decide what is a note (judge). Where there is a graphics card one worker does all of it there (card: true, notegpu.js), in seconds.
import { makeNoteNet, noteCurves, secondCurves, decodeNotes } from './notes.js';
import { listen } from './notewide.js';
import { readNet } from './netfile.js';
import { gpuFly } from './notegpu.js';
import { makeJudge, judgeNotes } from './notejudge.js';

const nets = new Map();                                                  // url -> promise of { net, level }
const load = (url) => {
  if (!nets.has(url)) nets.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return /\.f16(\?|$)/.test(url) ? r.arrayBuffer().then(readNet) : r.json(); }).then((j) => ({ j, get net() { return this.own ||= makeNoteNet(j); }, get judge() { return this.wise ||= makeJudge(j); }, level: j.info.level || {} })).catch((e) => { nets.delete(url); throw e; }));
  return nets.get(url);
};

let ear = null;                                                          // what the ears heard, kept for the second look

/** both flies on the graphics card. Answers { id, notes }, or { id, noCard: true, pcm } (the sound comes back) when that is not possible here */
async function onCard({ id, pcm, net, second, judge, from, to }) {
  try {
    const [a, b, c] = await Promise.all([load(net), load(second), load(judge)]), one = await gpuFly(a.j), two = one && await gpuFly(b.j);
    if (!two) { self.postMessage({ id, noCard: true, pcm }, [pcm.buffer]); return; }
    self.postMessage({ id, progress: 0.02 });
    const heard = listen(pcm); self.postMessage({ id, progress: 0.3 });
    const said = await one.curves(heard, from, to, null, (p) => self.postMessage({ id, progress: 0.3 + 0.5 * p })), last = await two.curves(heard, from, to, said, (p) => self.postMessage({ id, progress: 0.8 + 0.2 * p }));
    one.free(); two.free(); self.postMessage({ id, notes: judgeNotes(c.judge, last, heard) });
  } catch (e) { self.postMessage({ id, noCard: true, why: String(e?.message || e), pcm }, [pcm.buffer]); }
}

/** message: { id, card: true, pcm, net, second, judge, from, to } for the graphics card, { id, said, net, from, to } for the second look (gives curves), { id, last, judge } for the judge (gives notes; last: the curves of all notes), or { id, pair, pcm (Float32Array, 44 100 Hz), net (url of the fly's weights), from, to (notes, counted from the lowest note of the wide ears) } */
self.onmessage = async ({ data }) => {
  if (data.card) { onCard(data); return; }
  let { id, pcm, net: url, from, to, pair, said } = data;
  try {
    if (data.last) { self.postMessage({ id, notes: judgeNotes((await load(data.judge)).judge, data.last, ear) }); return; }
    const { net, level } = await load(url), notes = [];
    if (said) {
      const { on, start, n } = secondCurves(net, ear, said, from, to); self.postMessage({ id, curves: { on, start, n, from, to } }, [on.buffer, start.buffer]); return;
    }
    ear = listen(pcm); const curves = pair ? { on: new Float32Array((to - from) * ear.n), start: new Float32Array((to - from) * ear.n) } : null;
    pcm = null;
    self.postMessage({ id, progress: 0 });
    for (let k = from; k < to; k += 3) {                                 // three notes at a time: the progress, and the curves stay small
      const hi = Math.min(to, k + 3);
      const c = noteCurves(net, ear, k, hi);
      if (pair) { curves.on.set(c.on, (k - from) * c.n); curves.start.set(c.start, (k - from) * c.n); } else for (const x of decodeNotes(c, level)) notes.push(x);
      self.postMessage({ id, progress: (hi - from) / (to - from) });
    }
    if (pair) self.postMessage({ id, curves: { ...curves, n: ear.n, from, to } }, [curves.on.buffer, curves.start.buffer]); else self.postMessage({ id, notes });
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
