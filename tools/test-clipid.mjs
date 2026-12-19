// node tools/test-clipid.mjs - the ids clips go by in the published files (js/clipid.js, tools/clippublish.mjs): stable, no name leaks
import assert from 'node:assert/strict';
import { clipId, clipKey } from '../js/clipid.js';
import { pseudonymize, leanOf, editsOf } from './clippublish.mjs';

let ran = 0;
const test = async (name, fn) => { await fn(); ran++; console.log('ok  ', name); };

await test('an id does not depend on folder, extension or capitals, and differs between clips', async () => {
  const a = await clipId('Some Clip.MP4');
  assert.equal(a, await clipId('some clip.gif')); assert.equal(a, await clipId('C:\\videos\\some clip.mp4')); assert.equal(a, await clipId('/x/y/some clip.webm'));
  assert.notEqual(a, await clipId('other clip.mp4')); assert.match(a, /^c[0-9a-f]{12}$/); assert.equal(clipKey('A/b.C.mp4'), 'b.c');
});

await test('what is published has ids only, in the order of the ids, and the real record is not changed', async () => {
  const mk = (n) => ({ file: n, size: 1, picture: { cuts: [{ t: 1, hand: true }], times: [0], motion: [0], impact: [0] }, sound: { beats: [1], has: true }, rhythms: [{ in: 0, out: 1, grid: { start: 0, period: 500, every: 1 } }], edited: true });
  const db = { version: 1, clips: { 'zebra-secret.mp4': mk('zebra-secret.mp4'), 'alpha-secret.mp4': mk('alpha-secret.mp4') } };
  const pub = await pseudonymize(db), text = JSON.stringify(pub) + JSON.stringify(leanOf(pub)) + JSON.stringify(editsOf(pub));
  assert.ok(!/secret|zebra|alpha/.test(text), 'a name leaked');
  const ids = Object.keys(pub.clips); assert.deepEqual(ids, [...ids].sort()); assert.equal(pub.clips[ids[0]].file, ids[0]);
  assert.equal(db.clips['zebra-secret.mp4'].file, 'zebra-secret.mp4'); assert.equal(Object.keys(editsOf(pub).clips).length, 2);
});

console.log(`${ran} checks passed`);
