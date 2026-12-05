// What changed in WaveCloud, newest first. Shown on the "What's new" page (sidebar, Library, Settings) and once after an update.
// Add an entry at the TOP for every release and set `VERSION` to its number.
export const CHANGELOG = [
  {
    v: '2.1.0', date: '2026-12-05', title: 'Auto-DJ upgrade, What\'s new',
    items: [
      'New: this What\'s new page, shown once after an update, and a "Check for update" button in Settings. The installed app updates itself, no reinstall needed.',
      'The tempo glide now starts before the mix and is finished before the next song\'s kicks come in, so the next song arrives at exactly its own speed. No long, slow speed changes any more.',
      'Songs are analysed into intro, drop, melodic part, break and outro. Mixing out starts after the last big drop; when a drop falls into a melodic part, the mix is a cut on the bar line.',
      'A song that starts with a melody is laid over the outro of the previous song; two drum parts overlap only briefly.',
      'Auto-DJ learns: it prefers liked songs, avoids songs you skip, never repeats what just played, keeps a "Play next" song next, and falls back to a plain fade when a beat grid is unsure.',
      'New options in the DJ tab: energy style (wave, rising, steady), mix length, and Endless (adds matching songs when the queue runs out).',
      'Lighter on the battery: the DJ clock wakes up less often while nothing is about to happen.',
    ],
  },
  {
    v: '2.0.0', date: '2026-12-05', title: 'DJ mode v2',
    items: [
      'The beat grid of every song is now fitted much more precisely (tempo to 0.001 BPM, separate beat phase near the start and the end), so mixes stay in time.',
      'Both songs follow one shared tempo that glides smoothly to the next song\'s own speed. Nothing is sped back up afterwards.',
      'Mixes are phrase aligned and longer: the bass swap lands where the outro starts, the next song\'s intro ends right there, up to 32 bars.',
      'Auto-DJ plans the next 8 songs as a path around the Camelot wheel (circle of fifths) with matching tempo and a rising / falling energy arc, in Smooth and Full DJ mode.',
      'Next (also from the lock screen) starts a short synced blend on the next beat and switches the screen at once. The mix clock keeps running with the screen off.',
      'The DJ tab shows the planned songs with key and tempo, and the live sync error during a mix.',
    ],
  },
  {
    v: '1.9.0', date: '2026-12-05', title: 'Bug fixes',
    items: [
      'A tempo-matched song no longer keeps its changed speed for the next song, and pausing in the middle of a mix no longer leaves one deck silent.',
      'The second DJ deck is prepared inside the tap that starts playback, which iPhones require.',
      'Files from this device now get beat and key data too, so DJ mode works for them.',
      'The sleep timer fades out both decks. The offline shell list is complete.',
    ],
  },
  {
    v: '1.8.0', date: '2026-12-04', title: 'Local CMS',
    items: [
      'Edit title, artist, album, tags and artwork of published songs with the local CMS (npm run cms). The artwork picker shows which pictures are already used.',
    ],
  },
  {
    v: '1.7.0', date: '2026-12-04', title: 'DJ mode',
    items: [
      'Two decks with tempo, high-pass, low / mid / high, low-pass and volume each, plus a crossfader. Smooth (synced crossfade) and Full DJ (bass swap, drop swap, key-aware) modes.',
      'A master level tracker keeps the sum of both songs at the level it had, so mixes never jump in volume.',
      'Tempo detection now fixes half-time mistakes (a 176 BPM song read as 88).',
    ],
  },
  {
    v: '1.6.0', date: '2026-12-04', title: 'New tracks, sleep timer, equalizer',
    items: [
      'New songs get a "New" mark and a banner, and installed Android Chrome can show a number on the icon and a notification.',
      'Sleep timer with a fade-out, a five-band equalizer with presets, and "Open with WaveCloud" for audio files from the phone.',
      'Disco mode buzzes the phone on every kick (Android). "Keep screen on only while charging" for a dock mode.',
    ],
  },
  {
    v: '1.0.0', date: '2026-12-01', title: 'WaveCloud',
    items: ['Full-screen player with waveform and spectrogram, Disco mode, playlists and likes, offline songs, bass boost, themes and installable app.'],
  },
];

export const VERSION = CHANGELOG[0].v;
