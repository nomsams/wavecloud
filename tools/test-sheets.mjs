// node tools/test-sheets.mjs - the pack of picture sheets (js/framedb.js makePack/parsePack, js/dropbox.js parseSheets, tools/build-sheets.mjs planOf)
import assert from 'node:assert/strict';
import { makePack, parsePack, sheetKey } from '../js/framedb.js';
import { parseSheets, parseList } from '../js/dropbox.js';
import { planOf } from './build-sheets.mjs';

let ran = 0;
const test = (name, fn) => { fn(); ran++; console.log('ok  ', name); };

test('a pack holds the sheets and gives them back, each with its own bytes', () => {
  const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([9, 8, 7, 6, 5]);
  const pack = makePack([{ id: 'c1', in: 0, out: 1000, size: 10, n: 2 }, { id: 'c2', in: 5, out: 900, size: 20, n: 3 }], [a, b]);
  const p = parsePack(pack);
  assert.equal(p.sheets.length, 2); assert.deepEqual([...p.sheets[0].bytes], [1, 2, 3]); assert.deepEqual([...p.sheets[1].bytes], [9, 8, 7, 6, 5]);
  assert.equal(p.sheets[1].id, 'c2'); assert.equal(p.sheets[1].size, 20);
  assert.deepEqual([...parsePack(pack.buffer.slice(pack.byteOffset, pack.byteOffset + pack.byteLength)).sheets[1].bytes], [9, 8, 7, 6, 5]);    // an ArrayBuffer too (what fetch gives)
  assert.throws(() => parsePack(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), /not a pack/);
});

test('the key of a sheet follows the loop, the file and the mode: another loop or file is not the same sheet', () => {
  const k = sheetKey({ in: 100, out: 5000 }, 123456, true);
  assert.equal(k, sheetKey({ in: 100, out: 5000 }, 123456, true));
  for (const other of [sheetKey({ in: 101, out: 5000 }, 123456, true), sheetKey({ in: 100, out: 5000 }, 123457, true), sheetKey({ in: 100, out: 5000 }, 123456, false)]) assert.notEqual(k, other);
});

test('the list may name a pack (a Dropbox file link), and only that', () => {
  const link = 'https://www.dropbox.com/scl/fi/abc123/sheets.pack?rlkey=k1&dl=0';
  assert.equal(parseSheets({ files: [], sheets: link }), 'https://dl.dropboxusercontent.com/scl/fi/abc123/sheets.pack?rlkey=k1&dl=1');
  assert.equal(parseSheets({ files: [] }), null); assert.equal(parseSheets([]), null); assert.equal(parseSheets({ sheets: 'https://example.com/x' }), null);
  assert.equal(parseList({ files: [], sheets: link }).length, 0);                                    // the clips do not change
});

test('which pictures: the same arithmetic as the page (at most 100, at most 20 a second, 240 px)', () => {
  const p = planOf({ in: 229, out: 27802 }, 29967, 1080, 1920);
  assert.equal(p.count, 100); assert.equal(p.w, 135); assert.equal(p.h, 240); assert.ok(Math.abs(p.step - (27802 - 229) / 100) < 5);
  const short = planOf({ in: 0, out: 2000 }, 2000, 720, 405);                                          // a short clip is kept at 20 a second
  assert.equal(short.fps, 20); assert.equal(short.count, 40); assert.equal(short.w, 240);
  const past = planOf({ in: 0, out: 9000 }, 4000, 720, 405); assert.ok(past.from + past.len <= 4000 + 1);          // the loop is cut at the end of the video
});

console.log(`${ran} checks passed`);
