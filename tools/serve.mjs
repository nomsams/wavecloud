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

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/__gifhits') { takeGifHits(req, res); return; }
  if (req.method === 'POST') { takeFeedback(req, res, url); return; }
  let p = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!p.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404).end('Not found'); return; }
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
}).listen(PORT, () => console.log(`WaveCloud dev server: http://localhost:${PORT}/`));
