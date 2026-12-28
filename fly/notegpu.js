// The note fly on the graphics card (WebGPU): the same net as makeNoteNet in notes.js, but all notes at once, 256 frames of the song at a time. A song that keeps three processor cores busy for minutes takes seconds.
// In: what the ears heard (notewide.js). Out: the curves, in the shape of noteCurves, so decodeNotes and the second look work as they do without it. The numbers are 32 bits here and 64 there: a neuron that sits exactly on
// its threshold may fall the other way, the curves are the same for all practical purposes (tools/note-gpu.html compares them). gpuFly returns null where there is no card to use: the page then listens the old way.
import { FEATURES, SECOND, NF_BIG, wholeSound } from './notefront.js';
const TH = 0.5, T = 256, KEEP = 4, HEAD = 32;                             // frames per go; frames carried over (the longest delay); columns of the answer (only 2 are used: the blocks are 32 wide)

let device = null;
async function card() {
  if (device) return device;
  const gpu = globalThis.navigator?.gpu, ad = gpu && await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!ad || ad.isFallbackAdapter || ad.info?.isFallbackAdapter) return null;                                  // no card, or one that is only pretended by the processor
  const want = 256 * 2 ** 20, l = ad.limits; if (l.maxStorageBufferBindingSize < want || l.maxBufferSize < want) return null;
  device = await ad.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: want, maxBufferSize: want } });
  device.lost.then(() => { device = null; }); return device;
}

/* C += X * Y in blocks of 32 x 32 outputs a workgroup; 32 of the inner size at a time are copied to shared memory. X is read as spikes when `spikes`; Y is always the matrix turned (weights are stored [to][from]) */
const block = (spikes) => `
struct Q { xo: u32, xs: u32, yo: u32, ys: u32, co: u32, cs: u32, k: u32, z: u32 };
@group(0) @binding(0) var<uniform> q: Q;
var<workgroup> xt: array<vec4f, 256>; var<workgroup> yt: array<vec4f, 256>;
fn turn(a: vec4f, b: vec4f, c: vec4f, d: vec4f) -> mat4x4f { return transpose(mat4x4f(a, b, c, d)); }
fn X(row: u32, j: u32) -> vec4f { let v = XB[((q.xo + row) * q.xs + j) >> 2u]; return ${spikes ? `select(vec4f(0.0), vec4f(1.0), v > vec4f(${TH}))` : 'v'}; }
fn Y(row: u32, j: u32) -> vec4f { return YB[((q.yo + row) * q.ys + j) >> 2u]; }
fn product(w: vec3u, l: vec3u) -> mat4x4f {
  var o = mat4x4f(); let bx = l.x * 32u; let by = l.y * 32u; let r = w.y * 32u + l.y * 4u; let m = w.x * 32u + l.y * 4u;
  for (var k = 0u; k < q.k; k += 32u) {
    let j = k + l.x * 4u; let a = turn(X(r, j), X(r + 1u, j), X(r + 2u, j), X(r + 3u, j)); let b = turn(Y(m, j), Y(m + 1u, j), Y(m + 2u, j), Y(m + 3u, j));
    for (var i = 0u; i < 4u; i++) { xt[by + l.x * 4u + i] = a[i]; yt[by + l.x * 4u + i] = b[i]; }
    workgroupBarrier();
    for (var i = 0u; i < 32u; i++) { let x = xt[by + i]; let y = yt[bx + i]; o[0] += x.x * y; o[1] += x.y * y; o[2] += x.z * y; o[3] += x.w * y; }
    workgroupBarrier();
  }
  return o;
}`;
const ADD = (spikes) => `${block(spikes)}
@group(0) @binding(1) var<storage, read> XB: array<vec4f>; @group(0) @binding(2) var<storage, read> YB: array<vec4f>; @group(0) @binding(3) var<storage, read_write> C: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) { let o = product(w, l); for (var r = 0u; r < 4u; r++) { C[((q.co + w.y * 32u + l.y * 4u + r) * q.cs + w.x * 32u + l.x * 4u) >> 2u] += o[r]; } }`;
/* the hidden layer hears its own last spikes: one frame a dispatch */
const LOOP = `${block(true)}
@group(0) @binding(1) var<storage, read_write> XB: array<vec4f>; @group(0) @binding(2) var<storage, read> YB: array<vec4f>; @group(0) @binding(3) var<storage, read> leak: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) { let o = product(w, l); let m = (w.x * 32u + l.x * 4u) >> 2u; let a = leak[m];
  for (var r = 0u; r < 4u; r++) { let row = w.y * 32u + l.y * 4u + r; let at = (((q.co + row) * q.cs) >> 2u) + m; let p = XB[(((q.xo + row) * q.xs) >> 2u) + m]; XB[at] = a * select(p, vec4f(0.0), p > vec4f(${TH})) + (1.0 - a) * (XB[at] + o[r]); } }`;
