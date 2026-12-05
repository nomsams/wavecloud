#!/usr/bin/env node
// WaveCloud CMS – a small local app for editing songs that are already published (nothing leaves your machine until you press Publish).
//
//   node tools/cms/server.mjs ["C:\path\to\your\artwork folder"] [port]        (default port 8095)
//
// It reads the local songs/ folder (no re-import, no downloading of the catalogue) and lets you change title, artist, album,
// tags and artwork per song. Text goes to "<song>.meta.json", pictures to "<song>.art/". It also keeps songs/artworks.json: which
// source pictures were used for which songs, so the picker can show what is already taken and what is still unused.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SONGS = path.join(ROOT, 'songs');
const INDEX = path.join(SONGS, 'index.json');
const REGISTRY = path.join(SONGS, 'artworks.json');
const CACHE = path.join(HERE, '.cache');
const CONFIG_FILE = path.join(CACHE, 'config.json');
const PORT = Number(process.argv[3]) || 8095;

const IMAGE = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']);
const MIME = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp' };

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const inside = (base, p) => { const r = path.relative(base, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
const safe = (s) => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
const posix = (p) => p.split(path.sep).join('/');
const stemOf = (f) => f.replace(/\.[^./\\]+$/, '');
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJson = (p, v, pretty) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, pretty ? 1 : 0)); fs.renameSync(p + '.tmp', p); };
const readBody = (req) => new Promise((resolve, reject) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => resolve(Buffer.concat(c))); req.on('error', reject); });

// ---- settings: the folder with your source pictures (remembered between runs)
const config = readJson(CONFIG_FILE, {});
if (process.argv[2]) config.folder = path.resolve(process.argv[2]);
const folderOk = () => !!config.folder && fs.existsSync(config.folder) && fs.statSync(config.folder).isDirectory();

// ---- hashes (cached by path + size + mtime so only new pictures are read)
const HASHES = path.join(CACHE, 'hashes.json');
const hashCache = readJson(HASHES, {});
let hashDirty = false;
function sha1File(p) {
  const st = fs.statSync(p), key = `${p}|${st.size}|${Math.round(st.mtimeMs)}`;
  if (hashCache[key]) return hashCache[key];
  const h = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  hashCache[key] = h; hashDirty = true;
  return h;
}
const sha1Buf = (b) => crypto.createHash('sha1').update(b).digest('hex');
const saveHashes = () => { if (hashDirty) { hashDirty = false; try { writeJson(HASHES, hashCache); } catch { /* ignore */ } } };

