// node tools/test-dropbox.mjs - js/dropbox.js: which links are accepted, the list file, and tools/dropbox-list.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseFileLink, nameInLink, labelOf, parseList, mb } from '../js/dropbox.js';
let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };
const FILE = 'https://www.dropbox.com/scl/fi/abc123xyz/Some%20Clip.mp4?rlkey=key9&st=zzz&dl=0';
const GOOD = 'https://dl.dropboxusercontent.com/scl/fi/abc123xyz/Some%20Clip.mp4?rlkey=key9&dl=1';

await test('a file link becomes the address that is fetched; folder links and other hosts are refused', () => {
  assert.equal(parseFileLink(FILE), GOOD); assert.equal(parseFileLink('  ' + GOOD + ' '), GOOD);
  for (const bad of ['', null, 'nope', 'http://www.dropbox.com/scl/fi/a/b.mp4?rlkey=k', 'https://evil.example/scl/fi/a/b.mp4?rlkey=k', 'https://www.dropbox.com.evil.example/scl/fi/a/b.mp4?rlkey=k',
    'https://www.dropbox.com/scl/fo/a/b?rlkey=k', 'https://www.dropbox.com/scl/fi/a/b.mp4', 'https://www.dropbox.com/scl/fi/a/b.mp4?rlkey=a%26b', 'https://www.dropbox.com/scl/fi/a/x/y.mp4?rlkey=k']) assert.equal(parseFileLink(bad), null, String(bad));
});
await test('the name in a link, and what is shown of one', () => {
  assert.equal(nameInLink(GOOD), 'Some Clip.mp4'); assert.equal(nameInLink('x'), '');
  assert.equal(labelOf(GOOD), 'Dropbox …123xyz'); assert.ok(!labelOf(GOOD).includes('key9')); assert.equal(labelOf('x'), '');
});
await test('the list: video files with a size and a file link, no paths, sorted', () => {
  const l = parseList({ files: [{ file: 'b.mp4', size: 5, link: GOOD }, { file: 'a.MOV', size: 7, link: FILE }, { file: 'x.txt', size: 1, link: GOOD }, { file: '../c.mp4', size: 1, link: GOOD }, { file: 'd.mp4', size: 0, link: GOOD }, { file: 'e.mp4', size: 3 }, { file: 'f.mp4', size: 3, link: 'https://evil.example/x' }, null]});
  assert.deepEqual(l, [{ file: 'a.MOV', size: 7, url: GOOD }, { file: 'b.mp4', size: 5, url: GOOD }]);
  assert.deepEqual(parseList(null), []); assert.deepEqual(parseList({}), []); assert.equal(mb(421 * 1048576), '421 MB'); assert.equal(mb(1572864), '1.5 MB');
});
await test('the tool: links matched to the clips by name, a clip without a link and a link without a clip are reported', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-dbx-')), clips = path.join(tmp, 'clips'), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), listFile = path.join(root, 'clips', 'local', 'clips-list.json');
  const had = fs.existsSync(listFile) ? fs.readFileSync(listFile) : null;
  try {
    fs.mkdirSync(clips); fs.writeFileSync(path.join(clips, 'One.mp4'), 'aaaa'); fs.writeFileSync(path.join(clips, 'two.mp4'), 'bb'); fs.writeFileSync(path.join(clips, 'three.mp4'), 'c');
    fs.writeFileSync(path.join(tmp, 'links.txt'), `see https://www.dropbox.com/scl/fi/id1/one.mp4?rlkey=k1&dl=0\nhttps://www.dropbox.com/scl/fi/id2/two.mp4?rlkey=k2&st=x&dl=0 and https://www.dropbox.com/scl/fi/id9/ghost.mp4?rlkey=k9&dl=0 https://www.dropbox.com/scl/fo/f/g?rlkey=k`);
    const r = spawnSync(process.execPath, [path.join(root, 'tools', 'dropbox-list.mjs'), `--links=${path.join(tmp, 'links.txt')}`, `--from=${clips}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /No link for 1: three\.mp4/); assert.match(r.stdout, /ghost\.mp4/);
    const l = parseList(JSON.parse(fs.readFileSync(listFile, 'utf8')));
    assert.deepEqual(l.map((f) => [f.file, f.size, f.url.includes('/id1/') || f.url.includes('/id2/')]), [['One.mp4', 4, true], ['two.mp4', 2, true]]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); if (had) fs.writeFileSync(listFile, had); else fs.rmSync(listFile, { force: true }); }
});
await test('the site\'s own link (js/config.js clipsLink): empty or a Dropbox file link the app accepts, and it is the list file', async () => {
  const { CONFIG } = await import('../js/config.js'); if (!CONFIG.clipsLink) return;
  const l = parseFileLink(CONFIG.clipsLink); assert.ok(l, 'not a Dropbox file link'); assert.equal(nameInLink(CONFIG.clipsLink), 'clips-list.json'); assert.ok(l.includes('dl=1'));
});
console.log(`${ran} checks passed`);
