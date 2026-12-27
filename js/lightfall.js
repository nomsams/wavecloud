// Light fall, a Disco mode look: a few hundred light trails come down from the top, bend and run out over the floor towards you, a comet of light travelling along each. Quiet, they are
// a dim blue; the music lights them up in their colours (the lows in the middle, the highs towards the sides), speeds the comets and pushes them on the kick. Behind them, a few stars.
// The trails are one shape seen in perspective: a path (down, a quarter turn, then along the floor) that all of them share, each at its own place to the left or right. So the path is
// worked out once per screen size and a trail is just cx + u * spread[s] at height y[s]. The graphics card draws them (one strip of triangles, repeated for every trail): each frame only
// sends where each comet is and how each trail is lit. Without WebGL2 a lighter picture is drawn with plain lines.
// On a drop (eng.drop, 0..1, js/drops.js) the fall changes and then changes back: the trails turn into flowing waves, spread wider, the soft bend becomes a sharp corner onto
// the floor, the comets hurry and the colours move round (an unlit trail goes from blue to crimson).

export const SAMPLES = 64;                 // enough points for the waves of a drop
const SPREAD = 0.28;                       // how far to the side the outermost trail stands where it falls (of the width)
const IDLE = [20, 50, 215];                // the colour of a trail that no sound lights
const IDLE_DROP = [148, 0, 63];            // and on a drop
const FLOATS = 8;                          // per trail: u, width, where the comet's head is, its length, r, g, b, how lit

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** the shared path for a screen of w x h: y (screen height), spread (how wide a step to the side is there) and near (how big things are there, 1 where it falls), at SAMPLES points
 *  evenly spaced along what you see, from just above the top to below the bottom. `sharp`: the path of a drop, with next to no bend */
export function profileFor(w, h, sharp = false) {
  const horizon = h * 0.34, eye = h * 0.17, top = horizon + eye + h * 0.04, bendY = h * (sharp ? 0.03 : 0.36), bendD = sharp ? 0.05 : 0.45, dEnd = eye / (h * 1.12 - horizon), W = Math.max(w, h * 0.6);
  const fine = [];
  const put = (up, d) => fine.push({ y: horizon + (eye - up) / d, spread: W / d, near: 1 / d });
  for (let i = 0; i < 60; i++) put(top + (bendY - top) * (i / 60), 1);                                            // falling
  for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI / 2; put(bendY * (1 - Math.sin(a)), 1 - bendD * (1 - Math.cos(a))); }     // the bend
  const n0 = 1 / (1 - bendD), n1 = 1 / dEnd;
  for (let i = 0; i <= 90; i++) put(0, 1 / (n0 + (n1 - n0) * (i / 90)));                                          // the floor, towards you
  const len = [0];
  for (let i = 1; i < fine.length; i++) len.push(len[i - 1] + Math.hypot((fine[i].spread - fine[i - 1].spread) * 0.12, fine[i].y - fine[i - 1].y));
  const y = new Float32Array(SAMPLES), spread = new Float32Array(SAMPLES), near = new Float32Array(SAMPLES);
  for (let k = 0, j = 1; k < SAMPLES; k++) {
    const at = (len[len.length - 1] * k) / (SAMPLES - 1);
    while (j < fine.length - 1 && len[j] < at) j++;
    const f = clamp((at - len[j - 1]) / (len[j] - len[j - 1] || 1)), a = fine[j - 1], b = fine[j];
    y[k] = a.y + (b.y - a.y) * f; spread[k] = a.spread + (b.spread - a.spread) * f; near[k] = a.near + (b.near - a.near) * f;
  }
  return { y, spread, near };
}

/** a small seeded generator, so the trails stand in the same places every time */
const random = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