// ---- catalogue (the local index.json: no network, no re-import)
const loadIndex = () => readJson(INDEX, { tracks: [] });
const artDir = (file) => path.join(SONGS, stemOf(file) + '.art');
function listArt(file) {
  const d = artDir(file);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((n) => IMAGE.has(path.extname(n).toLowerCase()) && !n.startsWith('.')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
const trackFile = (file) => { const p = path.resolve(SONGS, file); if (!inside(SONGS, p) || !fs.existsSync(p)) throw new Error('unknown song'); return p; };

// ---- the registry: which source picture went to which song
const loadRegistry = () => readJson(REGISTRY, {});
const saveRegistry = (r) => writeJson(REGISTRY, r, true);
function forget(reg, file, artName) {
  for (const [h, e] of Object.entries(reg)) {
    e.uses = (e.uses || []).filter((u) => !(u.file === file && (!artName || u.art === artName)));
    if (!e.uses.length) delete reg[h];
  }
}

/** Keep index.json (what the local site preview shows) in step with the files, without a full rebuild. */
function patchIndex(file, fn) {
  const idx = loadIndex();
  const t = idx.tracks.find((x) => x.file === file);
  if (!t) return null;
  fn(t);
  writeJson(INDEX, idx);
  return t;
}
function syncArt(t) {
  const names = listArt(t.file), rel = names.map((n) => posix(path.relative(SONGS, path.join(artDir(t.file), n))));
  if (rel.length) { t.cover = rel[0]; t.artworks = rel.length > 1 ? rel : undefined; }
  else { t.artworks = undefined; if (t.cover && /\.art\//.test(t.cover)) t.cover = null; }
}

// ---- pictures from your folder, with "used by" information
function scanImages() {
  const out = [];
  if (!folderOk()) return out;
  const walk = (dir, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 2 && !e.name.startsWith('.')) walk(p, depth + 1); continue; }
      if (!IMAGE.has(path.extname(e.name).toLowerCase())) continue;
      const st = fs.statSync(p);
      out.push({ name: posix(path.relative(config.folder, p)), size: st.size, mtime: Math.round(st.mtimeMs), path: p });
    }
  };
  walk(config.folder, 0);
  return out;
}

function state() {
  const idx = loadIndex(), reg = loadRegistry();
  // every artwork file that is in the catalogue: { song, art, sha1, stem }
  const art = [];
  for (const t of idx.tracks) for (const n of listArt(t.file)) {
    art.push({ song: t.file, art: n, sha1: sha1File(path.join(artDir(t.file), n)), stem: n.replace(/^\d+-/, '').replace(/\.[^.]+$/, '') });
  }
  const titleOf = new Map(idx.tracks.map((t) => [t.file, t.title]));
  const images = scanImages().map((im) => {
    const h = sha1File(im.path), stem = safe(path.basename(im.name, path.extname(im.name))).slice(0, 40).toLowerCase();
    const used = new Map();                                                         // song -> how we know
    for (const u of reg[h]?.uses || []) if (titleOf.has(u.file)) used.set(u.file, 'registry');
    for (const a of art) {
      if (a.sha1 === h) used.set(a.song, 'same file');
      else if (a.stem.toLowerCase() === stem && !used.has(a.song)) used.set(a.song, 'same name');   // pictures imported before the registry existed
    }
    return { name: im.name, size: im.size, mtime: im.mtime, used: [...used.keys()].map((f) => ({ file: f, title: titleOf.get(f) })) };
  });
  saveHashes();
  const tracks = idx.tracks.map((t) => ({
    file: t.file, id: t.id, title: t.title, artist: t.artist || '', album: t.album || '', tags: t.tags || [], duration: t.duration, bpm: t.bpm, key: t.key, kbps: t.kbps,
    art: listArt(t.file).map((n) => posix(path.relative(SONGS, path.join(artDir(t.file), n)))), cover: t.cover || null,
  }));
  return { folder: config.folder || '', folderOk: folderOk(), tracks, images, songsDir: SONGS };
}

function run(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: ROOT });
    let log = '';
    p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d));
    p.on('error', (e) => resolve({ code: -1, log: String(e.message) }));
    p.on('close', (code) => resolve({ code, log }));
  });
}

function sendFile(req, res, p) {
  const size = fs.statSync(p).size;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Content-Length': size, 'Cache-Control': 'max-age=3600' });
  fs.createReadStream(p).pipe(res);
}