/* the first layer: every neuron on its own, so one invocation walks through all frames */
const WALK = `struct Q { w: u32, B: u32, T: u32, z: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> leak: array<f32>; @group(0) @binding(2) var<storage, read_write> V: array<f32>;
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { let a = leak[g.x]; var v = V[(${KEEP - 1}u * q.B + g.y) * q.w + g.x];
  for (var t = ${KEEP}u; t < q.T + ${KEEP}u; t++) { let i = (t * q.B + g.y) * q.w + g.x; v = a * select(v, 0.0, v > ${TH}) + (1.0 - a) * V[i]; V[i] = v; } }`;
const BIAS = `struct Q { w: u32, first: u32, rows: u32, z: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<storage, read> b: array<f32>; @group(0) @binding(2) var<storage, read_write> C: array<f32>;
@compute @workgroup_size(32, 8) fn main(@builtin(global_invocation_id) g: vec3u) { if (g.y < q.rows) { C[(q.first + g.y) * q.w + g.x] = b[g.x]; } }`;
/* the inputs of every note, read from the ears (and, for the second look, from what the first flies said) */
const INPUT = (said) => `struct Q { B: u32, n: u32, first: u32, z: u32 }; struct At { t0: u32, a: u32, b: u32, c: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<uniform> at: At; @group(0) @binding(2) var<storage, read> E: array<vec2f>; @group(0) @binding(3) var<storage, read> W: array<vec2f>;
@group(0) @binding(4) var<storage, read> K: array<vec4i>; @group(0) @binding(5) var<storage, read_write> U: array<f32>; ${said ? '@group(0) @binding(6) var<storage, read> H: array<vec2f>;' : ''}
fn ear(t: i32, b: i32) -> vec2f { if (t < 0 || t >= i32(q.n) || b < 0 || b >= 122) { return vec2f(0.0); } return E[u32(t) * 122u + u32(b)]; }
${said ? 'fn heard(t: i32, i: i32) -> vec2f { if (t < 0 || t >= i32(q.n) || i < 0 || i >= i32(q.z)) { return vec2f(0.0); } return H[u32(i) * q.n + u32(t)]; }' : ''}
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { let k = K[g.x]; let note = i32(q.first + g.y); let b = note + k.y;
  for (var s = 0u; s < ${T}u; s++) { let t = i32(at.t0 + s); var v = 0.0;
    if (t < i32(q.n)) { switch (k.x) { case 0 { v = ear(t + k.z, b).x; } case 1 { v = ear(t + k.z, b).y; } case 2 { v = max(0.0, ear(t, b).y - ear(t - 2, b).y); } case 3 { v = max(0.0, ear(t, b).x - ear(t - 3, b).x); } case 4 { v = ear(t + 2, b).y - ear(t, b).y; }
      case 5 { v = W[t][k.y]; } case 6 { v = f32(note) / 60.0 - 1.0; } ${said ? 'case 7 { v = heard(t + k.z, i32(g.y) + k.y).x; } case 8 { v = heard(t + k.z, i32(g.y) + k.y).y; }' : ''} default { } } }
    U[(s * q.B + g.y) * ${NF_BIG}u + g.x] = v; } }`;