/** n trails: u (place from -SPREAD to SPREAD, thicker in the middle), far (0 in the middle .. 1 at the side), which band lights it, where its comet is, how long and fast, how wide */
export function makeTrails(n, seed = 7) {
  const r = random(seed);
  return Array.from({ length: n }, (_, i) => {
    const side = ((i + r()) / n) * 2 - 1, far = Math.pow(Math.abs(side), 1.25);
    return { u: Math.sign(side) * far * SPREAD, far, band: clamp(far * 0.85 + (r() - 0.5) * 0.28), phase: r() * 1.6, len: 0.18 + r() * 0.5, speed: 0.6 + r() * 0.8, wide: 0.45 + r() * r() * 1.1 };
  });
}

export function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
const SYNTH = [[0, 229, 255], [128, 96, 255], [255, 45, 170]];
/** the colour of a lit trail: `v` 0 middle .. 1 side */
export function colourOf(scheme, v, accent) {
  if (scheme === 'theme') return accent.map((c) => c + (255 - c) * (1 - v) * 0.5);
  if (scheme === 'synth') { const [a, b, f] = v < 0.5 ? [SYNTH[0], SYNTH[1], v * 2] : [SYNTH[1], SYNTH[2], v * 2 - 1]; return a.map((c, i) => c + (b[i] - c) * f); }
  return hsl((((190 - v * 320) % 360) + 360) % 360, 1, 0.53);              // cyan in the middle, then green, yellow, red, magenta, blue at the sides
}
/** all colours turn warm on a drop: crimson in the middle, then red, orange, yellow and some green */
const warm = (v) => hsl((335 + v * 120) % 360, 1, 0.53);
const fold = (x) => { const v = ((x % 2) + 2) % 2; return v > 1 ? 2 - v : v; };

/** moves the comets on by dt seconds and writes what the drawing needs of every trail into `out` (FLOATS each) */
export function stepTrails(trails, eng, { dt, turn, colours, accent, out }) {
  const N = eng.bands.length, ks = eng.kickSharp, drop = eng.drop || 0;
  let energy = 0;
  for (let i = 0; i < N; i++) energy += eng.bands[i] / N;
  trails.forEach((tr, i) => {
    const lit = clamp((eng.bands[Math.min(N - 1, Math.floor(tr.band * N))] * 1.05 + ks * 0.3 * (1 - tr.far)) * (1 + 0.35 * drop));
    tr.phase = (tr.phase + dt * tr.speed * (0.07 + 0.3 * energy + 0.45 * ks) * (1 + 0.8 * drop)) % (1 + tr.len);
    const mix = clamp((lit - 0.12) * 1.7);
    let own = colourOf(colours, fold(tr.far + turn + 0.45 * drop), accent);
    if (drop > 0.01 && colours === 'mixed') { const hot = warm(fold(tr.far + turn * 0.5)); own = own.map((c, k) => c + (hot[k] - c) * drop * 0.9); }
    const at = i * FLOATS;
    out[at] = tr.u; out[at + 1] = tr.wide; out[at + 2] = tr.phase; out[at + 3] = tr.len;
    for (let c = 0; c < 3; c++) { const idle = IDLE[c] + (IDLE_DROP[c] - IDLE[c]) * drop; out[at + 4 + c] = (idle + (own[c] - idle) * mix) / 255; }
    out[at + 7] = lit;
  });
  return energy;
}

