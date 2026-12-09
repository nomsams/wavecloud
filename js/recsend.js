// "Send" in the recordings of the DJ controller: the mixes in a recording (js/recmix.js) and the moves themselves. With the local server
// (node tools/serve.mjs) they are added to feedback/mix-feedback.jsonl; anywhere else they are saved as a file to hand over.
import { mixesIn } from './recmix.js';
import { analysedMix, gridMix, myGrid } from './mixedit.js';
import { toast } from './util.js';
import { VERSION } from './changelog.js';

/** the record that is sent: what was played (with the beat grid in use), the mixes found, and every move */
export function recordingRecord(s, library) {
  const songs = {};
  for (const id of new Set([...s.init.decks.map((d) => d.tid), ...s.ev.filter((e) => e[2] === 'load').map((e) => e[3])])) {
    const t = id && library.find((x) => x.id === id);
    if (!t) continue;
    const own = myGrid(id), m = own ? gridMix(analysedMix(t), own) : t.mix;
    songs[id] = { title: t.title, bpm: m?.bpm, bar0: m?.bar0, ...(own ? { yourGrid: true } : {}) };
  }
  return { kind: 'recording', when: new Date(s.date).toISOString(), version: VERSION, name: s.name, id: s.id, dur: s.dur, songs, mixes: mixesIn(s, songs), init: s.init, ev: s.ev };
}

const local = () => ['localhost', '127.0.0.1'].includes(location.hostname);

export async function sendRecording(s, library) {
  const r = recordingRecord(s, library), n = r.mixes.length;
  const found = n ? `${n} ${n === 1 ? 'mix' : 'mixes'} found` : 'No mix found (play one song, bring in the other, take the first one out)';
  if (local()) {
    try {
      const res = await fetch('__feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) });
      if (res.ok) { toast(`${found}. Saved for Claude: say “read my recording”.`, 6000); return r; }
    } catch { /* a server without the feedback route: save a file instead */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(r)], { type: 'application/json' }));
  a.download = `wavecloud-recording-${s.id}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  toast(`${found}. Saved as a file: attach it in the chat.`, 6000);
  return r;
}
