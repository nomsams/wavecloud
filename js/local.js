// Audio files from this device: opened with "Open with WaveCloud" (installed app), dropped in, or picked with the button.
// They play straight from the file (a blob URL), are analysed in the browser like any song without .wcdata,
// and are never uploaded, cached offline or added to the library.
import { parseName, extOf } from './library.js';
import { hash } from './util.js';

const AUDIO_RE = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|webm)$/i;
export const isAudioFile = (f) => !!f && ((f.type || '').startsWith('audio/') || AUDIO_RE.test(f.name || ''));
export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.ogg,.opus,.m4a,.aac,.flac';

const made = new Map();   // id -> track (the same file opened twice gives the same track and blob URL)

export function localTrack(file) {
  const id = 'local-' + hash(`${file.name}|${file.size}|${file.lastModified}`).toString(36);
  if (made.has(id)) return made.get(id);
  const { artist, title } = parseName(file.name);
  const t = {
    id, file: file.name, title, artist, album: '', folder: '', duration: 0, size: file.size,
    added: new Date(file.lastModified || Date.now()).toISOString(), ext: extOf(file.name) || 'mp3',
    url: URL.createObjectURL(file), coverUrl: null, dataUrl: null, bpm: 0, keyName: '', kbps: 0, tags: [], artworkUrls: [], peaks: null,
    local: true, blob: file,
  };
  made.set(id, t);
  return t;
}

/** Tracks for every audio file in `files` (a FileList / array), ignoring anything else. */
export const localTracks = (files) => [...files].filter(isAudioFile).map(localTrack);
export const allLocal = () => [...made.values()];
