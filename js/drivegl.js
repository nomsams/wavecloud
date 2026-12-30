// Draws Drive (js/drive.js) with the graphics chip (WebGL2) from the lists that js/driveworld.js makes: sky, a dark wet road that mirrors what stands over it, boxes (buildings, slabs, frames, others on the road), lines of light,
// hills of wire, a tunnel of lamps, palms, and the car. What is bright then glows (a blurred copy is added). One canvas of its own, at most about a million pixels, which the caller copies to the screen.

import { makeGlow, program } from './glow.js';
import { pictures, pace, plate } from './drivepics.js';
import { LEVELS } from './pace.js';

const HEAD = `#version 300 es
precision highp float; precision highp int;
float rnd(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.77); }
// a line of light: d how far from its middle, w half its width, px a pixel there
float tube(float d, float w, float px) { return clamp((w - d) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }
`;
// p.x to the side, p.y up, p.z ahead of the eye. The road bends more the further away it is; mirror -1: the picture in the wet road
const VIEW = `uniform vec4 lens, eye; uniform float mirror;
vec4 see(vec3 p) { float z = max(p.z, 0.0), z2 = z * z; return vec4((p.x + eye.z * z2 - eye.x) * lens.x, (p.y * mirror + eye.w * z2 - eye.y) * lens.y + lens.z * p.z, p.z * 1.006 - 0.6, p.z); }
`;
const FOG = `uniform vec3 fog; float near(float z) { return exp(-max(z - 6.0, 0.0) * 0.030); }
`;
const FULL_V = `${HEAD}in vec2 at; out vec2 vT; void main() { vT = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }`;
const SKY_F = `${HEAD}uniform vec2 size; uniform vec3 top, low, glow; uniform vec4 mid; uniform float stars, sun, planet, ring, cloud, moon, fuji, aurora, rays, disc, wisps, mesa, woods, giant, dream, time, beat; uniform vec4 swirl; out vec4 colour;      // mid: middle, horizon, lens, turned
void main() {
  vec2 p = (gl_FragCoord.xy - mid.xy) / mid.z; float px = 1.0 / mid.z, under = step(p.y, 0.0); p.y = abs(p.y); p.x += mid.w;
  vec3 c = mix(low, top, smoothstep(0.0, 0.50, p.y));
  c += glow * exp(-p.y * 6.5 - p.x * p.x * 2.2) * (0.55 + 0.12 * beat) + glow * exp(-p.y * 40.0) * 0.30;
  if (cloud > 0.01) { vec2 q = vec2(p.x * 2.2 + p.y * 1.4, p.y * 3.2 - p.x * 0.5); float n = soft(q * 1.6 + 7.0) * 0.5 + soft(q * 3.7) * 0.3 + soft(q * 8.1) * 0.2; c += (vec3(0.36, 0.08, 0.42) * smoothstep(0.42, 0.80, n) + vec3(0.08, 0.16, 0.40) * smoothstep(0.50, 0.85, soft(q * 2.3 + 30.0))) * cloud * smoothstep(0.02, 0.25, p.y) * 0.75; }
  if (stars > 0.01) { vec2 g = p / 0.034, i = floor(g), at = vec2(rnd(i + 3.0), rnd(i + 11.0)) * 0.7 + 0.15; float on = step(0.86, rnd(i)), d = length(fract(g) - at) * 0.034, r = px * (0.5 + 0.8 * rnd(i + 5.0)); c += vec3(0.85, 0.88, 1.0) * on * clamp((r - d) / px + 0.5, 0.0, 1.0) * (0.35 + 0.65 * rnd(i + 8.0)) * (0.8 + 0.2 * sin(time * 1.3 + rnd(i) * 40.0)) * stars * smoothstep(0.03, 0.22, p.y); }
  if (aurora > 0.01) for (int i = 0; i < 3; i++) { float k = float(i), x = p.x * (1.0 + 0.2 * k) + k * 3.7, foot = 0.13 + 0.055 * k + 0.055 * sin(x * 4.1 + time * 0.17 + k) + 0.03 * sin(x * 9.7 - time * 0.23), v = p.y - foot, fold = 0.35 + 0.65 * soft(vec2(x * 17.0 + sin(p.y * 9.0 + k) * 0.8, time * 0.35 + k * 9.0)), sheet = smoothstep(-0.012, 0.018, v) * exp(-max(v, 0.0) * (6.0 - k)); c += mix(vec3(0.10, 1.0, 0.55), vec3(0.55, 0.20, 1.0), smoothstep(0.02, 0.26, v)) * sheet * fold * (0.50 - 0.10 * k) * aurora * (0.85 + 0.3 * beat); }
  if (rays > 0.01) { float a = p.x / (1.5 - p.y), n = soft(vec2(a * 13.0 + 20.0, time * 0.22)) * 0.6 + soft(vec2(a * 31.0 - 7.0, time * 0.31 + 5.0)) * 0.4; c += glow * pow(n, 2.6) * smoothstep(0.0, 0.62, p.y) * 0.95 * rays; float up = smoothstep(0.42, 0.85, p.y); c += glow * up * (0.18 + 0.4 * pow(soft(vec2(p.x * 7.0 / (1.05 - min(p.y, 0.95)), 2.0 / (1.05 - min(p.y, 0.95)) + time * 0.4)), 3.0)) * rays; }
  if (moon > 0.01) { vec2 q = p - vec2(0.30, 0.335); float r = 0.082, d = length(q), in_ = clamp((r - d) / px + 0.5, 0.0, 1.0); c += vec3(1.0, 0.86, 0.80) * (exp(-max(d - r, 0.0) * 16.0) * 0.26 + exp(-max(d - r, 0.0) * 4.0) * 0.10) * moon; c = mix(c, vec3(1.0, 0.95, 0.88) * (0.86 + 0.14 * soft(q * 34.0 + 3.0)), in_ * moon * mix(1.0, 0.3, under)); }
  if (fuji > 0.01) { float x = p.x + 0.33, a = abs(x), slope = 0.245 * exp(-a * 3.4) - 0.012, tip = min(slope, 0.196 + 0.004 * sin(x * 90.0)), in_ = clamp((tip - p.y) / px + 0.5, 0.0, 1.0), snow = smoothstep(-0.008, 0.008, p.y - 0.128 - 0.020 * sin(x * 46.0) - 0.012 * sin(x * 97.0 + 1.0)); vec3 m = mix(mix(low, top, 0.55) * 0.75, vec3(1.0, 0.80, 0.88) * (0.62 + 0.25 * smoothstep(-0.05, 0.08, x)), snow); c = mix(c, mix(low + glow * 0.30, m, smoothstep(0.0, 0.10, p.y)), in_ * fuji); }
  if (giant > 0.01) {                                                      // a huge planet with bands of cloud, and a small moon of its own
    vec2 q = p - vec2(-0.36, 0.345); float r = 0.235, d = length(q), in_ = clamp((r - d) / px + 0.5, 0.0, 1.0); vec2 b = mat2(0.94, -0.34, 0.34, 0.94) * q / r; float lat = b.y / max(0.2, sqrt(max(0.04, 1.0 - b.x * b.x * 0.55))), band = soft(vec2(lat * 7.0 + 0.5 * soft(b * vec2(3.0, 9.0) + 4.0), 2.0)), day = smoothstep(-0.55, 0.85, dot(q / r, normalize(vec2(0.75, 0.45))));
    vec3 g = mix(vec3(0.07, 0.17, 0.42), vec3(0.34, 0.55, 0.78), band) * (0.10 + 0.72 * day); c = mix(c, mix(low, g, smoothstep(0.0, 0.28, p.y)), in_ * giant * 0.92); c += vec3(0.25, 0.55, 1.0) * exp(-abs(d - r) * 55.0) * day * 0.40 * giant;
    q = p - vec2(-0.045, 0.40); r = 0.030; d = length(q); c = mix(c, vec3(0.55, 0.62, 0.78) * (0.25 + 0.75 * smoothstep(-0.7, 0.7, dot(q / r, vec2(0.8, 0.5)))), clamp((r - d) / px + 0.5, 0.0, 1.0) * giant);
  }
  if (dream > 0.01) {                                                      // a Julia set that fills the sky and comes nearer for ever; swirl: the turn and stretch of one step, and how far in we are (js/fractal.js)
    vec2 q = (p - vec2(0.0, 0.27)) * 1.9, l = swirl.xy, v = vec2(swirl.z * q.x - swirl.w * q.y, swirl.z * q.y + swirl.w * q.x), k = vec2(l.x * l.x - l.y * l.y, 2.0 * l.x * l.y) - l; k = vec2(k.x, -k.y) / dot(k, k); vec2 z = v + vec2(v.x * (k.x * v.x - k.y * v.y) - v.y * (k.x * v.y + k.y * v.x), v.x * (k.x * v.y + k.y * v.x) + v.y * (k.x * v.x - k.y * v.y)), g; float d = length(swirl.zw) * 1.9 * px, r = 0.0; int n = 0;
    for (; n < 70; n++) { g = l + 2.0 * z; d *= length(g); z = vec2(l.x * z.x - l.y * z.y + z.x * z.x - z.y * z.y, l.x * z.y + l.y * z.x + 2.0 * z.x * z.y); r = dot(z, z); if (r > 1000.0) break; }
    float ln = 0.5 * log(max(r, 1.1)), nu = float(n) - log2(ln / 3.454), slope = d / (sqrt(r) * ln * 0.693), f = fract(nu), t = 0.5 + 0.5 * sin(nu * 0.5 - time * 0.35), fine = clamp(1.25 - slope * 3.0, 0.0, 1.0), x = min(f, 1.0 - f) / max(slope, 1e-4), edge = 0.72 / max(slope, 1e-4); vec3 a = mix(vec3(0.05, 0.70, 1.0), vec3(0.95, 0.16, 0.75), t), hot = mix(vec3(0.95, 0.20, 0.80), vec3(0.25, 0.80, 1.0), 0.5 + 0.5 * sin(log(length(q) + 0.02) * 2.2 + time * 0.3));
    vec3 s = r > 1000.0 ? a * (0.03 + 0.13 * f) + mix(a, vec3(1.0), 0.2) * (clamp(1.2 - x, 0.0, 1.0) * 0.50 + exp(-x * 0.2) * 0.12) * fine + hot * (exp(-edge * 0.8) * (0.50 + 0.15 * beat) + exp(-edge * 0.07) * 0.22) : hot * 0.35; c = mix(c, c * 0.35 + s, dream * smoothstep(0.02, 0.17, p.y));
  }
  if (disc > 0.01) { float r = 0.042 * max(disc, 0.6), d = length(p - vec2(-0.17, 0.040 + r)), in_ = clamp((r - d) / px + 0.5, 0.0, 1.0); c += glow * (exp(-max(d - r, 0.0) * 13.0) * 0.34 + exp(-max(d - r, 0.0) * 4.5) * 0.16) * min(disc, 1.0); c = mix(c, mix(vec3(1.0, 0.92, 0.76), glow + vec3(0.25), 0.25), in_ * min(disc, 1.0) * mix(1.0, 0.3, under)); }
  if (wisps > 0.01) { float n = soft(vec2(p.x * 3.4 + time * 0.012, p.y * 24.0)) * 0.6 + soft(vec2(p.x * 9.0 - time * 0.01, p.y * 58.0 + 9.0)) * 0.4; c = mix(c, glow * 0.55 + low * 0.45, smoothstep(0.52, 0.86, n) * smoothstep(0.03, 0.10, p.y) * smoothstep(0.42, 0.16, p.y) * 0.55 * wisps); }
  if (mesa > 0.01) for (int i = 0; i < 2; i++) { float k = float(i), x = p.x * (5.0 + 3.0 * k) + k * 13.0 + 2.0, a = soft(vec2(x, 3.0)), b = soft(vec2(x * 2.7, 8.0)), tip = (0.012 + 0.030 * smoothstep(0.42, 0.50, a) + 0.026 * smoothstep(0.60, 0.66, a) + 0.010 * smoothstep(0.50, 0.58, b)) * (1.35 - 0.6 * k) * mesa, in_ = clamp((tip - p.y) / px + 0.5, 0.0, 1.0), strat = 0.5 + 0.5 * sin(p.y * 620.0 + 2.0 * b); c = mix(c, mix(mix(vec3(0.24, 0.085, 0.085), vec3(0.46, 0.20, 0.13), strat * 0.6 + 0.4 * b), low + glow * 0.22, 0.52 - 0.24 * k), in_); }
  if (woods > 0.01) for (int i = 0; i < 2; i++) { float k = float(i), x = p.x * (34.0 + 22.0 * k) + k * 7.0, tip = (0.012 + 0.016 * soft(vec2(x * 0.25, 5.0)) + 0.016 * soft(vec2(x, 1.0)) + 0.008 * soft(vec2(x * 3.1, 2.0))) * (1.5 - 0.6 * k) * woods, in_ = clamp((tip - p.y) / px + 0.5, 0.0, 1.0); c = mix(c, mix(top * 0.35, low + glow * 0.18, 0.62 - 0.30 * k), in_); }
  if (sun > 0.01) {                                                        // a big low sun, cut into stripes
    vec2 q = p - vec2(0.02, 0.185 * sun); float r = 0.215, d = length(q), hole = 0.0, y = (q.y + r) / r; if (y < 1.05) { float k = y * 5.2, f = fract(k); hole = smoothstep(px / r * 5.2, 0.0, f - (0.46 - 0.075 * floor(k))) * step(floor(k), 5.0); }
    float in_ = clamp((r - d) / px + 0.5, 0.0, 1.0) * (1.0 - hole); c += vec3(1.0, 0.35, 0.55) * exp(-max(d - r, 0.0) * 9.0) * 0.14 * sun; c = mix(c, mix(vec3(0.98, 0.22, 0.56), vec3(1.0, 0.80, 0.62), smoothstep(-0.75, 0.75, q.y / r)), in_ * sun * mix(1.0, 0.22, under));
  }
  if (planet > 0.01) { vec2 q = p - vec2(0.44, 0.37); float r = 0.185, d = length(q), in_ = clamp((r - d) / px + 0.5, 0.0, 1.0), day = smoothstep(0.10, 1.0, dot(q / r, normalize(vec2(-0.85, -0.42)))); c = mix(c, vec3(0.012, 0.010, 0.04) + vec3(0.50, 0.30, 1.0) * pow(day * smoothstep(0.80, 1.0, d / r), 1.4) * 1.5, in_ * planet * 0.95); c += vec3(0.45, 0.30, 1.0) * exp(-abs(d - r) * 60.0) * day * 0.6 * planet; }
  if (ring > 0.01) {                                                       // a pale planet with a ring
    vec2 q = p - vec2(0.44, 0.20); float r = 0.155, d = length(q); vec2 o = mat2(0.76, -0.65, 0.65, 0.76) * q; float e = length(o * vec2(1.0, 4.2)), band = smoothstep(0.215, 0.225, e) * smoothstep(0.330, 0.315, e) * (0.7 + 0.3 * sin(e * 190.0)), front = step(o.y, 0.0), ball = clamp((r - d) / px + 0.5, 0.0, 1.0);
    vec3 pale = vec3(0.86, 0.98, 1.0); c = mix(c, pale, band * 0.42 * ring * (1.0 - front)); c = mix(c, mix(low, pale, 0.25 + 0.55 * smoothstep(-0.12, 0.16, q.y - q.x * 0.4)), ball * 0.62 * ring * smoothstep(-0.05, 0.14, q.y + 0.10)); c = mix(c, pale, band * 0.55 * ring * front);
  }
  colour = vec4(c * mix(1.0, 0.8, under), 1.0);
}`;
const GROUND_V = `${HEAD}in vec2 at; uniform float deep, base; ${VIEW} out vec2 vP; out float vZ; void main() { vP = vec2(at.x, at.y - deep + base); vZ = at.y; gl_Position = see(vec3(at.x, 0.0, at.y)); }`;
const GROUND_F = `${HEAD}in vec2 vP; in float vZ; ${FOG} uniform vec3 lane[2], rail[2], grid[2], glow; uniform int kind[2]; uniform float cut, kick, time, loud; uniform vec2 car; out vec4 colour;      // the last number: how much of the mirror picture shows
void main() {
  int w = vZ > cut ? 1 : 0, id = kind[w]; float x = vP.x, ax = abs(x), s = vP.y, px = fwidth(x) + 1e-5, ps = fwidth(s) + 1e-5, n = near(vZ), far = smoothstep(3.0, 30.0, vZ), lit = 0.85 + 0.25 * kick;
  vec3 c = vec3(0.0); float shine = 0.0;
  if (ax < 2.02) {
    float grain = rnd(floor(vec2(x * 70.0, s * 9.0))), worn = 0.5 + 0.5 * sin(x * 19.0 + sin(s * 0.7) * 0.8);
    c = vec3(0.009, 0.010, 0.020) * (0.7 + 0.6 * grain * clamp(1.2 - ps * 5.0, 0.0, 1.0)); shine = mix(0.30, 0.55, far) * (0.78 + 0.3 * worn);
    float d = abs(ax - 0.5), e = abs(ax - 1.5), g = min(abs(ax - 1.70), min(abs(ax - 1.82), abs(ax - 1.94)));
    c += mix(lane[w], vec3(1.0), 0.30) * tube(d, 0.013, px) * lit + lane[w] * (exp(-d * 24.0) * 0.20 + exp(-d * 7.0) * 0.045) * lit;
    c += mix(rail[w], vec3(1.0), 0.72) * tube(e, 0.018, px) * lit + rail[w] * exp(-e * 16.0) * 0.20;
    c += mix(rail[w], vec3(1.0), 0.18) * tube(g, id == 5 || id == 1 ? 0.030 : 0.022, px) * lit * step(1.6, ax) + rail[w] * exp(-g * 22.0) * 0.16 * step(1.56, ax);
  } else if (id == 1 && x < 0.0) {                                         // beach, then the sea: the light of the sky lies on it in broken strips
    if (x > -3.35) { float sand = rnd(floor(vec2(x * 40.0, s * 14.0))); c = mix(vec3(0.42, 0.10, 0.27), vec3(0.62, 0.20, 0.36), 0.5 + 0.5 * sin(x * 7.0)) * (0.62 + 0.10 * sand * clamp(1.0 - ps * 6.0, 0.0, 1.0)); }
    else { float wave = sin(s * 3.1 + time * 1.1 + sin(x * 1.3 + time * 0.6) * 1.7) * sin(x * 2.3 - time * 0.7 + s * 0.6), fine = clamp(1.3 - ps * 1.6, 0.0, 1.0); shine = 0.50 + 0.26 * wave * fine; c = vec3(0.020, 0.045, 0.15) + glow * pow(max(0.0, wave), 5.0) * 0.30 * fine + vec3(0.9, 0.5, 0.7) * exp(-(-3.35 - x) * 7.0) * 0.35; }
  } else if (id == 1) {                                                    // the road next to yours
    c = vec3(0.014, 0.010, 0.030); shine = 0.30; float q = abs(fract((x - 2.68) / 0.86 + 0.5) - 0.5) * 0.86; if (x < 5.3) c += vec3(0.80, 0.55, 1.0) * tube(q, 0.010, px) * 0.75; else c += grid[w] * tube(abs(x - 5.5), 0.05, px);
  } else if (id == 4) { shine = 0.9; }
  else if (id == 6 || id == 10) { vec2 q = vec2(x, s) * 9.0, i = floor(q), f = fract(q) - 0.5; float fine = clamp(1.4 - max(px, ps) * 9.0, 0.0, 1.0), r = rnd(i), leaf = step(0.62, r) * smoothstep(0.30, 0.20, length(f * vec2(1.0, 1.6) + (r - 0.8) * 0.8)); c = mix(vec3(0.030, 0.022, 0.045), vec3(0.055, 0.030, 0.060), rnd(floor(q * 0.31))) + vec3(1.0, 0.50, 0.70) * mix(0.17, leaf * 0.75, fine) * (0.65 + 0.35 * exp(-(ax - 2.0) * 0.4)); shine = 0.10; }
  else if (id == 12) {                                                     // Rio: on the left the walk of black and white waves, sand, the sea; on the right a street
    if (x > 0.0) { c = vec3(0.050, 0.036, 0.062) * (0.8 + 0.4 * soft(vec2(x, s) * 3.0)); shine = 0.14; } else if (x > -3.75) { float v = fract((x + 0.17 * sin(s * 2.6)) / 0.52), e = fwidth(x) / 0.52 + fwidth(s) * 0.8, bw = smoothstep(0.5 - e, 0.5 + e, abs(v - 0.5) * 2.0); c = mix(vec3(0.030, 0.026, 0.045), vec3(0.42, 0.36, 0.40), mix(bw, 0.5, clamp(e * 1.6 - 0.5, 0.0, 1.0))); shine = 0.12; }
    else if (x > -5.4) c = mix(vec3(0.34, 0.20, 0.21), vec3(0.46, 0.28, 0.26), soft(vec2(x, s) * 2.0)); else { float wave = sin(s * 3.1 + time * 1.1 + sin(x * 1.3 + time * 0.6) * 1.7) * sin(x * 2.3 - time * 0.7 + s * 0.6), fine = clamp(1.3 - ps * 1.6, 0.0, 1.0); shine = 0.50 + 0.26 * wave * fine; c = vec3(0.012, 0.035, 0.11) + glow * pow(max(0.0, wave), 5.0) * 0.25 * fine + vec3(0.8, 0.6, 0.7) * exp(-(-5.4 - x) * 6.0) * 0.4; }
  } else if (id == 11 || id == 13 || id == 19 || id == 20) {               // sand, rock, dunes by night, dry grass
    vec2 q = vec2(x, s); float fine = clamp(1.4 - ps * 5.0, 0.0, 1.0), a = soft(q * 0.55), b = soft(q * 2.3), d = mix(0.5, soft(q * 9.0), fine), rip = mix(0.5, 0.5 + 0.5 * sin(s * 7.0 + x * 2.0 + a * 11.0), fine); vec3 u = id == 11 ? vec3(0.30, 0.170, 0.140) : id == 13 ? vec3(0.25, 0.085, 0.060) : id == 19 ? vec3(0.115, 0.085, 0.100) : vec3(0.150, 0.075, 0.025), v = id == 11 ? vec3(0.47, 0.29, 0.22) : id == 13 ? vec3(0.43, 0.175, 0.105) : id == 19 ? vec3(0.30, 0.215, 0.165) : vec3(0.40, 0.215, 0.060); c = mix(u, v, a * 0.45 + b * 0.25 + (id == 19 ? rip : d) * 0.30); shine = 0.05;
  } else if (id == 14 || id == 15) {                                       // moss; the river on the left; under the floating mountains spots that glow on the beat
    vec2 q = vec2(x, s); float fine = clamp(1.4 - ps * 4.0, 0.0, 1.0); if (id == 14 && x < -5.8 + 0.7 * sin(s * 0.31)) { float wave = sin(s * 2.1 + time * 0.9 + sin(x * 1.3) * 1.5) * sin(x * 2.0 - time * 0.4); c = vec3(0.020, 0.060, 0.050) + glow * pow(max(0.0, wave), 4.0) * 0.16 * fine; shine = 0.62; }
    else { float a = soft(q * 1.1), d = mix(0.5, soft(q * 8.0), fine); c = id == 14 ? mix(vec3(0.012, 0.042, 0.018), vec3(0.055, 0.135, 0.040), a * 0.6 + d * 0.4) : mix(vec3(0.008, 0.022, 0.045), vec3(0.018, 0.070, 0.090), a * 0.6 + d * 0.4); shine = 0.10; if (id == 15) { vec2 g = q * 3.2, i = floor(g); float r = rnd(i), spot = smoothstep(0.34, 0.05, length(fract(g) - 0.5 - (r - 0.5) * 0.3)) * step(0.70, r); c += mix(vec3(0.10, 0.85, 1.0), vec3(0.70, 0.25, 1.0), step(0.86, r)) * mix(0.05, spot, clamp(1.4 - ps * 3.0, 0.0, 1.0)) * (0.30 + 0.55 * kick); } }
  } else if (id == 16) { vec2 q = vec2(x, s); float drift = soft(q * vec2(0.8, 0.35)) * 0.6 + soft(q * vec2(2.6, 1.1)) * 0.4; c = mix(vec3(0.225, 0.245, 0.365), vec3(0.420, 0.405, 0.480), drift) + vec3(0.9, 0.95, 1.0) * step(0.985, rnd(floor(q * 22.0))) * clamp(1.0 - ps * 22.0, 0.0, 1.0) * 0.4; shine = 0.06; }
  else if (id == 17) { vec2 q = vec2(x, s) * 0.55; float a = soft(q + 0.6 * soft(q * 2.1)), crack = smoothstep(0.030 + ps * 0.25, 0.006, abs(a - 0.5)), snow = soft(q * vec2(3.0, 1.3) + 9.0); c = mix(vec3(0.085, 0.170, 0.290), vec3(0.260, 0.350, 0.480), smoothstep(0.30, 0.75, snow)); c = mix(c, vec3(0.010, 0.110, 0.200) + vec3(0.05, 0.45, 0.60) * 0.35, crack * 0.85); shine = mix(0.34, 0.08, snow); }
  else if (id == 18) { float wave = sin(s * 2.7 + time * 0.8 + sin(x * 1.6 + time * 0.5) * 1.4) * sin(x * 2.1 - time * 0.5 + s * 0.5), fine = clamp(1.3 - ps * 1.6, 0.0, 1.0); c = vec3(0.010, 0.012, 0.030) + glow * pow(max(0.0, wave), 5.0) * 0.09 * fine; shine = 0.70 + 0.16 * wave * fine; }
  else if (id == 7) { c = vec3(0.20, 0.32, 0.42) * (0.55 + 0.25 * rnd(floor(vec2(x * 14.0, s * 14.0))) * clamp(1.2 - ps * 9.0, 0.0, 1.0)); shine = 0.12; }
  else if (id == 8 || id == 9) { vec2 q = vec2(x, s) * 1.15; for (int i = 0; i < 3; i++) q += vec2(sin(q.y * 1.31 + time * 0.62 + float(i) * 1.7), cos(q.x * 1.17 - time * 0.55 + float(i))) * 0.62; float net = pow(1.0 - min(1.0, abs(sin(q.x) + cos(q.y)) * 0.62), 5.0), fine = clamp(1.4 - ps * 2.0, 0.0, 1.0); c = vec3(0.022, 0.085, 0.115) * (0.8 + 0.4 * sin(x * 3.0 + sin(s * 0.9) * 1.6)) + glow * net * 0.38 * fine; shine = 0.10; }
  else {
    float cell = 1.7, gx = abs(fract(x / cell + 0.5) - 0.5) * cell, gz = abs(fract(s / cell + 0.5) - 0.5) * cell; bool side = ax < 4.6 && id != 5 && id != 2;
    c = id == 3 ? vec3(0.010, 0.035, 0.12) : vec3(0.018, 0.008, 0.045); shine = id == 3 ? 0.42 : id == 5 ? 0.45 : 0.24;
    if (side) { float q = min(abs(ax - 2.72), min(abs(ax - 3.60), abs(ax - 4.46))); c += grid[w] * tube(q, 0.010, px) * 0.8; }
    else if (id != 5) { c += grid[w] * (tube(gx, 0.018, px) + tube(gz, 0.018, ps)) * 0.75 + grid[w] * (exp(-gx * 14.0) + exp(-gz * 14.0) * clamp(1.3 - ps * 2.0, 0.0, 1.0)) * 0.07; }
  }
  if ((id == 8 || id == 9) && ax < 2.02) { vec2 q = vec2(x, s) * 1.3; for (int i = 0; i < 3; i++) q += vec2(sin(q.y * 1.31 + time * 0.62 + float(i) * 1.7), cos(q.x * 1.17 - time * 0.55 + float(i))) * 0.62; c += glow * pow(1.0 - min(1.0, abs(sin(q.x) + cos(q.y)) * 0.62), 6.0) * 0.10 * clamp(1.4 - ps * 2.0, 0.0, 1.0); shine *= 0.65; }
  if ((id == 6 || id == 10) && ax < 2.02) { vec2 q = vec2(x, s) * 6.0, i = floor(q), f = fract(q) - 0.5; float r = rnd(i + 40.0); c += vec3(1.0, 0.55, 0.74) * step(0.90, r) * smoothstep(0.26, 0.18, length(f * vec2(1.0, 1.7) + (r - 0.95) * 4.0)) * 0.50 * clamp(1.4 - ps * 7.0, 0.0, 1.0); }
  // the car's own light on the road
  vec2 u = vec2(x - car.x, vZ - car.y - 0.9); c += lane[w] * exp(-dot(u * vec2(2.6, 1.25), u * vec2(2.6, 1.25))) * 0.30 * step(ax, 2.0) * (0.8 + 0.4 * kick); c += vec3(1.0, 0.10, 0.12) * exp(-dot((u + vec2(0.0, 1.15)) * vec2(3.0, 2.4), (u + vec2(0.0, 1.15)) * vec2(3.0, 2.4))) * 0.34 * step(ax, 2.0);
  float under = exp(-pow(abs(u.x) / 0.40, 4.0)) * smoothstep(-1.02, -0.78, u.y) * smoothstep(1.15, 0.85, u.y); c *= 1.0 - 0.85 * under; shine *= 1.0 - 0.8 * under;
  colour = vec4(mix(fog, c, n), shine * n);
}`;
const BOX_V = `${HEAD}in vec3 at, normal; in vec3 mid, half_; in vec2 how; in vec4 tint; ${VIEW}
out vec3 vL, vN, vC; flat out vec3 vH; flat out float vKind, vMore; out float vZ;
void main() { vec3 p = at * half_; if (how.y == 4.0) p.xz *= at.y > 0.0 ? 0.03 : 1.0; float c = cos(how.x), s = sin(how.x); vec3 r = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z) + mid; vL = p; vH = half_; vN = vec3(normal.x * c - normal.y * s, normal.x * s + normal.y * c, normal.z); vC = tint.rgb; vKind = how.y; vMore = tint.a; vZ = r.z; gl_Position = see(r); }`;
const BOX_F = `${HEAD}in vec3 vL, vN, vC; flat in vec3 vH; flat in float vKind, vMore; in float vZ; ${FOG} uniform vec3 low, top; uniform float beat; out vec4 colour;
void main() {
  vec3 c, n = normalize(vN); float seen = near(vZ);
  if (vKind < 0.5) {                                                       // a building: rows of windows, some lit; the far ones (vMore) stand clear of the haze
    vec2 q = abs(n.x) > 0.5 ? vec2(vL.z, vL.y + vH.y) : vec2(vL.x, vL.y + vH.y), g = q / vec2(0.20, 0.26) * (vMore > 0.5 ? 0.62 : 1.0), i = floor(g), f = abs(fract(g) - 0.5); float pw = max(fwidth(g.x), fwidth(g.y)), fine = clamp(1.5 - pw * 1.8, 0.0, 1.0), id = vMore + vH.x * 37.0 + vH.y * 11.0, on = step(0.60, rnd(i + id)), pane = step(f.x, 0.30) * step(f.y, 0.28);
    vec3 warm = mix(vC, vec3(1.0, 0.72, 0.40), step(0.80, rnd(i.yx + id))); c = mix(low, top, 0.6) * 0.16 + vC * 0.025;
    if (abs(n.y) < 0.5) { c += warm * mix(0.13, on * pane * (0.35 + 0.65 * rnd(i + 4.0)), fine) * 1.0; float ex = vH.x - abs(vL.x), top_ = vH.y - vL.y; if (rnd(vec2(id, 2.0)) > 0.5) c += vC * tube(min(ex + step(0.5, abs(n.x)) * 9.0, top_), 0.035, fwidth(vL.x) + fwidth(vL.y)) * 0.8; c *= abs(n.x) > 0.5 ? 0.75 : 1.0; }
    if (vMore > 0.5) seen = 0.80 - 0.45 * exp(-(vL.y + vH.y) * 0.45);
  } else if (vKind < 1.5) {                                                // a slab in your lane: dark glass with a burning edge
    vec2 e = vH.xz - abs(vL.xz); float d = min(e.x, e.y), px = fwidth(vL.x) + fwidth(vL.z); vec3 hot = mix(vC, vec3(1.0), 0.28);
    if (n.y > 0.5) c = vec3(0.020, 0.024, 0.065) + low * 0.12 + vec3(0.05, 0.07, 0.14) * (0.5 + 0.5 * vL.z / vH.z) + vC * 0.05 + hot * tube(e.x, 0.018, fwidth(vL.x)) * vMore * 0.75 + hot * tube(vL.z + vH.z, 0.030, fwidth(vL.z)) * vMore + vC * exp(-d * 9.0) * 0.42;
    else { float y = abs(vL.y / vH.y + 0.15); c = mix(vec3(0.02, 0.02, 0.05) + vC * 0.30, mix(vC, vec3(1.0), 0.50 * smoothstep(0.30, 0.02, y)), smoothstep(0.62, 0.42, y)) * (n.z < -0.5 ? 1.0 : 0.6) * vMore; }
  } else if (vKind < 2.5) { c = mix(vC, vec3(1.0), 0.35) * vMore; }
  else if (vKind < 3.5) { float l = 0.42 + 0.34 * n.y * 0.5 + 0.30 * step(0.5, -n.z) + 0.16 * n.x; vec2 e = vH.xy - abs(vL.xy); c = vC * l + mix(vC, vec3(1.0), 0.3) * tube(min(e.y, 9.0), 0.016, fwidth(vL.y) + 1e-4) * step(0.5, -n.z) * 0.6; seen = sqrt(seen); }
  else if (vKind < 4.5) {                                                  // a spire of floors
    float y = (vL.y + vH.y), k = y / 0.34 * (vMore > 0.5 ? 0.22 : 1.0), f = abs(fract(k) - 0.5), pw = fwidth(k), fl = mix(0.35, smoothstep(0.30 + pw, 0.30, f), clamp(1.6 - pw * 2.0, 0.0, 1.0)); c = vec3(0.010, 0.045, 0.085) + vC * fl * 0.22 * (0.6 + 0.4 * n.x) + mix(vC, vec3(1.0), 0.5) * tube(abs(vL.x), 0.02 * vH.x, fwidth(vL.x)) * step(0.5, -n.z) * 1.1; seen = vMore > 0.5 ? 0.86 : 0.35 + 0.65 * seen;
  } else if (vKind > 5.5) {                                                // a painted house: windows, some with light, a door, a flat grey roof
    bool side = abs(n.x) > 0.5; vec2 q = side ? vec2(vL.z + vH.z, vL.y + vH.y) : vec2(vL.x + vH.x, vL.y + vH.y), g = vec2(q.x / 0.36, (2.0 * vH.y - q.y) / 0.52), i = floor(g), f = fract(g); float pw = max(fwidth(g.x), fwidth(g.y)), fine = clamp(1.5 - pw * 2.2, 0.0, 1.0), r = rnd(i + vMore), pane = step(0.24, f.x) * step(f.x, 0.76) * step(0.26, f.y) * step(f.y, 0.74), frame = step(0.17, f.x) * step(f.x, 0.83) * step(0.19, f.y) * step(f.y, 0.81);
    if (n.y > 0.5) c = vec3(0.12, 0.10, 0.13); else { c = vC * (side ? 0.30 : 0.42) * (0.82 + 0.18 * soft(q * 6.0 + vMore)) * (0.75 + 0.25 * q.y / vH.y * 0.5); vec3 lamp = r > 0.86 ? vec3(0.45, 0.80, 1.0) : vec3(1.0, 0.70, 0.32); c = mix(c, c * 0.45, (frame - pane) * fine); c = mix(c, r > 0.42 ? lamp * (0.75 + 0.2 * beat) : vec3(0.030, 0.020, 0.045), pane * fine); c += lamp * 0.10 * (1.0 - fine); c *= 1.0 - 0.5 * smoothstep(0.05, 0.0, 2.0 * vH.y - q.y); }
  } else { bool lamp = vMore > 0.5 ? n.z < -0.5 : n.z < -0.5; c = vec3(0.020, 0.022, 0.040) + low * 0.12 * max(0.0, n.y); vec2 q = abs(vL.xy) / vH.xy; if (lamp) c += mix(vC, vec3(1.0), vMore * 0.5) * step(q.y, 0.45) * step(q.x, 0.86) * mix(step(0.35, q.x), 1.0, vMore); else c += vC * tube(abs(vL.y), 0.012, fwidth(vL.y) + 1e-4) * 0.8; }
  colour = vec4(mix(fog, c, seen), 1.0);
}`;
const LINE_V = `${HEAD}in vec2 corner; in vec4 a, b; in vec3 tint; ${VIEW} uniform vec2 size; out vec2 vP; out vec3 vC; out float vLong, vWide, vZ;
void main() {
  vec3 u = a.xyz, v = b.xyz; if (u.z < 0.4 && v.z > 0.4) u = mix(v, u, (v.z - 0.4) / (v.z - u.z)); if (v.z < 0.4 && u.z > 0.4) v = mix(u, v, (u.z - 0.4) / (u.z - v.z));
  vec4 p = see(u), q = see(v); if (u.z < 0.39 || v.z < 0.39) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 s = p.xy / p.w * size * 0.5, e = q.xy / q.w * size * 0.5, d = e - s; float long_ = length(d); vec2 dir = long_ > 0.01 ? d / long_ : vec2(0.0, 1.0); vec4 o = corner.x < 0.5 ? p : q;
  float px = b.w / o.w * lens.x * size.x * 0.5, thin = min(1.0, px / 0.6); px = clamp(px, 0.6, 40.0); vWide = px; vec2 at = (corner.x < 0.5 ? s - dir * px : e + dir * px) + vec2(-dir.y, dir.x) * corner.y * (px + 1.0);
  vP = vec2(corner.x < 0.5 ? -px : long_ + px, corner.y * (px + 1.0)); vLong = long_; vC = tint * a.w * thin; vZ = o.w; gl_Position = vec4(at / size * 2.0 * o.w, o.z, o.w);
}`;
const LINE_F = `${HEAD}in vec2 vP; in vec3 vC; in float vLong, vWide, vZ; ${FOG} uniform float clear; out vec4 colour;
void main() { float d = length(vec2(vP.x - clamp(vP.x, 0.0, vLong), vP.y)), k = clamp(vWide - d + 0.5, 0.0, 1.0); colour = vec4(mix(vC, vec3(dot(vC, vec3(0.34))) * 1.5, 0.50 * smoothstep(0.7, 0.0, d / vWide)) * 1.15 * k * mix(near(vZ), 1.0, step(66.0, vZ)), 0.0); }`;
const CARD_V = `${HEAD}in vec2 corner; in vec3 mid; in vec3 how; in vec3 tint; ${VIEW} uniform float time; out vec2 vT; out vec3 vC; out float vZ, vKind; void main() { vT = corner; vC = tint; vZ = mid.z; vKind = how.z; float up = corner.y * 0.5 + 0.5, sway = how.z == 8.0 ? 0.22 : how.z == 33.0 || how.z == 29.0 || how.z == 31.0 ? 0.05 : how.z == 2.0 || how.z == 3.0 ? 0.025 : how.z == 10.0 ? -0.10 * (1.0 - up) : 0.0; gl_Position = see(mid + vec3(corner * how.xy + vec2(sin(time * 1.3 + mid.x * 2.0) * sway * up * how.y, 0.0), 0.0)); }`;
const CARD_F = `${HEAD}in vec2 vT; in vec3 vC; in float vZ, vKind; ${FOG} uniform sampler2D pics; out vec4 colour;
void main() { float n = near(vZ);
  if (vKind > 47.5) { float d = length(vT), g = max(0.0, 1.0 - d); colour = vec4(vC * (g * g * 0.55 + smoothstep(0.34, 0.16, d) * 0.7) * mix(n, 1.0, step(66.0, vZ)), 0.0); return; }
  vec4 t = texture(pics, (vec2(mod(vKind, 8.0), floor(vKind / 8.0)) + clamp(vec2(vT.x, -vT.y) * 0.5 + 0.5, 0.004, 0.996)) * vec2(0.125, 0.16666667)); if (t.a < 0.03) discard; if ((vKind > 13.5 && vKind < 15.5) || vKind == 26.0) n = max(n, 0.55); else if (vKind == 40.0 || vKind == 32.0 || (vKind > 19.5 && vKind < 22.5) || vKind == 39.0) n = max(n, 0.30); colour = vec4(mix(fog * t.a, t.rgb * vC, n), t.a); }`;
