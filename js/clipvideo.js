// A video clip made ready to dance: the part inside the loop of its rhythm is read into small pictures (like a GIF's frames, but evenly
// spaced in time), so that the dancer can jump to any of them at any moment. The video file stays as it is (it is the source); this is
// only the working copy in memory. Times stay the clip's own: `t0` is where the first picture sits in the clip.
import { openVideo, seek } from './clipscan.js';
import { cumulative, motionOf, impactOf } from './giftime.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param blob the video  @param rhythm {in, out, ...} in ms of the clip  @returns a "gif-shaped" object: frames (canvases), cum, motion, totalMs, w, h, t0 */
export async function readVideoLoop(blob, rhythm, { maxSide = 320, maxFrames = 160, maxFps = 24 } = {}) {
  const open = await openVideo(blob), { video } = open;
  try {
    const from = Math.max(0, rhythm.in), to = Math.min(open.duration, rhythm.out), len = Math.max(100, to - from);
    const fps = Math.min(maxFps, (maxFrames * 1000) / len), step = 1000 / fps, count = Math.max(2, Math.floor(len / step));
    const scale = Math.min(1, maxSide / Math.max(open.w, open.h)), w = Math.max(1, Math.round(open.w * scale)), h = Math.max(1, Math.round(open.h * scale));
    const frames = [], times = [];
    const take = (ms) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(video, 0, 0, w, h); frames.push(c); times.push(ms); };
    let done = false, skipped = 0;
    if ('requestVideoFrameCallback' in video) {                                       // fast: play it and keep the picture nearest to each wanted time
      await seek(video, from);
      let next = 0, stalled = performance.now();
      const frame = (_, meta) => {
        stalled = performance.now();
        const t = meta.mediaTime * 1000;
        // one picture per callback: a phone that delivers fewer pictures than wanted must not have one picture copied into several places (it looks like a still)
        if (next < count && t >= from + next * step - step * 0.5) { take(from + next * step); next++; while (next < count && t >= from + next * step - step * 0.5) { next++; skipped++; } }
        if (next < count && t < to) video.requestVideoFrameCallback(frame); else done = true;
      };
      video.playbackRate = 2; video.muted = true; video.requestVideoFrameCallback(frame);
      try { await video.play(); } catch { done = true; }
      while (!done && !video.ended && performance.now() - stalled < 3000) await wait(30);
      video.pause();
    }
    if (frames.length < count * 0.9 || skipped > count * 0.04) {                      // or jump to each time (also when the play-through missed pictures: exact, slower, kept for good)
      frames.length = 0; times.length = 0;
      for (let k = 0; k < count; k++) { await seek(video, from + k * step); take(from + k * step); }
    }
    while (frames.length < count) { frames.push(frames[frames.length - 1]); times.push(from + frames.length * step); }
    const luma = frames.map((c) => {
      const s = document.createElement('canvas'); s.width = s.height = 24; const g = s.getContext('2d', { willReadFrequently: true });
      g.drawImage(c, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data, o = new Uint8Array(576);
      for (let k = 0; k < 576; k++) o[k] = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2];
      return o;
    });
    const cum = cumulative(new Array(frames.length).fill(step));
    return { solid: true, frames, cum, motion: impactOf(motionOf(luma)), totalMs: cum[frames.length], w, h, t0: from, marks: new Map() };
  } finally { open.revoke(); video.removeAttribute('src'); video.load(); }
}
