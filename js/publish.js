// Publishing edits: one atomic commit to the GitHub repo through the Git Data API (the browser talks to api.github.com directly).
// Needs a fine-grained personal access token with "Contents: Read and write" on this repository only. The token is kept in this
// browser's localStorage and is sent nowhere except api.github.com.
import { CONFIG } from './config.js';
import { detectRepo } from './library.js';
import { getEdits, artOf } from './edits.js';

const API = 'https://api.github.com';
const TOKEN_KEY = 'wavecloud.ghtoken';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
export const setToken = (t) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

/** { owner, repo } of the site's own repository, or null (local server, or songs hosted elsewhere). */
export const targetRepo = () => (/^https?:/i.test(CONFIG.songsDir) ? null : detectRepo());
const songsPrefix = () => CONFIG.songsDir.replace(/^\.?\//, '').replace(/\/+$/, '');

async function gh(token, path, { method = 'GET', body, allow404 = false } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 404 && allow404) return null;
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).message || ''; } catch { /* ignore */ }
    const e = new Error(r.status === 401 ? 'GitHub did not accept the token (wrong, expired or revoked)'
      : r.status === 403 || r.status === 404 ? 'The token cannot write to this repository (it needs “Contents: Read and write” for it)'
      : `GitHub said: ${msg || r.status}`);
    e.status = r.status; throw e;
  }
  return r.status === 204 ? null : r.json();
}

/** Checks the token against the repo; resolves { owner, repo, canWrite, branch }. */
export async function checkToken(token) {
  const t = targetRepo();
  if (!t) throw new Error('Open WaveCloud on its github.io address to publish (the repository could not be detected here)');
  const r = await gh(token, `/repos/${t.owner}/${t.repo}`);
  return { ...t, canWrite: !!r.permissions?.push, branch: r.default_branch };
}

const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const utf8 = (b) => decodeURIComponent(escape(atob(b.replace(/\n/g, ''))));
const stem = (file) => file.replace(/\.[^./]+$/, '');

/**
 * Commit every pending edit. `tracks` are the library tracks that have an unpublished edit.
 * Writes <song>.meta.json (title/artist/album/tags) and replaces the artwork inside <song>.art/.
 */
export async function publishEdits(tracks, onStep = () => {}) {
  const token = getToken();
  if (!token) throw new Error('Add a GitHub token in Settings first');
  const info = await checkToken(token);
  if (!info.canWrite) throw new Error('This token can only read the repository: give it “Contents: Read and write”');
  const { owner, repo, branch } = info, base = `/repos/${owner}/${repo}`, root = songsPrefix();
  const edits = getEdits(), tree = [], names = [];

  onStep('Reading the repository…');
  const ref = await gh(token, `${base}/git/ref/heads/${encodeURIComponent(branch)}`);
  const headSha = ref.object.sha;
  const head = await gh(token, `${base}/git/commits/${headSha}`);

  let n = 0;
  for (const t of tracks) {
    const ed = edits[t.id];
    if (!ed) continue;
    n++; onStep(`Preparing “${ed.title}” (${n} of ${tracks.length})…`);
    names.push(ed.title);
    const o = t.orig || ed;

    const textChanged = ['title', 'artist', 'album'].some((f) => ed[f] !== o[f]) || (ed.tags || []).join('\u0000') !== (o.tags || []).join('\u0000');
    if (textChanged) {
      const path = `${root}/${t.file}.meta.json`;
      const cur = await gh(token, `${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`, { allow404: true });
      let side = {};
      try { if (cur?.content) side = JSON.parse(utf8(cur.content)); } catch { /* start fresh */ }
      Object.assign(side, { title: ed.title, artist: ed.artist, album: ed.album, tags: ed.tags || [] });
      const blob = await gh(token, `${base}/git/blobs`, { method: 'POST', body: { content: b64(JSON.stringify(side, null, 1) + '\n'), encoding: 'base64' } });
      tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    }

    if (ed.art) {
      // replace everything in <song>.art/ right now (listed from the repo, so an earlier publish that is not built yet is replaced too)
      const dir = `${root}/${stem(t.file)}.art`;
      const listing = await gh(token, `${base}/contents/${dir.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`, { allow404: true });
      const old = new Set((Array.isArray(listing) ? listing : []).filter((x) => x.type === 'file').map((x) => x.path));
      if (ed.art === 'remove' && t.coverFile) old.add(`${root}/${t.coverFile}`);   // also a plain "<song>.jpg" next to the song
      for (const p of old) tree.push({ path: p, mode: '100644', type: 'blob', sha: null });
      if (ed.art !== 'remove') {
        const url = await artOf(t.id);
        if (!url) throw new Error(`The new artwork for “${ed.title}” is missing on this device. Choose it again.`);
        const blob = await gh(token, `${base}/git/blobs`, { method: 'POST', body: { content: url.split(',')[1], encoding: 'base64' } });
        tree.push({ path: `${root}/${stem(t.file)}.art/01-cover-${Date.now().toString(36)}.jpg`, mode: '100644', type: 'blob', sha: blob.sha });
      }
    }
  }
  if (!tree.length) throw new Error('Nothing to publish');

  onStep('Committing…');
  const newTree = await gh(token, `${base}/git/trees`, { method: 'POST', body: { base_tree: head.tree.sha, tree } });
  const msg = names.length === 1 ? `Edit “${names[0]}”` : `Edit ${names.length} tracks: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}`;
  const commit = await gh(token, `${base}/git/commits`, { method: 'POST', body: { message: msg + '\n\nEdited in the WaveCloud app.', tree: newTree.sha, parents: [headSha] } });
  await gh(token, `${base}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha: commit.sha } });
  return { owner, repo, branch, files: tree.length };
}
