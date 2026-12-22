#!/usr/bin/env node
// Training clips with the answers: footage that is free to use (or made by ffmpeg itself) is cut into pieces and joined again by ffmpeg in an order of our own, so that every cut is known to the
// picture. They teach the cut fly (train/cutfly.mjs --made) what a hard cut looks like next to every kind of movement; the clips you set by hand stay the test.
//   node tools/make-trainclips.mjs --synthetic                       footage that ffmpeg makes itself (moving colour fields, fractals, cellular patterns): no licence to ask about
//   node tools/make-trainclips.mjs --from=<folder of free videos>    any videos (mp4, webm, mkv, mov, avi) in that folder, e.g. public domain films; their own cuts are found and kept out of the pieces
//   --jump=0.7   that share of the joins are jump cuts: a stretch of the same video (0.2 to 12 s) is cut away and the clip goes on after it, the hardest cut for a fly because the pictures either side are alike
//   --trans=0.5  that share of the joins is a transition and not a hard cut: a dissolve, a wipe from the left or a dip to white over 4 to 14 pictures (the cut is marked in its middle), as in ordinary edited video
//   --beat=0.6   that share of the made clips is cut to a steady beat (the spacing is the same all through the clip, now and then twice as long)
//   --advanced   every piece may also play backwards (1 in 5), at half or double speed, and may hold a two-picture flash that is not a cut (the fly must not mark it); no video is written for those
//   options: --out=made (clips/local/made.json; another name keeps another set, e.g. --out=made-street; train/cutfly.mjs --made-file=<name> reads it) --part=first|second (only that half of every source: train on one half and test on the other, so a test never sees footage it learnt from) --near=0.5 (the share of cuts that go to a place within 3 seconds of the one before in the same source: the same shot a moment later, the hard kind of cut, where the picture hardly changes) --clips=120 (made clips) --maxsec=240 (of each source) --seed=1 --video=<folder> (also writes each made clip as a 30 a second mp4 there, to look at in the clip lab)
// Every source is read once at 30 a second (ffmpeg `fps=30`: the length stays the same, a picture is dropped or doubled where the source has another rate), as the 24 x 24 pictures the lab sees;
// a made clip is pieces of those, so its cuts are exactly where the pieces meet. Writes clips/local/made.json (no video, no name). A source under a licence that asks for a credit is the
// user's to credit: keep a list of what was used with the licence (clips/local/made-sources.txt is written for that).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './build-clips.mjs';
import { measures } from './picfeat.mjs';
import { eyesOf } from './eyefeat.mjs';
import { findCuts } from '../js/clipcuts.js';
import { rng } from '../train/cutfly.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const N = 24 * 24 * 3, FPS = 30;

