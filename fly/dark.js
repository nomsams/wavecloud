// The black fly's eye: how dark every picture is compared with the bright moment around it. A fade to black and back (or a flash of black between two pictures) is a dip in the
// brightness; its darkest picture is where the transition is. The "depth" of the dip is what the black fly (a net like the cut fly, own weights: fly/black.json) is fed in place of the
// movement: it peaks at the bottom of every dip, and the net learns which peaks are a transition and which are a dark scene or a slow dimming.
/** brightness of the pictures (0..255, mean of the grey levels) -> how far below the brightest picture within half a second around it */
export function depthOf(bright, step, reachMs = 500) {
  const n = bright.length, r = Math.max(2, Math.round(reachMs / step)), out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let mx = 0; for (let q = Math.max(0, i - r); q <= Math.min(n - 1, i + r); q++) if (bright[q] > mx) mx = bright[q]; out[i] = mx - bright[i]; }
  return out;
}
