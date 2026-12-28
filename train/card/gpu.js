// The note fly's training on any graphics card, through WebGPU. The same net and gradient as train/notesnn.mjs. All widths (A, W, F, B) are multiples of 32.
// Rows are time-major: row = t * B + b. V arrays hold membranes, spikes are V > 0.5. D arrays hold the gradient of the input currents.
const TH = 0.5, SL = 12;
export async function makeTrainer(info, { B, n, second = false }) {
  const { A, W, F, delays } = info, O = 32, ND = delays.length, N = B * n;
  const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const dev = await ad.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: ad.limits.maxStorageBufferBindingSize, maxBufferSize: ad.limits.maxBufferSize, maxComputeWorkgroupStorageSize: 16384 } });
  const errors = []; dev.onuncapturederror = (e) => errors.push(e.error.message); dev.lost.then((l) => errors.push('lost: ' + l.message));
  const U_ = GPUBufferUsage, buf = (floats, extra = 0) => dev.createBuffer({ size: Math.max(16, floats * 4), usage: U_.STORAGE | U_.COPY_DST | U_.COPY_SRC | extra });
  const sizes = { WA: A * F, bA: A, aA: A, WU: ND * W * A, bW: W, aW: W, loop: W * W, oW: O * W, oA: O * A, bo: O };
  const P = {}, G = {}, M = {}, S = {}; for (const k in sizes) { P[k] = buf(sizes[k]); G[k] = buf(sizes[k]); M[k] = buf(sizes[k]); S[k] = buf(sizes[k]); }
  const X = { U: buf(N * F), VA: buf(N * A), VW: buf(N * W), DA: buf(N * A), DW: buf(N * W), Z: buf(N * O), lab: buf(N), loss: buf(N), part: buf(Math.ceil(N / 512) * Math.max(A, W) * 2) };
  const pipes = new Map(), shader = (code) => { if (!pipes.has(code)) pipes.set(code, dev.createComputePipeline({ layout: 'auto', compute: { module: dev.createShaderModule({ code }), entryPoint: 'main' } })); return pipes.get(code); };
  const uni = new Map(); let uniAll = [];
  const ub = (arr) => { const key = arr.join(); if (uni.has(key)) return uni.get(key); const b = dev.createBuffer({ size: Math.ceil(arr.length / 4) * 16, usage: U_.UNIFORM | U_.COPY_DST }); dev.queue.writeBuffer(b, 0, new Uint32Array(arr)); uni.set(key, b); return b; };
  const bgs = new Map(); let ids = new Map(); const id = (b) => { if (!ids.has(b)) ids.set(b, ids.size); return ids.get(b); };
  const run = (pass, code, bufs, x, y = 1, z = 1) => { const p = shader(code), key = id(p) + ':' + bufs.map(id).join(); let g = bgs.get(key); if (!g) { g = dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: bufs.map((b, i) => ({ binding: i, resource: { buffer: b } })) }); bgs.set(key, g); } pass.setPipeline(p); pass.setBindGroup(0, g); pass.dispatchWorkgroups(x, y, z); };

  /* one block of 32 x 32 outputs per workgroup; blocks of 32 of the inner size are copied to shared memory first. tx, ty: use the matrix turned; sx, sy: use its spikes */
  const head = (tx, ty, sx, sy) => `
struct Q { xo: u32, xs: u32, yo: u32, ys: u32, co: u32, cs: u32, k0: u32, k1: u32, a: u32, b: u32, c: u32, d: u32 };
@group(0) @binding(0) var<uniform> q: Q;
var<workgroup> xt: array<vec4f, 256>; var<workgroup> yt: array<vec4f, 256>;
fn fx(v: vec4f) -> vec4f { return ${sx ? `select(vec4f(0.0), vec4f(1.0), v > vec4f(${TH}))` : 'v'}; }
fn fy(v: vec4f) -> vec4f { return ${sy ? `select(vec4f(0.0), vec4f(1.0), v > vec4f(${TH}))` : 'v'}; }
fn loadX(i: u32, j: u32, li: u32, lj: u32) { ${tx
    ? 'for (var r = 0u; r < 4u; r++) { xt[li * 32u + lj * 4u + r] = fx(XB[((q.xo + j + r) * q.xs + i) >> 2u]); }'
    : 'let a = fx(XB[((q.xo + i) * q.xs + j) >> 2u]); let b = fx(XB[((q.xo + i + 1u) * q.xs + j) >> 2u]); let c = fx(XB[((q.xo + i + 2u) * q.xs + j) >> 2u]); let d = fx(XB[((q.xo + i + 3u) * q.xs + j) >> 2u]); let m = transpose(mat4x4f(a, b, c, d)); for (var r = 0u; r < 4u; r++) { xt[li * 32u + lj * 4u + r] = m[r]; }'} }
fn loadY(i: u32, j: u32, li: u32, lj: u32) { ${ty
    ? 'let m = transpose(mat4x4f(fy(YB[((q.yo + i) * q.ys + j) >> 2u]), fy(YB[((q.yo + i + 1u) * q.ys + j) >> 2u]), fy(YB[((q.yo + i + 2u) * q.ys + j) >> 2u]), fy(YB[((q.yo + i + 3u) * q.ys + j) >> 2u]))); for (var r = 0u; r < 4u; r++) { yt[li * 32u + lj * 4u + r] = m[r]; }'
    : 'for (var r = 0u; r < 4u; r++) { yt[li * 32u + lj * 4u + r] = fy(YB[((q.yo + j + r) * q.ys + i) >> 2u]); }'} }
fn product(w: vec3u, l: vec3u) -> mat4x4f {
  var o0 = vec4f(0.0); var o1 = vec4f(0.0); var o2 = vec4f(0.0); var o3 = vec4f(0.0); let bx = l.x * 32u; let by = l.y * 32u;
  for (var k = q.k0; k < q.k1; k += 32u) {
    loadX(w.y * 32u + l.y * 4u, k + l.x * 4u, l.y, l.x); loadY(w.x * 32u + l.y * 4u, k + l.x * 4u, l.y, l.x); workgroupBarrier();
    for (var j = 0u; j < 32u; j++) { let x = xt[by + j]; let y = yt[bx + j]; o0 += x.x * y; o1 += x.y * y; o2 += x.z * y; o3 += x.w * y; }
    workgroupBarrier();
  }
  return mat4x4f(o0, o1, o2, o3);
}`;
  const gemmCode = (tx, ty, sx, sy) => `${head(tx, ty, sx, sy)}
@group(0) @binding(1) var<storage, read> XB: array<vec4f>; @group(0) @binding(2) var<storage, read> YB: array<vec4f>; @group(0) @binding(3) var<storage, read_write> C: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let o = product(w, l); for (var r = 0u; r < 4u; r++) { let at = ((q.co + w.y * 32u + l.y * 4u + r) * q.cs + w.x * 32u + l.x * 4u) >> 2u; C[at] += o[r]; }
}`;
  /** C[rows x cols] += X * Y. x: [buffer, first row, row length, turned, spikes] */
  const gemm = (pass, [x, xo, xs, tx, sx], [y, yo, ys, ty, sy], [c, co, cs], rows, cols, k0, k1) => run(pass, gemmCode(tx, ty, sx, sy), [ub([xo, xs, yo, ys, co, cs, k0, k1, 0, 0, 0, 0]), x, y, c], cols / 32, rows / 32);

  const fillRow = `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> b: array<f32>; @group(0) @binding(2) var<storage, read_write> C: array<f32>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) { let i = g.y * q.x + g.x; if (g.x < q.x) { C[i] = b[g.x]; } }`;
  const fill = (pass, b, c, w) => { for (let r = 0; r < 1; r++) run(pass, fillRow.replace('256', String(Math.min(256, w))), [ub([w, 0, 0, 0]), b, c], Math.ceil(w / Math.min(256, w)), 1, 1); };
  const fillBig = `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> b: array<f32>; @group(0) @binding(2) var<storage, read_write> C: array<f32>;
@compute @workgroup_size(32, 8) fn main(@builtin(global_invocation_id) g: vec3u) { let row = g.y + g.z * q.y; if (row < q.z) { C[row * q.x + g.x] = b[g.x]; } }`;
  const bias = (pass, b, c, w) => { const per = 65528; run(pass, fillBig, [ub([w, per, N, 0]), b, c], w / 32, Math.ceil(Math.min(N, per) / 8), Math.ceil(N / per)); };

  /* the first layer in time: every neuron is on its own, so one invocation walks through all frames */
  const walkA = `struct Q { A: u32, B: u32, n: u32, z: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> al: array<f32>; @group(0) @binding(2) var<storage, read_write> V: array<f32>;
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { let a = 1.0 / (1.0 + exp(-al[g.x])); var v = 0.0;
  for (var t = 0u; t < q.n; t++) { let i = (t * q.B + g.y) * q.A + g.x; v = a * select(v, 0.0, v > ${TH}) + (1.0 - a) * V[i]; V[i] = v; } }`;
  const backA = `struct Q { A: u32, B: u32, n: u32, z: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> al: array<f32>; @group(0) @binding(2) var<storage, read> V: array<f32>; @group(0) @binding(3) var<storage, read_write> D: array<f32>;
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { let a = 1.0 / (1.0 + exp(-al[g.x])); var dn = 0.0;
  for (var s = 0u; s < q.n; s++) { let i = ((q.n - 1u - s) * q.B + g.y) * q.A + g.x; let v = V[i]; let e = 1.0 / (1.0 + exp(-${SL}.0 * (v - ${TH}))); let ds = D[i] - dn * a * v; dn = ds * ${SL}.0 * e * (1.0 - e) + dn * a * select(1.0, 0.0, v > ${TH}); D[i] = dn * (1.0 - a); } }`;
  /* the hidden layer, one frame a dispatch: it listens to its own last spikes */
  const stepW = `${head(false, true, true, false)}
@group(0) @binding(1) var<storage, read_write> XB: array<vec4f>; @group(0) @binding(2) var<storage, read> YB: array<vec4f>; @group(0) @binding(3) var<storage, read> al: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) { let o = product(w, l); let m = (w.x * 32u + l.x * 4u) >> 2u; let a = 1.0 / (1.0 + exp(-al[m]));
  for (var r = 0u; r < 4u; r++) { let row = w.y * 32u + l.y * 4u + r; let at = (((q.co + row) * q.cs) >> 2u) + m; var pv = vec4f(0.0); if (q.k1 > 0u) { let p = XB[(((q.xo + row) * q.xs) >> 2u) + m]; pv = select(p, vec4f(0.0), p > vec4f(${TH})); } XB[at] = a * pv + (1.0 - a) * (XB[at] + o[r]); } }`;
  const backW = `${head(false, false, false, false)}
@group(0) @binding(1) var<storage, read_write> XB: array<vec4f>; @group(0) @binding(2) var<storage, read> YB: array<vec4f>; @group(0) @binding(3) var<storage, read> al: array<vec4f>; @group(0) @binding(4) var<storage, read> V: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) { let o = product(w, l); let m = (w.x * 32u + l.x * 4u) >> 2u; let a = 1.0 / (1.0 + exp(-al[m]));
  for (var r = 0u; r < 4u; r++) { let row = w.y * 32u + l.y * 4u + r; let at = (((q.co + row) * q.cs) >> 2u) + m; let v = V[at]; var dn = vec4f(0.0); if (q.k1 > 0u) { dn = XB[(((q.xo + row) * q.xs) >> 2u) + m] / (1.0 - a); }
    let e = 1.0 / (1.0 + exp(-${SL}.0 * (v - ${TH}))); let ds = XB[at] + o[r] - dn * a * v; XB[at] = (ds * ${SL}.0 * e * (1.0 - e) + dn * a * select(vec4f(1.0), vec4f(0.0), v > vec4f(${TH}))) * (1.0 - a); } }`;
  /* Z holds the two answers before the sigmoid; becomes weight * (p - y) * scale. lab: y0 | y1 << 8 | w0 * 8 << 16 | w1 * 8 << 24 */
  const lossCode = (scale) => `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> lab: array<u32>; @group(0) @binding(2) var<storage, read_write> Z: array<vec4f>; @group(0) @binding(3) var<storage, read_write> L: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) { let i = g.x + g.y * 4194240u; if (i >= q.x) { return; } let b = lab[i]; let y = vec2f(f32(b & 255u), f32((b >> 8u) & 255u)); let w = vec2f(f32((b >> 16u) & 255u), f32(b >> 24u)) / 8.0; let z = Z[i * 8u].xy;
  let l = w * (max(z, vec2f(0.0)) - z * y + log(1.0 + exp(-abs(z)))); L[i] = l.x + l.y; Z[i * 8u] = vec4f(w * (1.0 / (1.0 + exp(-z)) - y) * ${scale}, 0.0, 0.0); for (var k = 1u; k < 8u; k++) { Z[i * 8u + k] = vec4f(0.0); } }`;
  /* sums over all rows, 512 at a time and then the parts: the bias and leak gradients */
  const partCode = `struct Q { w: u32, B: u32, N: u32, z: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> D: array<f32>; @group(0) @binding(2) var<storage, read> V: array<f32>; @group(0) @binding(3) var<storage, read_write> R: array<vec2f>;
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { var s = vec2f(0.0); let e = min(q.N, (g.y + 1u) * 512u); if (g.y * 512u >= q.N) { return; } for (var i = g.y * 512u; i < e; i++) { let d = D[i * q.w + g.x]; var pv = 0.0; if (i >= q.B) { let p = V[(i - q.B) * q.w + g.x]; pv = select(p, 0.0, p > ${TH}); } s += vec2f(d, d * (pv - V[i * q.w + g.x])); } R[g.y * q.w + g.x] = s; }`;
  const sumCode = `struct Q { w: u32, parts: u32, x: u32, z: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> R: array<vec2f>; @group(0) @binding(2) var<storage, read> al: array<f32>; @group(0) @binding(3) var<storage, read_write> Gb: array<f32>; @group(0) @binding(4) var<storage, read_write> Ga: array<f32>;
@compute @workgroup_size(32) fn main(@builtin(global_invocation_id) g: vec3u) { var s = vec2f(0.0); for (var p = 0u; p < q.parts; p++) { s += R[p * q.w + g.x]; } let a = 1.0 / (1.0 + exp(-al[g.x])); Gb[g.x] = s.x; Ga[g.x] = s.y * a / (1.0 - a); }`;
  const sumZ = `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> Z: array<vec4f>; @group(0) @binding(2) var<storage, read_write> R: array<vec2f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) { var s = vec2f(0.0); for (var i = g.x * 512u; i < min(q.x, (g.x + 1u) * 512u); i++) { s += Z[i * 8u].xy; } if (g.x * 512u < q.x) { R[g.x] = s; } }`;
  const sumB = `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> R: array<vec2f>; @group(0) @binding(2) var<storage, read_write> Gb: array<f32>;
@compute @workgroup_size(1) fn main() { var s = vec2f(0.0); for (var p = 0u; p < q.x; p++) { s += R[p]; } Gb[0] = s.x; Gb[1] = s.y; }`;
  const adamBuf = dev.createBuffer({ size: 32, usage: U_.UNIFORM | U_.COPY_DST });
  const adamCode = (dec) => `struct Q { lr: f32, c1: f32, c2: f32, dec: f32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read_write> P: array<f32>; @group(0) @binding(2) var<storage, read> G: array<f32>; @group(0) @binding(3) var<storage, read_write> M: array<f32>; @group(0) @binding(4) var<storage, read_write> S: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) i: vec3u) { let k = i.x; if (k >= arrayLength(&P)) { return; } var g = G[k]; if (!(abs(g) < 1e6)) { g = 0.0; } let m = 0.9 * M[k] + 0.1 * g; let s = 0.999 * S[k] + 0.001 * g * g; M[k] = m; S[k] = s; P[k] -= q.lr * (m / q.c1 / (sqrt(s / q.c2) + 1e-8) + ${dec ? 'q.dec' : '0.0'} * P[k]); }`;

  /* the ears of the whole pool live on the card; the 64 inputs of each channel are read out of them here (features.mjs says which) */
  let heard = null, ears = null, feat = null, nf = 0, earRow = 0; const pickBuf = buf(B * 2);
  const inputCode = () => `struct Q { B: u32, n: u32, F: u32, R: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> E: array<u32>; @group(0) @binding(2) var<storage, read> K: array<vec4i>; @group(0) @binding(3) var<storage, read> pick: array<vec2u>; @group(0) @binding(4) var<storage, read_write> U: array<f32>;
${second ? '@group(0) @binding(5) var<storage, read> H: array<u32>; fn said(c: u32, t: i32, b: i32) -> vec2f { if (t < 0 || t >= i32(q.n) || b < 0 || b >= 120) { return vec2f(0.0); } return unpack2x16unorm(H[(c * q.n + u32(t)) * 120u + u32(b)]); }' : ''}
fn at(c: u32, t: i32, b: i32) -> vec2f { if (t < 0 || t >= i32(q.n) || b < 0 || b >= 122) { return vec2f(0.0); } return unpack2x16unorm(E[(c * q.n + u32(t)) * q.R + u32(b)]); }
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { let c = pick[g.y].x; let note = i32(pick[g.y].y); let k = K[g.x];
  for (var tt = 0u; tt < q.n; tt++) { let t = i32(tt); var v = 0.0; let b = note + k.y;
    switch (k.x) { case 0 { v = at(c, t + k.z, b).x; } case 1 { v = at(c, t + k.z, b).y; } case 2 { v = max(0.0, at(c, t, b).y - at(c, t - 2, b).y); } case 3 { v = max(0.0, at(c, t, b).x - at(c, t - 3, b).x); } case 4 { v = at(c, t + 2, b).y - at(c, t, b).y; }
      case 5 { let u = t + k.z; if (u >= 0 && u < i32(q.n)) { v = unpack2x16unorm(E[(c * q.n + u32(u)) * q.R + 122u])[k.y]; } } case 6 { v = f32(note) / 60.0 - 1.0; } ${second ? 'case 7 { v = said(c, t + k.z, b).x; } case 8 { v = said(c, t + k.z, b).y; }' : ''} default { } }
    U[(tt * q.B + g.y) * q.F + g.x] = v; } }`;

  const skipCode = `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> U: array<f32>; @group(0) @binding(2) var<storage, read_write> Z: array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) { let i = g.x; if (i >= q.x) { return; } let p = clamp(vec2f(U[i * q.y], U[i * q.y + 1u]), vec2f(0.0005), vec2f(0.9995)); Z[i * 8u] += vec4f(log(p / (1.0 - p)), 0.0, 0.0); }`;
  const packCode = `@group(0) @binding(0) var<uniform> q: vec4u; @group(0) @binding(1) var<storage, read> Z: array<vec4f>; @group(0) @binding(2) var<storage, read_write> R: array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) { let i = g.x; if (i < q.x) { R[i] = pack2x16unorm(1.0 / (1.0 + exp(-Z[i * 8u].xy))); } }`;
  const D = (o) => o * W, parts = Math.ceil(N / 512);
  function forwardPasses(enc, scale, fromEars) {
    let p = enc.beginComputePass();
    if (fromEars) run(p, inputCode(), [ub([B, n, F, earRow]), ears, feat, pickBuf, X.U, ...(second ? [heard] : [])], F / 32, B / 2);
    bias(p, P.bA, X.VA, A); gemm(p, [X.U, 0, F, false, false], [P.WA, 0, F, true, false], [X.VA, 0, A], N, A, 0, F);
    run(p, walkA, [ub([A, B, n, 0]), P.aA, X.VA], A / 32, B / 2);
    bias(p, P.bW, X.VW, W);
    delays.forEach((d, i) => gemm(p, [X.VA, 0, A, false, true], [P.WU, D(i), A, true, false], [X.VW, d * B, W], N - d * B, W, 0, A));
    for (let t = 0; t < n; t++) run(p, stepW, [ub([t ? (t - 1) * B : 0, W, 0, W, t * B, W, 0, t ? W : 0, 0, 0, 0, 0]), X.VW, P.loop, P.aW], W / 32, B / 32);
    bias(p, P.bo, X.Z, O); if (second) run(p, skipCode, [ub([N, F, 0, 7]), X.U, X.Z], Math.ceil(N / 64)); gemm(p, [X.VW, 0, W, false, true], [P.oW, 0, W, true, false], [X.Z, 0, O], N, O, 0, W); gemm(p, [X.VA, 0, A, false, true], [P.oA, 0, A, true, false], [X.Z, 0, O], N, O, 0, A);
    p.end(); return enc;
  }
  function backwardPasses(enc) {
    enc.clearBuffer(X.DW); enc.clearBuffer(X.DA); for (const k in G) enc.clearBuffer(G[k]);
    let p = enc.beginComputePass();
    gemm(p, [X.Z, 0, O, false, false], [P.oW, 0, W, false, false], [X.DW, 0, W], N, W, 0, O); gemm(p, [X.Z, 0, O, false, false], [P.oA, 0, A, false, false], [X.DA, 0, A], N, A, 0, O);
    for (let t = n - 1; t >= 0; t--) { const last = t === n - 1; run(p, backW, [ub([last ? 0 : (t + 1) * B, W, 0, W, t * B, W, 0, last ? 0 : W, 1, 0, 0, 0]), X.DW, P.loop, P.aW, X.VW], W / 32, B / 32); }
    delays.forEach((d, i) => gemm(p, [X.DW, d * B, W, false, false], [P.WU, D(i), A, false, false], [X.DA, 0, A], N - d * B, A, 0, W));
    run(p, backA, [ub([A, B, n, 0]), P.aA, X.VA, X.DA], A / 32, B / 2);
    const slice = B * Math.ceil(n / 8);
    const chunks = (rows, f) => { for (let k = 0; k < rows; k += slice) f(k, Math.min(rows, k + slice)); };
    delays.forEach((d, i) => chunks(N - d * B, (a, b) => gemm(p, [X.DW, d * B, W, true, false], [X.VA, 0, A, false, true], [G.WU, D(i), A], W, A, a, b)));
    chunks(N - B, (a, b) => gemm(p, [X.DW, B, W, true, false], [X.VW, 0, W, false, true], [G.loop, 0, W], W, W, a, b));
    chunks(N, (a, b) => { gemm(p, [X.DA, 0, A, true, false], [X.U, 0, F, false, false], [G.WA, 0, F], A, F, a, b); gemm(p, [X.Z, 0, O, true, false], [X.VW, 0, W, false, true], [G.oW, 0, W], O, W, a, b); gemm(p, [X.Z, 0, O, true, false], [X.VA, 0, A, false, true], [G.oA, 0, A], O, A, a, b); });
    run(p, partCode, [ub([W, B, N, 0]), X.DW, X.VW, X.part], W / 32, Math.ceil(parts / 2)); run(p, sumCode, [ub([W, parts, 0, 0]), X.part, P.aW, G.bW, G.aW], W / 32);
    run(p, partCode, [ub([A, B, N, 0]), X.DA, X.VA, X.part], A / 32, Math.ceil(parts / 2)); run(p, sumCode, [ub([A, parts, 0, 0]), X.part, P.aA, G.bA, G.aA], A / 32);
    run(p, sumZ, [ub([N, 0, 0, 1]), X.Z, X.part], Math.ceil(parts / 64)); run(p, sumB, [ub([parts, 0, 0, 1]), X.part, G.bo], 1);
    p.end();
  }
  const read = async (b, bytes = b.size) => { const r = dev.createBuffer({ size: bytes, usage: U_.MAP_READ | U_.COPY_DST }), e = dev.createCommandEncoder(); e.copyBufferToBuffer(b, 0, r, 0, bytes); dev.queue.submit([e.finish()]); await r.mapAsync(GPUMapMode.READ); const a = new Float32Array(r.getMappedRange().slice(0)); r.destroy(); return a; };
  const pad = (a, rows) => { const w = a.length / rows, o = new Float32Array(32 * w); o.set(a); return o; };
  let step = 0;
  return {
    dev, errors, P, G, X, N, read, B, n,
    setWeights(w) { for (const k in sizes) { const a = Float32Array.from(w[k].data ?? w[k]); dev.queue.writeBuffer(P[k], 0, k === 'oW' || k === 'oA' ? pad(a, 2) : k === 'bo' ? pad(a, 2) : a); } },
    async getWeights(from = P) { const o = {}; for (const k in sizes) { const a = await read(from[k]); o[k] = k === 'oW' ? a.slice(0, 2 * W) : k === 'oA' ? a.slice(0, 2 * A) : k === 'bo' ? a.slice(0, 2) : a; } return o; },
    async getState() { return { step, M: await this.getWeights(M), S: await this.getWeights(S) }; },
    setEars(clips, row, features) { earRow = row; ears = buf(clips * n * row); nf = features.length; feat = buf(nf * 4); dev.queue.writeBuffer(feat, 0, Int32Array.from(features.flatMap(([a, b = 0, c = 0]) => [a, b, c, 0]))); },
    writeEars(at, u32) { dev.queue.writeBuffer(ears, at * n * earRow * 4, u32); },
    setBatch({ u, lab, pick }) { if (u) dev.queue.writeBuffer(X.U, 0, u); if (pick) dev.queue.writeBuffer(pickBuf, 0, pick); dev.queue.writeBuffer(X.lab, 0, lab); },
    /** the two answers (before the sigmoid) of the picked channels: Float32Array(N * 32), columns 0 and 1 */
    async answers() { const enc = dev.createCommandEncoder(); forwardPasses(enc, '1.0', true); dev.queue.submit([enc.finish()]); return read(X.Z); },
    async packed() { const enc = dev.createCommandEncoder(); forwardPasses(enc, '1.0', true); const p = enc.beginComputePass(); run(p, packCode, [ub([N, 0, 0, 8]), X.Z, X.loss], Math.ceil(N / 64)); p.end(); dev.queue.submit([enc.finish()]); return new Uint32Array((await read(X.loss)).buffer); },
    setHeard(clips) { heard = buf(clips * n * 120); }, writeHeard(at, u32) { dev.queue.writeBuffer(heard, at * n * 480, u32); },
    async setState(st) { step = st.step; for (const [B_, w] of [[M, st.M], [S, st.S]]) for (const k in sizes) dev.queue.writeBuffer(B_[k], 0, /^o|^bo/.test(k) ? pad(Float32Array.from(w[k]), 2) : Float32Array.from(w[k])); },
    /** one pass. scale: a number as WGSL text. lr 0: gradient only */
    async train({ lr = 0, scale = '1.0', fromEars = false, backward = true, wantLoss = true, decay = 1e-4 }) {
      let enc = dev.createCommandEncoder(); forwardPasses(enc, scale, fromEars); let p = enc.beginComputePass(); run(p, lossCode(scale), [ub([N, 0, 0, 0]), X.lab, X.Z, X.loss], Math.ceil(N / 64)); p.end(); dev.queue.submit([enc.finish()]);
      if (backward) { enc = dev.createCommandEncoder(); backwardPasses(enc); dev.queue.submit([enc.finish()]); }
      if (lr) { step++; dev.queue.writeBuffer(adamBuf, 0, new Float32Array([lr, 1 - 0.9 ** step, 1 - 0.999 ** step, decay])); enc = dev.createCommandEncoder(); p = enc.beginComputePass(); for (const k in sizes) run(p, adamCode(/^(WA|WU|loop|oW|oA)$/.test(k)), [adamBuf, P[k], G[k], M[k], S[k]], Math.ceil(sizes[k] / 64)); p.end(); dev.queue.submit([enc.finish()]); }
      if (!wantLoss) { await dev.queue.onSubmittedWorkDone(); return null; }
      const l = await read(X.loss); let s = 0; for (const x of l) s += x; return s;
    },
  };
}