const VERT = `#version 300 es
in vec2 corner;                 // which point of the path, which side of the trail
in vec4 shape;                  // u, width, head of the comet, its length
in vec4 tint;                   // colour, how lit
uniform vec3 path[${SAMPLES}];  // y, spread, near
uniform vec3 sharp[${SAMPLES}]; // the same, of the drop
uniform vec2 res;
uniform float dpr, kick, drop, time;
out vec4 vTint; out float vAlong, vSide, vHead, vLen, vThin;
vec3 road(int i) { return mix(path[i], sharp[i], drop); }
vec2 point(int i) {
  vec3 p = road(i);
  float s = float(i) / ${SAMPLES - 1}.0;
  // the waves of a drop run down the trail; neighbours wave together
  float wave = sin(s * 34.0 - time * 3.2 + shape.x * 23.0) + 0.45 * sin(s * 61.0 - time * 5.1 + shape.x * 57.0);
  return vec2(res.x * 0.5 + shape.x * p.y * (1.0 + 0.6 * drop) + drop * wave * p.z * min(res.x, res.y) * 0.011, p.x);
}
void main() {
  int i = int(corner.x);
  vec3 p = road(i);
  vec2 pos = point(i);
  vec2 dir = point(min(i + 1, ${SAMPLES - 1})) - point(max(i - 1, 0));
  vec2 n = normalize(vec2(-dir.y, dir.x));
  float s = corner.x / ${SAMPLES - 1}.0, d = shape.z - s;
  float comet = d >= -0.03 && d < shape.w ? 1.0 - clamp(d / shape.w, 0.0, 1.0) : 0.0;
  float want = shape.y * p.z * dpr * (0.5 + comet * (0.7 + 0.9 * tint.w + 0.4 * kick));
  float half_ = max(want, 0.8 * dpr);
  vThin = want / half_;                                        // thinner than a pixel: fainter instead
  vec2 at = (pos + n * corner.y * half_) / res * 2.0 - 1.0;
  gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
  vTint = tint; vAlong = s; vSide = corner.y; vHead = shape.z; vLen = shape.w;
}`;
const FRAG = `#version 300 es
precision mediump float;
in vec4 vTint; in float vAlong, vSide, vHead, vLen, vThin;
out vec4 colour;
void main() {
  float d = vHead - vAlong;
  float comet = d >= 0.0 && d < vLen ? pow(1.0 - d / vLen, 1.3) : 0.0;
  float edge = 1.0 - smoothstep(0.45, 1.0, abs(vSide));
  float a = (0.17 + 0.36 * vTint.w + comet * (0.5 + 0.5 * vTint.w)) * edge * vThin;
  vec3 rgb = vTint.rgb * a + vec3(comet * comet * comet * vTint.w * 0.4 * edge);
  colour = vec4(rgb, max(a, max(rgb.r, max(rgb.g, rgb.b))));
}`;

/** the graphics card side: a canvas of its own that draw(...) paints and the caller copies; null where there is no WebGL2 */
function makeGl() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('light fall: ' + gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);
  const strip = new Float32Array(SAMPLES * 4);
  for (let i = 0; i < SAMPLES; i++) strip.set([i, -1, i, 1], i * 4);
  const attr = (name, size, stride, offset, divisor) => { const loc = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset); gl.vertexAttribDivisor(loc, divisor); };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, strip, gl.STATIC_DRAW); attr('corner', 2, 8, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); attr('shape', 4, FLOATS * 4, 0, 1); attr('tint', 4, FLOATS * 4, 16, 1);
  const U = (name) => gl.getUniformLocation(prog, name), uPath = U('path'), uSharp = U('sharp'), uRes = U('res'), uDpr = U('dpr'), uKick = U('kick'), uDrop = U('drop'), uTime = U('time');
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  return {
    canvas, gl,
    draw(w, h, dpr, kick, drop, time, path, sharp, data, n) {
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform3fv(uPath, path); gl.uniform3fv(uSharp, sharp); gl.uniform2f(uRes, w, h); gl.uniform1f(uDpr, dpr); gl.uniform1f(uKick, kick); gl.uniform1f(uDrop, drop); gl.uniform1f(uTime, time);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);                   // the last buffer bound is the one of the trails
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, SAMPLES * 2, n);
    },
  };
}

