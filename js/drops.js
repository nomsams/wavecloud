// Is the song at its drop? From the song analysis (track.mix, js/mixinfo.js): `secs` = [[start s, kind]] with 'd' for a full part (the bass and the kick are on), 'm' melodic,
// 'b' quiet, 'i' / 'o' intro and outro; `drops` = the moments the bass crashes back after a quiet stretch. The drop lasts from such a moment to the end of its full part.
// A song with no marked drop counts a full part that follows a melodic or quiet one. The visuals of Disco mode change their look there (js/disco.js: eng.drop).

export function inDrop(mix, t) {
  const secs = mix?.secs;
  if (!secs?.length || !(t >= 0)) return false;
  let i = -1;
  while (i + 1 < secs.length && secs[i + 1][0] <= t) i++;
  if (i < 0 || secs[i][1] !== 'd') return false;
  let s = i;
  while (s > 0 && secs[s - 1][1] === 'd') s--;
  const from = secs[s][0];
  if (mix.drops?.length) return mix.drops.some((d) => d >= from - 4 && d <= t);
  return s > 0 && (secs[s - 1][1] === 'm' || secs[s - 1][1] === 'b');
}

/** the drop as the visuals see it, 0..1: moves towards `on` smoothly, in about half a second going in and two seconds coming back */
export const easeDrop = (level, on, dt) => level + ((on ? 1 : 0) - level) * (1 - Math.exp(-dt * (on ? 3.5 : 1.3)));