const HILL_V = `${HEAD}in vec2 at; uniform float deep, base, first, tall; uniform float levels[8]; ${VIEW} out vec2 vG; out vec3 vP;
float high(float x, float s) {
  if (tall > 2.2) { float e = abs(x) - 3.9 - 0.9 * sin(s * 0.17 + sign(x) * 2.0) - 0.45 * sin(s * 0.43 + x * 0.2), k = 0.85 + 0.25 * sin(s * 0.09 + sign(x)); return (smoothstep(0.0, 0.45, e) * 1.7 + smoothstep(1.7, 2.2, e) * 1.9 + smoothstep(4.4, 5.2, e) * 2.8 + smoothstep(8.5, 9.5, e) * 3.2 + 0.05 * max(e, 0.0)) * k + 0.02; }      // the canyon: steps of rock
  float a = abs(x), h = 2.4 + 2.3 * sin(s * 0.105 + x * 0.21) + 1.5 * sin(s * 0.231 - x * 0.37 + 2.0) + 0.9 * sin(s * 0.47 + a * 0.6), l = levels[int(clamp((a - 3.0) * 0.32, 0.0, 7.0))]; return max(0.0, h) * smoothstep(2.6, 11.0, a) * (0.62 + 0.75 * l * step(tall, 1.01)) * tall + 0.02; }
void main() { float side = at.x < 0.0 ? -1.0 : 1.0, u = abs(at.x) - 1.0, x = side * (2.35 + u * 0.95 + u * u * 0.05), s = (at.y + first) * 1.7; vP = vec3(x, high(x, s + base), s + deep); vG = vec2(u, at.y + mod(floor(base / 1.7), 512.0)); gl_Position = see(vP); }`;
const HILL_F = `${HEAD}in vec2 vG; in vec3 vP; ${FOG} uniform vec2 span; uniform vec3 grid; uniform float beat, tall; out vec4 colour;
void main() { if (vP.z < span.x || vP.z > span.y) discard;
  if (tall > 2.2) { vec3 n = normalize(cross(dFdx(vP), dFdy(vP))); if (n.y < 0.0) n = -n; float along = vG.y * 1.7, day = max(0.0, dot(n, normalize(vec3(0.55, 0.45, -0.60)))), bed = vP.y * 2.6 + 0.35 * sin(along * 0.21) + 0.25 * soft(vec2(along * 0.5, vP.x)), a = soft(vec2(floor(bed * 1.0) * 3.7, 1.0)), b = soft(vec2(bed * 3.3, along * 0.06)), grain = soft(vec2(along * 1.3 + vP.x * 2.0, vP.y * 5.0)); vec3 c = mix(vec3(0.30, 0.085, 0.060), vec3(0.62, 0.27, 0.14), a * 0.6 + b * 0.4); c = mix(c, vec3(0.70, 0.46, 0.30), step(0.80, a) * 0.6) * (0.78 + 0.32 * grain) * (0.34 + 0.85 * day + 0.10 * n.y); c *= 1.0 - 0.35 * smoothstep(0.12, 0.0, fract(bed)); colour = vec4(mix(fog, c, near(vP.z)), 1.0); return; }
  if (tall > 1.01) { vec3 n = normalize(cross(dFdx(vP), dFdy(vP))); if (n.y < 0.0) n = -n; float day = max(0.0, dot(n, normalize(vec3(0.45, 0.65, -0.55)))), grain = 0.5 + 0.25 * sin(vP.x * 5.3 + sin(vG.y * 4.1) * 2.0) + 0.25 * sin(vG.y * 7.7 + vP.x * 2.1), snow = smoothstep(0.35, 0.75, n.y + 0.09 * (vP.y - 2.0) + 0.10 * grain); vec3 c = mix(vec3(0.030, 0.055, 0.085) * (0.6 + 0.8 * grain * 0.5), vec3(0.50, 0.72, 0.88), snow) * (0.16 + 0.75 * day) + grid * 0.05 * snow; vec2 g = abs(fract(vG + 0.5) - 0.5), w = fwidth(vG) + 1e-5; c += grid * max(tube(g.y, 0.012, w.y), 0.0) * 0.10; colour = vec4(mix(fog, c, near(vP.z)), 1.0); return; } vec2 f = abs(fract(vG + 0.5) - 0.5), p = fwidth(vG) + 1e-5; float l = max(tube(f.x, 0.022, p.x), tube(f.y, 0.022, p.y)), fine = clamp(1.4 - max(p.x, p.y) * 1.6, 0.0, 1.0), node = smoothstep(0.10, 0.03, length(f)) * fine, h = clamp(vP.y / 5.5, 0.0, 1.0);
  vec3 a = mix(grid, vec3(0.95, 0.35, 1.0), h); vec3 c = vec3(0.012, 0.010, 0.040) + a * 0.05 * h + mix(a, vec3(1.0), 0.22) * mix(0.16, l, fine) * (0.85 + 0.55 * h) + a * (exp(-min(f.x, f.y) * 16.0) * 0.13 * fine) + vec3(1.0, 0.55, 0.75) * node * (0.5 + 0.5 * beat); colour = vec4(mix(fog, c, near(vP.z)), 1.0); }`;
