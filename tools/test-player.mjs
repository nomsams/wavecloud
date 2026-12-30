// node tools/test-player.mjs  - the real player, queue and DJ engine (js/player.js, js/dj.js, js/store.js, js/loader.js) on make-believe audio elements:
// quick song changes, shuffle and repeat, a failed song, "Next" in every DJ state, the sleep timer, replaced songs
import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';
setMaxListeners(100);

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
// ---- just enough of a browser
class Audio extends EventTarget {
  constructor() { super(); this.paused = true; this.ended = false; this.muted = false; this._volume = 1; this.duration = NaN; this.readyState = 0; this.at = {}; this.dataset = {}; this.style = {}; this.playbackRate = 1; this.defaultPlaybackRate = 1; this._t = 0; this.plays = 0; this.block = false; this.error = null; }
  get volume() { return this._volume; } set volume(v) { this._volume = v; }
  get currentTime() { return this._t; } set currentTime(v) { this._t = v; }
  setAttribute(k, v) { this.at[k] = v; } getAttribute(k) { return this.at[k] ?? null; } hasAttribute(k) { return k in this.at; } removeAttribute(k) { delete this.at[k]; }
  get src() { return this.at.src || ''; } set src(v) { this.at.src = v; this.load(); }
  load() { this.paused = true; this.ended = false; this._t = 0; this.duration = NaN; this.readyState = 0; this.error = null; this.playbackRate = this.defaultPlaybackRate; }
  fire(...names) { for (const n of names) this.dispatchEvent(new Event(n)); }
  meta(d = 200) { this.duration = d; this.readyState = 4; this.fire('loadedmetadata', 'durationchange', 'canplay'); }        // the file has arrived
  async play() { this.plays++; if (this.block) throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); if (this.paused) { this.paused = false; this.ended = false; this.fire('play'); this.fire('playing'); } }
  pause() { if (!this.paused) { this.paused = true; this.fire('pause'); } }
  end() { this._t = this.duration; this.ended = true; this.fire('ended'); }
}
const node = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'parameters' ? { get: () => ({ value: 1 }) } : ['connect', 'disconnect', 'start', 'stop', 'getFloatTimeDomainData', 'getByteFrequencyData'].includes(k) ? () => {} : (o[k] = Object.assign({ value: 0 }, { setTargetAtTime(v) { this.value = v; }, setValueAtTime(v) { this.value = v; }, cancelScheduledValues() {} }))) });
class AudioContext { constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 44100; this.destination = {}; } resume() { return Promise.resolve(); } }
for (const n of ['Gain', 'BiquadFilter', 'DynamicsCompressor', 'Delay', 'BufferSource', 'MediaElementSource', 'ChannelMerger']) AudioContext.prototype['create' + n] = node;
AudioContext.prototype.createAnalyser = () => { const a = node(); a.frequencyBinCount = 1024; return a; };
const box = {}, on = {};
const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, append() {}, setAttribute() {}, remove() {}, querySelector: () => null, getContext: () => null, toDataURL: () => '', textContent: '' });
const net = { status: 200, calls: [] }, stores = new Map();
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test', onLine: true, maxTouchPoints: 0, serviceWorker: { controller: {} } }, configurable: true });
Object.assign(globalThis, {
  Audio, AudioContext, window: globalThis, self: globalThis, location: { href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:', hostname: 'localhost' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }, removeItem: (k) => { delete box[k]; } },
  document: Object.assign(new EventTarget(), { hidden: false, body: el(), documentElement: el(), createElement: el, getElementById: el, querySelector: el, querySelectorAll: () => [], baseURI: 'http://localhost/' }),
  addEventListener: (t, f) => { (on[t] ||= []).push(f); }, removeEventListener() {},
  fetch: async (u) => { net.calls.push(String(u)); if (net.status === 0) throw new TypeError('Failed to fetch'); return new Response('new song', { status: net.status, headers: { 'Content-Length': '500000' } }); },
  dispatchEvent: () => true,
  caches: { open: async () => ({ match: async (u) => stores.get(u)?.clone(), put: async (u, r) => { stores.set(u, r); }, delete: async (u) => stores.delete(u), keys: async () => [] }) },
});
globalThis.Worker = undefined;
console.info = () => {}; console.warn = () => {};

const { Player } = await import('../js/player.js'), { Prefs, AudioCache } = await import('../js/store.js'), { Loader } = await import('../js/loader.js'), { DJ } = await import('../js/dj.js'), { Controller } = await import('../js/ctl-engine.js');
let ran = 0;
async function test(name, fn) { await fn(); ran++; console.log('ok  ', name); }
const mix = (bpm) => ({ bpm, bar0: 0, mt: 4, in: 8, out: 180, energy: 0.5, dIn: 0, dOut: 0, key: 'A minor', keyConf: 0.9, ok: 0.9, drops: [], breaks: [] });
const song = (id, more = {}) => ({ id, title: id, artist: 'x' + id, url: `http://localhost/songs/${id}.mp3`, size: 1000000, ext: 'mp3', duration: 200, peaks: new Uint8Array(10), tags: [], ...more });
const songs = (n) => Array.from({ length: n }, (_, i) => song('s' + i));
function make(prefs = {}) {
  for (const [k, v] of Object.entries({ shuffle: false, repeat: 'off', bass: false, eq: null, dj: 'off', recent: [], likes: [], saveData: true, volume: 0.9, djOrder: false, djMixer: '', taste: {}, ...prefs })) Prefs.set(k, v);
  const loader = new Loader(), p = new Player(loader);
  return { p, loader, a: p.audio };
}
const heard = (p) => p.decks.filter((a) => !a.paused && !a.ended).length;

await test('a start position belongs to its own song: a quick change of song does not take it along', async () => {
  const { p, a } = make(), [A, B] = songs(2);
  p.play(A, { queue: [A, B], at: 60 }); p.play(B, { queue: [A, B] }); a.meta();
  assert.equal(a.currentTime, 0);
  p.play(A, { queue: [A, B], at: 60 }); a.meta(); assert.equal(a.currentTime, 60);
});

await test('looking at what comes next does not move the queue, and a new shuffled round does not begin with the song that just played', async () => {
  const { p } = make({ shuffle: true, repeat: 'all' }), q = songs(4);
  for (let i = 0; i < 300; i++) {
    p.setQueue(q, q[0]); p.pos = 3; p.track = q[p.order[3]];
    const was = p.order.slice(), n = p.nextTrack();
    assert.deepEqual([p.order, p.pos], [was, 3]); assert.notEqual(n.track, p.track); assert.equal(p.nextTrack().track, n.track);
    p.next(); assert.equal(p.track, n.track); assert.equal(p.pos, 0); assert.equal(new Set(p.order).size, 4);
  }
});

await test('a song from outside the list plays first, then the list', async () => {
  const { p } = make(), [A, B, C] = songs(3);
  p.play(C, { queue: [A, B] }); assert.equal(p.pos, 0); assert.equal(p.nextTrack().track, A);
  p.next(); p.next(); assert.equal(p.track, B); assert.equal(p.nextTrack(), null);
});

await test('a restored song that fails to load does not start by itself; one that was playing carries on where it was', async () => {
  const { p, a } = make(), [A] = songs(1);
  p.play(A, { queue: [A], at: 30, autoplay: false }); a.error = { code: 2 }; a.fire('error'); await nap(450);
  assert.equal(a.paused, true); assert.equal(a.plays, 0);
  await p.toggle(); a.meta(); a.currentTime = 77; p.token++; a.fire('error'); await nap(450); a.meta();
  assert.equal(a.paused, false); assert.equal(a.currentTime, 77);
});

await test('the bass link of Disco leaves your own Bass Boost setting alone', async () => {
  const { p } = make();
  p.setBass(true, { save: false }); assert.equal(p.bass, true); assert.equal(Prefs.get('bass'), false);
  p.setBass(true); assert.equal(Prefs.get('bass'), true);
});

await test('a song that was replaced on the site: the new one plays and is stored, the old copy only offline', async () => {
  const { p, a, loader } = make(), old = song('r', { size: 900000 }), S = song('r', { size: 500000 });
  await AudioCache.put(old.url, new Uint8Array(900000).buffer, 'audio/mpeg');
  assert.equal(loader.srcOf(old), old.url); assert.equal(loader.srcOf(S), S.url + '?v=500000');
  navigator.onLine = false; assert.equal(loader.srcOf(S), S.url); navigator.onLine = true;
  p.play(S, { queue: [S] }); assert.match(a.src, /\?v=500000$/);
  net.calls.length = 0; await AudioCache.fetchInto(S.url, S.size);
  assert.deepEqual(net.calls, [S.url + '?v=500000']); assert.equal(await stores.get(S.url).clone().text(), 'new song'); assert.equal(loader.srcOf(S), S.url);
});

await test('analysis data that could not be fetched is asked for again, not given up for good', async () => {
  const { loader } = make(), S = song('w', { dataUrl: 'http://localhost/songs/w.wcdata' }), real = setTimeout;
  net.status = 0; net.calls.length = 0; globalThis.setTimeout = (f, ms, ...x) => real(f, Math.min(ms, 5), ...x);
  await loader.precomputed(S); await loader.precomputed(S); assert.equal(net.calls.length, 1);          // (not at once)
  await nap(20); await loader.precomputed(S); assert.equal(net.calls.length, 2);
  globalThis.setTimeout = real; net.status = 200;
});

await test('two tabs: each writes only what was changed in it, and likes and playlists are taken over from the other', async () => {
  const KEY = 'wavecloud.prefs.v1', read = () => JSON.parse(box[KEY]);
  Prefs.set('likes', ['a']); Prefs.flush(); assert.equal(read().saveV, 1); assert.equal(read().volume, Prefs.get('volume'));
  box[KEY] = JSON.stringify({ ...read(), likes: ['b', 'a'], theme: 'dark' });                              // the other tab
  for (const f of on.storage) f({ key: KEY, newValue: box[KEY] });
  assert.deepEqual(Prefs.get('likes'), ['b', 'a']);
  Prefs.set('volume', 0.3); Prefs.flush();
  assert.deepEqual([read().likes, read().theme, read().volume], [['b', 'a'], 'dark', 0.3]);
  Prefs.use('viz', 'spec'); Prefs.set('sort', 'title'); Prefs.flush(); assert.notEqual(read().viz, 'spec');
});

// ---- the DJ
async function djSet(prefs = {}, n = 4, more = () => ({})) {
  const { p, loader } = make({ dj: 'smooth', ...prefs }), q = Array.from({ length: n }, (_, i) => song('d' + i, { mix: mix(120 + i), ...more(i) })), dj = new DJ(p, loader);
  p.play(q[0], { queue: q }); p.audio.meta(); p.audio.currentTime = 60; await nap(0);
  dj.ensure(); clearInterval(dj.ticker?.timer);
  const tick = (sec = 0.05, k = 1) => { for (let i = 0; i < k; i++) { for (const a of p.decks) if (!a.paused && !a.ended) { a._t += sec * a.playbackRate; if (a.src && !a.src.startsWith('data:') && !a.readyState) a.meta(); } else if (a.src && !a.src.startsWith('data:') && !a.readyState) a.meta(); dj.tick(); } };
  return { p, dj, q, tick };
}

await test('DJ: Next mixes into the next song and ends with one song playing', async () => {
  const { p, dj, q, tick } = await djSet();
  p.skipTrack(); for (let i = 0; i < 800 && !(p.track === q[1] && !dj.tx); i++) { tick(); if (i % 20 === 0) await nap(0); }
  assert.equal(p.track, q[1]); assert.equal(dj.tx, null); assert.equal(heard(p), 1); assert.equal(p.audio.paused, false);
});

await test('DJ: Next works with "repeat one" on, and with the sleep timer at the end of this track', async () => {
  for (const set of [(p) => { p.repeat = 'one'; }, (p) => { p.sleepMode = 'track'; }]) {
    const { p, q } = await djSet(); set(p); p.skipTrack(); assert.equal(p.track, q[1]);
  }
});

await test('DJ: the sleep timer "end of this track" stops at the end instead of mixing on', async () => {
  const { p, dj, q, tick } = await djSet();
  p.setSleep('track'); p.audio.currentTime = 150; tick(0.05, 980);
  assert.equal(dj.tx, null); assert.equal(p.track, q[0]);
  p.audio.end(); assert.equal(p.track, q[1]); assert.equal(heard(p), 0);
});

await test('DJ: Next during a tape stop starts the next song at once (it used to go silent)', async () => {
  const { p, dj, q, tick } = await djSet();
  const pl = { A: q[0], B: q[1], type: 'brake', brakeT: 1.5, startA: 60.2, D: 2.2, lead: 0.3, cueB: 4, rB: 1, trimB: 1, quick: false, at: performance.now() };
  dj.plan = pl; dj.prepare(pl); dj.idle.el.meta(); dj.begin(pl); assert.ok(dj.tx?.brake); tick(0.05, 2);
  p.skipTrack(); tick();
  assert.equal(p.track, q[1]); assert.equal(dj.tx, null); assert.equal(heard(p), 1); assert.equal(p.audio.paused, false);
});

await test('DJ: Next between songs of very different tempos starts right away (Full DJ)', async () => {
  for (let i = 0; i < 12; i++) {
    const { p, dj, q } = await djSet({ dj: 'full' }, 2, (k) => ({ id: `far${i}-${k}`, mix: mix(k ? 150 : 110) }));
    assert.ok(dj.mixNext()); assert.equal(dj.plan.B, q[1]); assert.ok(dj.plan.startA - p.audio.currentTime < 1, 'starts in ' + (dj.plan.startA - p.audio.currentTime));
  }
});

await test('DJ: a mix that is called off leaves no echo open and does not touch the mix after it', async () => {
  const { p, dj, q } = await djSet();
  const pl = (B) => ({ A: p.track, B, type: 'brake', slam: true, brakeT: 1.5, startA: 60.2, D: 2.2, lead: 0.3, cueB: 4, rB: 1, trimB: 1, quick: false, at: performance.now() });
  const a = pl(q[1]); dj.prepare(a); dj.idle.el.meta(); dj.begin(a);
  const deck = dj.cur; deck.echo(true, 0.4); assert.equal(deck.snd.gain.value, 1);
  p.play(q[2]); assert.equal(dj.tx, null); assert.equal(deck.snd.gain.value, 0); assert.equal(heard(p), 1);
});

await test('DJ: the same song twice in the queue: a mix goes on from the right place', async () => {
  const { p, q } = await djSet();
  p.setQueue([q[0], q[1], q[0], q[2]], q[0]); p.pos = 1; p.track = q[1];
  p.handover(p.decks[1], q[0]); assert.equal(p.pos, 2); assert.equal(p.nextTrack().track, q[2]);
});

await test('DJ: the second deck is silent when the sound is muted', async () => {
  const { p } = make(); p.toggleMute(); assert.equal(p.makeDeckElement().muted, true);
});

// ---- the DJ controller
async function desk(list) {
  const { p, loader } = make(), c = new Controller(p, loader);
  c.library = () => list; assert.equal(c.open(), true); await nap(5);
  const load = async (i, t) => { const done = c.load(i, t); c.decks[i].el.meta(); assert.equal(await done, true); };
  return { c, load, quiet: () => c.decks.every((d) => d.el.paused) };
}

await test('controller: a start that waits for the beat does not start the song that was loaded instead, nor anything after closing', async () => {
  const [A, B, C] = songs(3).map((t) => ({ ...t, mix: mix(60) })), { c, load, quiet } = await desk([A, B, C]);
  await load(0, A); await load(1, B); c.play(0); c.decks[0].el.currentTime = 20.3;
  c.seek(1, 60); assert.equal(c.leadIn(1, 8), true); assert.ok(c.decks[1]._ls, 'waits for the beat of the other deck'); assert.equal(c.decks[1].el.paused, true);
  await load(1, C); await nap(1100); assert.equal(c.decks[1].el.paused, true);
  c.seek(1, 60); c.leadIn(1, 8); assert.ok(c.decks[1]._ls); c.close(); await nap(1100); assert.ok(quiet());
});

await test('controller: a recording whose songs are still loading does not start after closing', async () => {
  const [A] = songs(1).map((t) => ({ ...t, mix: mix(120) })), { c, load, quiet } = await desk([A]);
  await load(0, A); c.play(0); c.startRec(); await nap(10); c.set(0, 'vol', 0.5); const s = c.stopRec(); assert.ok(s);
  c.pause(0); c.unload(0);
  const run = c.playSession(s); assert.equal(c.seq.busy, true); c.close(); c.decks[0].el.meta(); await run; await nap(5);
  assert.equal(c.seq.playing, false); assert.ok(quiet());
  c.open(); const again = c.playSession(s); await nap(1); if (!c.decks[0].ready) c.decks[0].el.meta(); await again; assert.equal(c.seq.playing, true); assert.equal(c.decks[0].el.paused, false); c.close();
});

await test('DJ: pause in the middle of a mix stops both songs, and play goes on with it', async () => {
  const q = songs(3).map((t) => ({ ...t, mix: mix(120) })), { p } = make({ dj: 'off' }), dj = new DJ(p, p.loader);
  dj.setMode('full'); p.play(q[0], { queue: q }); for (const d of p.decks) d.meta(); await nap(30);
  p.next(); await nap(30); for (const d of p.decks) if (!d.readyState) d.meta(); await nap(300);
  p.pause(); await nap(100); assert.equal(heard(p), 0); await nap(300); assert.equal(heard(p), 0);
  await p.toggle(); await nap(100); assert.ok(heard(p) >= 1);
  for (let i = 0; i < 12; i++) { p.play(q[i % 3], { queue: q }); await nap(3); }
  for (const d of p.decks) if (!d.readyState) d.meta();
  await nap(100); assert.equal(p.track, q[2]); assert.equal(heard(p), 1);
  dj.setMode('off');
});

console.log(`${ran} checks passed`);
process.exit(0);
