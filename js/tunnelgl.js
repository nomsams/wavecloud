// The picture of the Night tunnel (js/nighttunnel.js), made by the graphics chip (WebGL2): a tube with a flat wet road in it, walls of steel, lit windows and screens, neon arches on the beat,
// neon signs with Japanese words that hang from the walls and face you, and the particles in the air. The walls are solid, so a bend hides what is behind it.
// One canvas of its own, at most about a million pixels, which the caller copies to the screen.

const SIDES = 48, SLICES = 52, SIGNS = 144, MOST = 1.05e6;
const HEAD = `#version 300 es
precision highp float; precision highp int;
`;
const VIEW = `uniform mat3 view; uniform vec4 lens;      // lens: x and y size, how far up the middle lies, near
vec4 see(vec3 p) { vec3 q = view * p; return vec4(q.x * lens.x, q.y * lens.y + lens.z * q.z, q.z * 1.002 - 0.1, q.z); }
`;
const WALL_V = `${HEAD}in vec2 at;                     // which slice, how far round (0 = the middle of the road, 1 = all the way round)
uniform vec4 mid[${SLICES}], rightw[${SLICES}], upw[${SLICES}];      // middle and radius; right and ring position (from "base"); up
uniform float corners, mirror;                // mirror: 1 for the picture in the wet road, everything upside down under it
${VIEW}
out float vS; out float vA; out vec2 vP; out float vR;
void main() {
  int k = int(at.x); float a = at.y * 6.2831853, n = 0.7853982, r = mix(1.0, cos(n * 0.5) / cos(mod(a, n) - n * 0.5), corners);
  vec2 p = vec2(sin(a) * 1.12, -cos(a)) * r; p.y = max(p.y, -0.62);
  float y = mix(p.y, -1.24 - p.y, mirror);
  vS = rightw[k].w; vA = at.y; vP = p; vR = mid[k].w;
  gl_Position = see(mid[k].xyz + (rightw[k].xyz * p.x + upw[k].xyz * y) * mid[k].w);
}`;
const WALL_F = `${HEAD}in float vS; in float vA; in vec2 vP; in float vR;
uniform vec3 pal[4]; uniform vec3 fog; uniform float here, base, time, drop, kick, flash, busy, mirror; uniform float bands[16]; uniform sampler2D words;
out vec4 colour;                                                          // over the road the last number says how much of the mirror image shows
float rnd(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.77); }
// a neon tube: d how far from its middle, w half its width, px a pixel there
float tube(float d, float w, float px) { return clamp((w - d) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px); }
void main() {
  float ahead = vS - here, side = vA < 0.5 ? vA : 1.0 - vA, hand = vA < 0.5 ? 1.0 : -1.0;      // side: 0 the middle of the road, 0.5 the top
  float ps = fwidth(vS) + 1e-5, near = exp(-max(ahead, 0.0) * 0.105);
  float n = floor(vS + 0.5), ds = abs(vS - n), ring = n + base, beat = mod(ring, 2.0) < 0.5 ? 1.0 : 0.0, bar = mod(ring, 8.0) < 0.5 ? 1.0 : 0.0;
  vec3 arch = bar > 0.5 ? mix(pal[1], vec3(1.0), 0.25) : mod(ring, 4.0) < 1.5 ? pal[0] : pal[1];
  bool road = vP.y < -0.6199; float shine = 1.0;
  float level = bands[int(clamp(side * 2.0 * 16.0, 0.0, 15.0))];
  vec3 c = vec3(0.0);
  float px = fwidth(vP.x) + 1e-5;
  if (road) {
    float x = vP.x, grain = rnd(floor(vec2(x * 90.0, 3.0))), wet = 0.35 + 0.65 * smoothstep(0.25, 0.75, rnd(floor(vec2(x * 26.0, 9.0))) * 0.5 + 0.5 * sin(x * 31.0 + sin(vS * 2.3) * 1.5) * 0.5 + 0.25);
    c = vec3(0.012, 0.013, 0.026) * (0.7 + 0.6 * grain); shine = (0.24 + 0.40 * smoothstep(0.5, 7.0, ahead)) * (0.45 + 0.75 * wet) * near;
    // the lights over it, mirrored and drawn out towards you
    float smear = exp(-ds * 3.2) * (0.35 + 0.65 * beat);
    c += arch * smear * wet * (0.26 + 0.22 * kick) * (0.35 + 0.65 * abs(x));
    c += (x > 0.0 ? pal[0] : pal[1]) * exp(-(0.86 - abs(x)) * 5.5) * wet * 0.55;
    float dash = step(fract(vS * 0.5 + base * 0.5), 0.5);
    c += vec3(0.85, 0.92, 1.0) * tube(abs(abs(x) - 0.30), 0.012, px) * dash * 0.85;
    c += pal[3] * (tube(abs(x), 0.008, px) + 0.25 * exp(-abs(x) * 40.0)) * 0.55;
  } else {
    // panels: two along a ring, seven up each wall
    float up = (side - 0.13) / 0.37 * 7.0, pa = fwidth(up) + 1e-5; vec2 q = vec2(vS * 2.0, up), cell = floor(q), in_ = fract(q); cell.x += base * 2.0;
    float kind = rnd(cell * vec2(1.0, 3.0) + (hand > 0.0 ? 17.0 : 71.0)), own = rnd(cell + vec2(5.0, hand * 9.0 + 40.0)), fine = clamp(1.4 - max(ps * 2.0, pa) * 5.0, 0.0, 1.0);
    c = vec3(0.016, 0.018, 0.038) * (0.6 + 0.8 * own);
    float seam = max(tube(min(in_.x, 1.0 - in_.x), 0.012, ps * 2.0), tube(min(in_.y, 1.0 - in_.y), 0.02, pa));
    c *= 1.0 - 0.7 * seam * fine;
    vec3 lamp = own < 0.42 ? pal[0] : own < 0.8 ? pal[1] : own < 0.92 ? pal[2] : pal[3];
    if (up < 6.0 && kind < 0.40) {                                          // windows: a few lit, some of them warm
      vec2 g = in_ * vec2(5.0, 4.0), wi = floor(g), f = abs(fract(g) - 0.5); float on = step(0.52, rnd(wi + cell * 7.0)), pane = step(f.x, 0.34) * step(f.y, 0.30);
      vec3 light = mix(rnd(wi.yx + cell * 3.0) < 0.35 ? pal[3] : lamp, vec3(1.0), 0.12);
      c += light * mix(0.16, on * pane, fine) * (0.30 + 0.35 * own);
    } else if (up < 6.0 && kind < 0.60) {                                   // a screen: stripes that climb with the music
      float x = abs(in_.x - 0.5), box = step(x, 0.42) * step(abs(in_.y - 0.5), 0.40), row = fract(in_.y * 7.0), lit = step(in_.y, 0.12 + 0.85 * level);
      c += lamp * box * mix(0.4, step(0.3, row), fine) * (0.07 + 0.85 * lit * (0.45 + 0.55 * flash));
    } else if (up < 5.0 && up > 1.0 && kind < 0.74) {                       // a poster with a word on it
      vec2 t = vec2(hand > 0.0 ? in_.x : 1.0 - in_.x, 1.0 - in_.y); float ink = texture(words, vec2(t.x * 0.125 + floor(own * 7.99) * 0.125, t.y * 0.22 + 0.26)).r;
      c += lamp * (0.10 + 0.9 * ink) * 0.55 * step(0.06, min(t.x, 1.0 - t.x));
    } else if (kind > 0.93) { c += lamp * (tube(abs(in_.y - 0.5), 0.05, pa) + 0.35 * exp(-abs(in_.y - 0.5) * 9.0)) * 0.8; }                    // a strip of light
    // neon tubes all the way along: at the road, at shoulder height and under the roof. Light runs along them on the melody
    float e = min(abs(side - 0.150), min(abs(side - 0.315), abs(side - 0.440))), pe = fwidth(side) + 1e-5; vec3 rail = abs(side - 0.315) < 0.05 ? pal[2] : hand > 0.0 ? pal[0] : pal[1];
    float run = pow(0.5 + 0.5 * sin((vS * 0.7 - time * 1.5) * 6.2831853 * 0.25 + hand), 6.0);
    c += mix(rail, vec3(1.0), 0.35) * tube(e, 0.0028, pe) * (0.9 + 0.6 * run) + rail * exp(-e * 75.0) * (0.28 + 0.35 * run * (0.4 + flash) + 0.2 * kick);
    // the arches: one a half beat, those on the beat broad and bright, the first of a bar the brightest. They show the music: brighter where its band is loud
    float power = (0.35 + 0.55 * beat + 0.35 * bar) * (0.55 + 0.75 * level) * (1.0 + 0.7 * kick * near) * mix(0.42, 1.0, smoothstep(0.2, 2.6, ahead));      // softer when it goes past, so that nothing flashes
    c += mix(arch, vec3(1.0), 0.45 * (1.0 - mirror) * smoothstep(0.0, 2.5, ahead)) * tube(ds, 0.018 + 0.022 * beat + 0.02 * bar, ps) * min(1.6, power * 1.5) + arch * (exp(-ds * 13.0) * 0.6 + exp(-ds * 4.0) * 0.16) * power;
  }
  // the drop: light tears past along the walls
  if (drop > 0.01 && !road) { float lane = floor(vA * 170.0), z = fract(vS * 0.13 + rnd(vec2(lane, 4.0)) + time * (0.5 + rnd(vec2(lane, 8.0)))); c += mix(pal[1], vec3(1.0), 0.3) * step(0.72, rnd(vec2(lane, 1.0))) * smoothstep(0.6, 1.0, z) * (1.0 - smoothstep(0.985, 1.0, z)) * pow(sin(fract(vA * 170.0) * 3.1415926), 2.0) * drop * 0.7 * smoothstep(0.3, 2.5, ahead); }
  c *= 1.0 + 0.25 * drop;
  c = mix(fog, c, near);
  c = c / (1.0 + 0.28 * max(c.r, max(c.g, c.b)));                            // bright light turns soft, not flat
  colour = vec4(c * 1.18, road ? shine : 1.0);
}`;
const SIGN_V = `${HEAD}in vec2 corner; in vec4 where, tilt, size, look;      // where: middle and distance; tilt: right (half width in w); size: up (half height in w); look: which word, colour, light, lying or standing
${VIEW}
out vec2 vC; flat out vec4 vLook; out float vFar; out vec2 vBig;
void main() { vC = corner; vLook = look; vFar = where.w; vBig = vec2(tilt.w, size.w); vec2 q = corner * (vBig + 0.10); gl_Position = see(where.xyz + tilt.xyz * q.x + size.xyz * q.y); }`;
const SIGN_F = `${HEAD}in vec2 vC; flat in vec4 vLook; in float vFar; in vec2 vBig;
uniform vec3 pal[4]; uniform vec3 fog; uniform sampler2D words; out vec4 colour;
void main() {
  vec2 p = vC * (vBig + 0.10), o = abs(p) - vBig; float outside = length(max(o, 0.0)), inside = max(o.x, o.y), near = exp(-vFar * 0.105) * smoothstep(0.05, 0.6, vFar);
  vec3 a = pal[int(vLook.y)], b = pal[int(mod(vLook.y + 1.0, 2.0))]; float px = fwidth(p.x) + fwidth(p.y);
  if (inside > 0.0) { float halo = pow(max(0.0, 1.0 - outside / 0.10), 2.0); colour = vec4(a * halo * 0.42 * vLook.z * near, 0.0); return; }
  vec2 t = p / vBig * 0.5 + 0.5; t.y = 1.0 - t.y;
  t = vLook.w > 0.5 ? vec2((mod(vLook.x, 4.0) + t.x) * 0.25, 0.75 + t.y * 0.25) : vec2((vLook.x + t.x) * 0.125, t.y * 0.75);
  float ink = texture(words, t).r, edge = clamp((0.012 - abs(inside + 0.022)) / px + 0.5, 0.0, 1.0);
  vec3 c = a * 0.07 + mix(a, vec3(1.0), smoothstep(0.65, 1.0, ink) * 0.75) * ink * 1.25 * vLook.z + mix(b, vec3(1.0), 0.3) * edge * vLook.z + b * exp(-abs(inside + 0.022) * 40.0) * 0.3;
  c = c / (1.0 + 0.28 * max(c.r, max(c.g, c.b))) * 1.18;
  float solid = 0.94 * smoothstep(0.05, 0.6, vFar);
  colour = vec4(mix(fog, c, exp(-vFar * 0.105)) * solid, solid);
}`;
const SNOW_V = `${HEAD}in vec2 corner; in vec4 a, b; in vec3 tint;     // from and to; a.w how bright, b.w how thick (pixels one radius away)
${VIEW}
uniform vec2 res; out vec2 vC; out vec3 vT; out float vLen, vW;
void main() {
  vec4 p = see(a.xyz), q = see(b.xyz); p.w = max(p.w, 0.05); q.w = max(q.w, 0.05);
  vec2 s = p.xy / p.w * res * 0.5, e = q.xy / q.w * res * 0.5, d = s - e; float len = length(d); vec2 dir = len > 0.01 ? d / len : vec2(0.0, 1.0);
  vec4 o = corner.x < 0.5 ? q : p; float wide = clamp(b.w / o.w, 0.9, 7.0) + 1.0;
  vec2 at = (corner.x < 0.5 ? e - dir * wide : s + dir * wide) + vec2(-dir.y, dir.x) * corner.y * wide;
  vW = wide; vLen = len; vC = vec2(corner.x < 0.5 ? -wide : len + wide, corner.y * wide); vT = tint * a.w * (corner.x < 0.5 ? mix(1.0, 0.25, min(1.0, len / 60.0)) : 1.0);
  gl_Position = vec4(at / res * 2.0 * o.w, o.z, o.w);
}`;
const SNOW_F = `${HEAD}in vec2 vC; in vec3 vT; in float vLen, vW; out vec4 colour;
void main() { float d = length(vec2(vC.x - clamp(vC.x, 0.0, vLen), vC.y)) / vW; float a = pow(max(0.0, 1.0 - d), 1.6); colour = vec4(vT * a * 1.3, 0.0); }`;

