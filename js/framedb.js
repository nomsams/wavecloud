// The small pictures of a video clip (what clipvideo.js makes by playing the clip through: 5 to 14 seconds of decoding each time) kept on this device as one
// picture sheet per clip, so that the next time it is a single image to decode (about a tenth of a second) and no video is played at all.
// The sheet is a WebP (JPEG if the browser cannot) of all the frames in a grid; the numbers that go with it (times, motion) are small.
const DB = 'wavecloud-gifs', GIFS = 'gifs', FRAMES = 'frames';

/** the one database of the clips: version 2 added the sheets (the clips themselves are in the same database, as before) */
export function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(GIFS)) d.createObjectStore(GIFS, { keyPath: 'id' });
      if (!d.objectStoreNames.contains(FRAMES)) d.createObjectStore(FRAMES, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(mode, f) {
  const d = await openDb();
  try { return await new Promise((resolve, reject) => { const t = d.transaction(FRAMES, mode), q = f(t.objectStore(FRAMES)); t.oncomplete = () => resolve(q?.result); t.onerror = () => reject(t.error); }); }
  finally { d.close(); }
}

/** what a sheet was made from: it is only used again when this is the same (the loop of the clip, the size it was kept at, the file) */
export const sheetKey = (rhythm, size, light) => [rhythm.in, rhythm.out, size, light ? 'l' : 'f', 'v1'].join('|');

/** keeps the frames of a clip. @param gif {frames (canvases), cum, motion, totalMs, w, h, t0} */
export async function saveSheet(id, key, gif) {
  const n = gif.frames.length, cols = Math.min(n, 10), rows = Math.ceil(n / cols), w = gif.w, h = gif.h;
  const sheet = document.createElement('canvas'); sheet.width = w * cols; sheet.height = h * rows;
  const g = sheet.getContext('2d');
  gif.frames.forEach((f, i) => g.drawImage(f, (i % cols) * w, Math.floor(i / cols) * h, w, h));
  let blob = await new Promise((r) => sheet.toBlob(r, 'image/webp', 0.82));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => sheet.toBlob(r, 'image/jpeg', 0.82));
  sheet.width = sheet.height = 1;                                                   // let go of the big canvas
  if (!blob) return false;
  await run('readwrite', (s) => s.put({ id, key, blob, n, cols, w, h, cum: [...gif.cum], motion: [...gif.motion], totalMs: gif.totalMs, t0: gif.t0 }));
  return true;
}

/** the frames of a clip from its sheet, or null when there is none for this key. The frames are ImageBitmaps (they draw like canvases). */
export async function loadSheet(id, key) {
  const rec = await run('readonly', (s) => s.get(id)).catch(() => null);
  if (!rec || rec.key !== key || !rec.blob) return null;
  const sheet = await createImageBitmap(rec.blob);
  let frames;
  try { frames = await Promise.all(Array.from({ length: rec.n }, (_, i) => createImageBitmap(sheet, (i % rec.cols) * rec.w, Math.floor(i / rec.cols) * rec.h, rec.w, rec.h))); }
  finally { sheet.close(); }
  return { solid: true, frames, cum: Float64Array.from(rec.cum), motion: rec.motion, totalMs: rec.totalMs, w: rec.w, h: rec.h, t0: rec.t0, marks: new Map(), sheet: true };
}
export const hasSheet = (id, key) => run('readonly', (s) => s.get(id)).then((r) => !!r && r.key === key).catch(() => false);
export const dropSheet = (id) => run('readwrite', (s) => s.delete(id)).catch(() => {});
/** gives the memory of a gif's frames back (only for frames that are ImageBitmaps) */
export function freeFrames(gif) { if (gif?.sheet) for (const f of gif.frames) { try { f.close(); } catch { /* gone */ } } }
