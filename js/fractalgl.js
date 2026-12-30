// The pictures of the Fractal zoom (js/fractal.js), made by the graphics chip (WebGL2). Each kind has a program of its own. What is outside a set is laid out like the floor of a neon grid: a line for every step a dot needs to get
// away, and lines across them where it leaves; the panes between them light with the bands of the music, and the edge of the set itself is a thin bright wire. All widths come from the slope of the picture there, so a line is as sharp near the edge as far from it.
import { makeGlow } from './glow.js';
import { LEVELS } from './pace.js';

const HEAD = `#version 300 es
precision highp float; precision highp int;
`, FULL_V = `${HEAD}in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }`;
const COMMON = `${HEAD}uniform vec4 view; uniform vec2 turn; uniform vec3 pal[4]; uniform float bands[16]; uniform float time, beat, kick, flash, drop, busy, disc, hole, nu0; uniform int most;
out vec4 colour;
const float TAU = 6.2831853;
vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
float rnd(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.77); }
vec3 tone(float x) { x = fract(x) * 4.0; vec3 a = x < 1.0 ? pal[0] : x < 2.0 ? pal[2] : x < 3.0 ? pal[1] : pal[2], b = x < 1.0 ? pal[2] : x < 2.0 ? pal[1] : x < 3.0 ? pal[2] : pal[0]; return mix(a, b, smoothstep(0.0, 1.0, fract(x))); }
float far_ = 0.0;                                                         // how far out this dot is, in doublings
float band(float x) { return bands[int(mod(x, 16.0))]; }
// where this dot is in the disc of the world (1: the corners of the screen), and how much of the world is seen there: a disc with a soft edge that opens in the middle of the world before it
vec2 place(out float seen, out float rim) { vec2 q = (gl_FragCoord.xy - view.xy) * view.z; q = mul(q, turn); float r = length(q), a = atan(q.y, q.x); far_ = log2(max(r, 1e-6)); float R = disc * (1.0 + 0.035 * sin(a * 6.0 + time * 0.9) + 0.02 * sin(a * 11.0 - time * 1.3)); float f = max(R * 0.05, view.z * 2.0); seen = disc > 8.0 ? 1.0 : smoothstep(R, R - f, r); rim = disc > 8.0 ? 0.0 : exp(-abs(r - R + f * 0.5) / f * 1.4); if (seen <= 0.0 && rim < 0.02) discard; if (r < hole * 0.88) discard; return q; }
void show(vec3 c, float seen, float rim) { vec3 edge = mix(tone(beat * 0.05), vec3(1.0), 0.35) * rim * (0.55 + 0.35 * kick); colour = vec4(c * seen + edge, seen); }
// nu: how many steps, smoothly; th: where it leaves, in turns; slope: how much nu changes from dot to dot; wire: how many dots it is to the edge of the set
vec3 floor_(float nu, float th, float slope, float wire) {
  float step_ = floor(nu), f = fract(nu), way = nu * 0.045 - beat * 0.02, half_ = floor(fract(th) * 2.0), fine = clamp(1.25 - slope * 3.2, 0.0, 1.0), px = max(slope, 1e-4), pt = slope * 0.508 * exp2(1.0 - f);      // how much the turn changes from dot to dot: a step is a doubling of the logarithm
  vec3 light = tone(way), other = tone(way + 0.5); float level = band(step_ * 3.0 + half_ * 7.0), own = rnd(vec2(mod(step_, 64.0), half_));
  float dl = min(f, 1.0 - f), e = fract(th * 2.0), dt = min(e, 1.0 - e) * 0.5;
  float across = clamp(1.1 - dl / px, 0.0, 1.0), along = clamp(1.1 - dt / pt, 0.0, 1.0) * clamp(1.4 - pt * 5.0, 0.0, 1.0);
  float run = pow(0.5 + 0.5 * cos((nu * 0.14 - beat * 0.5) * TAU), 6.0);                                                          // a wave of light that runs out from the edge, one every other beat
  vec3 c = mix(vec3(0.012, 0.006, 0.040), light * 0.24, 0.30 + 0.70 * f) * (0.55 + 0.45 * own);
  c += light * level * level * (0.16 + 0.52 * f) * step(0.35, own) * mix(0.45, 1.0, fine) + light * run * (0.10 + 0.16 * drop + 0.08 * kick);
  c += (mix(light, vec3(1.0), 0.25) * across * (0.72 + 0.6 * level + 0.6 * run) + other * along * (0.50 + 0.45 * level)) * fine + light * (1.0 - fine) * 0.10;
  c += light * exp(-dl / px * 0.14) * 0.17 * fine;
  if (own > 0.93) c += pal[3] * smoothstep(0.30, 0.10, max(abs(f - 0.5), abs(e - 0.5))) * (0.10 + 0.55 * level) * fine;                 // a lit window here and there
  float thin = exp(-wire * 0.9), wide = exp(-wire * 0.060); vec3 hot = tone(far_ * 0.17 - beat * 0.045 + 0.1);                                    // the edge of the set: a wire, white only where it stands alone
  return c * (1.0 - 0.7 * wide) + mix(hot, vec3(1.0), 0.22) * thin * (0.74 + 0.26 * kick) + hot * wide * (0.24 + 0.14 * kick + 0.10 * drop);
}
// inside the set: night, with thin rings of light round the hearts of its rooms (trap: how near the path of a dot came to the middle), drifting outwards
vec3 within(float trap, float a) { float r = sqrt(trap), x = r * 9.0 - beat * 0.25, w = fwidth(r) * 9.0 + 1e-5, l = abs(fract(x) - 0.5), k = floor(x); vec3 c = tone(k * 0.13 + a); float fine = clamp(1.3 - w * 3.0, 0.0, 1.0); return vec3(0.010, 0.004, 0.034) + c * 0.045 * (1.0 - r) + (mix(c, vec3(1.0), 0.2) * clamp(1.1 - (0.5 - l) / w, 0.0, 1.0) * 0.42 + c * exp(-(0.5 - l) * 9.0) * 0.10) * fine * (0.35 + 0.9 * band(k * 3.0)); }
// a dot that has not left when the steps run out: inside the set its neighbours stay close by (d: how far apart they are by then); beside the edge they are thrown about, and it belongs to the wire
vec3 late(float trap, float a, float d) { float loose = smoothstep(0.02, 0.6, d); vec3 hot = tone(far_ * 0.17 - beat * 0.045 + 0.1); return mix(within(trap, a), hot * (0.62 + 0.2 * kick), loose); }
`;
const FAR = '1e4', LEAVE = `float ln = 0.5 * log(dot(z, z)), nu = float(n) + nu0 - log2(ln / 4.6051702), slope = sqrt(dot(d, d) / dot(z, z)) / (ln * 0.6931472) * view.z, wire = 1.0 / max(slope * 0.6931472, 1e-9) * 0.5;`;
const MANDEL_F = `${COMMON}uniform vec2 path[48]; uniform ivec3 round_; uniform vec2 A, B, s;
void main() {
  float seen, rim; vec2 q = place(seen, rim), dc = mul(s, q), dz = mul(A, q) + mul(B, mul(q, q)), d = A + 2.0 * mul(B, q), z = vec2(0.0); int k = round_.z, n = 0; float trap = 9.0; bool out_ = false;
  for (; n < most; n++) { vec2 at = path[k]; d = 2.0 * mul(at + dz, d) + s; dz = 2.0 * mul(at, dz) + mul(dz, dz) + dc; k++; if (k == round_.x + round_.y) k = round_.x; z = path[k] + dz; float r = dot(z, z); trap = min(trap, r); if (r > ${FAR}) { out_ = true; break; } if (r < dot(dz, dz)) { dz = z; k = 0; } }
  if (!out_) { show(late(trap, 0.0, length(d) * view.z), seen, rim); return; } ${LEAVE}
  show(floor_(nu, atan(z.y, z.x) / TAU, slope, wire), seen, rim);
}`;
const SHIP_F = `${COMMON}uniform vec2 path[48]; uniform ivec3 round_; uniform vec2 s;
void main() {
  float seen, rim; vec2 q = place(seen, rim), dc = vec2(s.x * q.x, -s.x * q.y), dz = vec2(0.0), z = vec2(0.0), dx = vec2(0.0), dy = vec2(0.0); int k = 0, n = 0; float trap = 9.0; bool out_ = false;      // dx, dy: how x and y change from dot to dot
  for (; n < most; n++) { float X = path[k].x, x = X + dz.x, y = dz.y, side = x * y < 0.0 ? -1.0 : 1.0; vec2 a = 2.0 * (x * dx - y * dy) + vec2(s.x, 0.0), b = 2.0 * side * (x * dy + y * dx) - vec2(0.0, s.x); dx = a; dy = b; dz = vec2((2.0 * X + dz.x) * dz.x - y * y, 2.0 * abs(x * y)) + dc; k++; if (k == round_.x + round_.y) k = round_.x; z = vec2(path[k].x + dz.x, dz.y); float r = dot(z, z); trap = min(trap, r); if (r > ${FAR}) { out_ = true; break; } if (r < dot(dz, dz)) { dz = z; k = 0; } }
  if (!out_) { show(late(trap, 0.3, length(dx) * view.z), seen, rim); return; } vec2 d = (z.x * dx + z.y * dy) / length(z); ${LEAVE}
  show(floor_(nu, atan(z.y, z.x) / TAU, slope, wire), seen, rim);
}`;
const JULIA_F = `${COMMON}uniform vec2 l, w, b[6]; uniform float fold;
void main() {
  float seen, rim; vec2 q = place(seen, rim); if (fold > 0.0) { float a = atan(q.y, q.x), p = TAU / fold; a = abs(mod(a + p * 0.5, p) - p * 0.5); q = length(q) * vec2(cos(a), sin(a)); }
  vec2 v = mul(w, q), dz = b[5], d = 5.0 * b[5], rest = l * 0.5, z = vec2(0.0); for (int i = 4; i > 0; i--) { dz = mul(dz, v) + b[i]; if (i > 0) d = mul(d, v) + float(i) * b[i]; } dz = mul(dz, v); d = mul(d, w);
  int n = 0; float trap = 9.0; bool out_ = false;
  for (; n < most; n++) { d = mul(l + 2.0 * dz, d); dz = mul(l, dz) + mul(dz, dz); z = rest + dz; float r = dot(z, z); trap = min(trap, r); if (r > ${FAR}) { out_ = true; break; } }
  if (!out_) { show(late(trap, 0.6, length(d) * view.z), seen, rim); return; } ${LEAVE}
  show(floor_(nu, atan(z.y, z.x) / TAU, slope, wire), seen, rim);
}`;
const SPIRAL_F = `${COMMON}uniform vec4 form; uniform float again;      // arms, curl, how deep (in the logarithm), the shape; again: after how many panes they repeat, so that they meet all the way round
void main() {
  float seen, rim; vec2 q = place(seen, rim); float r = max(length(q), 1e-5), k = form.x / 3.14159265, a = form.y / form.x; vec2 o = mul(vec2(log(r) - form.z, atan(q.y, q.x)), vec2(1.0, a)) * k; float px = view.z / r * k * sqrt(1.0 + a * a);
  vec3 p = vec3(o, form.w); float s = 1.0, first = 9.0, last = 0.0, near = 9.0; vec3 c = vec3(0.010, 0.005, 0.034);
  // under the wires a floor of panes that grow towards you, some of them lit by their band
  vec2 gq = vec2(o.x + o.y, o.x - o.y) * 1.0, ge = abs(fract(gq) - 0.5), id = mod(floor(gq), again); float gp = px * 1.5, own = rnd(id), gl = 0.5 - max(ge.x, ge.y), lev = band(own * 16.0); vec3 gt = tone(own * 0.35 + log(r) * 0.12 - beat * 0.03), far2 = vec3(clamp(1.3 - gp * 5.0, 0.0, 1.0));
  c += gt * (0.035 + 0.05 * own + step(0.45, own) * lev * lev * 0.34 * (0.35 + gl * 1.6)) + far2 * gt * (clamp(1.1 - gl / gp, 0.0, 1.0) * 0.42 + exp(-gl / gp * 0.15) * 0.10);
  for (int i = 0; i < 7; i++) {
    p = -1.0 + 2.0 * fract(0.5 * p + 0.5); float rr = dot(p, p), g = (1.12 + 0.10 * sin(form.w * 1.7) + 0.05 * kick) / max(rr, 1e-3); p *= g; s *= g; near = min(near, rr);
    float e = abs(abs(p.x) - abs(p.y) * 0.62) / s * 0.55, e2 = abs(p.y) / s * 0.8, w = px * 1.1, on = 0.35 + 0.75 * band(float(i) * 5.0 + floor(near * 9.0)); float seen_ = exp(-float(i) * 0.24);
    c += tone(float(i) * 0.17 + near * 0.35 - beat * 0.02) * (exp(-e / w * 0.8) * 0.75 + exp(-e2 / w * 0.6) + exp(-e2 / w * 0.07) * 0.09) * on * seen_ * 0.62;
  }
  float depth = log(r) * 1.4427, run = pow(0.5 + 0.5 * cos((depth * 0.5 - beat * 0.5) * TAU), 8.0); c += tone(near * 0.6 + beat * 0.02) * pow(clamp(1.0 - near, 0.0, 1.0), 3.0) * (0.10 + 0.25 * run + 0.15 * drop);
  c *= smoothstep(-9.0, -4.5, depth); c += mix(pal[1], vec3(1.0), 0.4) * exp(-r * 26.0) * (0.5 + 0.4 * kick); show(c, seen, rim);
}`;
const TEMPLE_F = `${COMMON}uniform vec4 form;      // how far (goes round after 4), turn of the inner parts, roll, how wide
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float map(vec3 p, out float wire, out float own) {
  float d = -9.0, s = 1.0; wire = 9.0; own = 0.0; vec3 q = p;
  for (int m = 0; m < 4; m++) { vec3 a = mod(q * s, 2.0) - 1.0; s *= 3.0; vec3 r = abs(1.0 - 3.0 * abs(a)); float da = max(r.x, r.y), db = max(r.y, r.z), dc = max(r.z, r.x), c = (min(da, min(db, dc)) - 1.0) / s; if (c > d) { d = c; own = float(m); } vec3 e = abs(r - 1.0); float l = min(max(e.x, e.y), min(max(e.y, e.z), max(e.z, e.x))) / s; wire = min(wire, l * (1.0 + 0.7 * float(m)) + (m == 3 ? 0.0012 * length(p - vec3(0.0, 0.0, form.x)) : 0.0)); if (m == 0) q.xy = q.xy * rot(form.y); }
  return d;
}
void main() {
  float seen, rim; vec2 q = place(seen, rim) / min(1.0, disc); vec3 ray = normalize(vec3(q * rot(form.z) * 1.25, 0.62)), at = vec3(0.0, 0.0, form.x), p = at; float gone = 0.02, wire = 9.0, own = 0.0, lit = 0.0; int i = 0, far = most / 2; vec3 c = vec3(0.0);
  float bendx = 0.10 * sin(form.x * 1.5707963), bendy = 0.08 * cos(form.x * 1.5707963); ray.xy += vec2(bendx, bendy); ray = normalize(ray);
  for (; i < far; i++) { p = at + ray * gone; float w, o, d = map(p, w, o); float px = gone * view.z * 2.0; lit += exp(-w / (0.004 + px)) * exp(-gone * 0.55) * min(1.0, d * 30.0 + 0.2) * 0.10; if (d < px * 0.5 + 0.0006) { wire = w; own = o; break; } gone += d * 0.96; if (gone > 9.0) break; }
  float px = gone * view.z * 1.6, fog = exp(-gone * 0.42), lane = p.z - form.x + beat * 0.25; vec3 light = tone(p.z * 0.25 + own * 0.21 + 0.1), glow = tone(gone * 0.10 - beat * 0.02 + 0.3);
  if (gone < 9.0 && i < far) { vec3 cell = floor(p * 9.0); float pane = rnd(cell.xy + cell.z * 7.0), level = band(pane * 16.0); c = light * (0.020 + 0.05 * own / 3.0) + tone(pane) * step(0.62, pane) * level * level * 0.55; c += mix(light, vec3(1.0), 0.35) * exp(-wire / (px * 0.8 + 0.0014)) * (1.0 + 0.4 * kick) * clamp(1.5 - px * 90.0, 0.15, 1.0) + light * exp(-wire * 60.0) * 0.16; float run = pow(0.5 + 0.5 * cos((gone * 0.25 - beat * 0.25) * TAU), 10.0); c += glow * run * 0.20; c *= fog; }
  c += light * lit * (0.5 + 0.35 * drop) + glow * (1.0 - fog) * (0.13 + 0.07 * kick); show(c, seen, rim);
}`;
const SOURCES = { mandel: MANDEL_F, ship: SHIP_F, julia: JULIA_F, mirror: JULIA_F, spiral: SPIRAL_F, temple: TEMPLE_F };
const STEPS = [220, 190, 160, 130, 105, 80];      // the most steps a dot may take, for each level of js/pace.js

