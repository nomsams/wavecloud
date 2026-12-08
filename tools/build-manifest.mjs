#!/usr/bin/env node
// Scans ./songs and writes songs/index.json (the library "API") + songs/playlist.m3u.
//
//  * With ffmpeg/ffprobe installed (GitHub Actions has them): tags, exact duration and
//    waveform peaks for every format (mp3, wav, ogg, m4a, aac, flac, opus ...).
//  * Without them: wav is parsed natively (duration + peaks), mp3 duration is scanned
//    from frame headers; everything else is filled in by the browser on first play.
//
// Usage: node tools/build-manifest.mjs [--songs songs] [--out songs/index.json]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { computePeaks, peaksToB64, peaksFromB64, peakCount } from '../js/peaks.js';
import { analyzeAudio } from '../js/dsp.js';
import { computeMix } from '../js/mixinfo.js';
import { encodeWC, decodeWC } from '../js/wcdata.js';
import { decodeMono } from './lib/decode.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const SONGS = path.resolve(ROOT, arg('songs', 'songs'));
const OUT = path.resolve(ROOT, arg('out', 'songs/index.json'));

const AUDIO = new Set(['.mp3', '.wav', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.flac', '.weba', '.webm']);
const IMG = ['.jpg', '.jpeg', '.png', '.webp'];

const has = (cmd) => { try { return spawnSync(cmd, ['-version'], { stdio: 'ignore' }).status === 0; } catch { return false; } };
const FFPROBE = has('ffprobe');
const FFMPEG = has('ffmpeg');
console.log(`ffprobe: ${FFPROBE ? 'yes' : 'no'}, ffmpeg: ${FFMPEG ? 'yes' : 'no'}`);

// ---------- helpers ----------
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (AUDIO.has(path.extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}
const posix = (p) => p.split(path.sep).join('/');
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const h32 = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
// Latin names give readable ids; names without enough latin letters (e.g. Cyrillic) get a stable hash id.
const makeId = (rel) => { const base = rel.replace(/\.[^.]+$/, ''); const sl = slug(base); return sl.length >= 3 ? sl : 'track-' + h32(base); };

function parseName(file) {
  let base = path.basename(file, path.extname(file)).replace(/^\d{1,3}\s*[-._)]\s*/, '').trim();
  const i = base.indexOf(' - ');
  if (i > 0) return { artist: base.slice(0, i).trim(), title: base.slice(i + 3).trim() };
  return { artist: '', title: base };
}

function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) return {};
  try {
    const f = JSON.parse(r.stdout).format || {};
    const tags = {};
    for (const [k, v] of Object.entries(f.tags || {})) tags[k.toLowerCase()] = v;
    return { duration: parseFloat(f.duration) || 0, title: tags.title, artist: tags.artist || tags.album_artist, album: tags.album };
  } catch { return {}; }
}

function ffmpegMono(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { maxBuffer: 1 << 29 });
  if (r.status !== 0 || !r.stdout?.length) return null;
  const b = r.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 4)));
}

function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
  let o = 12, fmt = null, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    else if (id === 'data') { data = { start: o + 8, len: Math.min(size, b.length - o - 8) }; break; }
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data) return null;
  const bytes = fmt.bits / 8, frames = Math.floor(data.len / (bytes * fmt.ch));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const p = data.start + (i * fmt.ch + c) * bytes;
      if (fmt.tag === 3 && fmt.bits === 32) s += b.readFloatLE(p);
      else if (fmt.bits === 16) s += b.readInt16LE(p) / 32768;
      else if (fmt.bits === 8) s += (b[p] - 128) / 128;
      else if (fmt.bits === 24) s += b.readIntLE(p, 3) / 8388608;
      else if (fmt.bits === 32) s += b.readInt32LE(p) / 2147483648;
    }
    mono[i] = s / fmt.ch;
  }
  return { duration: frames / fmt.sr, mono };
}

