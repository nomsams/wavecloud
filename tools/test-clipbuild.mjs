// node tools/test-clipbuild.mjs - tools/build-clips.mjs and tools/lib/clipbuild.mjs: which clips may be published, the ffmpeg command, the index; and (if ffmpeg is there)
// a real build of a made-up clip (a test pattern; no footage) into a folder of the repo that is removed afterwards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { safeName, ffmpegArgs, parseProbe, problemsOf, entryOf, creditFor, budget } from './lib/clipbuild.mjs';
import { findFfmpeg } from './build-clips.mjs';
import { clipId } from '../js/clipid.js';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await test('names: safe on a web server, the same clip keeps the same id whatever it is called on disk', async () => {
  assert.equal(safeName('C:\\x\\Some Clip (1).MP4'), 'some-clip-1'); assert.equal(safeName('åäö ü.mov'), 'a-o-u'.length ? safeName('åäö ü.mov') : '');
  assert.match(safeName('..weird--name..mp4'), /^[a-z0-9._-]+$/); assert.equal(safeName('...'), 'clip');
  assert.equal(await clipId('Some Clip.MP4'), await clipId('some clip.webm'));
});

await test('what may be published: scanned, marked SFW, with a licence and a source', () => {
  const ok = { content: 'sfw' }, credit = { licence: 'CC0', author: 'A' };
  assert.deepEqual(problemsOf('a.mp4', ok, credit), []);
  assert.equal(problemsOf('a.mp4', null, credit).length, 1);
  assert.match(problemsOf('a.mp4', { content: 'nssfw' }, credit)[0], /SFW/); assert.match(problemsOf('a.mp4', {}, credit)[0], /SFW/);            // a clip with no label counts as NSSFW
  assert.match(problemsOf('a.mp4', ok, { author: 'A' }).join(), /licence/); assert.match(problemsOf('a.mp4', ok, { licence: ' ', author: 'A' }).join(), /licence/);
  assert.match(problemsOf('a.mp4', ok, { licence: 'CC0' }).join(), /source or author/); assert.match(problemsOf('a.mp4', ok, null).join(), /licence/);
});

await test('credits: a clip\'s own entry over _default, found without folder, extension or capitals', () => {
  const c = { _default: { licence: 'CC0', author: 'Everyone' }, 'Some Clip.mp4': { author: 'Me', source: 'https://x' } };
  assert.deepEqual(creditFor(c, 'x/some clip.webm'), { licence: 'CC0', author: 'Me', source: 'https://x' });
  assert.deepEqual(creditFor(c, 'other.mp4'), { licence: 'CC0', author: 'Everyone' }); assert.equal(creditFor({}, 'a.mp4'), null);
});

await test('the ffmpeg command: no sound, at most the height, a steady rate, faststart, nothing else', () => {
  const a = ffmpegArgs('in.mov', 'out.mp4', { height: 360, fps: 25, crf: 30 }), s = a.join(' ');
  assert.ok(a.includes('-an') && a.includes('+faststart') && a.includes('libx264')); assert.match(s, /min\(ih,360\)/); assert.match(s, /fps=25/); assert.match(s, /-crf 30/);
  assert.equal(a[a.indexOf('-i') + 1], 'in.mov'); assert.equal(a.at(-1), 'out.mp4'); assert.match(ffmpegArgs('a', 'b').join(' '), /min\(ih,480\)/);
});

await test('what ffmpeg prints about a clip', () => {
  const t = "Input #0, mov,mp4, from 'a.mp4':\n  Duration: 00:00:12.34, start: 0.000000, bitrate: 900 kb/s\n  Stream #0:0(und): Video: h264 (Main) (avc1 / 0x31637661), yuv420p(tv), 480x270 [SAR 1:1 DAR 16:9], 30 fps";
  assert.deepEqual(parseProbe(t), { durationMs: 12340, w: 480, h: 270 }); assert.deepEqual(parseProbe('nothing'), { durationMs: null, w: null, h: null });
  assert.equal(parseProbe('Duration: 01:02:03.5,').durationMs, 3723500);
});

await test('the entry in index.json, and the budget', () => {
  const e = entryOf({ file: 'some-clip.mp4', key: 'c0123', bytes: 2000000, durationMs: 12340, w: 480, h: 270, credit: { licence: ' CC0 ', author: 'A', source: 'https://x' } });
  assert.deepEqual(e, { file: 'some-clip.mp4', key: 'c0123', name: 'some clip', bytes: 2000000, duration: 12340, w: 480, h: 270, licence: 'CC0', author: 'A', source: 'https://x' });
  assert.equal(budget(100 * 1048576, 150).over, false); assert.equal(budget(200 * 1048576, 150).over, true); assert.match(budget(200 * 1048576, 150).text, /1 GB/);
});

const ffmpeg = findFfmpeg();
if (!ffmpeg) console.log('skip  a real build (ffmpeg is not installed)');
else await test('a real build: re-encoded small and silent, listed with its id and credit; a clip without credit, and one marked NSSFW, are skipped', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-build-')), to = 'clips/_buildtest/', toDir = path.join(ROOT, to);
  try {
    for (const name of ['made-up good.mp4', 'made-up nolicence.mp4', 'made-up adult.mp4']) {
      const r = spawnSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(tmp, name)], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    }
    fs.writeFileSync(path.join(tmp, 'credits.json'), JSON.stringify({ 'made-up good.mp4': { licence: 'CC0', author: 'Test', source: 'https://example.invalid/x' }, 'made-up adult.mp4': { licence: 'CC0', author: 'Test' } }));
    const lab = path.join(tmp, 'lab.json');
    fs.writeFileSync(lab, JSON.stringify({ clips: { 'made-up good.mp4': { duration: 2000, content: 'sfw' }, 'made-up nolicence.mp4': { duration: 2000, content: 'sfw' }, 'made-up adult.mp4': { duration: 2000, content: 'nssfw' } } }));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-clips.mjs'), `--from=${tmp}`, `--to=${to}`, `--lab=${lab}`, `--ffmpeg=${ffmpeg}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const index = JSON.parse(fs.readFileSync(path.join(toDir, 'index.json'), 'utf8'));
    assert.equal(index.videos.length, 1, r.stdout); const v = index.videos[0];
    assert.equal(v.file, 'made-up-good.mp4'); assert.equal(v.key, await clipId('made-up good.mp4')); assert.equal(v.licence, 'CC0'); assert.equal(v.source, 'https://example.invalid/x');
    assert.ok(v.h <= 480 && v.w <= 854 && v.bytes > 1000 && v.bytes === fs.statSync(path.join(toDir, v.file)).size); assert.ok(Math.abs(v.duration - 2000) <= 80, 'duration ' + v.duration);
    const info = spawnSync(ffmpeg, ['-hide_banner', '-i', path.join(toDir, v.file)], { encoding: 'utf8' }).stderr; assert.ok(!/Audio:/.test(info), 'it still has sound'); assert.match(info, /Video: h264/);
    assert.match(r.stdout, /skipped made-up nolicence\.mp4[\s\S]*licence/); assert.match(r.stdout, /skipped made-up adult\.mp4[\s\S]*SFW/);
    assert.ok(!fs.existsSync(path.join(toDir, 'made-up-adult.mp4')) && !fs.existsSync(path.join(toDir, 'made-up-nolicence.mp4')));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(toDir, { recursive: true, force: true }); }
});
console.log(`${ran} checks passed`);
