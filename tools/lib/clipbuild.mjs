// The parts of tools/build-clips.mjs that need no ffmpeg and no files: what is checked about a clip before it may be published, the ffmpeg command, what ffmpeg says,
// and the entry of clips/video/index.json. tools/test-clipbuild.mjs tests them.
import { clipKey } from '../../js/clipid.js';

export const LICENCE_HINT = 'a licence that lets it be shared (CC0, CC-BY, public domain, or your own): the source folder\'s credits.json says which, per clip or as _default';

/** a file name that is safe on a web server; the clip is still found by its id, which comes from the real name (js/clipid.js) */
export const safeName = (file) => file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').toLowerCase() || 'clip';

/** what ffmpeg does to a clip: no sound (the song is the sound; the rhythm was found from the original's sound in the lab), the SHORT side at most `height` pixels (720: 1280x720 or 720x1280),
 *  and every picture keeps the time it had (no resampling to another frame rate, so the cuts and the rhythm set in the lab still sit on the same pictures; `halve` keeps every
 *  second picture, for a clip above 34 fps, with their times unchanged), H.264 that every browser plays, the index first so it starts at once */
export function ffmpegArgs(src, dst, { height = 480, crf = 28, preset = 'slow', halve = false } = {}) {
  const scale = `scale='if(gt(iw,ih),-2,min(iw,${height}))':'if(gt(iw,ih),min(ih,${height}),-2)'`;
  return ['-y', '-v', 'error', '-i', src, '-map', '0:v:0', '-an', '-fps_mode', 'passthrough', '-vf', [halve ? "select='not(mod(n,2))'" : null, scale, 'format=yuv420p'].filter(Boolean).join(','),
    '-c:v', 'libx264', '-profile:v', 'main', '-preset', preset, '-crf', String(crf), '-movflags', '+faststart', dst];
}

/** "Duration: 00:00:12.34" and "Stream ... 480x270" out of what `ffmpeg -i` prints */
export function parseProbe(text) {
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text), s = /Video:.*?,\s*(\d{2,5})x(\d{2,5})/.exec(text), st = /start:\s*(-?\d+(?:\.\d+)?)/.exec(text), f = /Video:.*?(\d+(?:\.\d+)?)\s*fps/.exec(text);
  return { durationMs: d ? Math.round((Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])) * 1000) : null, w: s ? Number(s[1]) : null, h: s ? Number(s[2]) : null, startMs: st ? Math.round(Number(st[1]) * 1000) : null, fps: f ? Number(f[1]) : null };
}
/** "frame= 476" at the end of what `ffmpeg -c copy -f null -` prints: how many pictures a video has */
export const parseFrames = (text) => { const m = [...String(text).matchAll(/frame=\s*(\d+)/g)].pop(); return m ? Number(m[1]) : null; };
/** a copy is the same clip only if it has the pictures it should (all of them, or every second one), starts where the original starts and is as long (to a picture) */
export function copyProblems(src, dst, { srcFrames, dstFrames, halve }) {
  const out = [], want = halve ? Math.ceil(srcFrames / 2) : srcFrames, period = src.fps ? 1000 / (halve ? src.fps / 2 : src.fps) : 40;
  if (srcFrames == null || dstFrames == null) out.push('could not count the pictures');
  else if (dstFrames !== want) out.push(`it has ${dstFrames} pictures, it should have ${want}`);
  if (src.startMs != null && dst.startMs != null && Math.abs(src.startMs - dst.startMs) > 20) out.push(`it starts ${dst.startMs - src.startMs} ms off`);
  if (src.durationMs != null && dst.durationMs != null && Math.abs(src.durationMs - dst.durationMs) > Math.max(45, period * 1.1)) out.push(`it is ${dst.durationMs - src.durationMs} ms longer than the original`);
  return out;
}

/** The reasons a clip may not be published (empty: it may). record: what the lab saved for it (clips.full.json); credit: its entry in credits.json merged over _default. */
export function problemsOf(file, record, credit) {
  const out = [];
  if (!record) out.push('not scanned yet: scan it in the clip lab (Scan this), set its rhythm and cuts, and mark it SFW');
  else if ((record.content || 'nssfw') !== 'sfw') out.push('not marked SFW in the clip lab (only SFW clips are published)');
  const c = credit || {};
  if (!String(c.licence || '').trim()) out.push('no licence in credits.json: ' + LICENCE_HINT);
  if (!String(c.source || c.author || '').trim()) out.push('no source or author in credits.json (credit goes with the clip)');
  return out;
}

/** the entry of one clip in index.json */
export function entryOf({ file, key, bytes, durationMs, w, h, credit }) {
  const c = credit || {};
  const e = { file, key, name: file.replace(/\.[^.]+$/, '').replace(/-+/g, ' '), bytes, duration: durationMs, w, h, licence: String(c.licence).trim() };
  if (c.author) e.author = String(c.author).trim();
  if (c.source) e.source = String(c.source).trim();
  return e;
}
/** the clips of credits.json for one file: the entry of that file over _default (a name is matched without folder, extension or capitals) */
export function creditFor(credits, file) {
  const k = clipKey(file); let own = null;
  for (const [name, v] of Object.entries(credits || {})) if (name !== '_default' && clipKey(name) === k) own = v;
  return own || credits?._default ? { ...(credits?._default || {}), ...(own || {}) } : null;
}

/** how the total looks against what GitHub Pages allows (1 GB for the site, which already holds the songs) */
export function budget(totalBytes, limitMB = 150) {
  const mb = totalBytes / 1048576;
  return { mb: Math.round(mb * 10) / 10, over: mb > limitMB, text: `${(Math.round(mb * 10) / 10).toFixed(1)} MB of video${mb > limitMB ? ` (over the ${limitMB} MB this was planned for: GitHub Pages holds 1 GB in all, and every version of a file stays in git for good)` : ''}` };
}
