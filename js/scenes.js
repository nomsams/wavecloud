// Which scene comes after which, for Drive (js/driveworld.js) and the Night tunnel (js/nighttunnel.js). By chance, and never the same journey twice, but not any old how: every scene is of a kind (neon city, ice, water ..), the next one is
// most often of the same kind or of one that goes well with it (ice and the neon city, the synthwave roads and space, sand and old towns), now and then something else altogether, and one you have just seen stays away for a while.

/** the kinds, and the scenes of each (by the names of WORLDS and RIDES; the two do not have all the same ones) */
export const KINDS = {
  neon: ['city', 'tokyo', 'neon', 'skyway', 'leds'],
  synth: ['outrun', 'vector', 'hills', 'coast'],
  dark: ['wasteland', 'factory', 'volcano'],
  space: ['planets', 'gates', 'warp', 'fractal'],
  ice: ['ice', 'peaks', 'peak', 'siberia', 'pole'],
  water: ['sea', 'glass', 'abyss', 'santorini', 'easter', 'rio'],
  green: ['amazon', 'floating', 'maya', 'machu', 'safari'],
  east: ['sakura', 'torii', 'lanterns', 'wall', 'taj'],
  sand: ['egypt', 'petra', 'canyon', 'balloons'],
  old: ['rome', 'paris'],
  sweet: ['choco', 'candy', 'ginger'],
  dream: ['toys', 'wonder', 'clouds'],
};
/** how well two kinds go together, 0..1; the ones that are not here do not especially */
const FRIENDS = { neon: { synth: 0.8, dark: 0.8, ice: 0.7, space: 0.6, east: 0.6, old: 0.3 }, synth: { space: 0.7, water: 0.5, sand: 0.3 }, dark: { sand: 0.4, space: 0.4, ice: 0.3 }, space: { ice: 0.5, green: 0.2 }, ice: { old: 0.3, east: 0.3 }, water: { green: 0.6, old: 0.5, east: 0.3 }, green: { sand: 0.4, east: 0.5 }, east: { old: 0.4 }, sand: { old: 0.6 }, sweet: { dream: 0.9, ice: 0.4, neon: 0.3, east: 0.3 }, dream: { space: 0.5, green: 0.5, neon: 0.3, sand: 0.3 } };
const KIND = Object.fromEntries(Object.entries(KINDS).flatMap(([k, list]) => list.map((name) => [name, k])));
export const kindOf = (name) => KIND[name] || null;
/** how likely one scene is to follow another, before what has been seen lately counts */
export const kinship = (a, b) => { const x = KIND[a], y = KIND[b]; return x && x === y ? 1 : FRIENDS[x]?.[y] ?? FRIENDS[y]?.[x] ?? 0.09; };

/** the next scene. @param from the one before it (or null)  @param among names to choose from  @param seen names of the last ones, the newest last (it is added to)  @param rnd () -> 0..1 */
export function nextScene(from, among, seen = [], rnd = Math.random) {
  const rest = Math.floor(among.length * 0.6), pool = among.map((name) => {
    if (name === from) return 0; const last = seen.lastIndexOf(name), ago = last < 0 ? Infinity : seen.length - last;
    return (from ? kinship(from, name) : 1) * (ago <= rest ? 0.0005 / ago : 1);                              // a while of rest; if there is nothing else, the one that has rested longest is a little likelier
  });
  let at = rnd() * pool.reduce((a, b) => a + b, 0), i = 0; while (i < among.length - 1 && (at -= pool[i]) >= 0) i++; while (among[i] === from && among.length > 1) i = (i + 1) % among.length;
  seen.push(among[i]); if (seen.length > 60) seen.splice(0, seen.length - 60); return among[i];
}
