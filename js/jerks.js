// The "jerks" of a bass-swap mix, shared by the DJ controller's Auto and the player's Auto-DJ.
//
// The incoming song is queued with its bass removed. Before it drops (the bass swap, at beat S of the mix) it grabs the bass for a split second
// a few times, in a pattern that gets denser towards the swap (the "jerks"), then the swap happens for good. After the drop the outgoing song
// takes the bass back for a beat or two ("switching places"), then it is gone and every knob is back to normal.
// Beats are counted from the start of the mix on the beat grid of the outgoing song. All windows are [start, length] relative to S.
export const PATTERNS = [
  [[-6, 0.5], [-4, 0.5], [-3, 0.5], [-2, 0.5], [-1.5, 0.25], [-1, 0.25], [-0.5, 0.25]],                             // accelerating
  [[-4, 1], [-2, 1], [-1, 0.5]],                                                                                    // breathing
  [[-3, 0.25], [-2.5, 0.25], [-2, 0.25], [-1.5, 0.25], [-1, 0.25], [-0.75, 0.25], [-0.5, 0.25], [-0.25, 0.25]],     // stutter
];
export const BACKS = [[8, 1], [11, 0.5]];                                                                           // the outgoing song's bass returns

/** Should this mix get jerks? style: 'varied' (most of the time), 'jerk' (always), 'smooth' (never). `up` = how much more energy the next song has (-1..1):
 *  into a stronger song the jerks are more likely (a build), into a calmer one they are not. */
export function wantsJerk(style, type, sw, clash, up = 0) {
  if ((type !== 'blend' && type !== 'drop') || sw < 4 || clash || style === 'smooth') return false;
  return style === 'jerk' || Math.random() < Math.min(0.95, Math.max(0.2, 0.7 + 0.6 * up));
}
/** b = beats since the mix began, S = the swap beat, end = the last beat of the mix, pat = pattern number. */
export function jerkState(b, S, end, pat) {
  if (b < S) { for (const [s, l] of PATTERNS[pat % PATTERNS.length]) if (b >= S + s && b < S + s + l) return { stab: true, back: false }; }
  else for (const [s, l] of BACKS) if (S + s + l < end - 1 && b >= S + s && b < S + s + l) return { stab: false, back: true };
  return { stab: false, back: false };
}
