// Where the beats of a song really are. A song is described by ONE straight grid (bpm, bar0: beats at bar0 + k * 60/bpm) plus how far the
// real beats sit from it. Two ways to say that:
//   dIn / dOut   one shift for the first and one for the second half of the song (a drummer or a slow tempo wobble)
//   wp           [[time, shift]...] from the beat tracker (js/dsp.js, Ellis 2007): the shift at many points, for songs whose tempo wanders or
//                that were edited. Between two points the shift is interpolated linearly; when it jumps by more than 40 ms from one point to
//                the next, that is a cut (the music was edited), so the grid switches in the middle instead of sliding.
// Everything (waveform grid lines, quantise, sync, the Auto-DJ) asks for the grid HERE, around a time t, and uses o + k * P near t.

const STEP = 0.04;

/** the shift (seconds) of the real beats from the straight grid at time t */
export function gridShift(m, t, dur = 0, role = '') {
  const wp = m.wp;
  if (!wp || wp.length < 2) return (role ? (role === 'out' ? m.dOut : m.dIn) : dur && t > dur / 2 ? m.dOut : m.dIn) || 0;
  if (t <= wp[0][0]) return wp[0][1];
  for (let j = 1; j < wp.length; j++) {
    if (t <= wp[j][0]) {
      const [t0, d0] = wp[j - 1], [t1, d1] = wp[j];
      if (Math.abs(d1 - d0) > STEP) return t < (t0 + t1) / 2 ? d0 : d1;
      return d0 + ((d1 - d0) * (t - t0)) / (t1 - t0);
    }
  }
  return wp[wp.length - 1][1];
}

/** the grid {P, o} to use around time t: beats at o + k * P */
export function gridAt(m, t, dur) {
  return { P: 60 / m.bpm, o: m.bar0 + gridShift(m, t, dur) };
}
