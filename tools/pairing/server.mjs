#!/usr/bin/env node
// WaveCloud Pairing – local helper app (nothing leaves your machine).
// Scans a folder of audio + images, suggests which artwork belongs to which song using file
// timestamps, lets you fix the pairs, then imports everything into ./songs and rebuilds songs/index.json.
//
//   node tools/pairing/server.mjs "C:\path\to\folder" [port]
//
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import os from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SONGS = path.join(ROOT, 'songs');
const SRC = process.argv[2] ? path.resolve(process.argv[2]) : null;
const PORT = Number(process.argv[3]) || 8090;
if (!SRC || !fs.existsSync(SRC)) {
  console.error('Usage: node tools/pairing/server.mjs "<folder with songs and images>" [port]');
  process.exit(1);
}

const AUDIO = new Set(['.mp3', '.wav', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.flac', '.weba']);
const IMAGE = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.weba': 'audio/webm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp',
};

const written = new Map(); // destination path -> source name (avoids overwriting between two sources in one session)
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const inside = (base, p) => { const r = path.relative(base, p); return r && !r.startsWith('..') && !path.isAbsolute(r); };
// Extra artwork that did not come from your folder (e.g. downloaded from SoundCloud) lives in .cache/soundcloud and
// shows up as "soundcloud/<file>" next to your own images.
const EXTRA = path.join(HERE, '.cache', 'soundcloud');
const srcPath = (name) => {
  if (name.startsWith('soundcloud/')) return path.join(EXTRA, path.basename(name));
  const p = path.resolve(SRC, name); if (!inside(SRC, p)) throw new Error('bad path'); return p;
};
const safe = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();

// Format details straight from the file header (cheap: only the first few KB are read).
function probeAudio(p, ext, size) {
  try {
    const fd = fs.openSync(p, 'r');
    const read = (pos, len) => { const b = Buffer.alloc(Math.min(len, Math.max(0, size - pos))); fs.readSync(fd, b, 0, b.length, pos); return b; };
    try {
      if (ext === '.wav') {
        const b = read(0, 4096);
        for (let o = 12; o + 24 <= b.length;) {
          const id = b.toString('ascii', o, o + 4), len = b.readUInt32LE(o + 4);
          if (id === 'fmt ') {
            let tag = b.readUInt16LE(o + 8); const ch = b.readUInt16LE(o + 10), rate = b.readUInt32LE(o + 12), bits = b.readUInt16LE(o + 22);
            if (tag === 0xfffe && len >= 26) tag = b.readUInt16LE(o + 32);
            return { codec: tag === 3 ? 'WAV float' : 'WAV PCM', lossless: true, sampleRate: rate, channels: ch, bits, bitrate: Math.round((rate * ch * bits) / 1000) };
          }
          o += 8 + len + (len & 1);
        }
        return { codec: 'WAV', lossless: true };
      }
      if (ext === '.mp3') {
        let o = 0;
        const h = read(0, 10);
        if (h.toString('ascii', 0, 3) === 'ID3') o = 10 + ((h[6] & 0x7f) << 21 | (h[7] & 0x7f) << 14 | (h[8] & 0x7f) << 7 | (h[9] & 0x7f));
        const b = read(o, 8192);
        const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0], BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
        const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
        for (let i = 0; i + 4 < b.length; i++) {
          if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
          const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3;
          if (ver === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) continue;
          const mpeg1 = ver === 3, rate = SR[ver][sri], nominal = (mpeg1 ? BR1 : BR2)[bri], mode = b[i + 3] >> 6;
          const frame = b.toString('latin1', i + 4, i + 4 + 200);
          let vbr = false, bitrate = nominal;
          const x = frame.indexOf('Xing'), v = frame.indexOf('VBRI');
          if (x >= 0) { vbr = true; if (b[i + 4 + x + 7] & 1) { const frames = b.readUInt32BE(i + 4 + x + 8), dur = (frames * (mpeg1 ? 1152 : 576)) / rate; if (dur) bitrate = Math.round((size * 8) / dur / 1000); } }
          else if (frame.indexOf('Info') >= 0) vbr = false;
          else if (v >= 0) vbr = true;
          return { codec: 'MP3', lossless: false, sampleRate: rate, channels: mode === 3 ? 1 : 2, bitrate, vbr };
        }
        return { codec: 'MP3', lossless: false };
      }
      return { codec: ext.slice(1).toUpperCase(), lossless: ext === '.flac' };
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

function scan() {
  const out = [];
  const walk = (dir, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 2 && !e.name.startsWith('.')) walk(p, depth + 1); continue; }
      const ext = path.extname(e.name).toLowerCase();
      const kind = AUDIO.has(ext) ? 'audio' : IMAGE.has(ext) ? 'image' : null;
      if (!kind) continue;
      const st = fs.statSync(p);
      out.push({ name: path.relative(SRC, p).split(path.sep).join('/'), kind, ext, size: st.size, info: kind === 'audio' ? probeAudio(p, ext, st.size) : undefined, birth: Math.round(st.birthtimeMs), mtime: Math.round(st.mtimeMs) });
    }
  };
  walk(SRC, 0);
  if (fs.existsSync(EXTRA)) {
    for (const n of fs.readdirSync(EXTRA)) {
      const ext = path.extname(n).toLowerCase();
      if (!IMAGE.has(ext)) continue;
      const st = fs.statSync(path.join(EXTRA, n));
      out.push({ name: 'soundcloud/' + n, kind: 'image', ext, size: st.size, birth: Math.round(st.birthtimeMs), mtime: Math.round(st.mtimeMs) });
    }
  }
  return out;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function streamFile(req, res, p) {
  const size = fs.statSync(p).size;
  const headers = { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=3600' };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    const start = m[1] ? parseInt(m[1]) : 0, end = m[2] ? Math.min(parseInt(m[2]), size - 1) : size - 1;
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(p, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...headers, 'Content-Length': size });
    fs.createReadStream(p).pipe(res);
  }
}

