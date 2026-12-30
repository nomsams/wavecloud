// The picture of the Night tunnel (js/nighttunnel.js), made by the graphics chip (WebGL2). Its walls belong to a ride: Tokyo, cherry trees in flower, the sea by Atlantis, a gorge under the northern lights, or space; the next ride
// comes towards you behind a white ring. What is bright glows (js/glow.js). Tokyo is a tube with a flat wet road in it, walls of steel, lit windows and screens, neon arches on the beat,
// neon signs with Japanese words that hang from the walls and face you, and the particles in the air. The walls are solid, so a bend hides what is behind it.
// One canvas of its own, at most about a million pixels, which the caller copies to the screen.

import { makeGlow, program } from './glow.js';
import { pictures } from './drivepics.js';
import { PLANET_F } from './planets.js';
import { LEVELS } from './pace.js';

const SIDES = 48, SLICES = 52, SIGNS = 144;
const HEAD = `#version 300 es
precision highp float; precision highp int;
`;
const VIEW = `uniform mat3 view; uniform vec4 lens;      // lens: x and y size, how far up the middle lies, near
vec4 see(vec3 p) { vec3 q = view * p; return vec4(q.x * lens.x, q.y * lens.y + lens.z * q.z, q.z * 1.002 - 0.1, q.z); }
`;
const WALL_V = `${HEAD}in vec2 at;                     // which slice, how far round (0 = the middle of the road, 1 = all the way round)
uniform vec4 mid[${SLICES}], rightw[${SLICES}], upw[${SLICES}];      // middle and radius; right and ring position (from "base"); up
uniform float corners, mirror, cut; uniform int ride[2];                // mirror: 1 for the picture in the wet road, everything upside down under it
${VIEW}
out float vS; out float vA; out vec2 vP; out float vR;
void main() {
  int k = int(at.x); float a = at.y * 6.2831853, n = 0.7853982, r = mix(1.0, cos(n * 0.5) / cos(mod(a, n) - n * 0.5), corners);
  vec2 p = vec2(sin(a) * 1.12, -cos(a)) * r; p.y = max(p.y, -0.62);
  int id = ride[rightw[k].w > cut + 0.01 ? 1 : 0]; float side = min(at.y, 1.0 - at.y);
  if (id > 0 && id != 4 && id != 15 && side > 0.1437) {                                 // an open ride: ground on both sides of the road, then the sky, far out
    float u = (side - 0.14358) / 0.35642, th = max(0.0, u - 0.34) / 0.66 * 1.5707963; p = u < 0.34 ? vec2(mix(0.878, 3.6, pow(u / 0.34, 1.3)), -0.62) : vec2(3.6 * cos(th), -0.62 + 4.0 * sin(th)); if (at.y > 0.5) p.x = -p.x; }
  float y = mix(p.y, -1.24 - p.y, mirror);
  vS = rightw[k].w; vA = at.y; vP = p; vR = mid[k].w;
  gl_Position = see(mid[k].xyz + (rightw[k].xyz * p.x + upw[k].xyz * y) * mid[k].w);
}`;
const WALL_F = `${HEAD}in float vS; in float vA; in vec2 vP; in float vR;
uniform vec3 pals[8], tone[2]; uniform vec4 row[12]; uniform int ride[2]; uniform vec2 from; uniform vec3 fog; uniform float here, base, time, drop, kick, flash, busy, mirror, cut; uniform float bands[16]; uniform sampler2D words;
out vec4 colour;                                                          // over the road the last number says how much of the mirror image shows
float rnd(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.77); }
// a neon tube: d how far from its middle, w half its width, px a pixel there
float tube(float d, float w, float px) { return clamp((w - d) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }
// the open rides. q: along the road and round the wall, in radii (0 at the top); x: how far to the side; u: 0 at the road, 0.34 where the ground ends, 1 at the top; w: how much a pixel is there
float net(vec2 z) { for (int i = 0; i < 3; i++) z += vec2(sin(z.y * 1.31 + time * 0.62 + float(i) * 1.7), cos(z.x * 1.17 - time * 0.55 + float(i))) * 0.62; return pow(1.0 - min(1.0, abs(sin(z.x) + cos(z.y)) * 0.62), 5.0); }
float starry(vec2 g, float w) { return step(0.90, rnd(floor(g))) * smoothstep(0.22 + w * 6.0, 0.05, length(fract(g) - 0.5)) * (0.4 + 0.6 * rnd(floor(g) + 5.0)); }
vec3 blossom(vec2 q, float x, float u, float w) {
  if (u < 0.34) { vec2 g = vec2(q.x, x) * 7.0, n = floor(g); float own = rnd(n), leaf = step(0.58, own) * smoothstep(0.34, 0.20, length((fract(g) - 0.5) * vec2(1.0, 1.6) + (own - 0.8) * 0.6)), fine = clamp(1.5 - w * 8.0, 0.0, 1.0); return mix(vec3(0.030, 0.026, 0.040), vec3(0.060, 0.032, 0.058), soft(q * 2.0)) + vec3(1.0, 0.48, 0.68) * mix(0.20, leaf * 0.62, fine); }
  float v = (u - 0.34) / 0.66; vec3 c = mix(vec3(0.62, 0.20, 0.36), vec3(0.055, 0.030, 0.140), smoothstep(0.0, 0.50, v)); c = mix(c, vec3(0.13, 0.045, 0.13), step(v, 0.05 + 0.05 * soft(vec2(q.x * 0.8, x > 0.0 ? 1.0 : 9.0)))); return c + vec3(1.0, 0.90, 0.95) * starry(q * 9.0, w) * smoothstep(0.2, 0.6, v) * 0.7;
}
vec3 water(vec2 q, float x, float u, float w, vec3 light) {
  if (u < 0.34) return vec3(0.022, 0.085, 0.110) * (0.7 + 0.5 * soft(q * vec2(1.0, 4.0))) + light * net(vec2(q.x, x) * 1.7) * 0.34;
  float v = (u - 0.34) / 0.66, a = soft(vec2(q.x * 0.7 + q.y * 0.3, time * 0.25)) * 0.6 + soft(vec2(q.x * 1.9 + q.y * 0.6, time * 0.33 + 4.0)) * 0.4; vec3 c = mix(vec3(0.006, 0.075, 0.120), vec3(0.020, 0.260, 0.340), smoothstep(0.0, 1.0, v)); c += light * pow(a, 3.2) * (0.15 + 0.9 * v) * 0.8 + light * net(q * 1.3) * smoothstep(0.55, 1.0, v) * 0.45;
  float weed = 0.06 + 0.20 * soft(vec2(q.x * 2.6, x > 0.0 ? 2.0 : 8.0)), blade = abs(fract(q.x * 3.0 + 0.25 * sin(v * 18.0 + time * 1.2)) - 0.5); return mix(c, vec3(0.012, 0.150, 0.150), smoothstep(0.24, 0.16, blade + v) * step(v, weed) * 0.8);
}
vec3 gorge(vec2 q, float x, float u, float w, float level, vec3 light) {
  if (u < 0.34) return vec3(0.27, 0.40, 0.52) * (0.62 + 0.30 * soft(q * vec2(1.6, 5.0)) + 0.12 * soft(vec2(q.x, x) * 14.0)) * (0.85 + 0.15 * sin(x * 3.0)) + light * 0.05;
  float v = (u - 0.34) / 0.66, sd = x > 0.0 ? 3.0 : 11.0, far = 0.20 + 0.26 * soft(vec2(q.x * 0.42, sd)) + 0.05 * soft(vec2(q.x * 1.9, sd)), close_ = 0.07 + 0.20 * soft(vec2(q.x * 0.8 + 5.0, sd + 4.0)) + 0.03 * soft(vec2(q.x * 4.0, sd));
  if (v < close_) { float rock = soft(q * vec2(3.0, 7.0)) * 0.6 + soft(q * 9.0) * 0.4; return mix(vec3(0.030, 0.055, 0.085), vec3(0.42, 0.58, 0.70), smoothstep(0.42, 0.62, rock + (v / close_ - 0.6) * 0.5)) * (0.55 + 0.45 * rock); }
  if (v < far) { float rock = soft(q * vec2(4.0, 9.0) + 7.0); return mix(vec3(0.040, 0.085, 0.130), vec3(0.24, 0.38, 0.50), smoothstep(0.40, 0.70, rock + (v - close_) / max(0.05, far - close_) - 0.5)) * 0.8; }
  vec3 c = mix(vec3(0.045, 0.15, 0.22), vec3(0.008, 0.018, 0.065), smoothstep(0.1, 0.8, v)), glow_ = vec3(0.0); c += vec3(0.85, 0.92, 1.0) * starry(q * 9.0, w) * 0.8;
  for (int i = 0; i < 3; i++) { float k = float(i), y = q.y + 0.50 * sin(q.x * 0.33 + k * 2.4 + time * 0.13) + 0.18 * sin(q.x * 1.1 - time * 0.2 + k) + (k - 1.0) * 0.75, fold = 0.30 + 0.70 * soft(vec2(q.x * 3.6 + k * 9.0, time * 0.4)); glow_ += mix(light, vec3(0.55, 0.22, 1.0), smoothstep(0.05, 0.75, y)) * smoothstep(-0.04, 0.06, y) * exp(-max(y, 0.0) * 3.0) * fold; } return c + glow_ * (0.42 + 0.45 * level);
}
// the later rides, all from one table (LAND, below): the ground (two colours), the sky at its foot and at the top, the land that stands against it, and how high that is, how rough, stars, northern lights
vec3 land(int k, bool next, vec2 q, float x, float u, float w, float level, vec3 light) {
  vec3 GA, GB, LO, HI, RC; vec4 m; if (next) { GA = row[6].rgb; GB = row[7].rgb; LO = row[8].rgb; HI = row[9].rgb; RC = row[10].rgb; m = row[11]; } else { GA = row[0].rgb; GB = row[1].rgb; LO = row[2].rgb; HI = row[3].rgb; RC = row[4].rgb; m = row[5]; }
  float sd = x > 0.0 ? 3.0 : 11.0, fine = clamp(1.4 - w * 9.0, 0.0, 1.0);
  if (u < 0.34) { float n = soft(q * vec2(1.4, 4.0) + sd) * 0.55 + mix(0.5, soft(vec2(q.x, x) * 9.0), fine) * 0.45; vec3 c = mix(GA, GB, n);
    if (k == 4) { vec2 g = vec2(q.x, x) * 5.0, i = floor(g); float r = rnd(i); c += mix(vec3(0.10, 0.85, 1.0), vec3(0.70, 0.25, 1.0), step(0.86, r)) * step(0.72, r) * smoothstep(0.34, 0.05, length(fract(g) - 0.5)) * clamp(1.4 - w * 5.0, 0.0, 1.0) * (0.35 + 0.5 * kick); }
    if (k == 6) { float a = soft(vec2(q.x, x) * 1.1 + 0.6 * soft(vec2(q.x, x) * 2.3)); c = mix(c, vec3(0.02, 0.22, 0.34), smoothstep(0.035 + w * 0.5, 0.008, abs(a - 0.5)) * 0.8); }
    if (k == 22) { float pool = smoothstep(0.42, 0.64, soft(vec2(q.x, x) * 1.6)); c = c * (0.6 + 0.6 * pool) + mix(vec3(1.0, 0.20, 0.66), vec3(0.10, 0.80, 1.0), soft(vec2(q.x * 0.6, sd))) * exp(-abs(abs(x) - 1.25) * 2.4) * (0.10 + 0.24 * pool); }
    if (k == 23) { vec2 g = abs(fract(vec2(q.x * 0.8, x * 2.0)) - 0.5); c += vec3(1.0, 0.20, 0.84) * (smoothstep(0.030 + w * 0.8, 0.010, 0.5 - max(g.x, g.y)) * 0.75 * clamp(1.3 - w * 6.0, 0.15, 1.0) + 0.05) * (0.8 + 0.4 * kick); }
    if (k == 25) { float a = soft(vec2(q.x, x) * 1.3 + 3.0), pool = smoothstep(0.62, 0.67, a); c = mix(c, vec3(0.05, 0.42, 0.10) * (0.4 + 0.5 * soft(q * 4.0 + time * 0.22) + 0.3 * kick), pool) + vec3(0.25, 1.0, 0.30) * smoothstep(0.035, 0.0, abs(a - 0.62)) * 0.22; }
    if (k == 27 && x < 0.0) { vec2 p = vec2(q.x * 0.8 + time * 0.35, x * 2.4); float a = soft(p + 0.9 * soft(p * 1.7 + time * 0.10)), b = 0.5 + 0.5 * sin(a * 21.0 + x * 3.0); c = mix(vec3(0.055, 0.019, 0.007), vec3(0.260, 0.108, 0.042), smoothstep(0.25, 0.95, b)) + vec3(0.60, 0.38, 0.22) * smoothstep(0.88, 1.0, b) * 0.25 * fine; }
    else if (k == 27 || k == 28 || k == 29) { vec2 p = vec2(q.x, x) * (k == 28 ? 4.5 : 8.0), i = floor(p), f = fract(p) - 0.5; float r = rnd(i), t = r * 6.2831853, e = w * (k == 28 ? 4.5 : 8.0); f += 0.2 * vec2(sin(r * 40.0), cos(r * 57.0)); f = vec2(f.x * cos(t) + f.y * sin(t), f.y * cos(t) - f.x * sin(t)); float d = k == 28 ? length(f) - 0.24 : length(vec2(max(abs(f.x) - 0.15, 0.0), f.y)) - 0.06; c = mix(c, (0.5 + 0.5 * cos(6.2831853 * (floor(rnd(i + 5.0) * 6.0) / 6.0 + vec3(0.0, 0.33, 0.67)))) * 0.8, smoothstep(e, -e, d) * step(k == 28 ? 0.35 : 0.62, r) * clamp(1.5 - e * 1.6, 0.0, 1.0)); }
    if (k == 30) { vec2 p = vec2(x * 2.6, q.x * 0.30); float row_ = floor(p.x), l = p.y + rnd(vec2(row_, 3.0)); c = mix(GA, GB, 0.45 * rnd(vec2(row_, floor(l))) + 0.55 * mix(0.5, soft(vec2(p.x * 9.0, q.x * 1.6)), fine)) * (1.0 - 0.6 * max(smoothstep(0.03 + w * 2.6, 0.0, 0.5 - abs(fract(p.x) - 0.5)), smoothstep(0.012 + w * 0.3, 0.0, 0.5 - abs(fract(l) - 0.5)))); }
    if (k == 31) { vec2 p = vec2(q.x, x) * 1.5 + 0.18 * vec2(sin(x * 3.0 + time * 0.5), sin(q.x * 1.3)), f = fract(p) - 0.5; float e = w * 1.5 + 1e-3, a = clamp(f.x / e + 0.5, 0.0, 1.0), b = clamp(f.y / e + 0.5, 0.0, 1.0); c = mix(GA, GB, mix(abs(a - b), 0.5, clamp(e * 2.5 - 0.3, 0.0, 1.0))); }
    if (k == 12) c *= 0.55 + 0.75 * smoothstep(0.10, 0.22, fract(u * 26.0));
    if (k == 20) { float a = soft(vec2(q.x, x) * 0.9), r = soft(vec2(q.x, x) * 1.5 + 0.7 * a), d = abs(r - 0.5); c += (vec3(1.0, 0.26, 0.04) * smoothstep(0.040 + w * 0.5, 0.004, d) + vec3(1.0, 0.7, 0.25) * smoothstep(0.014 + w * 0.5, 0.0, d) * 0.7 + vec3(0.8, 0.16, 0.02) * exp(-d * 22.0) * 0.28) * (0.75 + 0.5 * kick); }
    if (k == 13 || k == 17 || (k == 18 || k == 19) && x < 0.0) { float wave = sin(q.x * 3.1 + time * 1.1 + sin(x * 4.3 + time * 0.6) * 1.7) * sin(x * 7.3 - time * 0.7 + q.x * 0.6); c = LO * (k == 13 ? 0.34 : 0.16) + HI * 0.5 + LO * pow(max(0.0, wave), 4.0) * 0.55 * fine; }
    if (k == 7 || (k == 1 && x < 0.0)) { float wave = sin(q.x * 3.1 + time * 1.1 + sin(x * 4.3 + time * 0.6) * 1.7) * sin(x * 7.3 - time * 0.7 + q.x * 0.6); c += (k == 7 ? vec3(0.85, 0.40, 0.14) : vec3(0.45, 0.25, 0.40)) * pow(max(0.0, wave), 4.0) * 0.45 * fine; }
    return c; }
  float v = (u - 0.34) / 0.66; float n = soft(vec2(q.x * 0.45, sd)), ridge = k == 22 || k == 25 ? m.x * (0.30 + 0.70 * rnd(vec2(floor(q.x * 0.9), sd))) : k == 24 ? m.x * (0.15 + 0.85 * rnd(vec2(floor(q.x * 1.3), sd))) + m.y * soft(vec2(q.x * 9.0, sd)) : m.x * (0.35 + (k == 2 || k == 11 ? 0.55 * smoothstep(0.35, 0.42, n) + 0.45 * smoothstep(0.58, 0.64, n) : 1.1 * n)) + m.y * (soft(vec2(q.x * 3.4, sd + 2.0)) + 0.6 * soft(vec2(q.x * 9.0, sd + 5.0)));
  if (v < ridge) { float bed = v * 34.0 + 0.6 * soft(vec2(q.x * 0.7, sd)), a = soft(vec2(floor(bed) * 3.7, 1.0)), rock = soft(q * vec2(2.4, 9.0)); vec3 c = RC * (0.65 + 0.7 * rock); if (k == 2 || k == 0) c *= 0.70 + 0.75 * a - 0.25 * smoothstep(0.12, 0.0, fract(bed)); if (k == 5) c = mix(c, vec3(0.36, 0.37, 0.46), smoothstep(0.55, 0.8, rock)); if (k == 24) { vec2 g = vec2(q.x * 9.0, v * 70.0), i = floor(g); c *= 1.0 - 0.5 * step(0.35, rnd(i)) * step(max(abs(fract(g.x) - 0.5), abs(fract(g.y) - 0.5)), 0.32) * clamp(1.4 - w * 9.0, 0.0, 1.0); } if (k == 23) { float e = abs(v - ridge); c = vec3(0.020, 0.008, 0.055) + mix(light, vec3(1.0), 0.2) * smoothstep(0.010 + w * 0.2, 0.002, e) * 0.9 + light * exp(-e * 60.0) * 0.25 + vec3(0.35, 0.30, 1.0) * smoothstep(0.03 + w, 0.01, abs(fract(q.x * 2.2) - 0.5)) * 0.18; return c; }
    if (k == 1 || k == 22 || k == 25) { vec2 g = vec2(q.x * 7.0, v * 60.0), i = floor(g); c += (k == 22 ? mix(vec3(1.0, 0.26, 0.76), vec3(0.20, 0.82, 1.0), step(0.5, rnd(vec2(floor(q.x * 0.9), 7.0)))) * 1.25 : mix(vec3(1.0, 0.70, 0.32), vec3(0.45, 0.80, 1.0), step(0.85, rnd(i.yx)))) * step(0.66, rnd(i)) * step(max(abs(fract(g.x) - 0.5), abs(fract(g.y) - 0.5)), 0.26) * 0.6 * clamp(1.4 - w * 7.0, 0.0, 1.0); } return mix(c, LO, 0.25 * smoothstep(0.10, 0.0, v)); }
  vec3 c = mix(LO, HI, smoothstep(0.0, 0.62, v)); float cloud = soft(vec2(q.x * 0.35 + time * 0.02, q.y * 5.0)) * 0.6 + soft(vec2(q.x * 0.9, q.y * 13.0 + 7.0)) * 0.4; if (k != 6 && k != 7 && k != 8) c = mix(c, LO * 1.15, smoothstep(0.50, 0.85, cloud) * smoothstep(0.85, 0.25, v) * 0.45);
  c += vec3(0.88, 0.92, 1.0) * starry(q * 9.0, w) * m.z * smoothstep(0.12, 0.45, v) * 0.8; if (k == 3) c += light * pow(soft(vec2(q.x * 1.9, time * 0.2)), 3.0) * 0.22 * smoothstep(0.1, 0.7, v);
  if (m.w > 0.0) { vec3 g = vec3(0.0); for (int i = 0; i < 3; i++) { float j = float(i), y = q.y + 0.50 * sin(q.x * 0.33 + j * 2.4 + time * 0.13) + 0.18 * sin(q.x * 1.1 - time * 0.2 + j) + (j - 1.0) * 0.75, fold = 0.30 + 0.70 * soft(vec2(q.x * 3.6 + j * 9.0, time * 0.4)); g += mix(vec3(0.15, 0.95, 0.60), vec3(0.55, 0.22, 1.0), smoothstep(0.02, 0.55, y)) * smoothstep(-0.04, 0.06, y) * exp(-max(y, 0.0) * 3.0) * fold; } c += g * (0.32 + 0.35 * level) * m.w; }
  return c;
}
vec3 space(vec2 q, float w, float level, vec3 a, vec3 b) {
  float t = q.x * 0.45 - time * 0.35; vec3 c = vec3(0.012, 0.008, 0.035); float n = soft(vec2(t * 2.0, q.y * 1.4 + q.x * 0.22)) * 0.6 + soft(vec2(t * 4.3, q.y * 3.1 + 9.0 + q.x * 0.22)) * 0.4; c += a * smoothstep(0.40, 0.90, n) * 0.50 + b * smoothstep(0.48, 0.95, soft(vec2(t * 1.4 + 20.0, q.y * 2.0 - q.x * 0.15))) * 0.45;
  float arm = q.y * 0.4775 * 2.0 + q.x * 0.10 - time * 0.05, line = abs(fract(arm) - 0.5); c += mix(a, vec3(1.0), 0.5) * smoothstep(0.018 + w, 0.0, line) * (0.55 + 0.7 * level) + a * exp(-line * 16.0) * 0.22;
  for (int i = 0; i < 2; i++) { float lanes = i == 0 ? 26.0 : 61.0, k = floor(q.y * lanes / 6.2832), own = rnd(vec2(k, 3.0 + float(i))), z = fract(q.x * 0.10 + own * 7.0 + time * (0.35 + 0.5 * own)), e = abs(fract(q.y * lanes / 6.2832) - 0.5); c += mix(b, vec3(1.0), 0.65) * step(0.55, own) * smoothstep(0.55, 0.97, z) * smoothstep(1.0, 0.985, z) * smoothstep(0.22, 0.0, e) * (0.7 + 0.6 * drop); }
  return c;
}
// space with nothing in it but stars and thin clouds of light, also where the ground would be: it moves much slower than the road
vec3 deep(vec2 q, float x, float u, float w, vec3 a, vec3 b) {
  vec2 p = u < 0.34 ? vec2(q.x, x * 1.1 + 20.0) : q; float n = soft(p * vec2(0.5, 0.9) + 3.0) * 0.6 + soft(p * vec2(1.3, 2.1) + 9.0) * 0.4; vec3 c = vec3(0.007, 0.008, 0.028) + b * smoothstep(0.52, 0.92, n) * 0.20 + a * smoothstep(0.58, 0.95, soft(p * vec2(0.8, 1.3) + 30.0)) * 0.13;
  for (int i = 0; i < 2; i++) { vec2 g = p * (i == 0 ? 5.0 : 11.0), k = floor(g); float own = rnd(k + float(i) * 7.0); c += mix(vec3(1.0, 0.82, 0.62), vec3(0.75, 0.86, 1.0), rnd(k + 9.0)) * step(0.86, own) * smoothstep(0.10 + w * 3.0, 0.02, length(fract(g) - 0.2 - 0.6 * vec2(rnd(k + 2.0), rnd(k + 4.0)))) * (0.3 + 0.9 * rnd(k + 5.0)); } return c;
}
// a Julia set folded into a pattern that goes on all round and all along the wall, and slowly changes its shape; laid out like the Fractal zoom (js/fractalgl.js)
vec3 mandala(vec2 q, float w, float ahead, vec3 a, vec3 b, vec3 e) {
  vec2 p = vec2(abs(mod(q.x, 2.5) - 1.25), abs(mod(q.y, 2.0943951) - 1.0471976)), z = (p - vec2(0.10, 0.06)) * 1.12, c = vec2(-0.745 + 0.055 * sin(time * 0.17), 0.150 + 0.075 * cos(time * 0.13)); float d = w * 1.12, r = 0.0, trap = 9.0; int n = 0;
  for (; n < 26; n++) { d *= 2.0 * length(z); z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c; r = dot(z, z); trap = min(trap, r); if (r > 400.0) break; }
  if (n == 26) { float x = sqrt(trap) * 11.0 - time * 0.6, k = floor(x), l = min(fract(x), 1.0 - fract(x)), wx = fwidth(sqrt(trap)) * 11.0 + 1e-4; vec3 in_ = mix(b * 0.05, mix(e, a, 0.5 + 0.5 * sin(k * 1.3)) * (0.35 + 0.8 * bands[int(mod(k * 3.0, 16.0))]), 0.10 + 0.75 * clamp(1.2 - l / wx, 0.0, 1.0) * clamp(1.3 - wx * 3.0, 0.0, 1.0) + 0.25 * exp(-l * 8.0)); return mix(in_, mix(a, b, 0.5 + 0.5 * sin(ahead * 0.8 - time)) * 0.55, smoothstep(0.05, 0.8, d)); }
  float ln = 0.5 * log(r), nu = float(n) + 1.0 - log2(ln / 2.9957), slope = d / (sqrt(r) * ln * 0.693), f = fract(nu), th = atan(z.y, z.x) / 3.14159265, u = fract(th), k = floor(nu), side_ = floor(th), fine = clamp(1.25 - slope * 3.0, 0.0, 1.0), lev = bands[int(mod(k * 3.0 + side_ * 5.0 + 5.0, 16.0))], own = rnd(vec2(k, side_ + 3.0)), t = 0.5 + 0.5 * sin(nu * 0.55 - time * 0.9);
  vec3 l = mix(a, b, t), o = mix(b, e, t); float x = min(f, 1.0 - f) / max(slope, 1e-4), y = min(u, 1.0 - u) / max(slope * ln * 0.2206, 1e-4), edge = 0.72 / max(slope, 1e-4);
  vec3 v = l * (0.05 + 0.10 * f) + l * lev * lev * (0.12 + 0.50 * f) * step(0.35, own) * mix(0.4, 1.0, fine) + (mix(l, vec3(1.0), 0.25) * clamp(1.2 - x, 0.0, 1.0) * (0.75 + 0.6 * lev) + o * clamp(1.2 - y, 0.0, 1.0) * 0.5 + l * exp(-x * 0.2) * 0.16) * fine;
  return v + mix(o, vec3(1.0), 0.25) * exp(-edge * 0.8) * (0.62 + 0.25 * kick) + o * exp(-edge * 0.07) * 0.20;
}
void main() {
  int which = vS > cut ? 1 : 0, id = ride[which]; vec3 pal[4]; for (int i = 0; i < 4; i++) pal[i] = pals[which * 4 + i];
  float ahead = vS - here, side = vA < 0.5 ? vA : 1.0 - vA, hand = vA < 0.5 ? 1.0 : -1.0;      // side: 0 the middle of the road, 0.5 the top
  float ps = fwidth(vS) + 1e-5, near = exp(-max(ahead, 0.0) * 0.105);
  float n = floor(vS + 0.5), ds = abs(vS - n), ring = n + base, beat = mod(ring, 2.0) < 0.5 ? 1.0 : 0.0, bar = mod(ring, 8.0) < 0.5 ? 1.0 : 0.0;
  vec3 arch = bar > 0.5 ? mix(pal[1], vec3(1.0), 0.25) : mod(ring, 4.0) < 1.5 ? pal[0] : pal[1];
  bool road = side < 0.143575; float shine = 1.0;
  float level = bands[int(clamp(side * 2.0 * 16.0, 0.0, 15.0))];
  vec3 c = vec3(0.0);
  float px = fwidth(vP.x) + 1e-5;
  vec2 q = vec2((vS + from[which]) * 1.25, (vA - 0.5) * 6.2831853); float up = clamp((side - 0.144) / 0.356, 0.0, 1.0), pq = max(ps * 1.25, fwidth(vA) * 6.28);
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
    if (id == 1) { vec2 g = vec2(q.x, x) * 9.0, n = floor(g); float own = rnd(n + 3.0); c += vec3(1.0, 0.55, 0.74) * step(0.80, own) * smoothstep(0.32, 0.20, length((fract(g) - 0.5) * vec2(1.0, 1.7))) * 0.6 * clamp(1.4 - ps * 11.0, 0.0, 1.0) * near; }
    if (id == 2) { vec2 z = vec2(q.x, x * 1.2) * 1.8; for (int i = 0; i < 3; i++) z += vec2(sin(z.y * 1.31 + time * 0.62 + float(i) * 1.7), cos(z.x * 1.17 - time * 0.55 + float(i))) * 0.62; c += pal[0] * pow(1.0 - min(1.0, abs(sin(z.x) + cos(z.y)) * 0.62), 5.0) * 0.26; }
    if (id == 3 || id == 10 || id == 11) c = mix(c, vec3(0.34, 0.48, 0.60) * (0.7 + 0.5 * grain), smoothstep(0.62, 0.84, abs(x) + 0.10 * soft(q * 3.0)) * 0.75);
  } else if (id > 0) {
    float wo = max(pq, fwidth(vP.x)); c = id == 1 ? blossom(q, vP.x, up, wo) : id == 2 ? water(q, vP.x, up, wo, pal[0]) : id == 26 ? water(q, vP.x, up, wo, pal[0]) * vec3(0.30, 0.26, 0.34) : id == 3 ? gorge(q, vP.x, up, wo, level, pal[0]) : id == 15 ? mandala(q, max(pq, 1e-4), ahead, pal[0], pal[1], pal[2]) : id == 31 ? deep(vec2((vS - here) * 1.25 + (here + from[which]) * 0.10, q.y), vP.x, up, wo, pal[0], pal[2]) : id > 4 ? land(id - 5, which == 1, q, vP.x, up, wo, level, pal[0]) : space(q, pq, level, pal[0], pal[1]);
    bool shut = id == 4 || id == 15; c *= tone[which]; float e = shut ? abs(side - 0.150) * 6.3 : abs(abs(vP.x) - 0.925) + max(0.0, vP.y + 0.61) * 9.0, pe = shut ? fwidth(side) * 6.3 + 1e-5 : fwidth(vP.x) + 1e-5; c += mix(pal[id == 2 ? 1 : 0], vec3(1.0), 0.30) * tube(e, 0.020, pe) + pal[id == 2 ? 1 : 0] * exp(-e * 9.0) * (0.24 + 0.15 * kick);
    float power = (0.55 + 0.45 * bar) * (0.75 + 0.4 * level + 0.35 * kick * near) * mix(0.55, 1.0, smoothstep(0.2, 2.6, ahead)) * beat;
    if (shut) c += mix(arch, vec3(1.0), 0.5) * tube(ds, 0.016 + 0.014 * bar, ps) * power * 1.1 + arch * exp(-ds * 8.0) * 0.20 * power;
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
      vec2 t = vec2(hand > 0.0 ? in_.x : 1.0 - in_.x, 1.0 - in_.y); float ink = texture(words, vec2(t.x * 0.125 + floor(own * 7.99) * 0.125, t.y * 0.11 + 0.13)).r;
      c += lamp * (0.10 + 0.9 * ink) * 0.55 * step(0.06, min(t.x, 1.0 - t.x));
    } else if (kind > 0.93) { c += lamp * (tube(abs(in_.y - 0.5), 0.05, pa) + 0.35 * exp(-abs(in_.y - 0.5) * 9.0)) * 0.8; }
    if (up < 6.0 && kind > 0.74 && kind < 0.93) { vec2 g = in_ * vec2(9.0, 7.0), wi = floor(g), f = abs(fract(g) - 0.5); float on = step(0.72, rnd(wi + cell * 5.0)); c += mix(lamp, pal[3], step(0.6, rnd(wi.yx + cell))) * mix(0.09, on * step(max(f.x, f.y), 0.30), clamp(1.4 - max(ps * 18.0, pa * 7.0), 0.0, 1.0)) * 0.55; }      // smaller, far-off flats
    // a train on the right-hand wall, as long as ten rings, faster than you
    if (hand > 0.0) { float tr = (side - 0.362) / 0.030, along = vS + base - time * 7.0, train = step(fract(along / 46.0), 0.30) * step(abs(tr), 1.0); vec2 v = vec2(fract(along * 1.6), tr); float pane = step(0.14, v.x) * step(v.x, 0.86) * step(-0.35, v.y) * step(v.y, 0.55), px2 = ps * 1.6; c = mix(c, vec3(0.05, 0.06, 0.10) + vec3(1.0, 0.86, 0.62) * mix(0.55, pane, clamp(1.4 - px2 * 2.5, 0.0, 1.0)) * 1.05 + pal[0] * step(0.78, abs(tr)) * 0.9, train); }                    // a strip of light
    // neon tubes all the way along: at the road, at shoulder height and under the roof. Light runs along them on the melody
    float e = min(abs(side - 0.150), min(abs(side - 0.315), abs(side - 0.440))), pe = fwidth(side) + 1e-5; vec3 rail = abs(side - 0.315) < 0.05 ? pal[2] : hand > 0.0 ? pal[0] : pal[1];
    float run = pow(0.5 + 0.5 * sin((vS * 0.7 - time * 1.5) * 6.2831853 * 0.25 + hand), 6.0);
    c += mix(rail, vec3(1.0), 0.35) * tube(e, 0.0028, pe) * (0.9 + 0.6 * run) + rail * exp(-e * 75.0) * (0.28 + 0.35 * run * (0.4 + flash) + 0.2 * kick);
    // the arches: one a half beat, those on the beat broad and bright, the first of a bar the brightest. They show the music: brighter where its band is loud
    float power = (0.35 + 0.55 * beat + 0.35 * bar) * (0.55 + 0.75 * level) * (1.0 + 0.7 * kick * near) * mix(0.42, 1.0, smoothstep(0.2, 2.6, ahead));      // softer when it goes past, so that nothing flashes
    c += mix(arch, vec3(1.0), 0.45 * (1.0 - mirror) * smoothstep(0.0, 2.5, ahead)) * tube(ds, 0.018 + 0.022 * beat + 0.02 * bar, ps) * min(1.6, power * 1.5) + arch * (exp(-ds * 13.0) * 0.6 + exp(-ds * 4.0) * 0.16) * power;
  }
  { float d = abs(vS - cut); c += vec3(1.0) * tube(d, 0.035, ps) * 0.9 + mix(pal[0], vec3(1.0), 0.4) * exp(-d * 6.0) * 0.5; }                                  // the ring where the next ride begins
  // the drop: light tears past along the walls
  if (drop > 0.01 && !road && id != 4) { float lane = floor(vA * 170.0), z = fract(vS * 0.13 + rnd(vec2(lane, 4.0)) + time * (0.5 + rnd(vec2(lane, 8.0)))); c += mix(pal[1], vec3(1.0), 0.3) * step(0.72, rnd(vec2(lane, 1.0))) * smoothstep(0.6, 1.0, z) * (1.0 - smoothstep(0.985, 1.0, z)) * pow(sin(fract(vA * 170.0) * 3.1415926), 2.0) * drop * (id > 4 ? 0.28 : 0.7) * smoothstep(0.3, 2.5, ahead); }
  c *= 1.0 + 0.25 * drop;
  c = mix(fog, c, near);
  c = c / (1.0 + 0.28 * max(c.r, max(c.g, c.b)));                            // bright light turns soft, not flat
  colour = vec4(c * 1.18, road ? shine : 1.0);
}`;
/** the colours of the later rides, from ride 5 on; see land() */
const LAND = [
  [[0.27, 0.15, 0.125, 0], [0.46, 0.28, 0.21, 0], [0.64, 0.33, 0.25, 0], [0.085, 0.13, 0.32, 0], [0.3, 0.15, 0.13, 0], [0.1, 0.02, 0, 0]],
  [[0.045, 0.03, 0.055, 0], [0.09, 0.06, 0.09, 0], [0.5, 0.17, 0.3, 0], [0.035, 0.035, 0.19, 0], [0.075, 0.045, 0.11, 0], [0.17, 0.02, 0.5, 0]],
  [[0.24, 0.08, 0.055, 0], [0.42, 0.165, 0.095, 0], [0.62, 0.26, 0.14, 0], [0.095, 0.085, 0.28, 0], [0.42, 0.15, 0.085, 0], [0.46, 0.05, 0, 0]],
  [[0.012, 0.045, 0.018, 0], [0.055, 0.14, 0.04, 0], [0.12, 0.29, 0.13, 0], [0.015, 0.07, 0.05, 0], [0.018, 0.07, 0.035, 0], [0.26, 0.09, 0, 0]],
  [[0.01, 0.026, 0.05, 0], [0.02, 0.08, 0.105, 0], [0.06, 0.19, 0.38, 0], [0.012, 0.02, 0.105, 0], [0.025, 0.06, 0.13, 0], [0.1, 0.06, 0.9, 0]],
  [[0.23, 0.25, 0.37, 0], [0.42, 0.41, 0.49, 0], [0.45, 0.36, 0.42, 0], [0.12, 0.15, 0.28, 0], [0.15, 0.15, 0.22, 0], [0.09, 0.05, 0, 0]],
  [[0.085, 0.17, 0.29, 0], [0.28, 0.37, 0.5, 0], [0.04, 0.12, 0.3, 0], [0.006, 0.012, 0.055, 0], [0.1, 0.2, 0.34, 0], [0.05, 0.02, 1.2, 0.8]],
  [[0.01, 0.012, 0.03, 0], [0.03, 0.026, 0.05, 0], [0.26, 0.105, 0.11, 0], [0.01, 0.01, 0.05, 0], [0.03, 0.018, 0.045, 0], [0.03, 0.02, 1, 0]],
  [[0.115, 0.082, 0.095, 0], [0.3, 0.21, 0.16, 0], [0.21, 0.145, 0.26, 0], [0.01, 0.018, 0.085, 0], [0.16, 0.11, 0.12, 0], [0.06, 0.01, 1.2, 0]],
  [[0.15, 0.072, 0.022, 0], [0.39, 0.205, 0.055, 0], [0.72, 0.27, 0.065, 0], [0.15, 0.055, 0.125, 0], [0.15, 0.055, 0.03, 0], [0.05, 0.03, 0, 0]],
  [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],      // the fractal has walls of its own
  [[0.150, 0.055, 0.050, 0], [0.320, 0.130, 0.095, 0], [0.200, 0.080, 0.090, 0], [0.014, 0.012, 0.050, 0], [0.300, 0.110, 0.080, 0], [0.55, 0.05, 1.2, 0]],
  [[0.035, 0.110, 0.030, 0], [0.150, 0.300, 0.075, 0], [0.360, 0.430, 0.400, 0], [0.080, 0.180, 0.320, 0], [0.060, 0.170, 0.095, 0], [0.42, 0.09, 0, 0]],
  [[0.050, 0.100, 0.055, 0], [0.150, 0.230, 0.090, 0], [0.560, 0.310, 0.390, 0], [0.110, 0.110, 0.330, 0], [0.130, 0.105, 0.190, 0], [0.05, 0.05, 0.2, 0]],
  [[0.160, 0.050, 0.022, 0], [0.440, 0.175, 0.050, 0], [0.560, 0.320, 0.210, 0], [0.110, 0.130, 0.280, 0], [0.270, 0.090, 0.055, 0], [0.34, 0.07, 0, 0]],
  [[0.085, 0.066, 0.066, 0], [0.220, 0.165, 0.135, 0], [0.340, 0.175, 0.245, 0], [0.024, 0.034, 0.150, 0], [0.085, 0.055, 0.095, 0], [0.12, 0.03, 0.7, 0]],
  [[0.012, 0.045, 0.025, 0], [0.055, 0.130, 0.050, 0], [0.070, 0.170, 0.150, 0], [0.008, 0.026, 0.060, 0], [0.016, 0.060, 0.045, 0], [0.18, 0.08, 1.2, 0]],
  [[0.045, 0.052, 0.034, 0], [0.165, 0.155, 0.080, 0], [0.460, 0.165, 0.290, 0], [0.034, 0.028, 0.150, 0], [0.080, 0.045, 0.100, 0], [0.07, 0.01, 0.9, 0]],
  [[0.035, 0.036, 0.062, 0], [0.095, 0.092, 0.135, 0], [0.200, 0.115, 0.250, 0], [0.014, 0.018, 0.085, 0], [0.045, 0.036, 0.085, 0], [0.09, 0.05, 0.7, 0]],
  [[0.330, 0.280, 0.360, 0], [0.560, 0.480, 0.560, 0], [0.620, 0.310, 0.320, 0], [0.095, 0.145, 0.400, 0], [0.230, 0.125, 0.190, 0], [0.08, 0.02, 0, 0]],
  [[0.018, 0.011, 0.016, 0], [0.080, 0.048, 0.055, 0], [0.270, 0.050, 0.026, 0], [0.026, 0.009, 0.018, 0], [0.042, 0.016, 0.022, 0], [0.30, 0.10, 0.3, 0]],
  [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],      // the deep sea is made of the same water as Atlantis
  [[0.016, 0.014, 0.034, 0], [0.036, 0.028, 0.062, 0], [0.230, 0.048, 0.330, 0], [0.014, 0.008, 0.055, 0], [0.026, 0.018, 0.055, 0], [0.62, 0, 0.3, 0]],
  [[0.020, 0.006, 0.050, 0], [0.034, 0.010, 0.070, 0], [0.520, 0.075, 0.480, 0], [0.034, 0.010, 0.130, 0], [0.030, 0.012, 0.075, 0], [0.24, 0.10, 0.9, 0]],
  [[0.165, 0.070, 0.030, 0], [0.380, 0.185, 0.080, 0], [0.720, 0.310, 0.090, 0], [0.270, 0.100, 0.034, 0], [0.240, 0.110, 0.060, 0], [0.30, 0.03, 0, 0]],
  [[0.030, 0.026, 0.028, 0], [0.085, 0.066, 0.058, 0], [0.260, 0.125, 0.056, 0], [0.020, 0.022, 0.028, 0], [0.040, 0.028, 0.030, 0], [0.24, 0, 0.1, 0]],
  [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],      // space has none
  [[0.060, 0.170, 0.110, 0], [0.190, 0.400, 0.230, 0], [0.460, 0.180, 0.270, 0], [0.085, 0.045, 0.165, 0], [0.170, 0.070, 0.045, 0], [0.16, 0.02, 0.4, 0]],
  [[0.200, 0.060, 0.220, 0], [0.420, 0.170, 0.420, 0], [0.430, 0.145, 0.470, 0], [0.060, 0.050, 0.260, 0], [0.230, 0.090, 0.300, 0], [0.13, 0.02, 0.7, 0]],
  [[0.250, 0.235, 0.340, 0], [0.500, 0.450, 0.560, 0], [0.190, 0.140, 0.320, 0], [0.016, 0.024, 0.105, 0], [0.210, 0.200, 0.320, 0], [0.16, 0.02, 0.9, 0]],
  [[0.105, 0.048, 0.024, 0], [0.265, 0.130, 0.062, 0], [0.170, 0.120, 0.260, 0], [0.026, 0.036, 0.140, 0], [0.070, 0.050, 0.120, 0], [0.06, 0, 0.9, 0]],
  [[0.030, 0.012, 0.070, 0], [0.330, 0.250, 0.430, 0], [0.170, 0.070, 0.340, 0], [0.024, 0.014, 0.105, 0], [0.060, 0.030, 0.130, 0], [0.18, 0.03, 0.8, 0]],
  [[0.170, 0.140, 0.320, 0], [0.480, 0.370, 0.540, 0], [0.480, 0.310, 0.520, 0], [0.070, 0.130, 0.420, 0], [0.360, 0.270, 0.450, 0], [0.14, 0.05, 0.25, 0]],
].map((r) => r.flat());
const SIGN_V = `${HEAD}in vec2 corner; in vec4 where, tilt, size, look;      // where: middle and distance; tilt: right (half width in w); size: up (half height in w); look: which word, colour, light, lying or standing
${VIEW}
out vec2 vC; flat out vec4 vLook; out float vFar; out vec2 vBig;
void main() { vC = corner; vLook = look; vFar = where.w; vBig = vec2(tilt.w, size.w); vec2 q = corner * (vBig + 0.10); gl_Position = see(where.xyz + tilt.xyz * q.x + size.xyz * q.y); }`;
const SIGN_F = `${HEAD}in vec2 vC; flat in vec4 vLook; in float vFar; in vec2 vBig;
uniform vec3 pals[8]; uniform float cut, here; uniform vec3 fog; uniform sampler2D words; out vec4 colour;
void main() {
  vec2 p = vC * (vBig + 0.10), o = abs(p) - vBig; float outside = length(max(o, 0.0)), inside = max(o.x, o.y), near = exp(-vFar * 0.105) * smoothstep(0.05, 0.6, vFar);
  int side_ = vFar + here > cut ? 4 : 0; vec3 a = pals[side_ + int(vLook.y)], b = pals[side_ + int(mod(vLook.y + 1.0, 2.0))]; float px = fwidth(p.x) + fwidth(p.y);
  if (inside > 0.0) { float halo = pow(max(0.0, 1.0 - outside / 0.10), 2.0); colour = vec4(a * halo * 0.42 * vLook.z * near, 0.0); return; }
  vec2 t = p / vBig * 0.5 + 0.5; t.y = 1.0 - t.y;
  t = vLook.w > 0.5 ? vec2((mod(vLook.x, 4.0) + t.x) * 0.25, 0.75 + t.y * 0.25 + step(3.5, vLook.x)) : vec2((mod(vLook.x, 8.0) + t.x) * 0.125, t.y * 0.75 + step(7.5, vLook.x)); t.y *= 0.5;
  float ink = texture(words, t).r, edge = clamp((0.012 - abs(inside + 0.022)) / px + 0.5, 0.0, 1.0);
  vec3 c = a * 0.07 + mix(a, vec3(1.0), smoothstep(0.65, 1.0, ink) * 0.75) * ink * 1.25 * vLook.z + mix(b, vec3(1.0), 0.3) * edge * vLook.z + b * exp(-abs(inside + 0.022) * 40.0) * 0.3;
  c = c / (1.0 + 0.28 * max(c.r, max(c.g, c.b))) * 1.18;
  float solid = 0.94 * smoothstep(0.05, 0.6, vFar);
  colour = vec4(mix(fog, c, exp(-vFar * 0.105)) * solid, solid);
}`;
const CARD_V = `${HEAD}in vec2 corner; in vec4 where, tilt, size, look;      // as for the signs; look: which picture (96 and up: a light, a hoop of light, a planet), colour
${VIEW}
uniform float time, open; uniform int part; out vec2 vC; flat out vec4 vLook; out float vFar;      // part 1: only the planets, 2: only the rest, 0: all; open: how far ahead the glass tube begins
void main() { bool ball = look.x > 97.5; if (part > 0 && ball != (part == 1)) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; } vC = corner; vLook = look; vFar = where.w; float up = corner.y * 0.5 + 0.5, sway = look.x == 8.0 ? 0.20 : look.x == 33.0 || look.x == 29.0 || look.x == 31.0 ? 0.05 : look.x == 2.0 || look.x == 3.0 ? 0.02 : 0.0; if (look.x == 10.0 || look.x == 71.0 || look.x == 64.0) { sway = -0.08; up = 1.0 - up; } gl_Position = see(where.xyz + tilt.xyz * (corner.x * tilt.w + sin(time * 1.3 + where.x * 2.0) * sway * up * size.w) + size.xyz * corner.y * size.w); if (ball && gl_Position.w > open) { vec4 e = gl_Position; float w = max(open, 0.06); gl_Position.z = (1.002 - 0.1 / w) * e.w; } }      // the tube's walls are of glass: they hide no planet; those of the ride before do`;
const CARD_F = `${HEAD}in vec2 vC; flat in vec4 vLook; in float vFar;
uniform vec3 fog; uniform sampler2D pics; uniform float time; out vec4 colour;
${PLANET_F}
void main() {
  float n = exp(-vFar * 0.105), here_ = smoothstep(0.10, 0.75, vFar); vec3 tint = vLook.yzw;
  if (vLook.x > 97.5) { vec4 v = planet(vC, int(vLook.x + 0.5) - 98, time) * tint.r * here_; if (v.a + v.r < 0.004) discard; colour = v; return; }
  if (vLook.x > 95.5) { float d = length(vC), l = vLook.x > 96.5 ? smoothstep(0.022 + fwidth(d), 0.010, abs(d - 0.94)) + 0.22 * exp(-abs(d - 0.94) * 22.0) * step(d, 1.0) * smoothstep(1.0, 0.97, d) : pow(max(0.0, 1.0 - d), 2.0) * 0.6; colour = vec4(tint * l * n * here_, 0.0); return; }
  vec4 t = texture(pics, (vec2(mod(vLook.x, 8.0), floor(vLook.x / 8.0)) + clamp(vec2(vC.x, -vC.y) * 0.5 + 0.5, 0.004, 0.996)) * vec2(0.125, 0.0833333)); if (t.a < 0.08) discard; colour = vec4(mix(fog * t.a, t.rgb * tint, n), t.a) * here_;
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
// the words of the other rides: two or so for each (blossom, night of blossom, festival, spring wind; Atlantis, the sea; snowy mountain; galaxy)
const TALL2 = ['桜', '夜桜', '春祭り', '春風', 'ΑΤΛΑΝΤΙΣ', 'ΘΑΛΑΣΣΑ', '雪山', '銀河'], WIDE2 = ['さくら通り', 'ΑΤΛΑΝΤΙΣ', '雪の峠', '銀河鉄道'], PLAIN_TALL2 = ['SAKURA', 'BLOOM', 'SPRING', 'PETAL', 'ATLANTIS', 'OCEAN', 'SNOW', 'GALAXY'], PLAIN_WIDE2 = ['SAKURA ST', 'ATLANTIS', 'SNOW PASS', 'GALAXY LINE'];
const WORDS = [[0, 8, 0, 4], [8, 4, 4, 1], [12, 2, 5, 1], [14, 1, 6, 1], [15, 1, 7, 1]];      // of each ride: its first standing word and how many, its first lying one and how many
/** the words of the signs on one sheet: eight standing ones, four lying ones. A device with no Japanese letters gets plain ones */
function wordSheet() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d', { willReadFrequently: true }), font = (px) => `900 ${px}px "Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP","Yu Gothic","Meiryo","MS Gothic",sans-serif`;
  const shape = (s) => { g.clearRect(0, 0, 80, 80); g.font = font(48); g.fillStyle = '#fff'; g.textBaseline = 'top'; g.fillText(s, 8, 8); return g.getImageData(0, 0, 80, 80).data.join(); }, there = shape('東') !== shape('ネ'), sheets = there ? [[TALL, WIDE], [TALL2, WIDE2]] : [[PLAIN_TALL, PLAIN_WIDE], [PLAIN_TALL2, PLAIN_WIDE2]];
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = '#fff';
  const put = (s, x, y) => { g.shadowBlur = 14; g.globalAlpha = 0.55; g.fillText(s, x, y); g.shadowBlur = 0; g.globalAlpha = 1; g.fillText(s, x, y); };
  for (const [tall, wide] of sheets) {
  tall.forEach((word, i) => { const letters = [...word], room = 344 / letters.length, px = Math.min(100, room * 0.98); g.font = font(px); letters.forEach((l, k) => { const x = i * 128 + 64, y = 20 + room * (k + 0.5); if (l === 'ー') { g.save(); g.translate(x, y); g.rotate(Math.PI / 2); put(l, 0, 0); g.restore(); } else put(l, x, y); }); });      // the long-vowel mark stands up in standing text
  wide.forEach((word, i) => { let px = 84; do { g.font = font(px); px -= 4; } while (g.measureText(word).width > 232 && px > 20); put(word, i * 256 + 128, 448); });
  g.translate(0, 512); }
  return c;
}

/** { canvas, gl, draw(scene) -> the canvas }, or null where there is no WebGL2 */
export function makeTunnel(hash) {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const glow = makeGlow(gl, canvas, 'night tunnel'), wall = program(gl, WALL_V, WALL_F, 'night tunnel'), sign = program(gl, SIGN_V, SIGN_F, 'night tunnel'), snow = program(gl, SNOW_V, SNOW_F, 'night tunnel'), card = program(gl, CARD_V, CARD_F, 'night tunnel');
  if (!glow || !wall || !sign || !snow || !card) return null;
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const attr = (q, name, size, stride, offset, each) => { const l = (q.spots ??= {})[name] ??= gl.getAttribLocation(q.p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, offset * 4); gl.vertexAttribDivisor(l, each); };
  // the tube: every slice joined to the next
  const EDGE = 0.14358, ROAD = 6;                                         // a corner exactly where the road meets the wall (0.62 down), six steps from the middle of the road to it
  const round = (i) => { const q = Math.min(i, SIDES - i), a = q <= ROAD ? (q / ROAD) * EDGE : EDGE + ((q - ROAD) / (SIDES / 2 - ROAD)) * (0.5 - EDGE); return i <= SIDES / 2 ? a : 1 - a; };
  const grid = [], piece = (from, to) => { for (let k = 0; k < SLICES - 1; k++) for (let i = from; i < to; i++) { const a = round((i + SIDES) % SIDES), b = i === -1 ? 1 : round((i + 1 + SIDES) % SIDES); grid.push(k, a, k + 1, a, k, b, k, b, k + 1, a, k + 1, b); } return grid.length / 2; };
  const walls = piece(ROAD, SIDES - ROAD), road = piece(-ROAD, ROAD) - walls;      // the walls first, then the road
  const wallAt = gl.createVertexArray(); gl.bindVertexArray(wallAt); buffer(new Float32Array(grid)); attr(wall, 'at', 2, 2, 0, 0);
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), rod = new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]);
  const signAt = gl.createVertexArray(); gl.bindVertexArray(signAt); buffer(quad); attr(sign, 'corner', 2, 2, 0, 0); const signs = buffer(); ['where', 'tilt', 'size', 'look'].forEach((n, i) => attr(sign, n, 4, 16, i * 4, 1));
  const snowAt = gl.createVertexArray(); gl.bindVertexArray(snowAt); buffer(rod); attr(snow, 'corner', 2, 2, 0, 0); const flakes = buffer(); attr(snow, 'a', 4, 11, 0, 1); attr(snow, 'b', 4, 11, 4, 1); attr(snow, 'tint', 3, 11, 8, 1);
  const cardAt = gl.createVertexArray(); gl.bindVertexArray(cardAt); buffer(quad); attr(card, 'corner', 2, 2, 0, 0); const cards = buffer(); ['where', 'tilt', 'size', 'look'].forEach((n, i) => attr(card, n, 4, 16, i * 4, 1)); let cardData = new Float32Array(16 * 800), pics = null, make = pictures(gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const sheet = (img) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }, words = sheet(wordSheet());
  const mid = new Float32Array(SLICES * 4), right = new Float32Array(SLICES * 4), up = new Float32Array(SLICES * 4), pals = new Float32Array(24), bands = new Float32Array(16), signData = new Float32Array(SIGNS * 16); let snowData = new Float32Array(0); const thin = [];

  function draw(q) {
    const { most, smooth, mirror: wet } = q.level || LEVELS[0], small = Math.min(1, Math.sqrt((most * 1.01) / (q.w * q.h))), W = Math.round(q.w * small), H = Math.round(q.h * small);
    const base = Math.floor(q.pos / 8) * 8, count = Math.min(SLICES, q.slices.length), fog = q.fog.map((v, i) => v + (i === 0 ? 0.02 * q.drop : i === 2 ? 0.01 * q.kick : 0)), cut = q.cut - base; glow.begin(W, H, smooth);
    for (let k = 0; k < SLICES; k++) { const j = Math.min(k, count - 1), s = q.slices[j]; mid.set(s.c, k * 4); mid[k * 4 + 3] = q.radius[j]; right.set(s.r, k * 4); right[k * 4 + 3] = s.s - base; up.set(s.u, k * 4); }
    [...q.pal, ...q.nextPal].forEach((c, i) => c.forEach((v, j) => { pals[i * 3 + j] = (v / 255) ** 1.25; }));
    for (let i = 0; i < 16; i++) bands[i] = q.bands[Math.min(q.bands.length - 1, Math.floor((i / 16) * q.bands.length * 0.9))] || 0;
    gl.clearColor(fog[0], fog[1], fog[2], 1); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const matrix = [0, 1, 2].flatMap((c) => q.view.map((row) => row[c])), lens = [(2 * q.lens) / q.w, (2 * q.lens) / q.h, 1 - 2 * q.middle, 0];
    const common = (p) => { gl.useProgram(p.p); gl.uniformMatrix3fv(p.at('view'), false, matrix); gl.uniform4fv(p.at('lens'), lens); gl.uniform3fv(p.at('pals'), pals); gl.uniform1f(p.at('cut'), cut); gl.uniform1f(p.at('here'), q.pos - base); gl.uniform3fv(p.at('fog'), fog); gl.uniform1i(p.at('words'), 0); };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, words); common(wall); gl.uniform1iv(wall.at('ride'), q.ride); gl.uniform2f(wall.at('from'), base - q.from[0], base - q.from[1]); gl.uniform3fv(wall.at('tone'), q.tone.flat()); gl.uniform4fv(wall.at('row'), q.ride.flatMap((r) => LAND[Math.min(LAND.length - 1, Math.max(0, r - 5))])); gl.uniform4fv(wall.at('mid'), mid); gl.uniform4fv(wall.at('rightw'), right); gl.uniform4fv(wall.at('upw'), up); gl.uniform1fv(wall.at('bands'), bands);
    for (const [k, v] of [['corners', q.busy * 0.85], ['here', q.pos - base], ['base', base], ['time', q.t % 1000], ['drop', q.drop], ['kick', q.kick], ['flash', q.flash], ['busy', q.busy]]) gl.uniform1f(wall.at(k), v);
    
    // what stands along the open rides, the far ones first; then the same upside down
    if (make) { const c = make(); if (c) { pics = sheet(c); make = null; gl.bindTexture(gl.TEXTURE_2D, words); } }      // a few pictures at a time, so nothing stops when the first open ride comes
    const count2 = pics ? q.things.length : 0; if (count2) { if (cardData.length < count2 * 32) cardData = new Float32Array(count2 * 40); for (let i = 0; i < count2; i++) { const o = q.things[i], e = q.slices[o.j], R = q.radius[o.j], far = Math.max(0, e.s - q.pos), d = cardData; for (let m = 0; m < 2; m++) { const y = m ? -1.24 - o.y : o.y, h = m ? -o.h : o.h, a = (i + m * count2) * 16; for (let k = 0; k < 3; k++) { d[a + k] = e.c[k] + (e.r[k] * o.x + e.u[k] * y) * R; d[a + 4 + k] = e.r[k]; d[a + 8 + k] = e.u[k]; d[a + 13 + k] = o.tint[k]; } d[a + 3] = far; d[a + 7] = o.w * R; d[a + 11] = h * R; d[a + 12] = o.kind; } } gl.bindBuffer(gl.ARRAY_BUFFER, cards); gl.bufferData(gl.ARRAY_BUFFER, cardData.subarray(0, count2 * 32), gl.STREAM_DRAW); }
    const glass = q.ride[0] === 31 ? 0 : q.ride[1] === 31 ? Math.hypot(...(q.slices.find((e) => e.s >= q.cut) || q.slices[q.slices.length - 1]).c) : -1;      // how far away the glass tube begins
    const stand = (first, part = 0) => { if (!count2) return; common(card); gl.uniform1i(card.at('part'), part); gl.uniform1f(card.at('open'), Math.max(0, glass)); gl.uniform1i(card.at('pics'), 0); gl.uniform1f(card.at('time'), q.t % 1000); gl.bindTexture(gl.TEXTURE_2D, pics); gl.bindVertexArray(cardAt); gl.bindBuffer(gl.ARRAY_BUFFER, cards); ['where', 'tilt', 'size', 'look'].forEach((name, i) => attr(card, name, 4, 16, i * 4 + first * 16, 1)); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count2); gl.depthMask(true); gl.disable(gl.BLEND); gl.bindTexture(gl.TEXTURE_2D, words); };
    // the signs, the far ones first; those of the mirror image after the others
    let n = 0;
    const flip = [], hang = (s, j, x, y, bw, bh, word, colour, lying) => { if (n >= SIGNS / 2) return; const R = q.radius[j], on = 0.8 + 0.35 * (s.s % 2 ? q.flash : q.kick), c = s.c.map((v, i) => v + (s.r[i] * x + s.u[i] * y) * R); signData.set([...c, Math.max(0, s.s - q.pos), ...s.r, bw * R, ...s.u, bh * R, word, colour, on, lying], n * 16); flip.push(s.u.map((v) => v * (-1.24 - 2 * y) * R)); n++; };
    for (let j = count - 1; j >= 0; j--) {
      const s = q.slices[j], r = s.s; if (!Number.isInteger(r) || r < q.pos + 0.05) continue;
      const id = q.ride[r > q.cut ? 1 : 0], words_ = id < WORDS.length, [t0, tn, w0, wn] = WORDS[words_ ? id : 0], every = id ? 16 : 8;      // only the first rides have signs
      if (words_ && ((r % every) + every) % every === 4) hang(s, j, 0, 0.74, 0.42, 0.105, w0 + Math.floor(hash(r + 60) * wn), hash(r + 61) < 0.5 ? 0 : 1, 1);
      for (const left of [0, 1]) if (words_ && hash(r * 2 + left + 200) < (id ? 0.16 : 0.42)) { const tall = 0.27 + 0.12 * hash(r + left * 50 + 300); hang(s, j, (left ? -1 : 1) * (0.83 + 0.05 * hash(r + 310)), 0.02 + 0.34 * hash(r * 3 + left + 320), tall * 0.36, tall, t0 + Math.floor(hash(r * 5 + left + 330) * tn), Math.min(3, Math.floor(hash(r * 7 + left + 340) * 3.5)), 0); }
    }
    const real = n; for (let i = 0; i < real; i++) { const o = i * 16, m = (i + real) * 16; signData.copyWithin(m, o, o + 16); const u = flip[i]; for (let k = 0; k < 3; k++) { signData[m + k] += u[k]; signData[m + 8 + k] *= -1; } }
    if (real) { gl.bindBuffer(gl.ARRAY_BUFFER, signs); gl.bufferData(gl.ARRAY_BUFFER, signData.subarray(0, real * 32), gl.STREAM_DRAW); }
    const tube = (mirror, first, many) => { gl.useProgram(wall.p); gl.uniform1f(wall.at('mirror'), mirror); gl.bindVertexArray(wallAt); gl.drawArrays(gl.TRIANGLES, first, many); };
    const boards = (first) => { if (!real) return; common(sign); gl.bindVertexArray(signAt); gl.bindBuffer(gl.ARRAY_BUFFER, signs); ['where', 'tilt', 'size', 'look'].forEach((name, i) => attr(sign, name, 4, 16, i * 4 + first * 16, 1)); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, real); gl.depthMask(true); gl.disable(gl.BLEND); };
    if (wet) {      // the mirror image shows only in the road: mark where that is, and leave the rest undrawn (it would be painted over)
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.ALWAYS, 1, 1); gl.stencilOp(gl.KEEP, gl.REPLACE, gl.REPLACE); gl.colorMask(false, false, false, false); gl.depthMask(false); tube(0, walls, road); gl.colorMask(true, true, true, true); gl.depthMask(true); gl.stencilFunc(gl.EQUAL, 1, 1); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      tube(1, 0, walls); stand(count2); boards(real); gl.disable(gl.STENCIL_TEST);
    }
                                        // upside down under the road first
    gl.clear(gl.DEPTH_BUFFER_BIT); tube(0, 0, walls); if (glass >= 0) stand(0, 1);                      // then the walls over it, and the road, which lets some of it through
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA); tube(0, walls, road); gl.disable(gl.BLEND);
    stand(0, glass < 0 ? 0 : 2); boards(0); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);

    // the air
    if (snowData.length < q.snow.length * 11) snowData = new Float32Array(q.snow.length * 11);
    const white = q.white - 0.25 * q.drop, thick = q.lens * small * (0.0052 - 0.0018 * Math.min(1, q.long));
    const shine = q.airPal.slice(0, 3).map((c) => c.map((v) => (v / 255) * (1 - white) + white)), bright = 0.46 + 0.14 * q.drop + 0.2 * q.flash; for (let i = 0; i < q.snow.length; i++) { const f = q.snow[i], c = shine[f.i % 3], o = i * 11, d = snowData; for (let k = 0; k < 3; k++) { d[o + k] = f.a[k]; d[o + 4 + k] = f.b[k]; d[o + 8 + k] = c[k]; } d[o + 3] = f.near * bright; d[o + 7] = thick * (thin[f.i] ??= 0.6 + 0.9 * hash(f.i + 21)); }
    common(snow); gl.uniform2f(snow.at('res'), W, H); gl.bindVertexArray(snowAt); gl.bindBuffer(gl.ARRAY_BUFFER, flakes); gl.bufferData(gl.ARRAY_BUFFER, snowData.subarray(0, q.snow.length * 11), gl.STREAM_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, q.snow.length);
    gl.bindVertexArray(null); glow.finish(0.50, 0.55, 0, 0.46);
    return canvas;
  }
  return { canvas, gl, draw };
}