// Duration of an MP3 by walking frame headers (works for CBR and VBR).
function mp3Duration(file) {
  const b = fs.readFileSync(file);
  let o = 0;
  if (b.toString('ascii', 0, 3) === 'ID3') o = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
  const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  let secs = 0, frames = 0, first = true;
  while (o + 4 < b.length) {
    if (b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) { o++; continue; }
    const ver = (b[o + 1] >> 3) & 3, layer = (b[o + 1] >> 1) & 3;
    const bri = b[o + 2] >> 4, sri = (b[o + 2] >> 2) & 3, pad = (b[o + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) { o++; continue; }
    const mpeg1 = ver === 3;
    const br = (mpeg1 ? BR1 : BR2)[bri] * 1000, sr = SR[ver][sri];
    const len = Math.floor((mpeg1 ? 144 : 72) * br / sr) + pad;
    if (first) {
      first = false;
      const tag = b.toString('ascii', o + 4, o + 4 + 40);
      if (tag.includes('Xing') || tag.includes('Info')) { o += len; continue; }
    }
    secs += (mpeg1 ? 1152 : 576) / sr;
    frames++;
    o += len;
  }
  return frames ? secs : 0;
}

function gitDate(file) {
  try {
    const r = spawnSync('git', ['log', '-1', '--format=%cI', '--', file], { cwd: ROOT, encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  } catch { /* ignore */ }
  return fs.statSync(file).mtime.toISOString();
}

function findCover(file) {
  const dir = path.dirname(file), base = path.basename(file, path.extname(file));
  const names = [base, 'cover', 'folder', 'artwork'];
  for (const n of names) for (const e of IMG) {
    const p = path.join(dir, n + e);
    if (fs.existsSync(p)) return posix(path.relative(SONGS, p));
  }
  return null;
}

// "<song>.art/" next to a song holds its artworks (sorted by name = order along the timeline).
function findArtworks(file) {
  const dir = path.join(path.dirname(file), path.basename(file, path.extname(file)) + '.art');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
  return fs.readdirSync(dir)
    .filter((n) => IMG.includes(path.extname(n).toLowerCase()) && !n.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((n) => posix(path.relative(SONGS, path.join(dir, n))));
}

// Everything heavy is computed HERE, once, and saved next to the song as "<song>.wcdata" (waveform, spectrogram,
// BPM + beat grid, key). The app downloads that small file lazily instead of decoding the song on the phone.
// Files are reused as long as the audio file size is unchanged; commit them so CI doesn't have to recompute.
const ANALYSIS = 14;   // bump when the analysis changes: older .wcdata files are then recomputed (2 = tempo octave check + loudness, 3 = fitted beat grid, 4 = grid trust, 5 = grid fitted to the kick drum, 6 = detailed 3-band waveform, 7 = BS.1770 loudness, beat-tracker warp points, 8 = peak chroma key with tuning, 9 = meter and downbeat from kick and snare accents, 10 = accents normalised over two bars, 11 = voice per second, 12 = template key, kick-locked grid, 13 = tempo ratio check and half time, 14 = kick lock from averaged hits, bar starts from section and chord changes)
async function wcFor(file, size) {
  const p = file + '.wcdata';
  if (fs.existsSync(p)) {
    try { const wc = await decodeWC(fs.readFileSync(p)); if (wc.header.size === size && wc.header.an === ANALYSIS) return wc; } catch { /* rebuild */ }
  }
  const pcm = await decodeMono(file, { ffmpeg: FFMPEG });
  if (!pcm) return null;
  const a = analyzeAudio(pcm.samples, pcm.rate, { lufs: pcm.lufs });
  const peaks = computePeaks(pcm.samples, peakCount(a.duration));
  const header = { size, an: ANALYSIS, duration: a.duration, bpm: a.bpm, beatOffset: a.beatOffset, bpmConf: a.bpmConf, dIn: a.dIn, dOut: a.dOut, gridOk: a.gridOk, gridMs: a.gridMs, key: a.key.name, keyIdx: a.key.idx, keyConf: a.key.conf, keyChroma: a.key.chroma, keyVec: a.key.vec, keyTune: a.key.tune, rmsDb: a.rmsDb, lufs: a.lufs, tempoVar: a.tempoVar, wp: a.wp, kl: a.kl, phC: a.phC, phS: a.phS, ph3: a.ph3, meter: a.meter, meterScore: a.meterScore, phLow: a.phLow, phMid: a.phMid, vx: a.vx, vf0: a.vf0 };
  fs.writeFileSync(p, await encodeWC({ header, peaks, spectro: a.spectro, detail: a.detail }));
  return { header, peaks, spectro: a.spectro, detail: a.detail, fresh: true };
}

// ---------- main ----------
const files = walk(SONGS);
const used = new Set();
const tracks = [];

for (const file of files) {
  const rel = posix(path.relative(SONGS, file));
  const ext = path.extname(file).toLowerCase();
  let id = makeId(rel), n = 2;
  while (used.has(id)) id = makeId(rel) + '-' + n++;
  used.add(id);

  const fromName = parseName(file);
  let meta = FFPROBE ? probe(file) : {};
  let duration = meta.duration || 0, peaks = null;

  let wc = null;
  try { wc = await wcFor(file, fs.statSync(file).size); } catch (e) { console.warn('    analysis failed:', e.message); }
  const sidecar = file + '.peaks'; // legacy: written by older versions of tools/convert-to-mp3.mjs
  if (wc) {
    peaks = wc.peaks; duration = duration || wc.header.duration;
  } else if (fs.existsSync(sidecar)) {
    peaks = peaksFromB64(fs.readFileSync(sidecar, 'utf8').trim());
  } else if (FFMPEG) {
    const mono = ffmpegMono(file);
    if (mono) { duration = duration || mono.length / 8000; peaks = computePeaks(mono, peakCount(duration)); }
  } else if (ext === '.wav') {
    const w = readWav(file);
    if (w) { duration = duration || w.duration; peaks = computePeaks(w.mono, peakCount(w.duration)); }
  }
  if (!duration && ext === '.mp3') duration = mp3Duration(file);

  const dir = posix(path.dirname(rel));
  const artworks = findArtworks(file);
  let side = {};                                           // written by the pairing app
  try { side = JSON.parse(fs.readFileSync(file + '.meta.json', 'utf8')); } catch { /* none */ }
  tracks.push({
    id,
    file: rel,
    title: side.title || meta.title || fromName.title,
    artist: side.artist !== undefined ? side.artist : (meta.artist || fromName.artist),
    tags: side.tags && side.tags.length ? side.tags : undefined,
    album: side.album !== undefined ? side.album : side.scrambled ? '' : (meta.album || ''),
    folder: dir === '.' ? '' : dir,
    duration: duration ? Math.round(duration * 100) / 100 : 0,
    size: fs.statSync(file).size,
    added: gitDate(file),
    cover: artworks[0] || findCover(file),
    artworks: artworks.length > 1 ? artworks : undefined,
    data: wc ? posix(path.relative(SONGS, file)) + '.wcdata' : undefined,
    mix: wc ? computeMix(wc.header, wc.spectro, wc.header.duration, wc.detail) || undefined : undefined,   // everything the DJ engine needs (see js/mixinfo.js)
    bpm: wc && wc.header.bpm ? Math.round(wc.header.bpm * 10) / 10 : undefined,
    key: wc ? wc.header.key : undefined,
    kbps: duration ? Math.round((fs.statSync(file).size * 8) / duration / 1000) : undefined,   // average bitrate
    peaks: peaks ? peaksToB64(peaks) : null,
  });
  console.log(`  + ${rel}  ${duration ? duration.toFixed(1) + 's' : '?'}${wc ? `  ${wc.header.bpm} BPM  ${wc.header.key}${wc.fresh ? '  (analysed)' : ''}` : peaks ? '  peaks' : ''}`);
}

tracks.sort((a, b) => (b.added || '').localeCompare(a.added || '') || a.title.localeCompare(b.title));

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ version: 1, name: 'WaveCloud', generated: new Date().toISOString(), tracks }));
console.log(`Wrote ${posix(path.relative(ROOT, OUT))} (${tracks.length} tracks)`);

// M3U playlist for external players (VLC, foobar, mpv ... resolve relative entries against the playlist URL).
const m3u = ['#EXTM3U'];
for (const t of tracks) {
  m3u.push(`#EXTINF:${Math.round(t.duration) || -1},${t.artist ? t.artist + ' - ' : ''}${t.title}`);
  m3u.push(t.file.split('/').map(encodeURIComponent).join('/'));
}
fs.writeFileSync(path.join(path.dirname(OUT), 'playlist.m3u'), m3u.join('\n') + '\n');