const TALL = ['ネオン', '電脳街', 'ラーメン', '東京', 'カラオケ', '酒場', 'ゲーム', '夜市'], WIDE = ['東京 03', 'トンネル', 'ネオ東京', '新宿 →'];
const PLAIN_TALL = ['NEON', 'CYBER', 'TOKYO', 'BAR', 'GAME', 'NIGHT', 'HOTEL', 'CLUB'], PLAIN_WIDE = ['TOKYO 03', 'TUNNEL', 'NEO TOKYO', 'SHINJUKU'];
/** the words of the signs on one sheet: eight standing ones, four lying ones. A device with no Japanese letters gets plain ones */
function wordSheet() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d', { willReadFrequently: true }), font = (px) => `900 ${px}px "Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP","Yu Gothic","Meiryo","MS Gothic",sans-serif`;
  const shape = (s) => { g.clearRect(0, 0, 80, 80); g.font = font(48); g.fillStyle = '#fff'; g.textBaseline = 'top'; g.fillText(s, 8, 8); return g.getImageData(0, 0, 80, 80).data.join(); }, there = shape('東') !== shape('ネ'), tall = there ? TALL : PLAIN_TALL, wide = there ? WIDE : PLAIN_WIDE;
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = '#fff';
  const put = (s, x, y) => { g.shadowBlur = 14; g.globalAlpha = 0.55; g.fillText(s, x, y); g.shadowBlur = 0; g.globalAlpha = 1; g.fillText(s, x, y); };
  tall.forEach((word, i) => { const letters = [...word], room = 344 / letters.length, px = Math.min(100, room * 0.98); g.font = font(px); letters.forEach((l, k) => { const x = i * 128 + 64, y = 20 + room * (k + 0.5); if (l === 'ー') { g.save(); g.translate(x, y); g.rotate(Math.PI / 2); put(l, 0, 0); g.restore(); } else put(l, x, y); }); });      // the long-vowel mark stands up in standing text
  wide.forEach((word, i) => { let px = 84; do { g.font = font(px); px -= 4; } while (g.measureText(word).width > 232 && px > 20); put(word, i * 256 + 128, 448); });
  return c;
}

