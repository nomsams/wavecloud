// Clips that live in the user's own Dropbox instead of in the repo. The links stay on the device (never in the repo).
// A web page can only fetch a Dropbox file from its own file link (https://www.dropbox.com/scl/fi/<id>/<name>?rlkey=<key>), read from dl.dropboxusercontent.com, which allows
// it (CORS, Range). A folder link does not work: its first redirect has no CORS header, so the browser refuses it. So every clip has a link of its own, collected in one small
// list file, clips-list.json, which is itself a file in the Dropbox: the app is given the link of that one file. node tools/dropbox-list.mjs makes the list.
export const LIST_NAME = 'clips-list.json';
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;

/** the link of one Dropbox file (as pasted: …dropbox.com/scl/fi/<id>/<name>?rlkey=…&dl=0) -> the address the app fetches, or null if it is not one */
export function parseFileLink(text) {
  let u; try { u = new URL(String(text || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || !/^(www\.|dl\.)?dropbox(usercontent)?\.com$/i.test(u.hostname)) return null;
  const m = /^\/scl\/fi\/([\w-]+)\/([^/]+)$/.exec(u.pathname);
  const rlkey = u.searchParams.get('rlkey');
  if (!m || !rlkey || !/^\w+$/.test(rlkey)) return null;
  return `https://dl.dropboxusercontent.com/scl/fi/${m[1]}/${m[2]}?rlkey=${rlkey}&dl=1`;
}
/** the file name inside a link, decoded */
export function nameInLink(text) {
  try { return decodeURIComponent(new URL(String(text)).pathname.split('/').pop() || ''); } catch { return ''; }
}
/** what to show of a link: enough to know which file, not the key */
export const labelOf = (link) => { const m = /\/scl\/fi\/([\w-]+)\//.exec(link || ''); return m ? 'Dropbox …' + m[1].slice(-6) : ''; };

/** clips-list.json -> [{ file, size, url }] (video files with a size and a Dropbox link, no folders in the name, sorted) */
export function parseList(json) {
  const files = Array.isArray(json) ? json : json?.files;
  if (!Array.isArray(files)) return [];
  const out = [];
  for (const f of files) {
    const url = f && parseFileLink(f.link || f.url);
    if (url && typeof f.file === 'string' && VIDEO.test(f.file) && !/[\\/]/.test(f.file) && f.size > 0) out.push({ file: f.file, size: Number(f.size), url });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file, 'en'));
}
/** the link of the pack of picture sheets that the list names ("sheets": a Dropbox file link), as the address to fetch, or null */
export function parseSheets(json) { return Array.isArray(json) ? null : parseFileLink(json?.sheets); }
export const mb = (bytes) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0) + ' MB';
