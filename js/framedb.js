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
/** A pack is one file with the sheets of many clips (tools/build-sheets.mjs makes it; it is one file in the Dropbox, so one link):
 *  "WCSP", the length of the header (4 bytes, little endian), the header (JSON: {v, sheets: [{id, in, out, size, n, cols, w, h, cum, motion, totalMs, t0, type, off, len}]}), then the images. */
const MAGIC = 0x57435350;
export function makePack(sheets, images) {
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, sheets: sheets.map((s, i) => ({ ...s, off: images.slice(0, i).reduce((a, b) => a + b.length, 0), len: images[i].length })) }));
  const out = new Uint8Array(8 + head.length + images.reduce((a, b) => a + b.length, 0)), dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, false); dv.setUint32(4, head.length, true); out.set(head, 8);
  let o = 8 + head.length; for (const im of images) { out.set(im, o); o += im.length; }
  return out;
}
export function parsePack(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  if (u.length < 8 || dv.getUint32(0, false) !== MAGIC) throw new Error('that is not a pack of picture sheets');
  const hl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + hl))), base = 8 + hl;
  return { v: head.v, sheets: head.sheets.map((s) => ({ ...s, bytes: u.subarray(base + s.off, base + s.off + s.len) })) };
}
/** keeps a sheet that was made elsewhere (an entry of a pack) for clip `id` under `key` */
export const putSheet = (id, key, s) => run('readwrite', (st) => st.put({ id, key, blob: new Blob([s.bytes], { type: s.type || 'image/webp' }), n: s.n, cols: s.cols, w: s.w, h: s.h, cum: s.cum, motion: s.motion, totalMs: s.totalMs, t0: s.t0 }));
export const hasSheet = (id, key) => run('readonly', (s) => s.get(id)).then((r) => !!r && r.key === key).catch(() => false);
export const dropSheet = (id) => run('readwrite', (s) => s.delete(id)).catch(() => {});
/** gives the memory of a gif's frames back (only for frames that are ImageBitmaps) */
export function freeFrames(gif) { if (gif?.sheet) for (const f of gif.frames) { try { f.close(); } catch { /* gone */ } } }