/** without WebGL2: every third trail as plain lines */
function drawLines(g, path, data, n, cx, dpr) {
  for (let i = 0; i < n; i += 3) {
    const at = i * FLOATS, u = data[at], head = data[at + 2], len = data[at + 3], rgb = [4, 5, 6].map((c) => Math.round(data[at + c] * 255)).join(',');
    for (const [from, to, alpha, wide] of [[0, 1, 0.22, 0.8], [head - len, head, 0.85, 2]]) {
      const a = Math.round(clamp(from) * (SAMPLES - 1)), b = Math.round(clamp(to) * (SAMPLES - 1));
      if (b <= a) continue;
      g.strokeStyle = `rgba(${rgb},${alpha})`; g.lineWidth = wide * dpr; g.beginPath();
      for (let k = a; k <= b; k++) g[k === a ? 'moveTo' : 'lineTo'](cx + u * path.spread[k], path.y[k]);
      g.stroke();
    }
  }
}

const states = new WeakMap();

const pack = (p) => { const out = new Float32Array(SAMPLES * 3); for (let i = 0; i < SAMPLES; i++) out.set([p.y[i], p.spread[i], p.near[i]], i * 3); return out; };

/** darkens the picture from where the player's controls begin (device pixels) so that they can be read; nothing when `shade` is null (full screen) */
export function shadeControls(g, w, h, shade) {
  if (shade == null || shade >= h) return;
  const from = shade - h * 0.1, dark = g.createLinearGradient(0, from, 0, h);
  dark.addColorStop(0, 'rgba(0,0,0,0)'); dark.addColorStop(clamp((h * 0.16) / (h - from)), 'rgba(0,0,0,0.62)'); dark.addColorStop(1, 'rgba(0,0,0,0.72)');
  g.fillStyle = dark; g.fillRect(0, from, w, h - from);
}

/** draws it all on a clear canvas of w x h device pixels. `eng` is the Disco engine (bands 0..1 low to high, kickSharp, melodyFlash); t in seconds. `shade`: the height (device pixels)
 *  where the player's controls begin, from where the picture is darkened so that they can be read (none in full screen) */
export function drawLightFall(g, eng, { w, h, dpr, t, accent, colours = 'mixed', shade = null }) {
  let st = states.get(eng);
  if (!st) { const r = random(99); states.set(eng, st = { last: t, turn: 0, gl: makeGl(), stars: Array.from({ length: 110 }, () => ({ x: r(), y: r(), z: 0.3 + r() * 0.7 })) }); }
  if (st.gl?.gl.isContextLost()) st.gl = makeGl();
  const dt = clamp(t - st.last, 0, 0.1); st.last = t;
  const n = Math.round(clamp((w / dpr) * 0.55, 240, 440));
  if (st.n !== n) { st.n = n; st.trails = makeTrails(n); st.data = new Float32Array(n * FLOATS); }
  if (st.w !== w || st.h !== h) {
    st.w = w; st.h = h; st.path = profileFor(w, h);
    st.packed = pack(st.path); st.sharp = pack(profileFor(w, h, true));
  }
  const energy = stepTrails(st.trails, eng, { dt, turn: st.turn, colours, accent, out: st.data });
  st.turn += dt * energy * 0.06;                                                    // the colours drift round while there is music

  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(0,0,0,0.88)'; g.fillRect(0, 0, w, h);                         // night over the artwork, which only just shows
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = `rgba(190,205,255,${(0.35 + 0.4 * eng.melodyFlash).toFixed(3)})`;
  for (const s of st.stars) { s.y = (s.y + dt * 0.012 * s.z * (1 + 3 * energy)) % 1; const r = s.z * 1.3 * dpr; g.fillRect(s.x * w, s.y * h, r, r); }
  if (st.gl) { st.gl.draw(w, h, dpr, eng.kickSharp, eng.drop || 0, t % 1000, st.packed, st.sharp, st.data, n); g.drawImage(st.gl.canvas, 0, 0); }
  else drawLines(g, st.path, st.data, n, w / 2, dpr);
  g.globalCompositeOperation = 'source-over';
  shadeControls(g, w, h, shade);
}
