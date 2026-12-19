#!/usr/bin/env node
// Tiny static server with HTTP Range support, for local testing (GitHub Pages behaves the same way).
// Usage: node tools/serve.mjs [port]
// It also takes the feedback of the Mix lab and the recordings of the DJ controller (POST /__feedback, from this computer only) into
// feedback/mix-feedback.jsonl.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2]) || 8080;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4',
  '.aac': 'audio/aac', '.flac': 'audio/flac', '.m3u': 'audio/x-mpegurl',
};

/** one JSON object per line; only from this computer and from a page this server served itself */
function takeFeedback(req, res, url) {
  const local = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const origin = req.headers.origin || '', host = req.headers.host || '';
  if (url.pathname !== '/__feedback' || !local || origin !== 'http://' + host || !['localhost', '127.0.0.1'].includes(host.split(':')[0])) { res.writeHead(403).end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 2e7) req.destroy(); });
  req.on('end', () => {
    try {
      const line = JSON.stringify(JSON.parse(body));
      fs.mkdirSync(path.join(ROOT, 'feedback'), { recursive: true });
      fs.appendFileSync(path.join(ROOT, 'feedback', 'mix-feedback.jsonl'), line + String.fromCharCode(10));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    } catch { res.writeHead(400).end(); }
  });
}

/** the marks of tools/label-gifs.html go to gifs/hits.json (same limits: this computer, a page of this server) */
function takeGifHits(req, res) {
  const local = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const origin = req.headers.origin || '', host = req.headers.host || '';
  if (!local || origin !== 'http://' + host || !['localhost', '127.0.0.1'].includes(host.split(':')[0])) { res.writeHead(403).end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
  req.on('end', () => {
    try {
      const db = JSON.parse(body);
      if (!db || typeof db.gifs !== 'object') throw new Error('shape');
      fs.writeFileSync(path.join(ROOT, 'gifs', 'hits.json'), JSON.stringify(db, null, 1) + String.fromCharCode(10));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    } catch { res.writeHead(400).end(); }
  });
}

/** The video clips of tools/clip-lab.html: a folder on this computer (--clips=<folder>, default ~/Downloads/visualdj/downloads), listed and
 *  streamed (with Range) to this computer only, and their rhythms saved to clips/clips.json. The videos themselves never go into the repo. */
const CLIPS = path.resolve((process.argv.find((a) => a.startsWith('--clips=')) || '').slice(8) || path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Downloads', 'visualdj', 'downloads'));
function clipsApi(req, res, url) {
  const local = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress), host = (req.headers.host || '').split(':')[0];
  if (!local || !['localhost', '127.0.0.1'].includes(host)) { res.writeHead(403).end(); return; }
  const what = url.pathname.slice('/__clips/'.length);
  if (req.method === 'GET' && what === 'list') {
    const files = fs.existsSync(CLIPS) ? fs.readdirSync(CLIPS).filter((f) => /\.(mp4|webm|mov|m4v|gif)$/i.test(f)).map((f) => ({ file: f, size: fs.statSync(path.join(CLIPS, f)).size })) : [];
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ dir: path.basename(path.dirname(CLIPS)) + '/' + path.basename(CLIPS), files }));
  } else if (req.method === 'GET' && what.startsWith('file/')) {
    const p = path.join(CLIPS, decodeURIComponent(what.slice(5)));
    if (path.dirname(p) !== CLIPS || !fs.existsSync(p)) { res.writeHead(404).end(); return; }
    sendFile(req, res, p);
  } else if (req.method === 'POST' && what === 'save') {
    if ((req.headers.origin || '') !== 'http://' + req.headers.host) { res.writeHead(403).end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 2e7) req.destroy(); });
    req.on('end', () => {
      try {
        const db = JSON.parse(body);
        if (!db || typeof db.clips !== 'object') throw new Error('shape');
        fs.mkdirSync(path.join(ROOT, 'clips'), { recursive: true });
        // a copy of what is being replaced (at most one every 2 minutes, the last 40 kept; clips/backup/ is not in git): a save from a stale page cannot lose work for good
        try {
          const fullPath = path.join(ROOT, 'clips', 'clips.full.json'), bdir = path.join(ROOT, 'clips', 'backup');
          if (fs.existsSync(fullPath)) {
            fs.mkdirSync(bdir, { recursive: true });
            const names = fs.readdirSync(bdir).filter((n) => /^clips\.full\..*\.json$/.test(n)).sort(), last = names.at(-1);
            if (!last || Date.now() - fs.statSync(path.join(bdir, last)).mtimeMs > 120000) {
              fs.copyFileSync(fullPath, path.join(bdir, 'clips.full.' + new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-') + '.json'));
              for (const n of names.slice(0, Math.max(0, names.length + 1 - 40))) fs.unlinkSync(path.join(bdir, n));
            }
          }
        } catch { /* a backup that fails must not stop the save */ }
        // only what you set by hand (rhythm, cuts, marks), small and readable, in git: it survives a rescan and can be put back with Import in the lab
        const edits = { version: 1, note: 'Set by hand in tools/clip-lab.html. Import it in the lab to put it back.', clips: {} };
        for (const [f, c] of Object.entries(db.clips)) {
          const p = c.picture || {};
          if (c.edited || c.checked || c.cutOffset || c.cutMode || c.slow || c.hold || (p.cuts || []).some((k) => k.hand)) edits.clips[f] = { checked: c.checked, content: c.content, cutMode: c.cutMode, cutOffset: c.cutOffset, slow: c.slow, hold: c.hold, active: c.active, rhythms: c.rhythms, cuts: p.cuts, cutsIgnored: p.cutsIgnored, cutX: p.cutX, cutIso: p.cutIso };
        }
        fs.writeFileSync(path.join(ROOT, 'clips', 'edits.json'), JSON.stringify(edits, null, 1) + String.fromCharCode(10));
        // the whole record (with the motion of every picture and the beats: what a model would train on) and a lean one for the app
        fs.writeFileSync(path.join(ROOT, 'clips', 'clips.full.json'), JSON.stringify(db) + String.fromCharCode(10));
        const lean = { version: db.version, clips: {} };
        for (const [f, c] of Object.entries(db.clips)) { const p = { ...c.picture }; delete p.times; delete p.motion; delete p.impact; lean.clips[f] = { ...c, picture: p, sound: { ...c.sound, beats: undefined } }; }
        fs.writeFileSync(path.join(ROOT, 'clips', 'clips.json'), JSON.stringify(lean) + String.fromCharCode(10));
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      } catch { res.writeHead(400).end(); }
    });
  } else res.writeHead(404).end();
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/__clips/')) { clipsApi(req, res, url); return; }
  if (req.method === 'POST' && url.pathname === '/__gifhits') { takeGifHits(req, res); return; }
  if (req.method === 'POST') { takeFeedback(req, res, url); return; }
  let p = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!p.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404).end('Not found'); return; }
  sendFile(req, res, p);
}).listen(PORT, () => console.log(`WaveCloud dev server: http://localhost:${PORT}/`));

function sendFile(req, res, p) {
  const size = fs.statSync(p).size;
  const headers = {
    'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream',
    'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=0',
  };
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
