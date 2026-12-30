// The ninth row of the sheet of js/drivepics.js: what lives in the deep sea. A giant octopus, an anglerfish with its lamp, a humpback whale, a manta, a shark, a viperfish, a sunken ship and a great jellyfish.
// Each is drawn on a square of 512 x 512. Those that swim look to the RIGHT, so a card of positive width swims to the right. No image files.
import { rnd, poly, blob, stroke, down, dot, shine } from './worldpics.js';

/** an arm that gets thinner: along a curve at(u) -> [x, y], u 0..1, from r0 to r1; suckers on the side `sd` */
function arm(g, at, r0, r1, dark, lit, sd) {
  const N = 90, r = (u) => r0 + (r1 - r0) * u ** 0.8;
  for (let i = 0; i <= N; i++) { const u = i / N, [x, y] = at(u); dot(g, x, y, r(u), dark); }
  for (let i = 0; i <= N; i++) { const u = i / N, [x, y] = at(u); dot(g, x - sd * r(u) * 0.22, y - r(u) * 0.22, r(u) * 0.62, lit); }
  for (let i = 3; i < 26; i++) { const u = i / 26, [x, y] = at(u), [a, b] = at(Math.min(1, u + 0.01)), l = Math.hypot(a - x, b - y) || 1, q = r(u) * 0.62; dot(g, x - ((b - y) / l) * q * sd, y + ((a - x) / l) * q * sd, r(u) * 0.27, '#ffd9c4'); dot(g, x - ((b - y) / l) * q * sd, y + ((a - x) / l) * q * sd, r(u) * 0.12, '#7a2338'); }
}
/** the giant octopus: a great head, eyes that glow, eight arms that curl */
function octopus(g) {
  const r = rnd(131), arms = [[-1, 232, 0.2], [1, 226, 0.9], [-1, 176, 1.7], [1, 182, 2.6], [-1, 112, 3.4], [1, 118, 4.1], [-1, 48, 5.2], [1, 54, 0.4]];
  arms.forEach(([sd, out, ph], i) => { const front = i > 3; arm(g, (u) => { const curl = Math.max(0, u - 0.62) / 0.38, a = curl * 4.6, q = 34 * (1 - curl * 0.75); return [256 + sd * (34 + (out - 34) * Math.sin(u * 1.75) - (curl ? q * Math.sin(a) : 0) + 9 * Math.sin(u * 9 + ph)), 262 + (front ? 226 : 176) * u ** 0.9 - 26 * Math.sin(u * 3.1) - (curl ? q * (1 - Math.cos(a)) * 1.6 : 0)]; }, front ? 31 : 25, 4, front ? '#5c1230' : '#3a0c28', front ? '#c23a4e' : '#7e2242', sd); });
  const skin = g.createRadialGradient(214, 90, 12, 256, 150, 190); skin.addColorStop(0, '#ff9a76'); skin.addColorStop(0.4, '#d0404f'); skin.addColorStop(1, '#4a0f30');
  blob(g, skin, [[256, 6], [352, 14], [404, 96], [378, 190], [346, 268], [256, 304], [166, 268], [134, 190], [108, 96], [160, 14]]);
  for (let i = 0; i < 70; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * 112; dot(g, 256 + Math.cos(a) * q, 128 + Math.sin(a) * q * 0.95, 2 + 7 * r(), r() < 0.5 ? 'rgba(60,8,36,.30)' : 'rgba(255,190,150,.20)'); }
  for (const sd of [-1, 1]) { const x = 256 + sd * 66; shine(g, x, 226, 66, 'rgba(255,220,90,.75)'); blob(g, '#4a0f30', [[x - 40, 226], [x - 20, 192], [x + 20, 192], [x + 40, 226], [x + 20, 254], [x - 20, 254]]); g.fillStyle = '#ffe14a'; g.beginPath(); g.ellipse(x, 226, 25, 19, 0, 0, 7); g.fill(); g.fillStyle = '#12040c'; g.beginPath(); g.ellipse(x, 226, 21, 6, 0, 0, 7); g.fill(); poly(g, '#8e2342', [[x - sd * 40, 216], [x + sd * 34, 190], [x + sd * 36, 202], [x - sd * 30, 222]]); }
}
/** an anglerfish: all mouth, needle teeth, and a lamp on a rod before them */
function angler(g) {
  const skin = down(g, 110, 430, '#2d3f58', '#4a4a62', '#1a1c30'), r = rnd(137); poly(g, '#33405a', [[92, 270], [16, 184], [34, 268], [12, 360], [96, 306]]); poly(g, '#33405a', [[190, 150], [214, 82], [246, 124], [276, 78], [300, 142]]);
  blob(g, skin, [[70, 286], [120, 180], [230, 118], [350, 132], [436, 196], [400, 250], [330, 292], [366, 356], [440, 392], [360, 440], [230, 436], [120, 380]]); poly(g, '#0a0510', [[446, 210], [312, 288], [330, 330], [448, 398], [396, 306]]); shine(g, 380, 302, 80, 'rgba(190,40,60,.40)');
  for (let i = 0; i < 9; i++) { const u = i / 8, x = 440 - 118 * u, y = 214 + 68 * u, l = 62 - 34 * u; poly(g, '#eafcff', [[x - 7, y - 3], [x + 7, y - 7], [x - 6, y + l]]); const Y = 392 - 58 * u; poly(g, '#d5f2f6', [[x - 7, Y + 4], [x + 7, Y + 7], [x + 2, Y - l * 0.86]]); }
  for (let i = 0; i < 60; i++) { const x = 100 + 210 * r(), y = 170 + 230 * r(); dot(g, x, y, 2 + 5 * r(), r() < 0.5 ? 'rgba(10,10,26,.35)' : 'rgba(140,170,200,.20)'); }
  dot(g, 322, 196, 24, '#0c1020'); dot(g, 322, 196, 18, '#c8fff0'); dot(g, 326, 196, 7, '#05070f'); poly(g, '#3f506c', [[190, 330], [130, 420], [222, 392], [250, 350]]); for (let i = 0; i < 9; i++) { shine(g, 120 + i * 24, 312 + 16 * Math.sin(i), 12, 'rgba(90,255,230,.8)'); dot(g, 120 + i * 24, 312 + 16 * Math.sin(i), 3, '#d8fff8'); }
  stroke(g, '#5c6c88', 9, [292, 140], [320, 30, 420, 52], [452, 66, 456, 98]); shine(g, 456, 112, 56, 'rgba(120,255,235,.95)'); dot(g, 456, 112, 15, '#f2fffb');
}
/** a humpback whale from the side and a little from below: long white fins, a grooved throat */
function humpback(g) {
  blob(g, '#1d4660', [[96, 230], [58, 206], [40, 148], [6, 128], [10, 176], [34, 216], [8, 250], [2, 300], [44, 290], [76, 256], [104, 254]]); poly(g, '#17394f', [[196, 172], [214, 132], [250, 166]]);
  const back = down(g, 150, 340, '#12324a', '#235a78', '#3f86a0'), belly = down(g, 250, 350, '#8fc6d2', '#e6fbff'); blob(g, back, [[80, 236], [170, 178], [300, 150], [420, 168], [500, 226], [508, 262], [470, 300], [360, 334], [230, 312], [130, 262]]);
  blob(g, belly, [[210, 288], [330, 296], [430, 276], [506, 250], [500, 286], [440, 322], [350, 344], [260, 326]]); for (let i = 0; i < 9; i++) stroke(g, 'rgba(24,74,100,.65)', 3, [498 - i * 5, 264 + i * 6], [400, 290 + i * 6.4, 262 + i * 8, 304 + i * 3.4]); stroke(g, 'rgba(8,30,46,.8)', 4, [506, 250], [440, 262, 398, 246]);
  blob(g, '#cfeff5', [[352, 296], [330, 372], [276, 440], [206, 480], [230, 420], [268, 356], [306, 298]]); stroke(g, 'rgba(30,86,112,.7)', 9, [350, 306], [322, 380, 226, 462]); dot(g, 398, 232, 8, '#061521'); dot(g, 401, 229, 2.6, '#ffffff');
  const r = rnd(139); for (let i = 0; i < 26; i++) dot(g, 420 + 74 * r(), 192 + 44 * r(), 2 + 2.6 * r(), 'rgba(200,236,240,.7)'); for (let i = 0; i < 24; i++) { const x = 130 + 270 * r(); stroke(g, 'rgba(170,225,240,.20)', 3, [x, 190 + 26 * r()], [x + 34, 186 + 24 * r()]); } stroke(g, 'rgba(150,225,245,.50)', 5, [120, 216], [220, 160, 330, 156], [420, 160, 484, 208]);
}
/** a manta, from the front, its wings out */
function manta(g) {
  blob(g, down(g, 180, 330, '#122c48', '#285a80', '#0f2740'), [[256, 176], [340, 190], [430, 226], [510, 318], [420, 300], [330, 312], [256, 330], [182, 312], [92, 300], [2, 318], [82, 226], [172, 190]]); blob(g, '#d9f3fa', [[256, 246], [330, 254], [400, 276], [330, 300], [256, 318], [182, 300], [112, 276], [182, 254]]);
  g.fillStyle = '#08101f'; g.beginPath(); g.ellipse(256, 262, 50, 15, 0, 0, 7); g.fill(); for (const sd of [-1, 1]) { blob(g, '#28577a', [[256 + sd * 46, 236], [256 + sd * 78, 250], [256 + sd * 74, 326], [256 + sd * 56, 344], [256 + sd * 48, 290]]); dot(g, 256 + sd * 88, 244, 8, '#eaffff'); dot(g, 256 + sd * 88, 244, 4, '#04101c'); for (let i = 0; i < 5; i++) stroke(g, 'rgba(40,90,120,.6)', 3, [256 + sd * (24 + i * 9), 290 + i * 1.5], [256 + sd * (28 + i * 9), 308 - i]); } stroke(g, 'rgba(130,215,240,.5)', 5, [30, 298], [120, 214, 256, 186], [392, 214, 482, 298]);
}
/** a great white shark with its mouth open */
function shark(g) {
  poly(g, '#29485e', [[78, 252], [10, 150], [34, 250], [18, 338], [84, 280]]); poly(g, '#29485e', [[232, 196], [262, 96], [324, 190]]); blob(g, down(g, 180, 350, '#1f3b50', '#4a7890', '#dcebf0'), [[60, 264], [150, 212], [280, 178], [400, 190], [504, 236], [440, 262], [430, 292], [452, 316], [380, 330], [260, 330], [150, 296]]);
  blob(g, '#e3f1f5', [[180, 300], [280, 296], [380, 288], [436, 296], [450, 318], [380, 334], [270, 334]]); poly(g, '#3a0a16', [[484, 246], [392, 262], [384, 284], [450, 316], [426, 286]]); for (let i = 0; i < 8; i++) { const u = i / 7; poly(g, '#ffffff', [[478 - 82 * u, 247 + 15 * u], [468 - 82 * u, 249 + 15 * u], [472 - 80 * u, 268 + 8 * u]]); poly(g, '#ffffff', [[446 - 54 * u, 314 - 26 * u], [436 - 54 * u, 310 - 26 * u], [442 - 52 * u, 293 - 18 * u]]); }
  poly(g, '#29485e', [[330, 300], [250, 420], [282, 308]]); poly(g, '#29485e', [[150, 292], [110, 334], [170, 300]]); for (let i = 0; i < 5; i++) stroke(g, 'rgba(12,30,44,.65)', 4, [356 - i * 13, 232], [348 - i * 13, 254, 354 - i * 13, 278]); dot(g, 424, 222, 8, '#04080e'); dot(g, 427, 219, 2.4, '#ffffff'); stroke(g, 'rgba(170,225,240,.45)', 5, [110, 232], [240, 184, 380, 186]);
}
/** a viperfish: a long dark body with lamps along it, teeth like needles */
function viper(g) {
  const at = (u) => [28 + 390 * u, 262 + 42 * Math.sin(u * 7.2 + 0.6) * (1 - u * 0.55)], N = 110; poly(g, '#2b5f78', [[44, 284], [2, 232], [16, 292], [0, 344]]); for (let i = 0; i <= N; i++) { const u = i / N, [x, y] = at(u); dot(g, x, y, 7 + 38 * u ** 1.3, '#173a54'); } for (let i = 0; i <= N; i++) { const u = i / N, [x, y] = at(u); dot(g, x, y - 5 - 8 * u, 3 + 22 * u ** 1.3, '#3a7c98'); }
  blob(g, '#245a74', [[380, 190], [440, 186], [494, 218], [470, 240], [420, 246], [380, 262]]); blob(g, '#1b455e', [[376, 268], [420, 290], [476, 322], [450, 338], [390, 326], [352, 296]]); poly(g, '#2a0614', [[472, 238], [396, 252], [392, 278], [466, 322], [430, 280]]); for (let i = 0; i < 6; i++) { const u = i / 5, l = 62 - 30 * u; poly(g, '#eaffff', [[478 - 80 * u, 232 + 14 * u], [468 - 80 * u, 236 + 13 * u], [470 - 80 * u, 236 + l]]); poly(g, '#d2f4f8', [[466 - 74 * u, 324 - 34 * u], [456 - 74 * u, 320 - 34 * u], [464 - 74 * u, 322 - 34 * u - l * 0.8]]); }
  dot(g, 432, 212, 15, '#d6fff0'); dot(g, 436, 212, 7, '#03101a'); for (let i = 2; i < 16; i++) { const u = i / 17, [x, y] = at(u), q = y + (7 + 38 * u ** 1.3) * 0.66; shine(g, x, q, 15, 'rgba(80,210,255,.9)'); dot(g, x, q, 3.6, '#eaffff'); } stroke(g, '#4a90aa', 5, [250, 226], [236, 140, 300, 110]); shine(g, 300, 110, 26, 'rgba(255,90,140,.95)'); dot(g, 300, 110, 6, '#ffe6f0');
}
/** a ship on the sea floor, its bow up, holes in its side, weed on its masts */
function wreck(g) {
  const r = rnd(149), wood = down(g, 230, 512, '#4b6a62', '#29423f', '#122422'); for (const [x, top, l] of [[176, 70, 14], [300, 20, 10]]) { stroke(g, '#33504a', 15, [x, 340], [x + l * 2.4, top]); stroke(g, '#33504a', 9, [x - 62, top + 92], [x + 104, top + 58]); for (let i = 0; i < 6; i++) stroke(g, 'rgba(96,150,130,.55)', 3, [x - 50 + i * 24, top + 88 - i * 5], [x - 44 + i * 24, top + 130, x - 54 + i * 25, top + 150 + 40 * r()]); }
  blob(g, wood, [[14, 540], [22, 330], [70, 318], [180, 350], [320, 330], [440, 262], [506, 210], [486, 320], [420, 440], [380, 540]]); for (let i = 0; i < 7; i++) stroke(g, 'rgba(8,22,22,.55)', 5, [26, 366 + i * 26], [200, 392 + i * 24, 330, 366 + i * 26], [410, 330 + i * 30, 470 - i * 14, 270 + i * 34]); stroke(g, '#6c9484', 8, [24, 334], [180, 366, 320, 336], [420, 290, 500, 220]);
  blob(g, '#040c10', [[208, 410], [262, 392], [312, 418], [296, 478], [236, 488], [198, 456]]); for (let i = 0; i < 4; i++) stroke(g, '#3c5c54', 7, [218 + i * 25, 392], [222 + i * 24, 440, 216 + i * 25, 486]); for (const [x, y] of [[88, 402], [140, 414], [368, 390], [410, 358]]) { dot(g, x, y, 14, '#0a1818'); shine(g, x, y, 30, 'rgba(90,255,190,.65)'); dot(g, x, y, 8, '#b8ffe0'); } for (let i = 0; i < 40; i++) { const x = 512 * r(); stroke(g, r() < 0.5 ? '#1f5a4c' : '#3c8a6c', 4, [x, 512], [x + 14 * (r() - 0.5), 474 - 24 * r()]); }
}
/** a great jellyfish: a bell with light in it, long arms and threads */
function medusa(g) {
  g.lineCap = 'round'; for (let i = 0; i < 26; i++) { const x = 118 + i * 11, thick = i % 4 === 1; g.strokeStyle = thick ? 'rgba(255,150,200,.60)' : 'rgba(255,120,190,.42)'; g.lineWidth = thick ? 11 : 3; g.beginPath(); for (let k = 0; k <= 26; k++) { const u = k / 26; g.lineTo(256 + (x - 256) * (1 - u * 0.28) + Math.sin(u * 7 + i * 1.3) * 16 * u, 188 + u * (thick ? 220 : 270 + 40 * Math.sin(i * 3))); } g.stroke(); }
  const b = g.createRadialGradient(256, 130, 8, 256, 150, 180); b.addColorStop(0, 'rgba(255,250,225,.98)'); b.addColorStop(0.35, 'rgba(255,150,130,.88)'); b.addColorStop(0.75, 'rgba(220,60,150,.78)'); b.addColorStop(1, 'rgba(110,40,190,.70)'); g.fillStyle = b; g.beginPath(); g.moveTo(78, 206); g.bezierCurveTo(66, -30, 446, -30, 434, 206); for (let i = 0; i < 10; i++) g.quadraticCurveTo(434 - (i + 0.5) * 35.6, i % 2 ? 192 : 236, 434 - (i + 1) * 35.6, 206); g.fill(); g.strokeStyle = 'rgba(255,225,240,.85)'; g.lineWidth = 4; g.stroke();
  for (let i = -3; i <= 3; i++) stroke(g, 'rgba(255,235,220,.34)', 5, [256 + i * 12, 44], [256 + i * 46, 90, 256 + i * 48, 192]); for (let i = 0; i < 16; i++) dot(g, 106 + i * 20, 190 + 6 * (i % 2), 4.5, '#fff4d8');
}

/** in the order of their numbers, from OCTOPUS (64) on */
export const DEEP = [[octopus], [angler], [humpback], [manta], [shark], [viper], [wreck], [medusa]];
