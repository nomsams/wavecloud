// Editing tracks after they are published: title, artist, album, tags and artwork.
//
// An edit is saved on this device first (Prefs "edits" + the picture in IndexedDB as "art:<id>") and is applied on top of
// the library straight away. "Publish" (see publish.js) then commits it to the GitHub repo, where it becomes part of
// songs/index.json for everybody. Once the published library shows the change, the local copy is dropped.
import { Prefs, idbGet, idbSet, idbDel } from './store.js';

const TEXT = ['title', 'artist', 'album'];
const sameTags = (a, b) => (a || []).join('\u0000') === (b || []).join('\u0000');

/** "#house, deep house" -> ['house', 'deep house'] */
export const parseTags = (s) => [...new Set(String(s || '').split(/[,\n]/).map((x) => x.replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 12);

export const getEdits = () => Prefs.get('edits') || {};
const setEdits = (e) => Prefs.set('edits', e);
export const editedCount = () => Object.keys(getEdits()).length;
export const pendingIds = () => Object.entries(getEdits()).filter(([, e]) => !e.pub).map(([id]) => id);
export const isPending = (id) => { const e = getEdits()[id]; return !!e && !e.pub; };

const snap = (t) => ({ title: t.title, artist: t.artist, album: t.album, tags: [...(t.tags || [])], coverUrl: t.coverUrl, artworkUrls: [...(t.artworkUrls || [])] });
function restore(t, b) {
  t.title = b.title; t.artist = b.artist; t.album = b.album; t.tags = [...b.tags]; t.coverUrl = b.coverUrl; t.artworkUrls = [...b.artworkUrls];
  delete t.orig;
}

/** Lay the saved edits over freshly loaded tracks (call after every library load). */
export async function applyEdits(tracks) {
  const all = getEdits();
  let dirty = false;
  for (const t of tracks) {
    const ed = all[t.id];
    if (!ed) continue;
    const base = snap(t);                                    // what the published library says right now
    if (ed.pub) {
      const text = TEXT.every((f) => base[f] === ed[f]) && sameTags(base.tags, ed.tags);
      const art = !ed.art || base.coverUrl !== ed.baseCover;
      if ((text && art) || Date.now() - ed.pub > 864e5) { delete all[t.id]; dirty = true; idbDel('art:' + t.id); continue; }   // it has landed
    }
    t.orig = base;
    TEXT.forEach((f) => { t[f] = ed[f]; });
    t.tags = [...ed.tags];
    if (ed.art === 'remove') { t.coverUrl = null; t.artworkUrls = []; }
    else if (ed.art) { const url = await idbGet('art:' + t.id); if (url) { t.coverUrl = url; t.artworkUrls = []; } }
  }
  if (dirty) setEdits(all);
}

/**
 * Save an edit. vals = { title, artist, album, tags: [], art } where art is
 *   'keep' (leave as is) | 'remove' | 'reset' (back to the published artwork) | a JPEG data URL (new artwork).
 */
export async function saveEdit(t, vals) {
  const all = getEdits(), base = t.orig || snap(t), prev = all[t.id];
  const next = { title: (vals.title || '').trim() || base.title, artist: (vals.artist || '').trim(), album: (vals.album || '').trim(), tags: vals.tags || [] };
  let art = prev?.art || null;
  if (vals.art === 'remove') { art = 'remove'; await idbDel('art:' + t.id); }
  else if (vals.art === 'reset') { art = null; await idbDel('art:' + t.id); }
  else if (vals.art && vals.art !== 'keep') { art = true; await idbSet('art:' + t.id, vals.art); }
  const changed = TEXT.some((f) => next[f] !== base[f]) || !sameTags(next.tags, base.tags) || !!art;
  if (changed) all[t.id] = { ...next, art, baseCover: base.coverUrl, at: Date.now() };
  else delete all[t.id];
  setEdits(all);
  restore(t, base);
  await applyEdits([t]);
  return changed;
}

/** Throw an edit away and show the published version again. */
export async function resetEdit(t) {
  const all = getEdits();
  delete all[t.id]; setEdits(all);
  await idbDel('art:' + t.id);
  if (t.orig) restore(t, t.orig);
}

export const artOf = (id) => idbGet('art:' + id);

/** Mark published edits (the library catches up after the site rebuilds). */
export function markPublished(ids) {
  const all = getEdits();
  for (const id of ids) if (all[id]) all[id].pub = Date.now();
  setEdits(all);
}

/** Any picture file -> a JPEG data URL, at most `max` px on the long side. */
export async function imageToJpegDataURL(file, max = 1200) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // transparent PNGs get a white background
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.88);
}