http.createServer(async (req, res) => {
  try {
    // Only this machine's own page may talk to the server: it can copy files into the project, so no other website should.
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host || '')) { res.writeHead(403).end('forbidden host'); return; }
    if (req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(req.headers.origin)) { res.writeHead(403).end('forbidden origin'); return; }
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(HERE, 'index.html')));
    }
    if (req.method === 'GET' && url.pathname === '/analyze.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(HERE, 'analyze.js')));
    }
    // fingerprint cache (key = "name|size|mtime") so each song is only analysed once
    const CACHE = path.join(HERE, '.cache', 'analysis.json');
    if (req.method === 'GET' && url.pathname === '/api/analysis') {
      return json(res, 200, fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {});
    }
    if (req.method === 'POST' && url.pathname === '/api/analysis') {
      const { key, features } = JSON.parse((await readBody(req)).toString('utf8'));
      const all = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
      all[key] = features;
      fs.mkdirSync(path.dirname(CACHE), { recursive: true });
      fs.writeFileSync(CACHE, JSON.stringify(all));
      return json(res, 200, { ok: true });
    }
    // pairing session (pairs, names, tags, settings) so nothing is lost when you reload or change a setting
    const SESSION = path.join(HERE, '.cache', 'session.json');
    if (req.method === 'GET' && url.pathname === '/api/session') {
      return json(res, 200, fs.existsSync(SESSION) ? JSON.parse(fs.readFileSync(SESSION, 'utf8')) : {});
    }
    if (req.method === 'POST' && url.pathname === '/api/session') {
      fs.mkdirSync(path.dirname(SESSION), { recursive: true });
      const incoming = JSON.parse((await readBody(req)).toString('utf8'));
      // "imported" markers only ever grow: an open page that does not know about them yet must never wipe them
      if (fs.existsSync(SESSION)) {
        try {
          const prev = JSON.parse(fs.readFileSync(SESSION, 'utf8'));
          const merged = new Map([...(prev.imported || []), ...(incoming.imported || [])]);
          if (merged.size) incoming.imported = [...merged];
        } catch { /* ignore */ }
      }
      fs.writeFileSync(SESSION + '.tmp', JSON.stringify(incoming));
      fs.renameSync(SESSION + '.tmp', SESSION);
      return json(res, 200, { ok: true });
    }
    // per-song metadata that the site build merges in (title, artist, tags, scrambled flag)
    if (req.method === 'POST' && url.pathname === '/api/save-meta') {
      const { file, meta } = JSON.parse((await readBody(req)).toString('utf8'));
      const p = path.join(SONGS, safe(path.basename(file)) + '.meta.json');
      if (meta) fs.writeFileSync(p, JSON.stringify(meta, null, 1)); else if (fs.existsSync(p)) fs.rmSync(p);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/scan') return json(res, 200, { folder: SRC, files: scan(), songsDir: SONGS, cpus: os.cpus().length });
    if (req.method === 'GET' && url.pathname === '/file') return streamFile(req, res, srcPath(url.searchParams.get('name')));

    if (req.method === 'POST' && url.pathname === '/api/copy-audio') {
      const name = url.searchParams.get('name');
      const from = srcPath(name);
      fs.mkdirSync(SONGS, { recursive: true });
      let file = safe(path.basename(from));
      const asBase = url.searchParams.get('as');                    // scrambled tracks get an opaque file name
      if (asBase) file = safe(asBase) + path.extname(file);
      let info = '';
      if (url.searchParams.get('convert') === '1' && /\.wav$/i.test(file)) {
        // WAV -> 320 kbps MP3 (pure JS encoder). Two sources with the same name get " (2)", " (3)" …
        const base = file.replace(/\.wav$/i, '');
        let dest = path.join(SONGS, base + '.mp3'), n = 2;
        while (written.has(dest) && written.get(dest) !== name) dest = path.join(SONGS, `${base} (${n++}).mp3`);
        written.set(dest, name);
        const r = await new Promise((resolve, reject) => {          // worker thread: keeps the server responsive and allows parallel jobs
          const w = new Worker(new URL('../lib/convert-worker.mjs', import.meta.url), { workerData: { from, dest, kbps: 320 } });
          w.once('message', (m) => (m.ok ? resolve(m) : reject(new Error(m.error))));
          w.once('error', reject);
        });
        info = `converted to 320 kbps MP3, ${(fs.statSync(from).size / 1048576).toFixed(0)} MB -> ${(r.bytes / 1048576).toFixed(1)} MB`;
        return json(res, 200, { ok: true, dest: path.relative(ROOT, dest), file: path.basename(dest), info });
      }
      let dest = path.join(SONGS, file), n = 2;
      while (written.has(dest) && written.get(dest) !== name) dest = path.join(SONGS, file.replace(/(\.[^.]+)$/, ` (${n++})$1`));
      if (asBase && /\.mp3$/i.test(file)) {                       // scrambled: drop ID3v2 (start) and ID3v1 (end) tags
        let b = fs.readFileSync(from);
        if (b.toString('latin1', 0, 3) === 'ID3') b = b.subarray(10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f)));
        if (b.length > 128 && b.toString('latin1', b.length - 128, b.length - 125) === 'TAG') b = b.subarray(0, b.length - 128);
        fs.writeFileSync(dest, b);
      } else fs.copyFileSync(from, dest);
      written.set(dest, name);
      return json(res, 200, { ok: true, dest: path.relative(ROOT, dest), file: path.basename(dest), info });
    }

    if (req.method === 'POST' && url.pathname === '/api/save-art') {
      // artworks live in "<song>.art/NN-name.ext" next to the song – the site build picks them up automatically
      const audio = safe(path.basename(url.searchParams.get('audio')));
      const base = audio.replace(/\.[^.]+$/, '');
      const n = String(Number(url.searchParams.get('n')) + 1).padStart(2, '0');
      const ext = (url.searchParams.get('ext') || 'jpg').replace(/[^a-z0-9]/gi, '').toLowerCase();
      const orig = safe(path.basename(url.searchParams.get('orig') || 'art', path.extname(url.searchParams.get('orig') || ''))).slice(0, 40);
      const dir = path.join(SONGS, base + '.art');
      fs.mkdirSync(dir, { recursive: true });
      if (url.searchParams.get('n') === '0') for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f)); // fresh start per song
      const dest = path.join(dir, `${n}-${orig}.${ext}`);
      fs.writeFileSync(dest, await readBody(req));
      return json(res, 200, { ok: true, dest: path.relative(ROOT, dest) });
    }

    if (req.method === 'POST' && url.pathname === '/api/build') {
      const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'build-manifest.mjs')], { cwd: ROOT });
      let log = '';
      p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d));
      p.on('close', (code) => json(res, 200, { ok: code === 0, log }));
      return;
    }
    res.writeHead(404).end('Not found');
  } catch (e) {
    json(res, 500, { ok: false, error: e.message });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`WaveCloud Pairing: http://localhost:${PORT}/\nFolder: ${SRC}\nImporting into: ${SONGS}`);
});
