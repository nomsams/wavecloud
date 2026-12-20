#!/usr/bin/env node
// The 3D view's calculations (js/clip3d.js): points inside the cube, a turn of the view moves things the right way, near things are drawn larger, the links, and the walk of a made-up song.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildNodes } from '../js/clipwalk.js';
import { points3d, project, links3d, songWalk } from '../js/clip3d.js';

const db = JSON.parse(fs.readFileSync(new URL('../clips/clips.json', import.meta.url), 'utf8')).clips;
const items = Object.entries(db).map(([id, clip]) => ({ id, clip })).filter((i) => i.clip.look), ids = items.map((i) => i.id), nodes = buildNodes(items);
for (const by of ['pace', 'energy', 'intensity']) { const P = points3d(nodes, ids, by); assert.ok(P.every((p) => [p.x, p.y, p.z].every((v) => v >= -1.0001 && v <= 1.0001)), 'in the cube: ' + by); }
const view = { yaw: 0, pitch: 0, zoom: 1, w: 800, h: 600 };
const c = project({ x: 0, y: 0, z: 0 }, view); assert.ok(Math.abs(c.x - 400) < 1e-6 && Math.abs(c.y - 300) < 1e-6, 'the middle is the middle of the screen');
assert.ok(project({ x: 0, y: 1, z: 0 }, view).y < 300 && project({ x: 1, y: 0, z: 0 }, view).x > 400, 'up is up, right is right');
const near = project({ x: 0, y: 0, z: -1 }, view), far = project({ x: 0, y: 0, z: 1 }, view); assert.ok(near.s > far.s && near.depth < far.depth, 'near things are larger');
assert.ok(project({ x: 1, y: 0, z: 0 }, { ...view, zoom: 2 }).x - 400 > 1.9 * (project({ x: 1, y: 0, z: 0 }, view).x - 400), 'zoom');
const turned = project({ x: 1, y: 0, z: 0 }, { ...view, yaw: Math.PI / 2 }); assert.ok(Math.abs(turned.x - 400) < 1e-6, 'a quarter turn puts the right side in front');
const L = links3d(nodes, ids, 3); assert.ok(L.length >= ids.length * 3 / 2 - 1 && L.length <= ids.length * 3, 'links: ' + L.length);
assert.ok(new Set(L.map(([i, j]) => (i < j ? i + ',' + j : j + ',' + i))).size === L.length, 'each pair once');
const walk = songWalk(items, nodes, 24), avg = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), by = (k) => walk.filter((s) => s.section === k).map((s) => s.i);
assert.equal(walk.length, 24); assert.ok(avg(by('drop')) > avg(by('break')) + 0.25, 'the drops are higher than the calm parts');
console.log('clip 3d: ok (' + L.length + ' links, calm ' + avg(by('break')).toFixed(2) + ', drop ' + avg(by('drop')).toFixed(2) + ')');