/** { canvas, gl, draw(scene) -> the canvas }, or null where there is no WebGL2 */
export function makeTunnel(hash) {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const build = (v, f) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn('night tunnel: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    const at = {}; return { p, at: (n) => (n in at ? at[n] : (at[n] = gl.getUniformLocation(p, n))) };
  };
  const wall = build(WALL_V, WALL_F), sign = build(SIGN_V, SIGN_F), snow = build(SNOW_V, SNOW_F);
  if (!wall || !sign || !snow) return null;
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const attr = (q, name, size, stride, offset, each) => { const l = gl.getAttribLocation(q.p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, offset * 4); gl.vertexAttribDivisor(l, each); };
  // the tube: every slice joined to the next
  const EDGE = 0.14358, ROAD = 6;                                         // a corner exactly where the road meets the wall (0.62 down), six steps from the middle of the road to it
  const round = (i) => { const q = Math.min(i, SIDES - i), a = q <= ROAD ? (q / ROAD) * EDGE : EDGE + ((q - ROAD) / (SIDES / 2 - ROAD)) * (0.5 - EDGE); return i <= SIDES / 2 ? a : 1 - a; };
  const grid = [], piece = (from, to) => { for (let k = 0; k < SLICES - 1; k++) for (let i = from; i < to; i++) { const a = round((i + SIDES) % SIDES), b = i === -1 ? 1 : round((i + 1 + SIDES) % SIDES); grid.push(k, a, k + 1, a, k, b, k, b, k + 1, a, k + 1, b); } return grid.length / 2; };
  const walls = piece(ROAD, SIDES - ROAD), road = piece(-ROAD, ROAD) - walls;      // the walls first, then the road
  const wallAt = gl.createVertexArray(); gl.bindVertexArray(wallAt); buffer(new Float32Array(grid)); attr(wall, 'at', 2, 2, 0, 0);
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), rod = new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]);
  const signAt = gl.createVertexArray(); gl.bindVertexArray(signAt); buffer(quad); attr(sign, 'corner', 2, 2, 0, 0); const signs = buffer(); ['where', 'tilt', 'size', 'look'].forEach((n, i) => attr(sign, n, 4, 16, i * 4, 1));
  const snowAt = gl.createVertexArray(); gl.bindVertexArray(snowAt); buffer(rod); attr(snow, 'corner', 2, 2, 0, 0); const flakes = buffer(); attr(snow, 'a', 4, 11, 0, 1); attr(snow, 'b', 4, 11, 4, 1); attr(snow, 'tint', 3, 11, 8, 1);
  const words = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, words); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wordSheet()); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const mid = new Float32Array(SLICES * 4), right = new Float32Array(SLICES * 4), up = new Float32Array(SLICES * 4), pal = new Float32Array(12), bands = new Float32Array(16), signData = new Float32Array(SIGNS * 16); let snowData = new Float32Array(0);

  function draw(q) {
    const small = Math.min(1, Math.sqrt((MOST * (q.detail ?? 1)) / (q.w * q.h))), W = Math.round(q.w * small), H = Math.round(q.h * small);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const base = Math.floor(q.pos / 8) * 8, count = Math.min(SLICES, q.slices.length), fog = [0.030 + 0.03 * q.drop, 0.012, 0.062 + 0.01 * q.kick];
    for (let k = 0; k < SLICES; k++) { const j = Math.min(k, count - 1), s = q.slices[j]; mid.set(s.c, k * 4); mid[k * 4 + 3] = q.radius[j]; right.set(s.r, k * 4); right[k * 4 + 3] = s.s - base; up.set(s.u, k * 4); }
    q.pal.forEach((c, i) => c.forEach((v, j) => { pal[i * 3 + j] = (v / 255) ** 1.25; }));
    for (let i = 0; i < 16; i++) bands[i] = q.bands[Math.min(q.bands.length - 1, Math.floor((i / 16) * q.bands.length * 0.9))] || 0;
    gl.viewport(0, 0, W, H); gl.clearColor(fog[0], fog[1], fog[2], 1); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const matrix = [0, 1, 2].flatMap((c) => q.view.map((row) => row[c])), lens = [(2 * q.lens) / q.w, (2 * q.lens) / q.h, 1 - 2 * q.middle, 0];
    const common = (p) => { gl.useProgram(p.p); gl.uniformMatrix3fv(p.at('view'), false, matrix); gl.uniform4fv(p.at('lens'), lens); gl.uniform3fv(p.at('pal'), pal); gl.uniform3fv(p.at('fog'), fog); gl.uniform1i(p.at('words'), 0); };
    common(wall); gl.uniform4fv(wall.at('mid'), mid); gl.uniform4fv(wall.at('rightw'), right); gl.uniform4fv(wall.at('upw'), up); gl.uniform1fv(wall.at('bands'), bands);
    for (const [k, v] of [['corners', q.busy * 0.85], ['here', q.pos - base], ['base', base], ['time', q.t % 1000], ['drop', q.drop], ['kick', q.kick], ['flash', q.flash], ['busy', q.busy]]) gl.uniform1f(wall.at(k), v);
    
    // the signs, the far ones first; those of the mirror image after the others
    let n = 0;
    const flip = [], hang = (s, j, x, y, bw, bh, word, colour, lying) => { if (n >= SIGNS / 2) return; const R = q.radius[j], on = 0.8 + 0.35 * (s.s % 2 ? q.flash : q.kick), c = s.c.map((v, i) => v + (s.r[i] * x + s.u[i] * y) * R); signData.set([...c, Math.max(0, s.s - q.pos), ...s.r, bw * R, ...s.u, bh * R, word, colour, on, lying], n * 16); flip.push(s.u.map((v) => v * (-1.24 - 2 * y) * R)); n++; };
    for (let j = count - 1; j >= 0; j--) {
      const s = q.slices[j], r = s.s; if (!Number.isInteger(r) || r < q.pos + 0.05) continue;
      if (((r % 8) + 8) % 8 === 4) hang(s, j, 0, 0.74, 0.42, 0.105, Math.floor(hash(r + 60) * 4), hash(r + 61) < 0.5 ? 0 : 1, 1);
      for (const left of [0, 1]) if (hash(r * 2 + left + 200) < 0.5) { const tall = 0.27 + 0.12 * hash(r + left * 50 + 300); hang(s, j, (left ? -1 : 1) * (0.83 + 0.05 * hash(r + 310)), 0.02 + 0.34 * hash(r * 3 + left + 320), tall * 0.36, tall, Math.floor(hash(r * 5 + left + 330) * 8), Math.min(3, Math.floor(hash(r * 7 + left + 340) * 3.5)), 0); }
    }
    const real = n; for (let i = 0; i < real; i++) { const o = i * 16, m = (i + real) * 16; signData.copyWithin(m, o, o + 16); const u = flip[i]; for (let k = 0; k < 3; k++) { signData[m + k] += u[k]; signData[m + 8 + k] *= -1; } }
    if (real) { gl.bindBuffer(gl.ARRAY_BUFFER, signs); gl.bufferData(gl.ARRAY_BUFFER, signData.subarray(0, real * 32), gl.STREAM_DRAW); }
    const tube = (mirror, first, many) => { gl.useProgram(wall.p); gl.uniform1f(wall.at('mirror'), mirror); gl.bindVertexArray(wallAt); gl.drawArrays(gl.TRIANGLES, first, many); };
    const boards = (first) => { if (!real) return; common(sign); gl.bindVertexArray(signAt); gl.bindBuffer(gl.ARRAY_BUFFER, signs); ['where', 'tilt', 'size', 'look'].forEach((name, i) => attr(sign, name, 4, 16, i * 4 + first * 16, 1)); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, real); gl.depthMask(true); gl.disable(gl.BLEND); };
    tube(1, 0, walls); boards(real);                                     // upside down under the road first
    gl.clear(gl.DEPTH_BUFFER_BIT); tube(0, 0, walls);                       // then the walls over it, and the road, which lets some of it through
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA); tube(0, walls, road); gl.disable(gl.BLEND);
    boards(0); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);

    // the air
    if (snowData.length < q.snow.length * 11) snowData = new Float32Array(q.snow.length * 11);
    const white = 0.72 - 0.25 * q.drop, thick = q.lens * small * (0.0052 - 0.0018 * Math.min(1, q.long));
    q.snow.forEach((f, i) => { const c = q.pal[f.i % 3]; snowData.set([...f.a, f.near * (0.5 + 0.3 * q.drop + 0.2 * q.flash), ...f.b, thick * (0.6 + 0.9 * hash(f.i + 21)), ...c.map((v) => (v / 255) * (1 - white) + white)], i * 11); });
    common(snow); gl.uniform2f(snow.at('res'), W, H); gl.bindVertexArray(snowAt); gl.bindBuffer(gl.ARRAY_BUFFER, flakes); gl.bufferData(gl.ARRAY_BUFFER, snowData.subarray(0, q.snow.length * 11), gl.STREAM_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, q.snow.length);
    gl.bindVertexArray(null); gl.depthMask(true);
    return canvas;
  }
  return { canvas, gl, draw };
}
