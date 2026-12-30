// The sun, the eight planets and their moons, painted by the graphics chip on a flat card that always faces you: for the glass road through space in Drive (js/drivegl.js) and in the Night tunnel (js/tunnelgl.js), and where they stand along it (plain numbers).
// PLANET_F is the piece of shader: vec4 planet(q, id, t): q the place on the card (-1..1), id one of BODIES, t the time; it gives the colour (already times how solid it is) and how solid.
import { LIGHT } from './drivepics.js';

export const BODIES = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'moon', 'io', 'europa', 'ganymede', 'callisto', 'titan', 'triton', 'phobos'];
/** the picture number of a body for the cards */
export const BODY = Object.fromEntries(BODIES.map((name, i) => [name, LIGHT + 2 + i]));
/** how big the ball is on its card (the rest is for rings and light) */
export const BALL = { sun: 0.5, saturn: 0.42, uranus: 0.56 }, ballOf = (name) => BALL[name] || 0.92;
/** the way out from the sun, in the proper order: how far along the road (0..1), how big (the real order of sizes, squeezed so that Mercury can be seen and Jupiter fits beside a road) and the best known moons [name, size against the planet's 1, how far out, how fast] */
export const JOURNEY = [
  { name: 'sun', label: 'The Sun', at: 0.05, size: 1.25, moons: [] },
  { name: 'mercury', label: 'Mercury', at: 0.15, size: 0.17, moons: [] },
  { name: 'venus', label: 'Venus', at: 0.25, size: 0.29, moons: [] },
  { name: 'earth', label: 'Earth', at: 0.35, size: 0.32, moons: [['moon', 0.27, 2.1, 0.5]] },
  { name: 'mars', label: 'Mars', at: 0.45, size: 0.23, moons: [['phobos', 0.11, 1.5, 1.3], ['phobos', 0.08, 2.2, 0.7]] },
  { name: 'jupiter', label: 'Jupiter', at: 0.60, size: 1.0, moons: [['io', 0.13, 1.35, 1.1], ['europa', 0.11, 1.62, 0.8], ['ganymede', 0.17, 1.95, 0.55], ['callisto', 0.15, 2.35, 0.35]] },
  { name: 'saturn', label: 'Saturn', at: 0.73, size: 0.80, moons: [['titan', 0.16, 2.75, 0.45], ['europa', 0.06, 2.45, 0.9]] },
  { name: 'uranus', label: 'Uranus', at: 0.84, size: 0.48, moons: [['triton', 0.10, 1.9, 0.7], ['callisto', 0.09, 2.3, 0.5]] },
  { name: 'neptune', label: 'Neptune', at: 0.94, size: 0.46, moons: [['triton', 0.15, 1.9, -0.6]] },
];