const ANSWER = `struct Q { B: u32, n: u32, K: u32, z: u32 }; struct At { t0: u32, a: u32, b: u32, c: u32 }; @group(0) @binding(0) var<uniform> q: Q; @group(0) @binding(1) var<uniform> at: At; @group(0) @binding(2) var<storage, read> Z: array<vec4f>; @group(0) @binding(3) var<storage, read_write> R: array<vec2f>;
@compute @workgroup_size(32, 2) fn main(@builtin(global_invocation_id) g: vec3u) { if (g.x >= q.K) { return; } for (var s = 0u; s < ${T}u; s++) { let t = at.t0 + s; if (t < q.n) { R[g.x * q.n + t] = 1.0 / (1.0 + exp(-Z[(s * q.B + g.x) * ${HEAD / 4}u].xy)); } } }`;

/** @param j a fly of 64 inputs (netfile.js readNet) whose layers are multiples of 32 wide  @returns { curves(ear, from, to, said, onProgress) } or null when this device has no card for it */
export async function gpuFly(j) {
  const { A, W, F, delays } = j.info, dev = await card(); if (!dev || F !== NF_BIG || A % 32 || W % 32 || Math.max(...delays) > KEEP) return null;
  const S = GPUBufferUsage, w = (k) => Float32Array.from(j.weights[k].data ?? j.weights[k]), own = [], make = (size, usage) => { const b = dev.createBuffer({ size: Math.ceil(size / 16) * 16, usage }); own.push(b); return b; };
  const store = (floats) => make(floats * 4, S.STORAGE | S.COPY_DST | S.COPY_SRC), put = (a) => { const b = store(a.length); dev.queue.writeBuffer(b, 0, a); return b; }, uniform = (a) => { const b = make(a.length * 4, S.UNIFORM | S.COPY_DST); dev.queue.writeBuffer(b, 0, Uint32Array.from(a)); return b; };
  const leak = (k) => w(k).map((x) => 1 / (1 + Math.exp(-x))), wide = (a) => { const o = new Float32Array(HEAD * (a.length / 2)); o.set(a); return o; };
  const P = { WA: put(w('WA')), bA: put(w('bA')), aA: put(leak('aA')), WU: put(w('WU')), bW: put(w('bW')), aW: put(leak('aW')), loop: put(w('loop')), oW: put(wide(w('oW'))), oA: put(wide(w('oA'))), bo: put(wide(w('bo'))) };
  const pipes = {}, pipe = async (name, code) => { pipes[name] = await dev.createComputePipelineAsync({ layout: 'auto', compute: { module: dev.createShaderModule({ code }), entryPoint: 'main' } }); };
  const second = !!j.info.second || j.info.stage === 'second look';
  await Promise.all([pipe('add', ADD(false)), pipe('spikes', ADD(true)), pipe('loop', LOOP), pipe('walk', WALK), pipe('bias', BIAS), pipe('input', INPUT(second)), pipe('answer', ANSWER)]);

  async function curves(ear, from, to, said = null, onProgress = () => {}) {
    const mark = own.length, n = ear.n, K = to - from, B = Math.ceil(K / 32) * 32, rows = T * B, all = (T + KEEP) * B;
    if (second && (!said || said.noteLo !== ear.noteLo + from || said.notes !== K)) throw new Error('the second look needs what was heard on the same notes');
    dev.pushErrorScope('out-of-memory'); dev.pushErrorScope('validation');
    try {
      const E = new Float32Array(n * 244); for (let i = 0; i < n * 122; i++) { E[2 * i] = ear.L[i]; E[2 * i + 1] = ear.S[i]; }
      const eb = put(E), wb = put(ear.whole ||= wholeSound(ear)), table = make(NF_BIG * 16, S.STORAGE | S.COPY_DST), U = store(rows * NF_BIG), VA = store(all * A), VW = store(all * W), Z = store(rows * HEAD), R = store(K * n * 2), hop = store(KEEP * B * Math.max(A, W)), at = make(16, S.UNIFORM | S.COPY_DST);
      dev.queue.writeBuffer(table, 0, Int32Array.from((second ? SECOND : FEATURES).flatMap(([a, b, c]) => [a, b, c, 0])));
      let hb = null; if (second) { const H = new Float32Array(K * n * 2); for (let i = 0; i < K * n; i++) { H[2 * i] = said.on[i]; H[2 * i + 1] = said.start[i]; } hb = put(H); }
      const go = (name, bufs, x, y = 1) => { const p = pipes[name], g = dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: bufs.map((b, i) => ({ binding: i, resource: { buffer: b } })) }); return (pass) => { pass.setPipeline(p); pass.setBindGroup(0, g); pass.dispatchWorkgroups(x, y); }; };
      const add = (name, [x, xo, xs], [y, yo, ys], [c, co, cs], cols, k) => go(name, [uniform([xo, xs, yo, ys, co, cs, k, 0]), x, y, c], cols / 32, rows / 32), bias = (b, c, cols, first) => go('bias', [uniform([cols, first, rows, 0]), b, c], cols / 32, rows / 8);
      const plan = [
        go('input', [uniform([B, n, from + ear.noteLo - ear.low, K]), at, eb, wb, table, U, ...(second ? [hb] : [])], NF_BIG / 32, B / 2),
        bias(P.bA, VA, A, KEEP * B), add('add', [U, 0, F], [P.WA, 0, F], [VA, KEEP * B, A], A, F), go('walk', [uniform([A, B, T, 0]), P.aA, VA], A / 32, B / 2),
        bias(P.bW, VW, W, KEEP * B), ...delays.map((d, i) => add('spikes', [VA, (KEEP - d) * B, A], [P.WU, i * W, A], [VW, KEEP * B, W], W, A)),
        ...Array.from({ length: T }, (_, t) => go('loop', [uniform([(KEEP + t - 1) * B, W, 0, W, (KEEP + t) * B, W, W, 0]), VW, P.loop, P.aW], W / 32, B / 32)),
        bias(P.bo, Z, HEAD, 0), add('spikes', [VW, KEEP * B, W], [P.oW, 0, W], [Z, 0, HEAD], HEAD, W), add('spikes', [VA, KEEP * B, A], [P.oA, 0, A], [Z, 0, HEAD], HEAD, A),
        go('answer', [uniform([B, n, K, 0]), at, Z, R], B / 32, 1),
      ];
      for (let t0 = 0; t0 < n; t0 += T) {
        dev.queue.writeBuffer(at, 0, Uint32Array.of(t0, 0, 0, 0));
        const enc = dev.createCommandEncoder(), pass = enc.beginComputePass(); for (const f of plan) f(pass); pass.end();
        for (const [b, cols] of [[VA, A], [VW, W]]) { const size = KEEP * B * cols * 4; enc.copyBufferToBuffer(b, T * B * cols * 4, hop, 0, size); enc.copyBufferToBuffer(hop, 0, b, 0, size); }          // the last frames are what the next stretch starts from
        dev.queue.submit([enc.finish()]); if ((t0 / T) % 4 === 3) { await dev.queue.onSubmittedWorkDone(); onProgress(Math.min(1, (t0 + T) / n)); }
      }
      const back = make(K * n * 8, S.MAP_READ | S.COPY_DST), enc = dev.createCommandEncoder(); enc.copyBufferToBuffer(R, 0, back, 0, K * n * 8); dev.queue.submit([enc.finish()]); await back.mapAsync(GPUMapMode.READ);
      const r = new Float32Array(back.getMappedRange()), on = new Float32Array(K * n), start = new Float32Array(K * n); for (let i = 0; i < K * n; i++) { on[i] = r[2 * i]; start[i] = r[2 * i + 1]; } back.unmap();
      if (second) for (let i = 0; i < K * n; i++) { on[i] = odds(said.on[i], on[i]); start[i] = odds(said.start[i], start[i]); }
      return { n, on, start, notes: K, noteLo: ear.noteLo + from, dt: 1 / ear.fps };
    } finally {
      const bad = [await dev.popErrorScope(), await dev.popErrorScope()].find(Boolean); for (const b of own.splice(mark)) b.destroy(); if (bad) throw new Error('the graphics card: ' + bad.message);        // eslint-disable-line no-unsafe-finally
    }
  }
  return { curves, free() { for (const b of own.splice(0)) b.destroy(); } };
}
/** the second fly's answer added to the first one's, as odds (the same as in notes.js secondCurves) */
export const odds = (p, q) => { const a = Math.min(0.9995, Math.max(0.0005, p)); return (a * q) / (a * q + (1 - a) * (1 - q)); };
