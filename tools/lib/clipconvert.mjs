// One clip, converted and CHECKED (used by tools/convert-clips.mjs and tools/build-clips.mjs): the copy has to have the same pictures at the same times as the original, because the
// rhythm and the cuts the clip lab saved are times in the original. A copy that fails is deleted, not kept.
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { ffmpegArgs, parseProbe, parseFrames, copyProblems } from './clipbuild.mjs';

export const probe = (ffmpeg, file) => parseProbe(spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '');
export const countFrames = (ffmpeg, file) => parseFrames(spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '');
/** picture number n of a video as 32x18 grey values (ffmpeg counts the pictures; no seeking, so it is exact) */
export function pictureAt(ffmpeg, file, n) {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-vf', `select=eq(n\\,${n}),scale=32:18:flags=area,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 20 });
  return r.status === 0 && r.stdout.length === 576 ? r.stdout : null;
}
const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

/** Are the pictures of the copy the pictures of the original, picture for picture? At each given picture of the original (a cut, where the picture changes a lot) the copy's own picture
 *  has to be the closest one: closer than the one before and the one after it. Static pictures (no difference to tell) are not counted either way. */
export function pictureCheck(ffmpeg, src, dst, picks, halve) {
  let ok = 0, bad = 0, still = 0;
  for (const n of picks) {
    const j = halve ? Math.floor(n / 2) : n, o = pictureAt(ffmpeg, src, halve ? j * 2 : n);
    const mine = pictureAt(ffmpeg, dst, j), before = j > 0 ? pictureAt(ffmpeg, dst, j - 1) : null, after = pictureAt(ffmpeg, dst, j + 1);
    if (!o || !mine) continue;
    const e = diff(o, mine), rivals = [before, after].filter(Boolean).map((p) => diff(o, p));
    if (!rivals.length || Math.min(...rivals) - e < 2) { if (rivals.length && e - Math.min(...rivals) > 2) bad++; else still++; continue; }
    ok++;
  }
  return { ok, bad, still };
}

/** @param cutsMs the times (ms) of the cuts the lab found (used to pick the pictures to check; else some spread over the clip)  @returns { ok, problems, src, dst, check } */
export async function convertOne(ffmpeg, src, dst, opts, cutsMs = []) {
  const a = probe(ffmpeg, src), halve = !!a.fps && a.fps > 34;
  const r = await new Promise((resolve) => { let err = ''; const p = spawn(ffmpeg, ffmpegArgs(src, dst, { ...opts, halve })); p.stderr.on('data', (d) => { err += d; }); p.on('close', (code) => resolve({ code, err })); });
  if (r.code !== 0) { try { fs.unlinkSync(dst); } catch { /* none */ } return { ok: false, problems: ['ffmpeg failed: ' + (r.err.split('\n').filter(Boolean).slice(-1)[0] || r.code)] }; }
  const b = probe(ffmpeg, dst), srcFrames = countFrames(ffmpeg, src), dstFrames = countFrames(ffmpeg, dst);
  const problems = copyProblems(a, b, { srcFrames, dstFrames, halve });
  let check = null;
  if (!problems.length && srcFrames > 4) {
    const fps = a.fps || 30, from = (cutsMs || []).map((t) => Math.round((t / 1000) * fps)).filter((n) => n > 1 && n < srcFrames - 2);
    const spread = [0.2, 0.4, 0.6, 0.8].map((x) => Math.round(srcFrames * x));
    const some = from.length > 4 ? [0, 1, 2, 3].map((i) => from[Math.floor((i * (from.length - 1)) / 3)]) : from;                    // up to 4 cuts, spread over the clip
    const picks = [...new Set([...some, ...spread])].slice(0, 8);
    check = pictureCheck(ffmpeg, src, dst, picks, halve);
    if (check.bad > 0) problems.push(`${check.bad} of the checked pictures are a picture off (the copy is shifted)`);
  }
  if (problems.length) { try { fs.unlinkSync(dst); } catch { /* none */ } return { ok: false, problems, src: a, dst: b }; }
  return { ok: true, problems: [], src: a, dst: b, srcFrames, dstFrames, halve, check };
}
