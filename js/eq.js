// Equalizer: five bands + presets, kept in Prefs. The Player turns this into BiquadFilters (see Player.ensureGraph).
import { Prefs } from './store.js';

export const EQ_RANGE = 12;   // dB, +/-
export const EQ_BANDS = [
  { f: 60, type: 'lowshelf', label: '60 Hz', note: 'Sub bass' },
  { f: 230, type: 'peaking', label: '230 Hz', note: 'Bass' },
  { f: 910, type: 'peaking', label: '910 Hz', note: 'Mids' },
  { f: 3600, type: 'peaking', label: '3.6 kHz', note: 'Presence' },
  { f: 14000, type: 'highshelf', label: '14 kHz', note: 'Air' },
];
export const EQ_PRESETS = [
  ['flat', 'Flat', [0, 0, 0, 0, 0]],
  ['bass', 'Bass', [6, 4, 0, -1, 0]],
  ['club', 'Club', [5, 2, -2, 2, 5]],
  ['vocal', 'Vocal', [-2, -1, 3, 3, 1]],
  ['treble', 'Treble', [-1, 0, 0, 3, 6]],
  ['night', 'Late night', [3, 1, -1, -3, -5]],
];

const clampDb = (v) => Math.max(-EQ_RANGE, Math.min(EQ_RANGE, Math.round((Number(v) || 0) * 2) / 2));

/** The saved equalizer ({ on, gains: [5 dB values] }), always well-formed. */
export function readEq() {
  const e = Prefs.get('eq');
  const gains = Array.isArray(e?.gains) && e.gains.length === EQ_BANDS.length ? e.gains.map(clampDb) : EQ_BANDS.map(() => 0);
  return { on: !!e?.on, gains };
}
/** True when the equalizer would actually change the sound. */
export const eqActive = (e) => !!e && e.on && e.gains.some((g) => Math.abs(g) > 0.05);
/** Id of the preset these gains match, or 'custom'. */
export const presetOf = (gains) => EQ_PRESETS.find((p) => p[2].every((v, i) => v === gains[i]))?.[0] || 'custom';
export const fmtDb = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace(/\.0$/, '') + ' dB';
