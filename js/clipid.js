// The id a video clip goes by in the files that are published (clips/*.json): the name of a clip is not written there, only this id. It is a hash of the file name
// without its folder, extension and capitals (so a clip keeps its id when it is turned from .mp4 into .gif), and it needs no list of names: the app works it out from
// the name of the file it is given and looks the clip up by it. The page (crypto.subtle) and Node both have `crypto`.
export const clipKey = (name) => String(name).replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').toLowerCase();
export async function clipId(name) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode('wavecloud-clip:' + clipKey(name)));
  return 'c' + [...new Uint8Array(d)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
}