http.createServer(async (req, res) => {
  try {
    // only this machine's own page may talk to the server: it writes files into the project
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host || '')) { res.writeHead(403).end('forbidden host'); return; }
    if (req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin)) { res.writeHead(403).end('forbidden origin'); return; }
    const url = new URL(req.url, 'http://localhost');
    const q = (k) => url.searchParams.get(k);

    if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(HERE, 'index.html'))); }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, state());

    if (req.method === 'GET' && url.pathname === '/img') {           // ?src=<picture in your folder>  or  ?songs=<path inside songs/>
      let p;
      if (q('src')) { if (!folderOk()) throw new Error('no picture folder'); p = path.resolve(config.folder, q('src')); if (!inside(config.folder, p)) throw new Error('bad path'); }
      else { p = path.resolve(SONGS, q('songs') || ''); if (!inside(SONGS, p)) throw new Error('bad path'); }
      if (!IMAGE.has(path.extname(p).toLowerCase()) || !fs.existsSync(p)) { res.writeHead(404).end('not found'); return; }
      return sendFile(req, res, p);
    }

    if (req.method === 'POST' && url.pathname === '/api/config') {
      const { folder } = JSON.parse((await readBody(req)).toString('utf8'));
      const p = path.resolve(String(folder || ''));
      if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return json(res, 400, { ok: false, error: 'That folder does not exist' });
      config.folder = p; writeJson(CONFIG_FILE, config);
      return json(res, 200, { ok: true });
    }

    // text: title, artist, album, tags -> <song>.meta.json (the build reads it) and index.json
    if (req.method === 'POST' && url.pathname === '/api/meta') {
      const b = JSON.parse((await readBody(req)).toString('utf8'));
      const abs = trackFile(b.file), sidecar = abs + '.meta.json';
      const side = readJson(sidecar, {});
      if (typeof b.title === 'string' && b.title.trim()) side.title = b.title.trim();
      if (typeof b.artist === 'string') side.artist = b.artist.trim();
      if (typeof b.album === 'string') side.album = b.album.trim();
      if (Array.isArray(b.tags)) side.tags = [...new Set(b.tags.map((x) => String(x).replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 12);
      fs.writeFileSync(sidecar, JSON.stringify(side, null, 1));
      const t = patchIndex(b.file, (t) => {
        if (side.title) t.title = side.title;
        if (side.artist !== undefined) t.artist = side.artist;
        if (side.album !== undefined) t.album = side.album;
        t.tags = side.tags && side.tags.length ? side.tags : undefined;
      });
      return json(res, 200, { ok: true, title: t?.title });
    }

    // artwork: the browser sends the (already resized) JPEG; ?from= names the original picture so the registry can remember it
    if (req.method === 'POST' && url.pathname === '/api/art') {
      const file = q('file'); trackFile(file);
      const mode = q('mode') === 'add' ? 'add' : 'replace';
      const ext = (q('ext') || 'jpg').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg';
      const orig = q('orig') || 'artwork';
      const body = await readBody(req);
      if (!body.length) throw new Error('empty picture');
      const dir = artDir(file), reg = loadRegistry();
      fs.mkdirSync(dir, { recursive: true });
      if (mode === 'replace') { for (const n of listArt(file)) fs.rmSync(path.join(dir, n)); forget(reg, file); }
      const next = Math.max(0, ...listArt(file).map((n) => parseInt(n, 10) || 0)) + 1;
      const name = `${String(next).padStart(2, '0')}-${safe(path.basename(orig, path.extname(orig))).slice(0, 40)}.${ext}`;
      fs.writeFileSync(path.join(dir, name), body);
      let h;
      if (q('from') && folderOk()) { const sp = path.resolve(config.folder, q('from')); h = inside(config.folder, sp) && fs.existsSync(sp) ? sha1File(sp) : sha1Buf(body); } else h = sha1Buf(body);
      (reg[h] ||= { name: orig, uses: [] }).uses.push({ file, art: name });
      saveRegistry(reg); saveHashes();
      patchIndex(file, syncArt);
      return json(res, 200, { ok: true, art: name });
    }
    if (req.method === 'POST' && url.pathname === '/api/art-remove') {
      const { file, art } = JSON.parse((await readBody(req)).toString('utf8'));
      trackFile(file);
      const reg = loadRegistry();
      for (const n of art ? [path.basename(art)] : listArt(file)) { const p = path.join(artDir(file), n); if (fs.existsSync(p)) fs.rmSync(p); forget(reg, file, n); }
      saveRegistry(reg);
      patchIndex(file, syncArt);
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/rebuild') {
      const r = await run(process.execPath, [path.join(ROOT, 'tools', 'build-manifest.mjs')]);
      return json(res, 200, { ok: r.code === 0, log: r.log.split('\n').slice(-6).join('\n') });
    }
    // commit what changed under songs/ and push (GitHub then rebuilds and publishes the site)
    if (req.method === 'POST' && url.pathname === '/api/publish') {
      const add = await run('git', ['add', '-A', 'songs']);
      if (add.code !== 0) return json(res, 200, { ok: false, log: add.log });
      const st = await run('git', ['status', '--porcelain', '--', 'songs']);
      if (!st.log.trim()) return json(res, 200, { ok: true, log: 'Nothing changed since the last publish.' });
      const n = st.log.trim().split('\n').length;
      const c = await run('git', ['commit', '-m', `Update song info and artwork (${n} file${n === 1 ? '' : 's'}) from the CMS`, '--', 'songs']);
      if (c.code !== 0) return json(res, 200, { ok: false, log: c.log });
      const p = await run('git', ['push', 'origin', 'HEAD']);
      return json(res, 200, { ok: p.code === 0, log: (p.log || '').split('\n').slice(-4).join('\n') });
    }
    res.writeHead(404).end('Not found');
  } catch (e) {
    json(res, 500, { ok: false, error: e.message });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`WaveCloud CMS: http://localhost:${PORT}/\nSongs: ${SONGS}\nPictures: ${config.folder || '(none yet: set it in the page, or start with a folder argument)'}`);
});
