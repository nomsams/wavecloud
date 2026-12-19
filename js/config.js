// WaveCloud configuration. Everything is relative to the page, so it works on
// https://<user>.github.io/<repo>/ without changes.
export const CONFIG = {
  appName: 'WaveCloud',

  // Folder holding your music + the generated index.json. Can also be an absolute URL
  // (e.g. 'https://other-user.github.io/music/songs/') to stream from another repo.
  songsDir: 'songs/',

  // Folder of GIFs that dance on the beat (Disco mode, js/gifdancer.js) with its list gifs/index.json, written by: node tools/build-gifs.mjs
  gifsDir: 'gifs/',
  // Folder of video clips that come with the site (played like the clips you add yourself) with its list index.json, written by: node tools/build-clips.mjs
  // Any folder of the site, or an absolute URL of another site (then the browser, not the service worker, keeps them).
  clipsDir: 'clips/video/',
  // Dropbox link of the clips list (clips-list.json, written by: node tools/dropbox-list.mjs) that this site offers to everyone. Empty: the link is asked for once and stays on the device.
  // With a link here, choosing "NSSFW only" in the GIF settings (or having it chosen) fetches the clips that are not on the device yet, once, quietly. Anyone who reads this file can
  // read the link, and so can download what it leads to: put one here only for clips you are happy to give away.
  clipsLink: 'https://www.dropbox.com/scl/fi/7780ms2wa6ethqewd5d27/clips-list.json?rlkey=ncj6a674zwobzh1sfyicz8ke7&st=hb88nlbc&dl=0',
  manifest: 'index.json',            // relative to songsDir

  // Fallback when index.json is missing: list the repo through the GitHub API.
  // Leave null to auto-detect from <user>.github.io/<repo>.
  github: { owner: null, repo: null, path: 'songs' },

  audioExt: ['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'weba', 'webm'],
  audioCacheMaxMB: 0,                // 0: songs stay on the device until you clear the cache. A number (MB) makes the oldest ones go first.
  analysisRate: 32000,               // decode rate used for waveform + spectrogram
};

export const MIME = {
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm', webm: 'audio/webm',
};