/** { canvas, gl, draw(scene) -> the canvas }, or null where there is no WebGL2 */
export function makeFractal() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' }); if (!gl) return null;
  const glow = makeGlow(gl, canvas, 'fractal'); if (!glow) return null;
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); const flat = gl.createVertexArray(); gl.bindVertexArray(flat); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  const made = new Map(), bands = new Float32Array(16), path = new Float32Array(96), pal = new Float32Array(12);
  /** starts to make the program of a kind; the chip's driver does that beside the pictures, so it is asked for one world ahead */
  const start = (kind) => { const src = SOURCES[kind]; let q = made.get(src); if (q) return q; const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, FULL_V], [gl.FRAGMENT_SHADER, src]].map(([type, text]) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); return s; }); gl.bindAttribLocation(p, 0, 'at'); gl.linkProgram(p); q = { p, parts, ok: null, spots: {} }; q.at = (n) => (n in q.spots ? q.spots[n] : (q.spots[n] = gl.getUniformLocation(p, n))); made.set(src, q); return q; };
  const ready = (kind) => { const q = start(kind); if (q.ok === null) { q.ok = gl.getProgramParameter(q.p, gl.LINK_STATUS); if (!q.ok && !gl.isContextLost()) console.warn(`fractal ${kind}: ${gl.getShaderInfoLog(q.parts[1]) || gl.getProgramInfoLog(q.p)}`); } return q.ok ? q : null; };

  function draw(q) {
    const level = q.level || LEVELS[0], small = Math.min(1, Math.sqrt((level.most * 1.01) / (q.w * q.h))), W = Math.round(q.w * small), H = Math.round(q.h * small), unit = 1 / Math.hypot(W / 2, H * Math.max(q.middle, 1 - q.middle)), steps = STEPS[Math.max(0, LEVELS.indexOf(level))];
    for (let i = 0; i < 16; i++) bands[i] = q.bands[Math.min(q.bands.length - 1, Math.floor((i / 16) * q.bands.length * 0.9))] || 0; q.pal.forEach((c, i) => c.forEach((v, j) => { pal[i * 3 + j] = (v / 255) ** 1.25; }));
    const programs = q.worlds.map((o) => ready(o.kind)); if (!programs[0]) return null; start(q.ahead);
    glow.begin(W, H, false); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.clearColor(0.012, 0.006, 0.04, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindVertexArray(flat);
    q.worlds.forEach((o, i) => {
      const p = programs[i]; if (!p) return; gl.useProgram(p.p); const one = (n, v) => gl.uniform1f(p.at(n), v), two = (n, v) => gl.uniform2f(p.at(n), v[0], v[1]);
      gl.uniform4f(p.at('view'), W / 2, H * (1 - q.middle), unit * (1 - 0.030 * q.kick), 0); two('turn', [Math.cos(q.turn), Math.sin(q.turn)]); gl.uniform3fv(p.at('pal'), pal); gl.uniform1fv(p.at('bands'), bands); gl.uniform1i(p.at('most'), steps);
      for (const [k, v] of [['time', q.t % 1000], ['beat', (q.pos / 2) % 1200], ['kick', q.kick], ['flash', q.flash], ['drop', q.drop], ['busy', q.busy], ['disc', Math.min(o.disc, 1e6)], ['hole', !i && q.worlds[1] && programs[1] ? q.worlds[1].disc : 0], ['nu0', o.n || 0]]) one(k, v);
      if (o.path) { o.path.z.forEach((z, k) => path.set(z, k * 2)); gl.uniform2fv(p.at('path'), path); gl.uniform3i(p.at('round_'), o.path.m, o.path.p, o.at); two('A', o.A); two('B', o.B); two('s', o.s); }
      else if (o.l) { two('l', o.l); two('w', o.w); gl.uniform2fv(p.at('b'), o.b.flat()); one('fold', o.fold); }
      else if (o.kind === 'spiral') { let a = 2 * Math.abs(o.arms - o.curl), b = 2 * Math.abs(o.arms + o.curl); while (b) [a, b] = [b, a % b]; one('again', a); gl.uniform4f(p.at('form'), o.arms, o.curl, ((q.depth * Math.LN2) % (Math.PI * 2)), 0.35 + 0.5 * Math.sin(q.pos * 0.021 + o.spot) + 0.05 * q.busy); }
      else gl.uniform4f(p.at('form'), (q.depth * 1.6) % 4, 0.25 * Math.sin(q.pos * 0.019 + o.spot) + 0.785 * (o.spot % 2), 0.5 * Math.sin(q.pos * 0.027), 0);
      if (i) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
    });
    gl.bindVertexArray(null); glow.finish(0.42, 0.50, 0, 0.50); return canvas;
  }
  return { canvas, gl, draw, start };
}