const TUBE_V = `${HEAD}in vec3 at; in vec2 round_; uniform float deep, base; ${VIEW} out vec3 vP; out vec2 vS; flat out float vWall; void main() { vP = at; vS = vec2(at.z - deep + base, round_.x); vWall = round_.y; gl_Position = see(at); }`;
const TUBE_F = `${HEAD}in vec3 vP; in vec2 vS; flat in float vWall; ${FOG} uniform vec2 span; uniform float levels[8]; uniform float beat, bar, glass; uniform vec3 glow; out vec4 colour;
void main() {
  if (vP.z < span.x || vP.z > span.y) discard; float s = vS.x, u = vS.y, n = near(vP.z), rib = abs(fract(s / 4.8 + 0.5) - 0.5) * 4.8, ps = fwidth(s) + 1e-5, pu = fwidth(u) + 1e-5; vec3 c;
  vec2 g = vec2(s / 1.6, u * 3.0), i = floor(g), f = fract(g); float own = rnd(i + vec2(3.0, vWall * 17.0)), mood = rnd(i + vec2(bar, vWall * 5.0)), level = levels[int(clamp(u * 7.99, 0.0, 7.0))];
  if (glass > 0.5) { float seam = max(tube(min(f.x, 1.0 - f.x), 0.010, ps / 1.6), tube(min(f.y, 1.0 - f.y), 0.012, pu * 3.0)), streak = smoothstep(0.30, 0.0, abs(fract(s * 0.11 + u * 0.6 + vWall * 0.3) - 0.5)) * 0.10, rim = smoothstep(0.17, 0.14, rib); vec3 gold = vec3(1.0, 0.70, 0.26); vec3 l = glow * (0.05 + streak + 0.24 * level * smoothstep(0.75, 0.0, abs(f.y - 0.5))) + glow * seam * 0.35 + gold * rim * (0.22 + 0.25 * f.y) + mix(gold, vec3(1.0), 0.4) * tube(abs(rib - 0.16), 0.016, ps) * (0.9 + 0.4 * beat); colour = vec4(l * n, clamp(0.08 + rim * 0.9, 0.0, 1.0) * n); return; }
  c = mix(vec3(0.040, 0.018, 0.070), vec3(0.11, 0.035, 0.13), own) * (0.6 + 0.6 * f.y); float seam = max(tube(min(f.x, 1.0 - f.x), 0.012, ps / 1.6), tube(min(f.y, 1.0 - f.y), 0.015, pu * 3.0)); c *= 1.0 - 0.6 * seam;
  if (own > 0.46) {                                                        // a panel of small lamps, one half red and one half blue; brighter where the music is
    vec2 q = f * vec2(10.0, 8.0), d = abs(fract(q) - 0.5); float pw = max(ps * 6.25, pu * 24.0), fine = clamp(1.5 - pw * 1.6, 0.0, 1.0), dot_ = smoothstep(0.34 + pw * 0.5, 0.34 - pw * 0.5, max(d.x, d.y)), in_ = step(0.04, f.x) * step(f.x, 0.96) * step(0.05, f.y) * step(f.y, 0.95); vec3 lamp = (own > 0.73 ? f.x : 1.0 - f.x) > 0.5 ? vec3(1.0, 0.16, 0.36) : vec3(0.26, 0.42, 1.0);
    c += mix(lamp, vec3(1.0), 0.28 * dot_ * fine) * mix(0.42, dot_, fine) * in_ * (0.30 + 1.0 * level);
  }
  vec3 steel = vec3(0.17, 0.06, 0.30); c = mix(c, steel * (0.8 + 0.5 * beat), smoothstep(0.24, 0.20, rib)); c += vec3(0.95, 0.55, 1.0) * tube(abs(rib - 0.23), 0.012, ps) * 0.7; c += vec3(1.0, 0.55, 0.12) * tube(u < 0.5 && vWall < 0.5 ? u : 9.0, 0.02, pu) * 1.0;
  colour = vec4(mix(fog, c, n), 1.0);
}`;
const CAR_V = `${HEAD}in vec3 at, normal; in vec3 skin; uniform vec4 car, pose; ${VIEW} out vec3 vN, vP; out vec2 vT; flat out int vM;
void main() { vec3 p = at; float c = cos(pose.y), s = sin(pose.y); p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c); vec3 n = normal; n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c); c = cos(pose.x); s = sin(pose.x); p.z -= 2.1; p.xz = vec2(p.x * c + p.z * s, p.z * c - p.x * s); p.z += 2.1; n.xz = vec2(n.x * c + n.z * s, n.z * c - n.x * s); vN = n; vP = p * car.w + car.xyz; vT = skin.xy; vM = int(skin.z); gl_Position = see(vP); }`;
const CAR_F = `${HEAD}in vec3 vN, vP; in vec2 vT; flat in int vM; uniform vec4 lens, eye; uniform vec3 low, top, glow, rail, lane; uniform vec4 pose; uniform sampler2D plate; uniform float beat; out vec4 colour;
vec3 world(vec3 r) { vec3 c = mix(low, top, smoothstep(0.0, 0.6, r.y)); c += glow * exp(-abs(r.y) * 5.0) * 0.55 * smoothstep(-0.2, 1.0, r.z); if (r.y < 0.0) c = mix(c * 0.4, lane * 0.25, smoothstep(0.0, -0.6, r.y)); c += rail * smoothstep(0.55, 0.9, abs(r.x)) * exp(-abs(r.y - 0.05) * 6.0) * 0.8; return c; }
void main() {
  vec3 v = normalize(vP - vec3(eye.x, eye.y, 0.0)), n = normalize(vN); if (dot(n, v) > 0.0) n = -n; vec3 r = reflect(v, n); float edge = pow(1.0 - abs(dot(n, v)), 3.0); vec3 c;
  if (vM == 0) { vec3 steel = vec3(0.36, 0.38, 0.45); float brush = 0.94 + 0.06 * rnd(floor(vec2(vT.x * 160.0, vT.y * 3.0))); c = (steel * (0.16 + 0.30 * max(0.0, n.y)) + world(r) * steel * 2.1 * (0.75 + edge) + world(vec3(n.x, abs(n.y), n.z)) * 0.16) * brush; }
  else if (vM == 1) c = vec3(0.012, 0.011, 0.018) + world(r) * 0.07 * (1.0 + 3.0 * edge);
  else if (vM == 2) c = vec3(0.008, 0.008, 0.018) + world(r) * (0.22 + 0.7 * edge);
  else if (vM == 3) {                                                      // the back: two big lamps made of squares, black around them
    float a = abs(vT.x - 0.5) * 2.0; c = vec3(0.012, 0.010, 0.016) + world(r) * 0.05; vec2 q = vec2((a - 0.40) / 0.56, (vT.y - 0.20) / 0.62);
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) { vec2 g = q * vec2(4.0, 3.0), f = abs(fract(g) - 0.5), pw = fwidth(g) + 1e-4; float cell = floor(g.x), in_ = clamp((0.43 - f.x) / pw.x + 0.5, 0.0, 1.0) * clamp((0.41 - f.y) / pw.y + 0.5, 0.0, 1.0); vec3 l = cell > 2.5 ? vec3(1.0, 0.52, 0.06) : cell < 0.5 ? vec3(0.95, 0.72, 0.68) : vec3(1.0, 0.07, 0.10); c = mix(vec3(0.05, 0.0, 0.0), l * (cell < 0.5 ? 0.30 : 0.88 + 0.22 * beat) * (0.72 + 0.5 * exp(-dot(f, f) * 9.0)), in_); }
  } else if (vM == 4) { float k = vT.y * 7.0, f = fract(k), p = fwidth(k); c = mix(vec3(0.010, 0.010, 0.016), vec3(0.30, 0.32, 0.38) * 0.5 + world(vec3(r.x, abs(r.y) + 0.2, r.z)) * 0.55, smoothstep(0.42 - p, 0.42 + p, f) * smoothstep(1.0, 1.0 - p * 1.5, f)); }
  else if (vM == 5) { float t = texture(plate, vec2(vT.x, 1.0 - vT.y)).r; c = mix(vec3(0.62, 0.62, 0.68), vec3(0.03, 0.02, 0.08), t); }
  else if (vM == 6) { float d = length(vT - 0.5) * 2.0; c = vec3(0.012) + lane * smoothstep(0.10, 0.02, abs(d - 0.66)) * 0.9; }
  else if (vM == 7) { float d = length(vT - 0.5) * 2.0; if (d > 1.0) discard; c = mix(vec3(0.02, 0.012, 0.01) + vec3(1.0, 0.35, 0.08) * 0.35 * beat, vec3(0.62) * (0.4 + 0.6 * vT.y) + world(r) * 0.3, smoothstep(0.62, 0.72, d)); }
  else if (vM == 9) c = (vec3(0.070, 0.070, 0.085) + lane * 0.07 + vec3(0.12, 0.01, 0.01)) * (0.7 + 0.5 * step(0.5, fract(vT.x * 3.0)));
  else c = vec3(1.0, 0.16, 0.18) * (0.95 + 0.2 * beat);
  colour = vec4(c, 1.0) * pose.z;
}`;
/** the fractal sky at a place on the road: [the turn and stretch of one step, how far in]. A step further in is the same picture again, so it never ends */
const swirlAt = (pos) => { const r = 1.21, a = 2.262, deep = pos * 0.022, k = Math.floor((deep * Math.LN2) / Math.log(r)), size = 0.034 * 2 ** -deep * r ** k, turn = (a * k + pos * 0.004) % (2 * Math.PI); return [r * Math.cos(a), r * Math.sin(a), size * Math.cos(turn), size * Math.sin(turn)]; };
/** the car, a low wedge of steel from the eighties, in metres (its back at 0, its nose at 4.2): corners, which way they face, and what they are made of */
function carShape() {
  const out = [], put = (p, n, t, m) => out.push(...p, ...n, ...t, m), cross = (a, b, c) => { const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; return n.map((v) => v / l); };
  const quad = (a, b, c, d, m) => { const n = cross(a, b, d), T = [[0, 0], [1, 0], [1, 1], [0, 1]], P = [a, b, c, d]; for (const i of [0, 1, 2, 0, 2, 3]) put(P[i], n, T[i], m); };      // a b along the bottom, d c along the top
  const both = (a, b, c, d, m) => { const f = ([x, y, z]) => [-x, y, z]; quad(a, b, c, d, m); quad(f(a), f(b), f(c), f(d), m); };
  // along the car: z, half width and height at the bottom, at the crease, at the shoulder
  const S = [[0.00, 0.86, 0.34, 0.96, 0.62, 0.93, 0.90], [0.55, 0.92, 0.20, 1.00, 0.62, 0.95, 0.94], [1.60, 0.92, 0.18, 1.00, 0.60, 0.93, 0.93], [2.90, 0.92, 0.18, 0.99, 0.56, 0.90, 0.86], [3.75, 0.90, 0.22, 0.95, 0.50, 0.84, 0.70], [4.20, 0.82, 0.32, 0.86, 0.46, 0.76, 0.56]];
  for (let i = 0; i < S.length - 1; i++) { const a = S[i], b = S[i + 1]; both([a[1], a[2], a[0]], [b[1], b[2], b[0]], [b[3], b[4], b[0]], [a[3], a[4], a[0]], 1); both([a[3], a[4], a[0]], [b[3], b[4], b[0]], [b[5], b[6], b[0]], [a[5], a[6], a[0]], 0); quad([-a[5], a[6], a[0]], [a[5], a[6], a[0]], [b[5], b[6], b[0]], [-b[5], b[6], b[0]], 0); }
  // the cabin: louvres over the back window, roof, windscreen, side windows with steel over them
  const low = [[0.80, 0.94, 0.50], [0.84, 0.93, 1.6], [0.80, 0.86, 3.02]], up = [[0.60, 1.17, 1.55], [0.58, 1.16, 2.25]];
  quad([-0.62, 0.95, 0.42], [0.62, 0.95, 0.42], [0.52, 1.17, 1.55], [-0.52, 1.17, 1.55], 4); both([0.62, 0.95, 0.42], low[0], up[0], [0.52, 1.17, 1.55], 0); both(low[0], low[1], up[0], up[0], 0); both(low[1], [0.83, 0.90, 2.3], up[1], up[0], 2); both([0.83, 0.90, 2.3], low[2], up[1], up[1], 2);
  quad([-0.60, 1.17, 1.55], [0.60, 1.17, 1.55], [0.58, 1.16, 2.25], [-0.58, 1.16, 2.25], 0); quad([-0.58, 1.16, 2.25], [0.58, 1.16, 2.25], [0.80, 0.86, 3.02], [-0.80, 0.86, 3.02], 2);
  // the back: black, with the lamps; a steel lip over it, a line of light, the bumper, the plate, two pipes
  quad([-0.94, 0.50, -0.005], [0.94, 0.50, -0.005], [0.91, 0.84, -0.005], [-0.91, 0.84, -0.005], 3); quad([-0.93, 0.84, -0.03], [0.93, 0.84, -0.03], [0.93, 0.91, -0.02], [-0.93, 0.91, -0.02], 0); quad([-0.90, 0.852, -0.035], [0.90, 0.852, -0.035], [0.90, 0.872, -0.035], [-0.90, 0.872, -0.035], 8);
  quad([-0.96, 0.36, -0.09], [0.96, 0.36, -0.09], [0.96, 0.50, -0.09], [-0.96, 0.50, -0.09], 0); quad([-0.96, 0.50, -0.09], [0.96, 0.50, -0.09], [0.95, 0.51, 0], [-0.95, 0.51, 0], 0); both([0.96, 0.36, -0.09], [0.96, 0.36, 0.2], [0.98, 0.50, 0.2], [0.96, 0.50, -0.09], 0); quad([-0.70, 0.22, 0.02], [0.70, 0.22, 0.02], [0.92, 0.36, -0.05], [-0.92, 0.36, -0.05], 1);
  quad([-0.30, 0.55, -0.02], [0.30, 0.55, -0.02], [0.30, 0.73, -0.02], [-0.30, 0.73, -0.02], 5); both([0.46, 0.21, -0.10], [0.62, 0.21, -0.10], [0.62, 0.34, -0.10], [0.46, 0.34, -0.10], 7);
  quad([-0.90, 0.20, 0], [0.90, 0.20, 0], [0.90, 0.20, 4.1], [-0.90, 0.20, 4.1], 1);
  // the wheels: a tread you see from behind, and the disc on the outside
  for (const [z, r] of [[0.82, 0.35], [3.35, 0.33]]) for (let i = 0; i < 14; i++) { const p = (k, x) => [x, r + r * Math.sin((k / 14) * 6.2832), z + r * Math.cos((k / 14) * 6.2832)]; both(p(i, 0.72), p(i, 1.0), p(i + 1, 1.0), p(i + 1, 0.72), 9); for (const sd of [-1, 1]) { const n = [sd, 0, 0], c = [sd * 1.005, r, z], T = (k) => [0.5 + 0.5 * Math.cos((k / 14) * 6.2832), 0.5 + 0.5 * Math.sin((k / 14) * 6.2832)], q = (k) => { const v = p(k, 1.005); return [sd * v[0], v[1], v[2]]; }; put(c, n, [0.5, 0.5], 6); put(q(i), n, T(i), 6); put(q(i + 1), n, T(i + 1), 6); } }
  return new Float32Array(out);
}
/** { canvas, gl, draw(scene) -> the canvas }, or null where there is no WebGL2 */
export function makeDriveGL() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' }); if (!gl) return null;
  const glow = makeGlow(gl, canvas, 'drive'), P = { sky: [FULL_V, SKY_F], ground: [GROUND_V, GROUND_F], box: [BOX_V, BOX_F], line: [LINE_V, LINE_F], card: [CARD_V, CARD_F], hill: [HILL_V, HILL_F], tube: [TUBE_V, TUBE_F], car: [CAR_V, CAR_F] };
  if (!glow) return null; for (const k in P) { P[k] = program(gl, ...P[k], 'drive'); if (!P[k]) return null; }
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const attr = (q, name, size, stride, offset, each = 0) => { const l = gl.getAttribLocation(q.p, name); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, offset * 4); gl.vertexAttribDivisor(l, each); };
  const shape = (f) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); const r = f(); gl.bindVertexArray(null); return { v, ...r }; };
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), rod = new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]);
  const full = shape(() => { buffer(quad); attr(P.sky, 'at', 2, 2, 0); return {}; });
  const slices = []; for (let z = 0.8; z < 96; z += 0.35 + z * 0.045) slices.push(z); slices.push(100);
  const ground = shape(() => { const d = []; for (const z of slices) d.push(-70, z, 70, z); buffer(new Float32Array(d)); attr(P.ground, 'at', 2, 2, 0); return { n: d.length / 2 }; });
  const cube = []; for (const [n, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) cube.push(...n.map((x, i) => x + u[i] * a + v[i] * b), ...n);      // no back and no bottom: you never see them
  cube.push(...[[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [a, -1, b, 0, -1, 0]));                                                                                                       // but the bottom of a turning frame
  const boxes = shape(() => { buffer(new Float32Array(cube)); attr(P.box, 'at', 3, 6, 0); attr(P.box, 'normal', 3, 6, 3); const b = buffer(); attr(P.box, 'mid', 3, 12, 0, 1); attr(P.box, 'half_', 3, 12, 3, 1); attr(P.box, 'how', 2, 12, 6, 1); attr(P.box, 'tint', 4, 12, 8, 1); return { b, n: cube.length / 6 }; });
  const lines = shape(() => { buffer(rod); attr(P.line, 'corner', 2, 2, 0); const b = buffer(); attr(P.line, 'a', 4, 11, 0, 1); attr(P.line, 'b', 4, 11, 4, 1); attr(P.line, 'tint', 3, 11, 8, 1); return { b }; });
  const card = () => shape(() => { buffer(quad); attr(P.card, 'corner', 2, 2, 0); const b = buffer(); attr(P.card, 'mid', 3, 9, 0, 1); attr(P.card, 'how', 3, 9, 3, 1); attr(P.card, 'tint', 3, 9, 6, 1); return { b }; }), cards = card(), lights = card();
  const ROWS = 58, COLS = 19, hills = shape(() => { const d = []; for (const s of [-1, 1]) for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const a = s * (i + 1), b = s * (i + 2); d.push(a, j, b, j, a, j + 1, a, j + 1, b, j, b, j + 1); } buffer(new Float32Array(d)); attr(P.hill, 'at', 2, 2, 0); return { n: d.length / 2 }; });
  const tunnel = shape(() => { const C = [[-3.1, 0], [-3.1, 2.3], [0, 4.5], [3.1, 2.3], [3.1, 0]], d = []; for (let q = 0; q < 4; q++) for (let j = 0; j < slices.length - 1; j++) { const [a, b] = [C[q], C[q + 1]], roof = q === 1 || q === 2 ? 1 : 0, u = q < 2 ? [0, 1] : [1, 0], v = (c, z, k) => d.push(c[0], c[1], z, k, roof), z = slices[j], y = slices[j + 1]; v(a, z, u[0]); v(b, z, u[1]); v(a, y, u[0]); v(a, y, u[0]); v(b, z, u[1]); v(b, y, u[1]); } buffer(new Float32Array(d)); attr(P.tube, 'at', 3, 5, 0); attr(P.tube, 'round_', 2, 5, 3); return { n: d.length / 5 }; });
  const body = carShape(), car = shape(() => { buffer(body); attr(P.car, 'at', 3, 9, 0); attr(P.car, 'normal', 3, 9, 3); attr(P.car, 'skin', 3, 9, 6); return { n: body.length / 9 }; });
  const texture = (img) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const none = document.createElement('canvas'); none.width = none.height = 1; let make = pictures(gl.getParameter(gl.MAX_TEXTURE_SIZE)), pics = texture(none); const name = texture(plate());      // the trees and so on come after about half a second

  function draw(q) {
    const { most, smooth, mirror: wet } = q.level || LEVELS[0], small = Math.min(1, Math.sqrt((most * 1.01) / (q.w * q.h))), W = Math.round(q.w * small), H = Math.round(q.h * small); 
    const { sky, A, B } = q, base = Math.floor(q.pos / 163.2) * 163.2, fog = sky.low.map((v, i) => v + sky.glow[i] * 0.30), lens = [(2 * q.F) / q.w, (2 * q.F) / q.h, 1 - (2 * q.horizon) / q.h, 0], eye = [q.cam, q.eye, q.bend[0], q.bend[1]];
    const use = (p, set = {}) => { gl.useProgram(p.p); gl.uniform4fv(p.at('lens'), lens); gl.uniform4fv(p.at('eye'), eye); gl.uniform3fv(p.at('fog'), fog); gl.uniform1f(p.at('mirror'), 1); for (const k in set) { const v = set[k], l = p.at(k); if (l == null) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 2) gl.uniform2fv(l, v); else if (v.length === 3) gl.uniform3fv(l, v); else gl.uniform4fv(l, v); } };
    const load = (s, bag) => { if (bag.n) { gl.bindBuffer(gl.ARRAY_BUFFER, s.b); gl.bufferData(gl.ARRAY_BUFFER, bag.data.subarray(0, bag.n * bag.wide), gl.STREAM_DRAW); } }; load(boxes, q.boxes); load(lines, q.lines); load(cards, q.cards); load(lights, q.lights);
    glow.begin(W, H, smooth); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    use(P.sky, { size: [W, H], top: sky.top, low: sky.low, glow: sky.glow, mid: [W / 2, H - (q.horizon - q.bend[1] * 90 * q.F * 0.8) * small, q.F * small, -q.bend[0] * 90 * 0.75], stars: sky.stars, sun: sky.sun, planet: sky.planet, ring: sky.ring, cloud: sky.cloud, moon: sky.moon, fuji: sky.fuji, aurora: sky.aurora, rays: sky.rays, disc: sky.disc, wisps: sky.wisps, mesa: sky.mesa, woods: sky.woods, giant: sky.giant, dream: sky.dream, swirl: swirlAt(q.pos), time: q.time % 1000, beat: q.kick }); gl.bindVertexArray(full.v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.activeTexture(gl.TEXTURE0);
    if (make) { const c = make(pace.ms * 1.6); if (c) { gl.deleteTexture(pics); pics = texture(c); make = null; } }
    const add = () => { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }, solid = () => { gl.disable(gl.BLEND); gl.depthMask(true); };
    const pipe = (t, mirror, glass) => { use(P.tube, { mirror, deep: q.deep, base: q.pos - base, span: [t.a, t.b], beat: q.kick, bar: 0, glass, glow: sky.glow }); gl.uniform1fv(P.tube.at('levels'), q.levels); gl.bindVertexArray(tunnel.v); gl.drawArrays(gl.TRIANGLES, 0, tunnel.n); };
    // everything that stands on the ground, the right way up or upside down
    const things = (mirror) => {
      solid(); if (q.boxes.n) { use(P.box, { mirror, low: sky.low, top: sky.top, beat: q.kick }); gl.bindVertexArray(boxes.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, boxes.n, q.boxes.n); }
      for (const t of q.tubes) {
        if (t.name === 'hills' || t.name === 'peaks' || t.name === 'canyon') { use(P.hill, { mirror, deep: q.deep, grid: t.grid, span: [t.a, t.b], beat: q.kick, base: q.pos, tall: t.name === 'canyon' ? 2.5 : t.name === 'peaks' ? 1.9 : 1, first: -(q.pos / 1.7 - Math.floor(q.pos / 1.7)) - 1 }); gl.uniform1fv(P.hill.at('levels'), q.levels); gl.bindVertexArray(hills.v); gl.drawArrays(gl.TRIANGLES, 0, hills.n); }
        if (t.name === 'leds') pipe(t, mirror, 0);
      }
      if (q.cards.n) { add(); gl.depthMask(true); use(P.card, { mirror, time: q.time % 1000 }); gl.bindTexture(gl.TEXTURE_2D, pics); gl.uniform1i(P.card.at('pics'), 0); gl.bindVertexArray(cards.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, q.cards.n); }
      add(); for (const t of q.tubes) if (t.name === 'glass') pipe(t, mirror, 1);
      if (q.lines.n) { use(P.line, { mirror, size: [W, H] }); gl.bindVertexArray(lines.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, q.lines.n); } if (q.lights.n) { use(P.card, { mirror }); gl.bindVertexArray(lights.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, q.lights.n); }
    };
    const drive = (mirror) => { solid(); const c = q.car; if (c.dim < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } use(P.car, { mirror, car: [c.x, c.y, c.z, 0.42], pose: [c.yaw, c.roll, c.dim, 0], low: sky.low, top: sky.top, glow: sky.glow, rail: A.rail, lane: A.lane, beat: q.kick }); gl.bindTexture(gl.TEXTURE_2D, name); gl.uniform1i(P.car.at('plate'), 0); gl.bindVertexArray(car.v); gl.drawArrays(gl.TRIANGLES, 0, car.n); };
    if (wet) things(-1); drive(-1); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA); use(P.ground, { deep: q.deep, base: q.pos - base, cut: q.cut, kick: q.kick, time: q.time % 1000, loud: q.loud, glow: sky.glow, car: [q.car.x, q.car.z] });
    for (const k of ['lane', 'rail', 'grid']) gl.uniform3fv(P.ground.at(k), [...A[k], ...B[k]]); gl.uniform1iv(P.ground.at('kind'), [A.id, B.id]); gl.bindVertexArray(ground.v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, ground.n);
    things(1); drive(1);
    glow.finish(0.62, 0.72, q.hurt); return canvas;
  }
  return { canvas, gl, draw };
}