/** footage ffmpeg makes by itself: smooth moving colour (several speeds and sizes), fractal zoom, cellular patterns, a test picture */
export const SYNTHETIC = (() => {
  const blob = (k) => { const r = (n) => (0.6 + ((k * 7919 + n * 104729) % 97) / 40).toFixed(2), w = (n) => (6 + ((k * 31 + n * 17) % 23)).toFixed(0); return { name: `colour-field-${k}`, input: ['-f', 'lavfi', '-i', `nullsrc=s=320x240:r=30,geq=r='128+110*sin(X/${w(1)}+T*${r(1)})*cos(Y/${w(2)}-T*${r(2)})':g='128+110*sin((X+Y)/${w(3)}+T*${r(3)})':b='128+110*cos(X/${w(4)}-Y/${w(5)}+T*${r(4)})'`] }; };
  return [...[1, 2, 3, 4, 5, 6, 7, 8].map(blob),
    ...[1, 2, 3].map((k) => ({ name: `gradients-${k}`, input: ['-f', 'lavfi', '-i', `gradients=s=320x240:r=30:speed=${0.01 * k}:seed=${k}:nb_colors=${2 + k}`] })),
    { name: 'mandelbrot', input: ['-f', 'lavfi', '-i', 'mandelbrot=s=320x240:r=30'] },
    { name: 'life', input: ['-f', 'lavfi', '-i', 'life=s=320x240:r=30:mold=12:ratio=0.08:random_seed=3:life_color=#ff40a0:death_color=#202040'] },
    { name: 'testsrc2', input: ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30'] }];
})();

/** a source read at 30 a second as 24 x 24 pictures: { name, buf, frames, cutsAt (the source's own cuts, picture numbers) } */
export function readSource(ffmpeg, { name, input }, maxsec) {
  const r = spawnSync(ffmpeg, ['-v', 'error', ...input, '-t', String(maxsec), '-vf', `fps=${FPS},scale=24:24:flags=area,format=rgb24`, '-an', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`${name}: ffmpeg ${String(r.stderr).slice(0, 200)}`);
  const buf = r.stdout, frames = Math.floor(buf.length / N);
  const m = measures(buf, Array.from({ length: frames }, (_, i) => i)).motion, t = Array.from(m, (_, i) => (i * 1000) / FPS);
  const cutsAt = findCuts(t, Array.from(m)).map((c) => Math.round((c.t * FPS) / 1000));
  return { name, buf, frames, cutsAt };
}

/** the first or the second half of a source (its cuts that fall in it, moved to the start of the half) */
export function halfOf(s, part) {
  const mid = Math.floor(s.frames / 2), from = part === 'second' ? mid : 0, to = part === 'second' ? s.frames : mid;
  return { ...s, buf: s.buf.subarray(from * N, to * N), frames: to - from, cutsAt: s.cutsAt.filter((c) => c >= from && c < to).map((c) => c - from) };
}

/** the gaps between the cuts of the clips you set (seconds): the made clips are cut at the same pace */
export function realGaps(file = new URL('../clips/clips.full.json', import.meta.url)) {
  const db = JSON.parse(fs.readFileSync(file, 'utf8')).clips, out = [];
  for (const c of Object.values(db)) { const t = (c.picture?.cuts || []).map((k) => k.t).sort((a, b) => a - b); for (let i = 1; i < t.length; i++) out.push((t[i] - t[i - 1]) / 1000); }
  return out.filter((g) => g >= 0.1 && g < 8);
}

/** one made clip: [{ source, from, len }] pieces (a piece never has a cut of the source inside it) and the picture numbers where a new piece starts */
export function plan(sources, gaps, rand, seconds, near = 0, adv = false, jump = 0, trans = 0) {
  const pieces = []; let n = 0, prev = -1;
  const fits = (s, a, len) => a >= 0 && a + len <= s.frames && !s.cutsAt.some((c) => c > a - 1 && c < a + len + 1);
  while (n < seconds * FPS) {
    const len = Math.max(3, Math.round(gaps[Math.floor(rand() * gaps.length)] * FPS));
    // advanced: the piece may play backwards, at half or double speed (as the app plays clips), and may hold a flash that is not a cut; `span` pictures of the source make `len` pictures
    const speed = adv ? [0.5, 1, 1, 1, 2][Math.floor(rand() * 5)] : 1, rev = adv && rand() < 0.2, flash = adv && len > 8 && rand() < 0.2 ? 2 + Math.floor(rand() * (len - 6)) : -1, span = Math.max(2, Math.ceil(len * speed));
    let done = false;
    for (let tries = 0; tries < 40 && !done; tries++) {
      const si = prev >= 0 && rand() < Math.max(0.5, jump) ? prev : Math.floor(rand() * sources.length), s = sources[si];
      let a = Math.floor(rand() * Math.max(1, s.frames - span));
      // a jump cut: a stretch of the same video is cut away (0.2 to 12 seconds, mostly short) and the clip goes on after it, so the picture before and after is much alike; in 7 of 10 the cut-away part has no cut of the video's own in it (the same shot)
      let jumped = false;
      if (prev >= 0 && si === prev && rand() < jump) {
        const last = pieces.at(-1), end = last.from + last.span, skip = Math.round((0.2 + rand() * rand() * 11.8) * FPS); a = end + skip; jumped = true;
        if (rand() < 0.7 && s.cutsAt.some((c) => c >= end - 1 && c <= a + 1)) continue;
      }
      if (prev >= 0 && si === prev && rand() < near) { const end = pieces.at(-1).from + pieces.at(-1).span; a = end + Math.round((rand() < 0.5 ? -1 : 1) * (6 + rand() * 84)); }   // a moment later (or earlier) in the same shot
      if (jumped) { if (!fits(s, a, span)) continue; }
      else if (!fits(s, a, span) || (si === prev && pieces.length && Math.abs(a - pieces.at(-1).from - pieces.at(-1).span) < 2 * FPS && si === prev && a < pieces.at(-1).from + pieces.at(-1).span + 1 && a + span > pieces.at(-1).from - 1)) continue;   // not the same stretch again
      const tr = trans && pieces.length && len >= 9 && rand() < trans ? { kind: ['dissolve', 'dissolve', 'slide', 'white'][Math.floor(rand() * 4)], k: 4 + Math.floor(rand() * Math.min(11, len - 7)) } : null;
      pieces.push({ source: si, from: a, len, span, speed, rev, flash, tr }); n += len; prev = si; done = true;
    }
    if (!done) break;
  }
  const cuts = []; let at = 0; for (const p of pieces) { if (at) cuts.push(at + (p.tr ? Math.floor(p.tr.k / 2) : 0)); at += p.len; }      // a transition (a dissolve, a wipe, a dip to white over k pictures) is marked in its middle
  return { pieces, cuts, frames: at };
}

/** the 24 x 24 pictures of a planned clip and their movement (as the lab measures it) */
export function bufOf(sources, { pieces }) {
  return Buffer.concat(pieces.map((p, pi) => {
    if (!p.tr) return pieceBuf(sources, p);
    const out = Buffer.from(pieceBuf(sources, p));      // a copy: the source must stay as it is
    // a transition: the first k pictures are the old shot (it plays on past its end) mixed with the new one: a dissolve, a wipe from the left, or a dip to white and back
    const q = pieces[pi - 1], old = sources[q.source].buf, last = q.from + q.span - 1, k = p.tr.k;
    for (let j = 0; j < k; j++) {
      const at = Math.min(sources[q.source].frames - 1, last + 1 + j), al = (j + 1) / (k + 1);
      for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) for (let c = 0; c < 3; c++) {
        const i = j * N + (y * 24 + x) * 3 + c, a = old[at * N + (y * 24 + x) * 3 + c], b = out[i];
        out[i] = p.tr.kind === 'slide' ? (x < al * 24 ? b : a) : p.tr.kind === 'white' ? (al < 0.5 ? a + (255 - a) * al * 2 : 255 + (b - 255) * (al - 0.5) * 2) : a + (b - a) * al;
      }
    }
    return out;
  }));
}
function pieceBuf(sources, p) {
  return [p].map(() => {
    const src = sources[p.source].buf;
    if (!p.speed || (p.speed === 1 && !p.rev && p.flash == null) || (p.speed === 1 && !p.rev && p.flash < 0)) return src.subarray(p.from * N, (p.from + p.len) * N);
    const out = Buffer.alloc(p.len * N);
    for (let k = 0; k < p.len; k++) {
      const j = Math.min(p.span - 1, Math.floor(k * p.speed)), at = p.from + (p.rev ? p.span - 1 - j : j);
      src.copy(out, k * N, at * N, (at + 1) * N);
      if (p.flash >= 0 && (k === p.flash || k === p.flash + 1)) for (let q = 0; q < N; q++) out[k * N + q] = Math.min(255, out[k * N + q] + 70);          // a flash: every picture of it brighter, then back
    }
    return out;
  })[0];
}
export function motionOf(sources, plan) {
  const { frames } = plan, buf = bufOf(sources, plan);
  return Array.from(measures(buf, Array.from({ length: frames }, (_, i) => i)).motion, (x) => Math.round(x * 100) / 100);
}

/** the same pieces as a video (30 a second, 640 x 360): trim by picture number, so the length is exactly the pieces' */
export function writeVideo(ffmpeg, sourceFiles, { pieces }, out) {
  const ins = [...new Set(pieces.map((p) => p.source))], idx = new Map(ins.map((s, i) => [s, i]));
  const parts = pieces.map((p, i) => `[${idx.get(p.source)}:v]fps=${FPS},trim=start_frame=${p.from}:end_frame=${p.from + p.len},setpts=PTS-STARTPTS,scale=640:360:force_original_aspect_ratio=increase,crop=640:360,setsar=1[v${i}]`);
  const g = `${parts.join(';')};${pieces.map((_, i) => `[v${i}]`).join('')}concat=n=${pieces.length}:v=1:a=0[o]`;
  const args = ['-v', 'error', '-y']; for (const s of ins) args.push(...sourceFiles[s].input);
  const r = spawnSync(ffmpeg, [...args, '-filter_complex', g, '-map', '[o]', '-r', String(FPS), '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', out], { maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error('ffmpeg: ' + String(r.stderr).slice(0, 300));
}

if (/[\\/]make-trainclips\.mjs$/.test(process.argv[1] || '')) {
  const ffmpeg = findFfmpeg(arg('ffmpeg')), maxsec = Number(arg('maxsec', 240)), count = Number(arg('clips', 120)), rand = rng(Number(arg('seed', 1)));
  const from = arg('from', null), files = [];
  if (from) for (const f of fs.readdirSync(from).sort()) if (/\.(mp4|webm|mkv|mov|avi|m4v)$/i.test(f)) files.push({ name: f, input: ['-i', path.join(from, f)] });
  if (process.argv.includes('--synthetic')) files.push(...SYNTHETIC);
  if (!files.length) { console.log('No sources: give --from=<folder of free videos> or --synthetic'); process.exit(1); }
  const part = arg('part', null), sources = []; for (const f of files) { let s = readSource(ffmpeg, f, maxsec); if (part) s = halfOf(s, part); console.log(`  ${f.name}: ${s.frames} pictures, ${s.cutsAt.length} cuts of its own`); if (s.frames >= 90) sources.push(s); }
  const gaps = realGaps(), clips = [], vdir = arg('video', null); if (vdir) fs.mkdirSync(vdir, { recursive: true });
  for (let k = 0; k < count; k++) {
    const g = rand() < Number(arg('beat', 0)) ? (() => { const per = 0.25 + rand() * 1.05; return [per, per, per, per, 2 * per]; })() : gaps;      // --beat=0.6: that share of the made clips is cut on a steady beat (one spacing 0.25 to 1.3 s, now and then a double), as edits on the music are
    const p = plan(sources, g, rand, 8 + rand() * 12, Number(arg('near', 0)), process.argv.includes('--advanced'), Number(arg('jump', 0)), Number(arg('trans', 0))); if (p.cuts.length < 3) continue;
    clips.push({ step: 1000 / FPS, motion: motionOf(sources, p), cuts: p.cuts, ...(process.argv.includes('--eyes') ? { eye: Buffer.from(eyesOf(bufOf(sources, p), p.frames)).toString('base64') } : {}) });      // --eyes: also the 6 x 6 colour pictures (tools/eyefeat.mjs) for train/cuteyes.mjs
    if (vdir && !process.argv.includes('--advanced')) writeVideo(ffmpeg, files, p, path.join(vdir, `made-${String(k).padStart(3, '0')}.mp4`));
  }
  const out = arg('out', 'made');
  fs.writeFileSync(new URL(`../clips/local/${out}.json`, import.meta.url), JSON.stringify({ fps: FPS, clips }));
  fs.writeFileSync(new URL(`../clips/local/${out}-sources.txt`, import.meta.url), files.map((f) => f.name).join('\n') + '\n');
  console.log(`${clips.length} made clips, ${clips.reduce((a, c) => a + c.cuts.length, 0)} cuts, ${clips.reduce((a, c) => a + c.motion.length, 0)} pictures -> clips/local/${out}.json`);
}
