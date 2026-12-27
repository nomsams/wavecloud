// Glowing line segments drawn by the graphics chip (WebGL2): one quad a segment, with a sharp core and a soft glow around it. Stroking the same with wide canvas lines costs
// many times more. Segments that overlap keep the brighter of the two, so a chain of them has no bright dots at its joints.

export const FLOATS = 11;                   // x0, y0, x1, y1, core half width, glow half width, glow strength, r, g, b (0..1), alpha

const VERT = `#version 300 es
in vec2 corner;                 // which end, which side
in vec4 seg;
in vec3 shape;
in vec4 tint;
uniform vec2 res;
out vec2 vAt; out float vLen; out vec3 vShape; out vec4 vTint;
void main() {
  vec2 d = seg.zw - seg.xy;
  float len = length(d), r = max(shape.x, shape.y) + 1.0;
  vec2 t = len > 0.0 ? d / len : vec2(1.0, 0.0);
  float along = corner.x < 0.5 ? -r : len + r;
  vec2 at = (seg.xy + t * along + vec2(-t.y, t.x) * corner.y * r) / res * 2.0 - 1.0;
  gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
  vAt = vec2(along, corner.y * r); vLen = len; vShape = shape; vTint = tint;
}`;
const FRAG = `#version 300 es
precision mediump float;
in vec2 vAt; in float vLen; in vec3 vShape; in vec4 vTint;
out vec4 colour;
void main() {
  float d = length(vec2(vAt.x - clamp(vAt.x, 0.0, vLen), vAt.y));
  float core = clamp(vShape.x + 0.5 - d, 0.0, 1.0) * vTint.a;
  float fall = vShape.y > 0.0 ? max(0.0, 1.0 - d / vShape.y) : 0.0;
  float a = min(1.0, max(core, fall * fall * vShape.z));
  colour = vec4(vTint.rgb * a, a);
}`;

/** a canvas of its own that draw(w, h, data, n) paints and the caller copies; null where there is no WebGL2 */
export function makeNeon() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('neon lines: ' + gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);
  const attr = (name, size, stride, offset, divisor) => { const loc = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset); gl.vertexAttribDivisor(loc, divisor); };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), gl.STATIC_DRAW); attr('corner', 2, 8, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); attr('seg', 4, FLOATS * 4, 0, 1); attr('shape', 3, FLOATS * 4, 16, 1); attr('tint', 4, FLOATS * 4, 28, 1);
  const uRes = gl.getUniformLocation(prog, 'res');
  gl.enable(gl.BLEND); gl.blendEquation(gl.MAX);
  return {
    canvas, gl,
    draw(w, h, data, n) {
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uRes, w, h);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * FLOATS), gl.STREAM_DRAW);       // the last buffer bound is the one of the segments
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    },
  };
}

/** without WebGL2: plain canvas lines, no glow */
export function strokeNeon(g, data, n) {
  g.lineCap = 'round';
  for (let i = 0; i < n * FLOATS; i += FLOATS) {
    g.strokeStyle = `rgba(${Math.round(data[i + 7] * 255)},${Math.round(data[i + 8] * 255)},${Math.round(data[i + 9] * 255)},${data[i + 10].toFixed(3)})`;
    g.lineWidth = data[i + 4] * 2;
    g.beginPath(); g.moveTo(data[i], data[i + 1]); g.lineTo(data[i + 2], data[i + 3]); g.stroke();
  }
  g.lineCap = 'butt';
}
