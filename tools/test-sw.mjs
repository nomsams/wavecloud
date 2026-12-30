// node tools/test-sw.mjs  - runs the real sw.js against a mock Cache Storage and checks the "download once, keep until cleared" rules
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const SHELL_NAME = /const VERSION = '([^']+)'/.exec(src)[1], root = new URL('../', import.meta.url);
let ran = 0;
async function test(name, fn) { await fn(); ran++; console.log('ok  ', name); }

/** a fresh service worker with an empty (or given) Cache Storage and a network that counts requests */
function boot(initial = {}) {
  const stores = new Map(Object.entries(initial).map(([k, v]) => [k, new Map(Object.entries(v))]));
  const handlers = {}, net = { calls: [], status: 200, down: () => false, body: (u) => (u.endsWith('.mp3') ? 'x'.repeat(1000) : `body of ${u}`) };
  const key = (r) => (typeof r === 'string' ? r : r.url);
  const cacheApi = (name) => ({
    match: async (r) => { const hit = stores.get(name)?.get(key(r)); return hit ? hit.clone() : undefined; },
    put: async (r, res) => { if (!stores.has(name)) stores.set(name, new Map()); stores.get(name).set(key(r), res); },
    add: async (r) => { await cacheApi(name).put(r, new Response('shell')); },
    delete: async (r) => stores.get(name)?.delete(key(r)) ?? false,
    keys: async () => [...(stores.get(name)?.keys() || [])].map((u) => new Request(new URL(u, 'http://localhost/').href)),
  });
  const caches = {
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); return cacheApi(n); },
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
  };
  const fetchMock = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    net.calls.push(url);
    const d = net.down(url); if (d === 'hangs') return new Promise(() => {}); if (d) throw new TypeError('Failed to fetch');
    return new Response(net.body(url), { status: net.status });
  };
  const self = { addEventListener: (t, h) => { handlers[t] = h; }, skipWaiting: () => {}, clients: { claim: async () => {} }, registration: { scope: 'http://localhost/' }, navigator: {} };
  const ScopedRequest = class extends Request { constructor(u, o) { super(typeof u === 'string' ? new URL(u, 'http://localhost/').href : u, o); } };     // relative addresses are resolved against the scope, as in a browser
  vm.runInNewContext(src, { self, caches, fetch: fetchMock, URL, Request: ScopedRequest, Response, Headers, console, location: { origin: 'http://localhost' }, Promise, setTimeout: (f, ms, ...a) => setTimeout(f, Math.min(ms, 20), ...a), Notification: undefined });
  const go = async (url, headers = {}, mode) => {
    let answer;
    const request = new Request(url, { headers }); if (mode) Object.defineProperty(request, 'mode', { value: mode });
    const e = { request, respondWith: (p) => { answer = p; }, waitUntil: (p) => { w.later = p; } };
    handlers.fetch(e);
    return answer ? await answer : null;                    // null: the worker let the browser handle it
  };
  const w = { stores, net, go, handlers, run: (name) => new Promise((ok, no) => { handlers[name]({ waitUntil: (p) => p.then(ok, no) }); }) };
  return w;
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
  assert.deepEqual([...w.stores.keys()].filter((k) => k !== SHELL_NAME).sort(), ['wavecloud-audio-v1', 'wavecloud-media-v1', 'wavecloud-meta-v1']);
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

