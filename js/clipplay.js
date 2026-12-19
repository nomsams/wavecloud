// Plays a video clip itself for the backdrop, so that it is as sharp as the video is (the frames kept for the floating picture are small: at most
// 320 px, which is fine in a box but soft over a whole screen). The song's beat decides which moment of the clip is shown: the video plays on
// at the speed that makes its hits land on the beats, and where the plan jumps (the join of two parts, the jump back of the loop) a second video
// element has been put at the place it jumps to beforehand, so the swap is at once and the black blink hides the rest.
// Needs a page; the plan (what time of the clip, how fast, where it jumps) comes from the dancer as a function.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function makeVideo(url) {
  const v = document.createElement('video');
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'auto'; v.loop = false; v.disablePictureInPicture = true;
  v.setAttribute('aria-hidden', 'true');
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';       // in the page (some browsers decode only then), not to be seen
  v.src = url;
  document.body.appendChild(v);
  return v;
}

export class VideoLayer {
  constructor(blob) {
    this.url = URL.createObjectURL(blob);
    this.v = [makeVideo(this.url), makeVideo(this.url)];
    this.cur = 0;
    this.seeks = 0;
  }
  /** the video that shows the picture now, or null while it cannot show one yet */
  get video() {
    const d = this.v[this.cur];
    return d.readyState >= 2 && d.videoWidth > 0 ? d : null;
  }
  /** Called every frame.
   *  @param probe  d => the time of the clip (ms) that is wanted d beats of the song from now
   *  @param rate  how many ms of the clip go by in one ms of the song
   *  @param msPerBeat  how many ms of the clip go by in one beat of the song */
  update(probe, rate, msPerBeat) {
    const tol = 0.14, want = probe(0) / 1000, pr = clamp(rate, 0.0625, 4);
    let D = this.v[this.cur], O = this.v[1 - this.cur];
    D.playbackRate = pr; O.playbackRate = pr;
    if (Number.isFinite(want) && Math.abs(D.currentTime - want) > tol) {
      if (!O.seeking && O.readyState >= 2 && Math.abs(O.currentTime - want) <= tol) this.cur = 1 - this.cur;     // the other one was waiting at the place it jumps to
      else if (!D.seeking) { D.currentTime = want; this.seeks++; }                                                 // no one was ready: a seek in view (the black blink hides most of it)
      D = this.v[this.cur]; O = this.v[1 - this.cur];
    }
    if (D.paused) D.play().catch(() => {});
    // is there a jump in the next half beat? then the other one waits at its far side
    let prev = want * 1000, jump = null;
    for (let k = 1; k <= 6; k++) {
      const t = probe(0.08 * k);
      if (Math.abs(t - (prev + msPerBeat * 0.08)) > 100) { jump = t; break; }
      prev = t;
    }
    if (jump != null && Number.isFinite(jump)) {
      if (!O.paused) O.pause();
      if (!O.seeking && Math.abs(O.currentTime - jump / 1000) > 0.05) { O.currentTime = jump / 1000; this.seeks++; }
    } else if (!O.paused) O.pause();
  }
  dispose() {
    for (const v of this.v) { try { v.pause(); } catch { /* gone */ } v.removeAttribute('src'); v.load(); v.remove(); }
    URL.revokeObjectURL(this.url);
    this.v = [];
  }
}
