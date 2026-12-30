// The last steps of a picture made by the graphics chip, for Drive (js/drivegl.js) and the Night tunnel (js/tunnelgl.js): the picture is first drawn with smooth edges into a picture of its own; what is bright in it is then blurred, a little and a lot,
// and added on top, so that lights glow like lights.

const HEAD = `#version 300 es
precision highp float;
`, FULL_V = `${HEAD}in vec2 at; out vec2 vT; void main() { vT = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }`;
const SOFT_F = `${HEAD}in vec2 vT; uniform sampler2D from; uniform vec2 step_; uniform float cutoff; out vec4 colour;
void main() {
  if (cutoff > 0.0) { vec3 c = vec3(0.0); for (int i = 0; i < 4; i++) { vec3 t = texture(from, vT + step_ * (vec2(i & 1, i >> 1) * 2.0 - 1.0)).rgb; float m = max(t.r, max(t.g, t.b)); c += t * smoothstep(cutoff, 0.95, m); } colour = vec4(c * 0.25, 1.0); return; }
  vec3 c = texture(from, vT).rgb * 0.227; c += (texture(from, vT + step_ * 1.385).rgb + texture(from, vT - step_ * 1.385).rgb) * 0.316 + (texture(from, vT + step_ * 3.231).rgb + texture(from, vT - step_ * 3.231).rgb) * 0.0703; colour = vec4(c, 1.0);
}`;
const LAST_F = `${HEAD}in vec2 vT; uniform sampler2D from, near_, wide; uniform vec3 much; out vec4 colour;      // much: how much of the small glow, of the wide one, and of the red of a crash
float rnd(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.77); }
void main() { vec3 c = texture(from, vT).rgb + texture(near_, vT).rgb * much.x + texture(wide, vT).rgb * much.y; vec2 q = vT - 0.5; c *= 1.0 - dot(q, q) * 0.55; c = mix(c, vec3(1.0, 0.08, 0.10), much.z * 0.30 * smoothstep(0.1, 0.6, length(q))); float m = max(c.r, max(c.g, c.b)); c = c / (1.0 + 0.22 * m) * 1.14; colour = vec4(c + (rnd(gl_FragCoord.xy) - 0.5) / 200.0, 1.0); }`;

/** a program: { p, at(name of a uniform) }, or null with a word in the console */
export function program(gl, v, f, who) {
  const p = gl.createProgram(); for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn(`${who}: ${gl.getShaderInfoLog(s)}`); gl.attachShader(p, s); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.warn(`${who}: ${gl.getProgramInfoLog(p)}`); return null; } const at = {}; return { p, at: (n) => (n in at ? at[n] : (at[n] = gl.getUniformLocation(p, n))) };
}
/** { begin(W, H, smooth): draw into this from now on, finish(small, wide, red): put it on the canvas with its glow } or null */
export function makeGlow(gl, canvas, who) {
  const soft = program(gl, FULL_V, SOFT_F, who), last = program(gl, FULL_V, LAST_F, who); if (!soft || !last) return null;
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const shape = (q) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); const l = gl.getAttribLocation(q.p, 'at'); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return v; }, softAt = shape(soft), lastAt = shape(last), many = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)); let T = null;
  const target = (w, h) => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; };
  const free = () => { if (!T) return; for (const k of ['scene', 'a', 'b', 'c', 'd']) { gl.deleteTexture(T[k].t); gl.deleteFramebuffer(T[k].f); } gl.deleteFramebuffer(T.f); gl.deleteRenderbuffer(T.colour); gl.deleteRenderbuffer(T.depth); };
  function begin(W, H, smooth = true) {
    const n = smooth ? many : 0;
    if (!T || T.W !== W || T.H !== H || T.n !== n) {
      free(); canvas.width = W; canvas.height = H; T = { W, H, n, f: gl.createFramebuffer(), colour: gl.createRenderbuffer(), depth: gl.createRenderbuffer() }; gl.bindFramebuffer(gl.FRAMEBUFFER, T.f);
      for (const [r, type, where] of [[T.colour, gl.RGBA8, gl.COLOR_ATTACHMENT0], [T.depth, gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT]].slice(n ? 0 : 1)) { gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, type, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, where, gl.RENDERBUFFER, r); }
      const part = (k) => [Math.max(2, W >> k), Math.max(2, H >> k)]; T.scene = target(W, H); T.a = target(...part(2)); T.b = target(...part(2)); T.c = target(...part(4)); T.d = target(...part(4));
      if (!n) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.scene.t, 0); }      // without smooth edges straight into the picture: one whole copy less
    }
    for (let i = 2; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }      // the picture itself may still be bound from the last time: what is drawn into must not be read
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.viewport(0, 0, W, H);
  }
  function finish(small = 0.62, wide = 0.72, red = 0, cutoff = 0.42) {
    const { W, H, n } = T; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.f);
    if (n) { gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, n ? [gl.COLOR_ATTACHMENT0, gl.DEPTH_STENCIL_ATTACHMENT] : [gl.DEPTH_STENCIL_ATTACHMENT]);      // nobody reads these again: a phone's chip need not write them to memory
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true); gl.activeTexture(gl.TEXTURE0); gl.useProgram(soft.p); gl.uniform1i(soft.at('from'), 0); gl.bindVertexArray(softAt);
    const pass = (from, to, x, y, cut = 0) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h); gl.bindTexture(gl.TEXTURE_2D, from.t); gl.uniform2f(soft.at('step_'), x, y); gl.uniform1f(soft.at('cutoff'), cut); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }, { a, b, c, d } = T;
    pass(T.scene, a, 1 / W, 1 / H, cutoff); pass(a, b, 1 / a.w, 0); pass(b, a, 0, 1 / a.h); pass(a, c, 1.4 / a.w, 1.4 / a.h, 0.0001); pass(c, d, 1 / c.w, 0); pass(d, c, 0, 1 / c.h); pass(c, d, 2 / c.w, 0); pass(d, c, 0, 2 / c.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(last.p); ['from', 'near_', 'wide'].forEach((n, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, [T.scene, a, c][i].t); gl.uniform1i(last.at(n), i); }); gl.uniform3f(last.at('much'), small, wide, red); gl.bindVertexArray(lastAt); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(null);
  }
  return { begin, finish };
}