const SHELL = new Set(vm.runInNewContext('[' + /const SHELL = \[([\s\S]*?)\n\];/.exec(src)[1] + ']').map((u) => u.replace(/^\.\//, '')));

await test('every script and style the pages load is on the list of files that work offline, and every file on the list exists', async () => {
  const seen = new Set(), missing = [];
  const walk = (f, from) => {
    f = f.split('?')[0];
    if (seen.has(f)) return;
    seen.add(f);
    const at = new URL(f, root);
    if (!fs.existsSync(at) || fs.statSync(at).isDirectory()) return;
    if (!SHELL.has(f)) missing.push(`${f} (from ${from})`);
    if (/\.m?js$/.test(f)) for (const m of fs.readFileSync(at, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]|new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta/g)) walk(new URL(m[1] || m[2], new URL(f, 'http://x/')).pathname.slice(1), f);
  };
  for (const page of ['index.html', 'embed.html', 'mixlab.html']) for (const m of fs.readFileSync(new URL(page, root), 'utf8').matchAll(/(?:src|href)="([^"#:]+\.(?:js|css|webmanifest))/g)) walk(m[1], page);
  assert.ok(seen.size > 80); assert.deepEqual(missing, []);
  assert.deepEqual([...SHELL].filter((f) => f && !fs.existsSync(new URL(f, root))), []);
});

await test('offline, a script that is not on the device is an error, never the start page in disguise; an unknown page is the start page', async () => {
  const w = boot({ [SHELL_NAME]: { 'http://localhost/index.html': new Response('start page') } });
  w.stores.get(SHELL_NAME).set('index.html', new Response('start page')); w.net.down = () => true;
  assert.equal((await w.go('http://localhost/js/some.js')).type, 'error');
  assert.equal(await (await w.go('http://localhost/other', {}, 'navigate')).text(), 'start page');
});

await test('an update that breaks off halfway leaves the old version alone; the next try installs everything', async () => {
  const w = boot({ 'wavecloud-shell-v1': { 'http://localhost/js/app.js': new Response('old') } });
  w.net.down = (u) => u.endsWith('js/dj.js');
  await assert.rejects(w.run('install'));
  assert.deepEqual([...w.stores.keys()], ['wavecloud-shell-v1']);
  let first = true; w.net.down = (u) => { if (u.endsWith('js/dj.js') && first) { first = false; return true; } return false; };      // one hiccup is tried again
  await w.run('install'); await w.run('activate');
  assert.deepEqual([...w.stores.keys()], [SHELL_NAME]); assert.equal(w.stores.get(SHELL_NAME).size, SHELL.size);
});

await test('files are refreshed in the background, but not once the site has a newer version (no mix of old and new)', async () => {
  for (const [v, want] of [[SHELL_NAME, 'body of http://localhost/js/app.js'], ['wavecloud-shell-v9999', 'old']]) {
    const w = boot({ [SHELL_NAME]: { 'http://localhost/js/app.js': new Response('old') } }), body = w.net.body;
    w.net.body = (u) => (u.endsWith('/sw.js') ? `const VERSION = '${v}';` : body(u));
    assert.equal(await (await w.go('http://localhost/js/app.js')).text(), 'old'); await w.later; await new Promise((r) => setTimeout(r, 5));
    assert.equal(await w.stores.get(SHELL_NAME).get('http://localhost/js/app.js').clone().text(), want);
  }
});

await test('the song list: the stored one is used when the site answers with an error, hangs or cannot be reached', async () => {
  const w = boot(), u = 'http://localhost/songs/index.json';
  assert.equal(await (await w.go(u)).text(), 'body of ' + u); await new Promise((r) => setTimeout(r, 5));
  w.net.body = () => 'error page';
  w.net.status = 503; assert.equal(await (await w.go(u)).text(), 'body of ' + u);
  w.net.status = 200; w.net.down = () => 'hangs'; assert.equal(await (await w.go(u)).text(), 'body of ' + u);
  w.net.down = () => true; assert.equal(await (await w.go(u)).text(), 'body of ' + u);
});

await test('a song that was replaced on the site is fetched under a new address, past the old copy', async () => {
  const w = boot({ 'wavecloud-audio-v1': { 'http://localhost/songs/a.mp3': new Response('old song') } });
  assert.equal(await (await w.go('http://localhost/songs/a.mp3')).text(), 'old song');
  assert.match(await (await w.go('http://localhost/songs/a.mp3?v=1000')).text(), /^body of/);
});

await test('offline right after an update the songs are still listed (the lists move to the new version); without any list it is an error, not an empty library', async () => {
  const u = 'http://localhost/songs/index.json', w = boot({ 'wavecloud-shell-v1': { [u]: new Response('my songs'), 'http://localhost/gifs/index.json': new Response('my gifs'), 'http://localhost/js/app.js': new Response('old') } });
  await w.run('activate'); w.net.down = () => true;
  assert.deepEqual([...w.stores.keys()], [SHELL_NAME]); assert.deepEqual([...w.stores.get(SHELL_NAME).keys()], [u, 'http://localhost/gifs/index.json']);
  assert.equal(await (await w.go(u)).text(), 'my songs');
  const w2 = boot(); w2.net.down = () => true;
  assert.equal((await w2.go(u)).ok, false);
});

console.log(`${ran} checks passed`);
