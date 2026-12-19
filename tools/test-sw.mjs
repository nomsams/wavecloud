// node tools/test-sw.mjs  - runs the real sw.js against a mock Cache Storage and checks the "download once, keep until cleared" rules
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
let ran = 0;
async function test(name, fn) { await fn(); ran++; console.log('ok  ', name); }

/** a fresh service worker with an empty (or given) Cache Storage and a network that counts requests */
function boot(initial = {}) {
  const stores = new Map(Object.entries(initial).map(([k, v]) => [k, new Map(Object.entries(v))]));
  const handlers = {}, net = { calls: [], status: 200 };
  const key = (r) => (typeof r === 'string' ? r : r.url);
  const cacheApi = (name) => ({
    match: async (r) => { const hit = stores.get(name)?.get(key(r)); return hit ? hit.clone() : undefined; },
    put: async (r, res) => { if (!stores.has(name)) stores.set(name, new Map()); stores.get(name).set(key(r), res); },
    add: async (r) => { await cacheApi(name).put(r, new Response('shell')); },
    delete: async (r) => stores.get(name)?.delete(key(r)) ?? false,
    keys: async () => [...(stores.get(name)?.keys() || [])].map((u) => new Request(u)),
  });
  const caches = {
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); return cacheApi(n); },
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
  };
  const fetchMock = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    net.calls.push(url);
    const body = url.endsWith('.mp3') ? 'x'.repeat(1000) : `body of ${url}`;
    return new Response(body, { status: net.status });
  };
  const self = { addEventListener: (t, h) => { handlers[t] = h; }, skipWaiting: () => {}, clients: { claim: async () => {} }, registration: { scope: 'http://localhost/' }, navigator: {} };
  const ScopedRequest = class extends Request { constructor(u, o) { super(typeof u === 'string' ? new URL(u, 'http://localhost/').href : u, o); } };     // relative addresses are resolved against the scope, as in a browser
  vm.runInNewContext(src, { self, caches, fetch: fetchMock, URL, Request: ScopedRequest, Response, Headers, console, location: { origin: 'http://localhost' }, Promise, setTimeout, Notification: undefined });
  const go = async (url, headers = {}) => {
    let answer;
    const e = { request: new Request(url, { headers }), respondWith: (p) => { answer = p; }, waitUntil: () => {} };
    handlers.fetch(e);
    return answer ? await answer : null;                    // null: the worker let the browser handle it
  };
  return { stores, net, go, handlers };
}

await test('a GIF is fetched once, then served from the device for good', async () => {
  const w = boot();
  for (let i = 0; i < 5; i++) assert.equal(await (await w.go('http://localhost/gifs/kim-jong-un.gif?v=11153422')).text(), 'body of http://localhost/gifs/kim-jong-un.gif?v=11153422');
  assert.equal(w.net.calls.length, 1);
  assert.ok(w.stores.get('wavecloud-media-v1').has('http://localhost/gifs/kim-jong-un.gif?v=11153422'));
});

await test('a video clip of the site (any folder, .mp4) is fetched once; the lab\'s own /__clips/ files are left alone', async () => {
  const w = boot();
  for (const u of ['http://localhost/clips/video/a.mp4?v=9', 'http://localhost/media/x/b.mp4?v=3']) { await w.go(u); await w.go(u); await w.go(u); }
  assert.equal(w.net.calls.length, 2);
  assert.ok(w.stores.get('wavecloud-media-v1').has('http://localhost/clips/video/a.mp4?v=9'));
  assert.equal(w.stores.get('wavecloud-media-v1').has('http://localhost/__clips/file/c.mp4'), false); await w.go('http://localhost/__clips/file/c.mp4'); await w.go('http://localhost/__clips/file/c.mp4');
  assert.equal(w.stores.get('wavecloud-media-v1').has('http://localhost/__clips/file/c.mp4'), false);
});

await test('a replaced GIF (new ?v=) is fetched again, the old one is not touched', async () => {
  const w = boot();
  await w.go('http://localhost/gifs/a.gif?v=1'); await w.go('http://localhost/gifs/a.gif?v=2'); await w.go('http://localhost/gifs/a.gif?v=2');
  assert.equal(w.net.calls.length, 2);
});

await test('covers and analysis files (.art, .wcdata, under a sub-path too) are fetched once', async () => {
  const w = boot();
  for (const u of ['http://localhost/wavecloud/songs/My%20Song.mp3.wcdata?v=5', 'http://localhost/wavecloud/songs/cover.art', 'http://localhost/songs/c.jpg']) { await w.go(u); await w.go(u); }
  assert.equal(w.net.calls.length, 3);
});

await test('an app update removes old app shells and leaves the songs, covers and GIFs alone', async () => {
  const w = boot({ 'wavecloud-shell-v1': { a: new Response('') }, 'wavecloud-shell-v62': { a: new Response('') }, 'wavecloud-audio-v1': { s: new Response('song') }, 'wavecloud-media-v1': { g: new Response('gif') }, 'wavecloud-meta-v1': { m: new Response('{}') } });
  await new Promise((r) => { w.handlers.activate({ waitUntil: (p) => p.then(r) }); });
  assert.deepEqual([...w.stores.keys()].sort(), ['wavecloud-audio-v1', 'wavecloud-media-v1', 'wavecloud-meta-v1']);
  assert.equal(w.stores.get('wavecloud-audio-v1').size, 1);
  assert.equal(w.stores.get('wavecloud-media-v1').size, 1);
});

await test('the install step only fills the new shell cache', async () => {
  const w = boot({ 'wavecloud-audio-v1': { s: new Response('song') } });
  await new Promise((r) => { w.handlers.install({ waitUntil: (p) => p.then(r) }); });
  assert.ok([...w.stores.keys()].some((k) => k.startsWith('wavecloud-shell-')));
  assert.equal(w.stores.get('wavecloud-audio-v1').size, 1);
});

await test('a failed download (404) is not kept', async () => {
  const w = boot(); w.net.status = 404;
  await w.go('http://localhost/gifs/missing.gif?v=1'); w.net.status = 200;
  const res = await w.go('http://localhost/gifs/missing.gif?v=1');
  assert.equal(await res.text(), 'body of http://localhost/gifs/missing.gif?v=1'); assert.equal(w.net.calls.length, 2);
});

await test('the song list is asked from the network every time (new songs show up)', async () => {
  const w = boot();
  await w.go('http://localhost/songs/index.json'); await w.go('http://localhost/songs/index.json'); await w.go('http://localhost/gifs/index.json');
  assert.equal(w.net.calls.length, 3);
});

await test('a saved song plays from the device with Range support and never touches the network', async () => {
  const w = boot({ 'wavecloud-audio-v1': { 'http://localhost/songs/a.mp3': new Response('0123456789', { headers: { 'Content-Type': 'audio/mpeg' } }) } });
  const res = await w.go('http://localhost/songs/a.mp3', { range: 'bytes=2-5' });
  assert.equal(res.status, 206); assert.equal(await res.text(), '2345'); assert.equal(res.headers.get('Content-Range'), 'bytes 2-5/10');
  const all = await w.go('http://localhost/songs/a.mp3');
  assert.equal(await all.text(), '0123456789');
  assert.equal(w.net.calls.length, 0);
});

await test('a song that is not saved yet streams from the network (and is not stored by the worker)', async () => {
  const w = boot();
  const res = await w.go('http://localhost/songs/new.mp3', { range: 'bytes=0-9' });
  assert.equal(w.net.calls.length, 1); assert.ok(res);
  assert.ok(!w.stores.get('wavecloud-audio-v1')?.size);
});

console.log(`${ran} checks passed`);
