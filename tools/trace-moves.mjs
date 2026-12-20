// Turns traces of a dance (landmarks of a pose and the sway that was measured off a clip: tools/traces/*.json) into the model-free move
// format of js/movefmt.js and writes it to js/movedata.js.
//   node tools/trace-moves.mjs [traces folder] [--out js/movedata.js] [--check]
// A trace is numbers only (pixels of the clip, never the clip). Nothing in the output depends on the picture or on a character:
//   x, y       the hips' sideways and downward travel, in torso lengths (neck to hip)
//   lean, tilt degrees: the torso from the vertical, the head against the torso (+ is clockwise on the screen)
//   sl, sr     a shoulder lifted, in torso lengths
//   la, ra     [theta, reach, bend, ear, crown] of the left and the right arm: theta the way the shoulder points at the hand, in degrees from
//              straight down (outwards positive, 180 straight up), reach how far the hand is of what the arm could stretch (0..1), bend +1 if
//              the elbow is outside the line from shoulder to hand (-1 inside), ear and crown 0..1 how much the hand is on the head
//   k          which way the knees go (-1 left, 1 right)
// so any body in js/dancerig.js can play it: its own arm lengths turn theta and reach into where its hand goes.
// A trace gives the pose in landmarks (head [x, y, radius, tilt deg], neck, hip, sho, elb, wri; index 0 is the screen's left) and waves
// { ch, mean, amp, phase, harm } on top of it: mean + amp * cos(2 pi harm t / cycle - phase) for t in beats; ch is one of
// hipx neckx headx (pixels), hipdy (pixels, down), lean tilt (degrees), shl shr (pixels, up), aLth aRth (degrees), aLr aRr (reach).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const DEG = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r3 = (v) => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** the angles of one arm: theta from straight down (outwards +), the reach 0..1 of what the arm could stretch, which side the elbow bends to */
export function armOf(sho, elb, wri, side, head) {
  const vx = wri[0] - sho[0], vy = wri[1] - sho[1], len = Math.hypot(vx, vy), full = dist(sho, elb) + dist(elb, wri);
  const theta = Math.atan2(vx * side, vy) / DEG;
  // the skeleton (js/dancerig.js) prefers the elbow with the larger side * x + 0.4 * y: +1 if that is the traced one, -1 if its mirror image across the line is
  const ex = elb[0] - sho[0], ey = elb[1] - sho[1], dx = vx / (len || 1), dy = vy / (len || 1), along = ex * dx + ey * dy;
  const mx = 2 * along * dx - ex, my = 2 * along * dy - ey, pick = (px, py) => side * px + 0.4 * py;
  const smooth = (u) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };
  const [hx, hy, R] = head, ear = [hx + side * 0.95 * R, hy + 0.25 * R], crown = [hx + side * 0.5 * R, hy - R];
  return { theta, reach: clamp(len / full, 0, 1), bend: pick(ex, ey) >= pick(mx, my) ? 1 : -1,
    ear: smooth((1.2 - dist(wri, ear) / R) / 0.8), crown: smooth((1.2 - dist(wri, crown) / R) / 0.8) };
}

/** a trace as keys: `samples` of them per cycle, at even steps of the beat */
export function traceToKeys(tr) {
  const { stance: s } = tr, T = dist(s.neck, s.hip), n = tr.samples || 8, keys = [];
  const arms = [armOf(s.sho[0], s.elb[0], s.wri[0], -1, s.head), armOf(s.sho[1], s.elb[1], s.wri[1], 1, s.head)];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * tr.cycle, v = {};
    for (const w of tr.waves) v[w.ch] = (v[w.ch] || 0) + (w.mean || 0) + w.amp * Math.cos(2 * Math.PI * (w.harm || 1) * (t / tr.cycle) - (w.phase || 0) * DEG);
    const g = (c) => v[c] || 0;
    const hip = [s.hip[0] + g('hipx'), s.hip[1] + g('hipdy')], neck = [s.neck[0] + g('neckx'), s.neck[1]], head = [s.head[0] + g('headx'), s.head[1]];
    const lean = Math.atan2(neck[0] - hip[0], hip[1] - neck[1]) / DEG;
    const headAt = Math.atan2(head[0] - neck[0], neck[1] - head[1]) / DEG + (s.head[3] || 0) + g('tilt');
    const arm = (a, th, re) => [r3(a.theta + g(th)), r3(clamp(a.reach + g(re), 0.02, 1)), a.bend, r3(a.ear), r3(a.crown)];
    // a hip thrown one way and the knees going the other: the popped side's knees bend inwards (as in the bunny dance)
    const hipSide = hip[0] - s.hip[0];
    keys.push({ t: r3(t), x: r3((hip[0] - s.hip[0]) / T), y: r3((hip[1] - s.hip[1]) / T), lean: r3(lean), tilt: r3(headAt - lean),
      sl: r3(g('shl') / T), sr: r3(g('shr') / T), la: arm(arms[0], 'aLth', 'aLr'), ra: arm(arms[1], 'aRth', 'aRr'),
      k: tr.knees === 'follow' ? (Math.abs(hipSide) < 1e-6 ? 0 : hipSide > 0 ? -1 : 1) : 0 });
  }
  return { title: tr.title, cycle: tr.cycle, gain: tr.gain || 1, extra: tr.extra || {}, keys };
}

export function readTraces(folder) {
  const out = {};
  for (const f of readdirSync(folder).filter((n) => n.endsWith('.json')).sort()) { const tr = JSON.parse(readFileSync(join(folder, f), 'utf8')); out[tr.name] = traceToKeys(tr); }
  return out;
}

export function render(data) {
  const arr = (a) => `[${a.join(', ')}]`;
  const lines = Object.entries(data).map(([name, d]) => `  ${name}: { title: ${JSON.stringify(d.title)}, cycle: ${d.cycle}, gain: ${d.gain}, extra: ${JSON.stringify(d.extra)}, keys: [\n${d.keys.map((k) => `    { t: ${k.t}, x: ${k.x}, y: ${k.y}, lean: ${k.lean}, tilt: ${k.tilt}, sl: ${k.sl}, sr: ${k.sr}, la: ${arr(k.la)}, ra: ${arr(k.ra)}, k: ${k.k} },`).join('\n')}\n  ] },`);
  return `// Generated by \`node tools/trace-moves.mjs\` from tools/traces/*.json: do not edit by hand. Dances traced off reference clips, as angles and
// distances in torso lengths, not pixels (the format is described in tools/trace-moves.mjs and played by js/movefmt.js).
export const TRACES = {\n${lines.join('\n')}\n};\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const here = dirname(fileURLToPath(import.meta.url)), a = process.argv.slice(2);
  const folder = a.find((x) => !x.startsWith('--') && a[a.indexOf(x) - 1] !== '--out') || join(here, 'traces');
  const out = a.includes('--out') ? a[a.indexOf('--out') + 1] : join(here, '..', 'js', 'movedata.js');
  const text = render(readTraces(folder));
  if (a.includes('--check')) { const same = readFileSync(out, 'utf8') === text; console.log(same ? 'js/movedata.js is up to date' : 'js/movedata.js is out of date: run node tools/trace-moves.mjs'); process.exit(same ? 0 : 1); }
  writeFileSync(out, text);
  console.log(`wrote ${out}`);
}