export const PLANET_F = `
float pr(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.77); }
float pn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pr(i), pr(i + vec2(1, 0)), f.x), mix(pr(i + vec2(0, 1)), pr(i + vec2(1, 1)), f.x), f.y); }
float pf(vec2 p) { return pn(p) * 0.52 + pn(p * 2.1 + 7.0) * 0.28 + pn(p * 4.3 + 3.0) * 0.20; }
vec4 planet(vec2 q, int id, float t) {
  float R = id == 0 ? 0.5 : id == 6 ? 0.42 : id == 7 ? 0.56 : 0.92, px = fwidth(q.x) + fwidth(q.y) + 1e-5, d = length(q);
  if (id == 0) {                                                           // the sun: grains of fire, a bright edge of light round it
    float edge = clamp((R - d) / px + 0.5, 0.0, 1.0), z = sqrt(max(0.0, 1.0 - d * d / (R * R))), g = pf(q * 9.0 + vec2(t * 0.10, 0.0)) * 0.6 + pf(q * 21.0 - vec2(0.0, t * 0.16)) * 0.4; vec3 c = mix(vec3(1.0, 0.36, 0.05), vec3(1.0, 0.86, 0.46), smoothstep(0.30, 0.68, g)) * (0.62 + 0.55 * z);
    float a = atan(q.y, q.x), out_ = max(0.0, d - R) / (1.0 - R), flame = exp(-out_ * 4.2) * (0.55 + 0.45 * pn(vec2(a * 5.0, t * 0.25 + d * 3.0))) * smoothstep(1.0, 0.6, d); return vec4(c * edge + vec3(1.0, 0.46, 0.12) * flame * 0.85 * (1.0 - edge), edge);
  }
  float tilt = id == 6 ? 0.42 : id == 7 ? 1.38 : id == 3 || id == 4 || id == 8 ? 0.42 : 0.06; if (id == 16) d *= 1.0 + 0.22 * sin(atan(q.y, q.x) * 3.0 + 1.0) + 0.10 * sin(atan(q.y, q.x) * 7.0);
  vec2 o = vec2(q.x * cos(tilt) + q.y * sin(tilt), q.y * cos(tilt) - q.x * sin(tilt)); float ball = clamp((R - d) / px + 0.5, 0.0, 1.0); vec2 b = o / R; float z = sqrt(max(0.0, 1.0 - min(1.0, dot(b, b)))), lat = asin(clamp(b.y, -1.0, 1.0)), lon = atan(b.x, max(z, 1e-3)), sun = dot(vec3(q / R, z), normalize(vec3(-0.62, 0.34, 0.70))), day = smoothstep(-0.12, 0.75, sun); vec2 m = vec2(lon + t * 0.05, lat); vec3 c = vec3(0.5), rim = vec3(0.0);
  if (id == 1 || id == 9 || id == 13 || id == 16) { float a = pf(m * 4.0), e = pn(m * 9.0 + 4.0), pit = smoothstep(0.62, 0.78, e) - smoothstep(0.78, 0.90, e) * 1.6; vec3 l = id == 1 ? vec3(0.62, 0.54, 0.47) : id == 13 ? vec3(0.42, 0.37, 0.34) : id == 16 ? vec3(0.50, 0.40, 0.34) : vec3(0.74, 0.73, 0.72); c = l * (0.45 + 0.85 * a - 0.26 * pit) * (id == 9 ? 1.0 - 0.42 * smoothstep(0.50, 0.66, pf(m * 1.7 + 9.0)) : 1.0); }
  else if (id == 2) { float a = pf(vec2(m.x * 1.3 + lat * lat * 1.6, lat * 5.0 + pn(m * 2.0) * 1.6)); c = mix(vec3(0.74, 0.46, 0.20), vec3(1.0, 0.88, 0.62), smoothstep(0.25, 0.72, a)); rim = vec3(1.0, 0.78, 0.42) * 0.7; }
  else if (id == 3) {                                                      // the earth: seas, land, ice at both ends, clouds, lamps on the dark side
    float h = pf(m * 1.9 + 2.3) + 0.08 * pn(m * 9.0), land = smoothstep(0.545, 0.575, h), dry = smoothstep(0.35, 0.65, pn(m * 2.7 + 11.0)) * smoothstep(0.95, 0.25, abs(lat)), ice = smoothstep(1.02, 1.16, abs(lat) + 0.14 * pn(m * 5.0)); c = mix(mix(vec3(0.010, 0.070, 0.26), vec3(0.03, 0.26, 0.48), smoothstep(0.42, 0.545, h)), mix(vec3(0.07, 0.24, 0.07), vec3(0.52, 0.38, 0.18), dry), land); c = mix(c, vec3(0.92, 0.96, 1.0), ice); float cloud = smoothstep(0.50, 0.72, pf(vec2(m.x * 2.4 + t * 0.02 + lat, lat * 5.2) + 5.0)); c = mix(c, vec3(1.0), cloud * 0.85);
    c += vec3(1.0, 0.72, 0.32) * step(0.72, pr(floor(m * 34.0))) * land * (1.0 - cloud) * smoothstep(0.10, -0.25, sun) * 9.0; rim = vec3(0.30, 0.62, 1.0) * 1.25;
  } else if (id == 4) { float a = pf(m * 2.4 + 6.0); c = mix(vec3(0.34, 0.12, 0.06), vec3(0.88, 0.42, 0.20), smoothstep(0.30, 0.62, a)) * (0.80 + 0.35 * pn(m * 14.0)); float rift = abs(lat + 0.16 + 0.10 * sin(m.x * 2.0)); c *= 1.0 - 0.45 * smoothstep(0.045, 0.01, rift) * smoothstep(0.3, 0.6, pn(vec2(m.x * 1.4, 3.0))); c = mix(c, vec3(0.98, 0.94, 0.92), smoothstep(1.12, 1.24, abs(lat) + 0.12 * a)); rim = vec3(1.0, 0.52, 0.30) * 0.5; }
  else if (id == 5) {                                                      // jupiter: belts that stir, and the great red spot
    float w = 0.16 * (pn(vec2(m.x * 3.4, lat * 9.0)) - 0.5) + 0.07 * (pn(vec2(m.x * 9.0 + t * 0.05, lat * 22.0)) - 0.5), y = lat + w, a = pn(vec2(y * 7.5 + 20.0, 1.0)) * 0.7 + pn(vec2(y * 19.0, 4.0)) * 0.3; c = mix(vec3(0.52, 0.27, 0.14), vec3(0.98, 0.88, 0.72), smoothstep(0.28, 0.62, a)); c = mix(c, vec3(0.74, 0.40, 0.22), smoothstep(0.055, 0.0, abs(y - 0.20)) * 0.6 + smoothstep(0.07, 0.0, abs(y + 0.17)) * 0.6); c = mix(c, vec3(0.42, 0.36, 0.38), smoothstep(0.95, 1.4, abs(lat)) * 0.6);
    vec2 s = vec2((mod(m.x + 1.1, 3.1416) - 1.5708) * cos(lat), lat + 0.38); float e = length(s * vec2(2.9, 5.4)); c = mix(c, mix(vec3(0.72, 0.17, 0.08), vec3(0.95, 0.52, 0.32), 0.5 + 0.5 * sin(e * 9.0 + atan(s.y, s.x) * 2.0 - t * 0.4)), smoothstep(1.0, 0.72, e)); c = mix(c, vec3(1.0, 0.94, 0.84), smoothstep(0.16, 0.0, abs(e - 1.10)) * 0.55); rim = vec3(1.0, 0.76, 0.50) * 0.35;
  } else if (id == 6) { float a = pn(vec2(lat * 8.0 + 0.3 * pn(m * vec2(2.0, 8.0)), 3.0)) * 0.7 + pn(vec2(lat * 21.0, 7.0)) * 0.3; c = mix(vec3(0.68, 0.50, 0.28), vec3(1.0, 0.88, 0.62), smoothstep(0.22, 0.72, a)); rim = vec3(1.0, 0.86, 0.56) * 0.35; }
  else if (id == 7) { c = mix(vec3(0.26, 0.58, 0.66), vec3(0.46, 0.76, 0.80), 0.5 + 0.5 * sin(lat * 2.2 + 0.4)) * (0.95 + 0.08 * pn(vec2(lat * 9.0, 2.0))); rim = vec3(0.45, 0.85, 0.95) * 0.4; }
  else if (id == 8) { float a = pf(vec2(m.x * 1.4, lat * 7.0)); c = mix(vec3(0.045, 0.14, 0.62), vec3(0.20, 0.48, 1.0), smoothstep(0.25, 0.72, a)); vec2 s = vec2((mod(m.x + 0.8, 3.1416) - 1.5708) * cos(lat), lat + 0.32); c = mix(c, vec3(0.02, 0.06, 0.32), smoothstep(1.0, 0.55, length(s * vec2(3.2, 6.4)))); c = mix(c, vec3(0.95, 0.98, 1.0), smoothstep(0.66, 0.80, pn(vec2(m.x * 2.2, lat * 24.0) + 3.0)) * 0.6); rim = vec3(0.30, 0.55, 1.0) * 0.9; }
  else if (id == 10) { float a = pf(m * 3.4); c = mix(vec3(0.94, 0.78, 0.26), vec3(0.98, 0.94, 0.70), a); c = mix(c, vec3(0.36, 0.14, 0.06), smoothstep(0.70, 0.80, pn(m * 5.0 + 2.0))); c = mix(c, vec3(0.90, 0.36, 0.10), smoothstep(0.60, 0.68, pn(m * 5.0 + 2.0)) * 0.6); }
  else if (id == 11) { c = vec3(0.90, 0.88, 0.84) * (0.86 + 0.2 * pf(m * 3.0)); for (int i = 0; i < 3; i++) { float k = float(i); c = mix(c, vec3(0.55, 0.30, 0.20), smoothstep(0.035, 0.008, abs(pn(m * (2.0 + k) + k * 9.0) - 0.5)) * 0.7); } }
  else if (id == 12) { c = mix(vec3(0.36, 0.31, 0.28), vec3(0.76, 0.72, 0.68), smoothstep(0.42, 0.56, pf(m * 2.6 + 4.0))); }
  else if (id == 14) { c = vec3(0.92, 0.58, 0.18) * (0.88 + 0.16 * pn(vec2(lat * 4.0, 1.0))); rim = vec3(0.80, 0.50, 1.0) * 0.6; }
  else { c = mix(vec3(0.70, 0.60, 0.60), vec3(0.94, 0.90, 0.90), pf(m * 3.2)); }
  c *= 0.035 + 0.98 * day; c += rim * pow(1.0 - z, 3.0) * (0.10 + day) * 0.9; vec4 v = vec4(c * ball, ball);
  if (rim.b > 0.35 && id != 6) { float air = exp(-max(0.0, d - R) * 26.0) * (1.0 - ball) * smoothstep(1.0, 0.96, d); v.rgb += rim * air * 0.35 * (0.15 + day); }
  if (id == 6 || id == 7) {                                                // the rings: broad and full of grooves, or two thin lines; half of them behind the ball
    float flat_ = id == 6 ? 0.30 : 0.36; vec2 r = vec2(o.x, o.y / flat_); float e = length(r) / R, pe = fwidth(e) + 1e-5, on, seen; if (id == 6) { float g = pn(vec2(e * 34.0, 2.0)) * 0.6 + pn(vec2(e * 90.0, 5.0)) * 0.4; on = smoothstep(1.24, 1.30, e) * smoothstep(2.32, 2.26, e) * (0.35 + 0.75 * g) * mix(0.55, 1.0, smoothstep(1.42, 1.54, e)); on *= 1.0 - 0.92 * smoothstep(0.045, 0.02, abs(e - 1.98)); } else on = 0.55 * smoothstep(0.03 + pe, 0.01, abs(e - 1.62)) + 0.35 * smoothstep(0.02 + pe, 0.006, abs(e - 1.50));
    vec3 k = id == 6 ? mix(vec3(0.70, 0.54, 0.36), vec3(1.0, 0.92, 0.76), pn(vec2(e * 20.0, 9.0))) : vec3(0.65, 0.85, 0.92); float dark = step(0.0, o.y) * smoothstep(1.0, 0.7, length(vec2(r.x / R - 0.55 * e, (r.y / R) * flat_ * 1.4))); k *= 1.0 - 0.8 * dark; on = clamp(on, 0.0, 1.0); seen = o.y > 0.0 ? on * (1.0 - ball) : on; v = vec4(k * seen * 0.95 + v.rgb * (1.0 - seen), seen + v.a * (1.0 - seen));
  }
  return v;
}
`;
