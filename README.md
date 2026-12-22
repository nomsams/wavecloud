# WaveCloud

### ▶ Live site: **[nomsams.github.io/wavecloud](https://nomsams.github.io/wavecloud/)**

A SoundCloud-inspired music site that lives entirely in a GitHub repo and is served by GitHub Pages
(plain HTML + CSS + JavaScript, no build step for the site itself). Mobile first, desktop included.

- **Full-screen player**: the artwork fills the screen (it drifts with the track; several artworks crossfade along the
  timeline) and under it only a zoomed window of the waveform scrolls past a fixed playhead (bright = played, dim = left),
  plus a thin whole-track bar and elapsed/remaining time. Drag the waveform to scrub.
- **Install as an app** (Android/desktop Chrome: *Install* button on the home page and in Settings; iPhone: Safari → Share → *Add to Home Screen*).
  Installed, it runs full screen, and the icon has long-press shortcuts (Shuffle everything, Likes, Search). It also shows up in the
  system Share sheet: share a song title or link to WaveCloud and it opens a search for it
- **Save offline**: the *Offline* button on any list (or *Settings → Save all*) stores songs on the device; they then play instantly
  without internet. Installed apps also ask the browser to protect that storage from automatic clean-up
- **DJ mode** (the *DJ* tab in the full player, or *Settings → DJ mode*): the next song is lined up on a second deck and mixed in
  on the beat while the current one plays. Two decks, each with tempo, high-pass, low / mid / high, low-pass and volume, plus a crossfader;
  the sliders move by themselves while a mix runs and can be grabbed any time, and the *Next* button becomes a quick synced cut.
  - **Smooth**: tempo-matched (pitch preserved) crossfade with the beats lined up, 16 bars long, centred on the start of the outro.
  - **Full DJ**: a long (up to 32 bars, about 45 s) phrase-aligned blend: the second song comes in on the highs with its bass cut, the
    fader rises slowly while the first song dips a little, then a **bass swap** exactly where the first song's outro starts (the second
    song is cued so that its intro ends right there) and the first song fades out. If the next song has a drop,
    its pre-drop plays under the outgoing song and the **drops are switched**; clashing keys get a short cut instead of a long blend.
    **Auto-DJ order** plans the next 8 songs of your queue as one path around the Camelot wheel / circle of fifths (a beam search over
    key: same, ±1 = a fifth up / down, relative major / minor, +2 boost; close tempo, half / double time counts; and an energy arc that
    builds up and comes back down). The console shows the planned songs with their key and tempo. It also learns from you: liked songs are
    preferred, songs you skip within 25 s are avoided for a while, recently played ones are skipped, a song you add with *Play next* stays
    next, and songs with an unsure beat grid get a plain fade. Options: *Energy* (wave / keep rising / steady), *Mixes* (short / normal / long)
    and *Endless* (when the queue runs out, matching songs are added from the library).
  - **Fly DJ** (`js/flydj.js`, `fly/`): *Mixed by* in the DJ tab chooses who makes the transitions: **Fly DJ** (default), **Fly DJ (drop
    mix)** or the **Auto-DJ**. The fly is two small spiking nets: one listens to both songs ahead of time and marks every beat where it
    hears it (no steady tempo is assumed), the other sets volume and high-pass of both decks beat by beat. A kick finder (`fly/kicks.js`) then
    moves each stretch of beats onto the start of the kick's transient, without adding, dropping or renumbering a beat. The new song's speed is re-set
    every beat. With the drop and outro marked (`md` / `mo` in the song list) the drop lands on the outro; otherwise the fly picks the moment itself. The
    Auto-DJ stands in while the fly is still listening, for songs it cannot match (tempo more than 10 % apart, 3/4), for *Next* and for
    mixes you drew in the Mix lab. A fly downloads and decodes both songs in the browser (the only part of the app that does). Beat analysis window and filters (`fly/mel.json`) are from Beat This! (MIT, `fly/LICENSE.beat-this.txt`).
  - **The fly's page** (`#/fly`, `js/flypage.js`; *Watch the fly* in the DJ tab, or Library): the fly at two turntables on the dancer's party
    stage, with maps of both nets (neurons light up when they fire), what its ears hear and what its eyes see ahead.
  - **Bass swap with jerks** (`js/jerks.js`, used by the player's Auto-DJ and the controller's AUTO): the incoming song is queued with its bass removed and its
    filter closed; before the swap it grabs the bass in short bursts (patterns *accelerating*, *breathing*, *stutter*, each burst with a sudden lift of its level
    and an open filter), then the swap itself is sudden, and after the drop the outgoing song takes the bass back for a beat or two; every knob then returns to
    normal. *Settings → Auto-DJ mix style* chooses Varied / Always / Smooth only. Not used for clashing keys or when the next song starts with a melody.
  - **Voice**: a rudimentary voiced / unvoiced detector (`voicePass` in `js/dsp.js`: 8 kHz, high-passed, autocorrelation of 80 ms frames, steady synthesizer notes rejected) gives the share of every second that is sung or spoken (`vx`) and the typical pitch of the voice (low / high / unsure, `vc`). The planner (`voiceOverlap` in `js/automix.js`) keeps voices from meeting in a mix and is stricter for a low voice over a high one; it tries other lengths and phrases, a clean cut, and the **loop transition** (the player loops a voice-free piece of the old song from a decoded snippet and drops it on the bass swap; the controller loops by jumping back in the song with its own beat loop, `autoLoopOn` in `js/ctl-engine.js`).
  - **The recipe** (`recCurves` in `js/automix.js`): a blend from A's outro into B's intro is a staged bass hand-over: B comes in without bass and rises in dB, A's bass goes to 30 % while B's goes to ~55 %, A sinks slowly, then B gets 100 % bass and A 0 on a phrase line. `lvi` / `lvo` (level of the first bars / the outro next to the loud parts) set a small level lift for B's intro; the swap avoids sung phrases of A (`vx`).
  - **Where the mix goes** (`loudEnd` in `js/automix.js`): unless you cued an outro, the bass swap sits at the end of A's last loud bar, B is taken from near its start, the tempo has arrived before B is heard and A is gone about a bar after the swap (`goneAt`). These rules come from example mixes made in the Mix lab.
  - **Pitch lock** (`js/keylock-worklet.js`): a deck plays like a record and an AudioWorklet turns the pitch back, with about one splice a second at a matching spot, because the browser's own time stretch makes chords and bass sound out of tune. It spots drum hits on the way in and makes each one leave exactly one delay later, so the splices do not move the kicks. Used by the player's Auto-DJ, the Mix lab and the DJ controller; scratches and tape stops let the pitch follow the speed.
  - **Spectral carving and slam**: the mix info keeps bass / mid / high levels of every bar (`bl`, `bm`, `bh`). `overlapStats` in `js/automix.js` measures how much two songs share the mids and highs over the planned mix; `mixCurves` carves the old song's mids / highs (and thins the new one) by that amount. For tempos beyond +-10 % the player's Auto-DJ does a **slam** (the 'brake' type with `slam`: echo-out on A's phrase line, B hits at its own tempo from its intro).
  - **Song structure**: the build analyses every song into intro / drop / melodic part / break / outro, whether it starts with a melody or
    with bass and drums, and what follows the last drop. Mixing out starts after the last big drop. If that drop falls into a melodic part
    there are no bars to blend into, so the mix is a **cut** on the bar line (the next song's drop, or its first bar, lands exactly there).
    A song that starts with a melody is laid over the outro of the previous one; two drum parts overlap only briefly; melody into melody is a
    soft crossfade.
  - **Tempo and sync**: both songs follow one shared tempo that glides smoothly (S curve) from the first song's tempo to the second's own,
    so the second song arrives at its natural speed and never has to be sped back up. The beat grid is fitted at build time (tempo to
    0.001 BPM, separate phase near the start and the end of every song) and the second deck is phase-locked to the first one's beats
    (smoothed PI controller, at most 1.2 % speed trim, none after the swap; the console shows the live error, typically a few ms). Time
    stretching smears kicks, so the glide starts about 6 bars *before* the mix (12 before a cut), while the first song plays alone, and is
    finished before the next song's kicks arrive: it enters at exactly its own speed. When the old song sings or plays a melody in the bars before the mix, the glide is moved there (`tempoWindow` in `js/automix.js`), where a change of tempo is least heard. Speed never jumps (at most 1.5 % per second), and a
    song that is still off its own speed (after a quick *Next*) is back to normal within a few seconds.
  - **Next / lock screen**: *Next* starts a 2-bar synced blend on the next beat and switches the screen and lock-screen info at once.
    The mix clock runs in a worker so it keeps going with the screen off, and phones that only load the metadata of the second deck
    are handled (it joins at the right place in the bar). If the blend cannot start within 4 s the app just skips normally.
  - A **master level tracker** remembers how loud the music was before a mix and holds the sum of both songs at that level (plus a
    limiter and loudness matching of the two songs), so two songs adding up never cause a volume jump.
  - Everything is worked out beforehand: the build stores beat grid, bar line, intro / outro, drops, energy, loudness and key per song
    (`mix` in `songs/index.json`, see `js/mixinfo.js`). The tempo detection also fixes half-time mistakes (a 176 BPM track read as 88);
    old `.wcdata` files are recomputed automatically once (`ANALYSIS` in `tools/build-manifest.mjs`).
  - **The one and the meter**: the beat grid is fitted to the kick drum where the kick is a clear pulse. The downbeat (beat 1 of the bar) is voted
    from the accent of every beat (kick below 130 Hz, snare / clap above 1.5 kHz, on 2 and 4 in 4/4) together with where the music changes; 3/4 is
    detected from the repeat of the accents after 3 and 6 beats against 4 and 8 (4/4 is the default). 3/4 songs get bars of 3 beats everywhere, and a
    mix between different meters is a soft beat-synced crossfade. Where the biggest changes of parts, and the chord and bass notes, clearly point to another
    beat, that one wins (`barCues` in `js/dsp.js`). This is still a guess on songs without clear changes.
  - **Structure from the coloured waveform**: `computeMix` reads the 100 columns / s detail data (low / mid / high) and finds kicks as low-band
    transients. Bar-level change peaks vote for the phrase phase (which of the 4 bars starts a phrase); bar 0 is moved there and intro, outro, drops,
    breaks and sections snap to the strongest change nearby and onto that 4-bar grid. Mixes are planned in seconds (about 40 s for Normal).
  - Limits: it needs Web Audio, so on iPhone it stops when the screen locks (like Bass Boost); beat sync is within a few milliseconds
    in the browser tests, but tempo-matching only works within about ±12 % (otherwise it falls back to a plain crossfade).
- **DJ controller** (the *DJ* button in the full player, or *Settings → DJ controller*): a manual two-deck controller for landscape
  full screen (fullscreen + landscape lock where the browser allows it; on iPhone turn the phone). It has its own audio engine, so it
  does not disturb the normal player. Everything is multi touch (one pointer per finger):
  - Each deck: waveform with beat grid (both decks side by side), jog wheel (centre = scratch, rim = pitch bend), tempo fader (±8 / ±16 %),
    **SYNC** (tempo + beat phase, half / double time), CUE, PLAY, 4 hot cues (saved per song), beat loops 1 / 2 / 4 / 8.
  - Mixer: GAIN, FILTER (one knob, low-pass / high-pass), HIGH / MID / LOW (LOW fully down = kill), meter and channel fader per deck,
    crossfader, master knob. Double tap resets a knob or fader. *LOAD* opens a track picker with *Best match* sorting by key and tempo.
  - **TAP** (per deck): tap on the beat, 4 taps or more, and it works out the tempo (robust line fit, snapped to a round BPM when close) and moves the
    beat grid onto your taps; the ◂ ▸ buttons in the waveform corner nudge the grid by 5 ms steps. Pinch (or − / +) zooms a waveform and *OVL* draws
    the other deck's waveform over it. **BPM − / +** change the grid tempo in 0.1 steps (hold to repeat) around the beat under the
    playhead. Saved per song. Hold a hot cue pad to remove it. Loop buttons are off by default (*Settings → Loop buttons*).
  - **One brain for both Auto-DJs**: `js/automix.js` holds `planMix` (what to do for a pair of songs: blend / drop swap / cut / smooth / fade, where it starts, how long, tempo glide, cue of the next song)
    and `mixCurves` (the wanted state of both songs at every moment: crossfade gains, EQ in dB, filters in Hz, echo-out window, jerks, riser). The player's `js/dj.js` applies them to audio nodes,
    the controller's `js/ctl-engine.js` (`autoCurves`) maps them to its knobs (dB to EQ knob, hp / lp to the single FILTER knob, the two channel gains to one crossfader position).
    The controller adds the tape stop for songs that cannot be tempo matched.
  - **Platter display**: each jog wheel carries a canvas with a song ring (progress, parts, cues, loop), beat dots, BPM, key and time. **÷2 / ×2** rescale the grid tempo.
    **Fine search**: dragging on a waveform or its overview strip moves the song by the distance dragged at the current magnification. Normal scrubbing never magnifies: the finger has to
    rest (or crawl below about 28 design units/s) for `FS_DWELL` = 0.45 s, a small ring fills in the corner, then the magnification
    grows over `FS_RAMP` = 0.9 s (equal steps on a log scale, up to ×10 on the waveform, ×25 on the strip). Speed is measured over 90 ms
    windows so the jitter of a resting thumb does not count; going faster than `FS_LEAVE` ends it and the dwell starts over.
    The constants are at the top of `js/ctl-ui.js`.
  - **Transition toolbox** (controller AUTO and the player's Auto-DJ): bass swap with jerks (`js/jerks.js`), echo-out (a feedback delay at a dotted eighth per deck, fed after the EQ and returned
    straight to the bus so the tail outlives the fader), tape stop (controller only: `playbackRate` ramps down with `preservesPitch` off, used when the tempos cannot be matched),
    resonant filter sweeps (the biquad Q grows towards the ends), and a mix length from the sections (shorter of outro and intro: 4 / 8 / 16 bars, the idea of Mixxx's AutoDJ).
  - **Detailed colour waveform**: `detailPass` in `js/dsp.js` stores 100 columns per second (peak, low, mid, high; low < 150 Hz, high > 2.5 kHz,
    each band scaled by its own 99th percentile) at the end of every `.wcdata`. The deck waveform colours them like Serato (bass red, mids green, highs blue,
    a brighter core that grows with the bass) and shows what happens in the song: a ribbon with intro / main / melody / break / outro, DROP markers
    and a counter such as *BREAK in 8 bars* (from `mix.secs` / `mix.drops` in `js/mixinfo.js`). Songs without `.wcdata` keep the plain peak waveform.
  - **Kick-based sync**: the beat grid is fitted to the kick drum (a low-band transient followed by bass, `kickGrid` in `js/dsp.js`), so synced
    songs line their kicks up. It falls back to the spectral grid when a song has no clear kick pulse.
  - **Tempo ratio check** (`tempoAlias` in `js/dsp.js`): the autocorrelation can lock onto a syncopated pattern (176 BPM read as 117). The hits of a
    song fall on the beats, eighths and sixteenths of its real tempo, so the 2:3, 3:4, 4:5 (and inverse) relatives of the estimate are tested and one
    that clusters the hits at least 1.4x better wins. Under 95 BPM with drums as strong halfway between the beats, the count is doubled.
  - **Kick lock** (`kickLock` in `js/dsp.js`, `kl = [[time, ms]…]`): the loudness around the kick beats is averaged on a 1 ms envelope (windows of
    48 beats) and the grid is shifted onto the steepest rise, so two mixed songs do not flam. The players also compare the real beats of both songs with the plan
    while they mix (`liveDrift` in `js/automix.js`), except where the beat tracker below jumps around and is only guessing.
  - **Beat tracker for songs that do not keep time** (`beatPath`, `warpPoints`, `tempoSpread` in `js/dsp.js`): the dynamic-programming tracker of
    Ellis (2007) finds the best path of beats through the onset strength, `C(t) = O(t) + max[C(τ) − α·ln²((t−τ)/P)]`, so it may speed up, slow
    down and bridge a breakdown. Where the straight grid fits under 85 % of the song, the path is steady and it collects ≥ 1.3× the onset energy
    of the straight grid, the song gets *warp points* `wp = [[time, shift]…]` (one per ~8 beats); a jump of more than 40 ms between two points is
    treated as an edit (the grid switches there), smaller shifts are interpolated (`js/gridmap.js`). A tempogram (autocorrelation per 12 s) gives
    `tv`, how much the tempo wanders in %. Machine-made songs get no warp points and behave exactly as before.
  - **Loudness**: integrated LUFS to ITU-R BS.1770-4 (K-weighting, 400 ms blocks, absolute gate −70 LUFS, relative gate −10 LU; `lufsOf` in
    `js/dsp.js`, checked against the EBU −23.0 LUFS reference sine) from the real stereo signal at the build, used to match the levels of two songs.
  - **Key and harmonic matching** (`keyPass` in `js/dsp.js`): spectral peaks give one chroma above 80 Hz and one for the bass, each correlated with a
    "notes of the key" template with a small head start for minor. The template detector is adapted from
    [recordbox](https://github.com/adamsardo/recordbox) (MIT, © 2026 Adam Sardo). Krumhansl–Kessler / Temperley profiles are the second opinion that
    feeds the confidence. `automix.js` `harmonyRel` turns
    the 24 key scores into probabilities (softmax) and takes the expected Camelot score over both songs plus the cosine similarity of the two chroma
    vectors: an unsure key lands in the middle instead of being trusted. Tempo glides run through a minimum-jerk curve (`ease`, the 10τ³−15τ⁴+6τ⁵
    polynomial) on a logarithmic tempo scale.
  - **Idle and mobile**: with nothing playing and no finger down the DJ page redraws 4 times a second instead of 60 (`awakeUntil` in `js/ctl-ui.js`
    wakes it for 0.7 s after every engine change), the overview strip of a song is drawn once into an `OffscreenCanvas` and only copied each frame,
    and the waveform colours come from a table instead of strings built per column.
  - **Pre-roll** (⟲4 / ⟲8 / ⟲16 / ⟲32 under the hot cues): takes the point where the deck is (snapped to the beat grid), jumps that many beats before it and plays,
    in phase with the other deck (SYNC on) or on its next beat, so the point (say a drop you marked with a hot cue) lands exactly on the beat.
  - **MATCH** glides a deck's tempo fader to the other deck's tempo (no beat lock). Drag a waveform to scroll through the song, tap its
    overview strip to jump.
  - **SPLIT** (top bar, use headphones): right ear = main mix, left ear = pre-fader preview of the deck that is not playing live
    (or of the decks whose 🎧 button is lit); *CUE LVL* sets the preview volume. Not recorded by REC.
  - **REC / SEQ**: every action (knob, fader, tempo, play, cue, loop, load) is recorded with the time, the position in the song, the tempo
    and the level. The sequencer shows a lane per control plus a song lane (where in the song was something done), plays a recorded set
    back on the controller (the controls move by themselves), can start from any point, and has a log. Sets are stored on the device (last 12).
    **Send** (in SEQ) turns a recording into mix examples (`js/recmix.js`: the hand-overs between the decks, where the bass changed over and
    every knob once per beat) to learn from; with the local server they go to `feedback/mix-feedback.jsonl`, elsewhere into a file.
  - **AUTO**: the Auto-DJ drives the controller (next song, tempo glide, bass swap, crossfade); touching a control takes it over.
  - Limits: scratching uses seeks on an `<audio>` element, so it is stuttery by design; not tested on every phone.
- **Sleep timer**: *Settings → Sleep timer* stops the music after 10-60 minutes, fading out over the last
  20 seconds (not on iPhone, which ignores web volume), or at the end of the current song
- **Equalizer** (sidebar / *Library* / *Settings*): five bands (60 Hz - 14 kHz, ±12 dB) with presets (Flat, Bass, Club, Vocal, Treble, Late night).
  It sits in front of Bass Boost, lowers the overall level by the biggest boost so nothing clips, and is saved on the device
- **Play files from this device**: *Library → Play files from this device*, drag a file onto the page, or - once the app is
  installed on Android / desktop Chrome - choose *Open with → WaveCloud* in the file manager. They play straight from the file,
  get a waveform, BPM and key like any song, and are never uploaded or added to the library
- **New tracks**: songs added since your last visit get a *New* mark and a banner on the home page, and the page quietly looks for more
  when you come back after a while. In the installed Android Chrome app, *Settings → New-track alerts* adds a background check
  (about twice a day) that puts a number on the app icon and shows a notification. There is no push server; the check runs on the phone
- **Dock mode**: *Settings → Keep screen on while playing → Only while charging* keeps the screen on while the phone is plugged in
  (Chrome on Android / desktop) and lets it lock normally on battery
- **Haptics**: on Android, Disco mode buzzes the phone on every kick (toggle at the top of Disco mode or in *Settings*)
- **Settings** has its own page (gear in the top bar): theme, **logo picker** (six logos: Cloud Wave, Pulse, Equalizer, Vinyl, W Wave, Broadcast),
  screen-on, sleep timer, haptics, new-track alerts, data saver, offline cache, backup
- **Mini player** on phones: a compact bar (maximise arrow, title, play, next) whose thin bottom line you can drag to scrub.
  Swipe the bar **up** to open the full player, swipe the full player **down** to minimise it
- **Spectrogram** as an "LED ribbon": theme-tinted halftone dots mirrored around the bass line, transparent over the
  artwork, edge to edge, showing 36 s at a time (`SPEC_WINDOW_SEC` in `js/stage.js`) with the waveform drawn on top; both are drawn from the same
  clock on a fixed time grid, so they scroll in lockstep
- **Dancer** (*Dancer* button at the top of Disco mode, `js/dancer.js`): a desktop-mascot style dancer after
  [FAOSDance](https://github.com/DeflatedPickle/FAOSDance). Moves, body and character are kept apart: the moves are poses on the song's beat
  grid (`js/dancemoves.js`), `js/dancerig.js` turns a pose into joints using a character's proportions, and a character only draws over
  them, so a new one is one file with its proportions and drawing, listed in `CHARACTERS` in `js/dancer.js`. Built in: the anime look
  (`js/dancechan.js`, the standard) and the classic one (`js/dancefig.js`); *Settings → Dancer look* picks. *Auto* reads the song herself from
  its detailed waveform (`js/dancemood.js`): drop, groove, melody or quiet for every bar, and how restless the whole song is (changes of
  mood, jumps in level, how hard and how often the drums hit). A move is held for 2 to 4 bars. Every move has a level from 1 to 5 (`INTENSITY` in `js/dancemoves.js`) and a phrase takes
  the moves whose level is close to the energy of its bars (`wantedLevel` in `js/dancemood.js`). Drops get ombrinho, passinho, the Caramell
  moves, fist pumps, stomps and other club moves (easier ones in a laid-back song), grooves get steps, snaps, twists and the cute ones
  (cat paw, penguin, bunny hops), melodic and quiet parts get slow
  sways with the hands on the headphones; the showpieces (Gangnam style, C-walk, moonwalk, Trump dance, hopak) come
  twice a song at most. She also knows what is coming, because the whole song is read beat by beat: a drop is where bass and level return after
  a break, she builds up for it (hand fan, air piano, then hands rising and swaying, then shaking high with the knees knocking), crouches like a spring if the music goes silent right
  before it, celebrates it with one of five landings, and spins when the beat is about to fall away. In drops a code-drawn party
  stage (`js/dancestage.js`) bounces behind her (it goes dark for a build-up), and the view, artwork and lights move with it. The dance follows the sound as it is heard (the browser output delay is
  subtracted; *Timing* under the gear button corrects the rest). Drag her; the gear button sets move, party stage, timing, speed, size and floor reflection, and loads
  your own sprite sheet (8 frames per row, one move per row, optional `.txt` with the names, e.g. FL-Chan from your FL Studio). Your sheet
  is kept in this browser only and can be recoloured to the theme, skin tones excepted (`js/dancesheet.js`). A picture of 3 × 2 poses
  on a plain background (for example from an image generator) works too: the background is cut away, the poses are lined up on their
  feet and she changes pose on every beat.
- **GIFs on the beat** (*GIF* button at the top of Disco mode, `js/gifdancer.js`): your own GIFs dance to the song like the ones under an Instagram comment. Add GIFs, a folder of them,
  or drop them on the picture; they are kept in this browser only. A GIF is not played at its own speed: every screen refresh asks the beat grid (`gridAt`, so warp points and tempo changes count)
  where the music is and `js/giftime.js` answers with the frame. *Hits* are the frames that land on a beat: as many as the loop has beats, spread evenly, turned to where the GIF moves most
  (mean frame difference on a 24 × 24 grey picture) and nudged a frame towards the strongest movement. One loop is 1/2, 1, 2, 4, 8 or 16 beats: *Auto* takes the power of two closest to the GIF's
  length in beats at the song's tempo and keeps it until the tempo moves by 6 %. Between two hits the time runs through the GIF's own frame delays (a frame held long stays held long);
  *Feel* is as drawn, lingering on the hits (smoothstep) or snapping through them (its inverse). No frame delays are written, so nothing is rounded to hundredths of a second.
  *Switch* moves to the next GIF every 8 / 16 / 32 bars, *Hits land* shifts by a fraction of a beat, *Timing* is the same one as the dancer's. GIFs are read by `js/gifdecode.js`
  (own decoder, works without WebCodecs), kept at most 320 px and 160 frames (a longer GIF loses every other frame, its timing is kept). `node tools/test-gifbeat.mjs` checks the timing and the decoder,
  `node tools/try-gifs.mjs <folder>` decodes a folder of GIFs and prints the loop and hits chosen for each.
  **GIFs that come with the site** live in `gifs/`; `node tools/build-gifs.mjs` writes `gifs/index.json` (name, size, frames of each) and the page lists them before yours. A GIF is fetched only when it is about to
  dance (the next one is read ahead, not on Data saver). Use plain letters, digits and dashes in the file names. They are about 76 MB together, so keep an eye on the size when adding more.
- **Measuring the GIF tempo**: `node tools/serve.mjs 8089`, then open `http://localhost:8089/tools/label-gifs.html` and mark the frames where each GIF's moves land (saved to `gifs/hits.json`). `node tools/score-gifs.mjs` then scores the hit-picking methods of `js/giftime.js` (even grid, fastest frame, impact with different weights) against those marks: mean and median error in ms and the share of hits within 60 / 100 ms.
- **The cut fly** (`fly/eye.js`, `fly/cut.json`, `train/`): a small spiking net (12 + 10 neurons, same family as the beat fly) that looks at how much the picture changes from one picture to the next, against the clip's own pace and its neighbourhood, and says how likely a cut is at each picture. The clip lab draws its curve in pink under the movement with a level to drag, and *Fly finds cuts* sets the cuts from it (yours stay, the ones you ignored stay out). Trained with `node train/cutfly.mjs --final` on the cuts you set (hand-written backpropagation through time, no libraries; `tools/test-cutfly.mjs` checks the gradients numerically); `--cv` trains on 4/5 of the clips and tests on the rest. Measured on clips it had not seen (a cut counts within one picture): F1 0.86 on all clips and 0.88 on the ones you tuned, against 0.78 / 0.67 for the cut finder as it was and 0.88 / 0.85 for it with the one best threshold. So it matches a well-tuned threshold without tuning and with no per-clip level; it does not beat it by much, because the movement of a picture is all it sees (the cuts it misses are in fast movement or between alike shots). Tried as the next input (`node tools/picfeat.mjs` measures them from the small copies, `node train/cutfly.mjs --cv --extra`): the colour change, the biggest change in any one part of the screen and the grey histogram of every picture, two looks each. On the 35 clips whose pictures pair with the lab's (r ≥ 0.95), the fly with them scores F1 0.840 (all) / 0.851 (tuned) against 0.833 / 0.865 without (`--paired`): no real gain, so `fly/cut.json` and the lab stay as they are. **The sound as teacher** (`node tools/audiofeat.mjs` reads the clips' own sound, `node train/soundcut.mjs --cv`): the net fed with the song instead of the picture (where it is in 1, 2, 4 and 8 beats, new sound in four bands, rise of the loudness; `soundFeatures` in `fly/eye.js`) to place the cuts of a clip from the music alone. On the 25 clips with sound, a beat grid and cuts (410 cuts), clips unseen, a cut counted within 2 pictures: F1 0.37, the same as the plain rule "a cut on every beat" (0.39); every other beat 0.30, with the best start picked per clip 0.38. The numbers say why: of the whole beats 12 % have a cut and of the half beats 8 %, no beat of the bar is preferred (0.08–0.16 of the beats of 8), the gap between cuts is mostly 1, 1.5 or 2 beats (150, 64 and 102 of 441), the cuts sit a little after the beat (phase 0–0.3 of a beat holds 170 of 441, an even spread would give 130), and new sound is only 1.2 to 1.5 times as strong at a cut as anywhere (best 80 ms before to 160 ms after the picture). The authors follow the melody, not the beat, so the sound says *when a cut may fall*, not *which beat gets one*; there is nothing for the fly to learn beyond the rhythm, so no `fly/soundcut.json` is made and nothing in the app uses it. Feeding the sound to the picture fly as extra inputs (`--sound`) did not train (F1 0.13 on unseen clips, the net fired everywhere; two tries with a lower learning rate), so that stays open: the windowed loudness of the sound has almost no range (every picture looks alike), a measure of how alone a hit is would be the next thing to try. **More pictures per second** (`node tools/nativefeat.mjs`, `node train/cutfly.mjs --cv --native`): every frame of the small copies (30 a second, 33 ms) instead of the lab's 24 a second (about 40 ms, uneven), the cuts moved to the frame where the jump peaks; the same 35 clips. The fly scores F1 0.802 (all) / 0.858 (tuned) against 0.833 / 0.865 at the lab's pictures, so no gain (a hit now has to be within 33 ms instead of 40). The old cut finder does gain (0.817 / 0.754 as it was, from 0.783 / 0.677; with its best one threshold 0.876 / 0.857, from 0.887 / 0.860), so the lab's own scan would find more cuts at the clips' own frame rate. **The clip lab now reads every picture**: `samplePictures` in `js/clipscan.js` takes every picture a clip shows (step 0; 30 a second for a 30 a second clip) and accepts a fast pass only if it dropped (nearly) none (gaps against the clip's own frame period, and the browser's own count of presented pictures), else plays at normal speed, else jumps from picture to picture; on a 30 a second clip it got 423 of 429 pictures in 7 s and its movement agrees with ffmpeg's per frame at r = 0.999. Clips already in the lab keep their old pictures until read again. `fly/cut.json` was retrained on every picture (`node train/cutfly.mjs --final --native`): on the pictures of the lab's old rate it scores 0.872 (the old one 0.890), on every picture 0.892 (the old one 0.865); each is best at the rate it learnt, and new clips are read at every picture. **Training clips with the answers** (`node tools/make-trainclips.mjs --synthetic` or `--from=<folder of free videos>`, then `node train/cutfly.mjs --cv --native --made=30`): footage is read once by ffmpeg at 30 a second (`fps=30` keeps the length), cut into pieces at the pace of the clips you set (the real gaps between cuts, half the time from the same source so the shots look alike) and joined in a new order, so every cut is known to the picture; a piece never holds a cut of its own source (found with the cut finder). `--video=<folder>` writes each made clip as an mp4 for the lab (checked: same length, 13 to 15 of 14 to 16 cuts are the biggest jumps in the video). The made clips only teach; the clips you set stay the test. With footage that ffmpeg makes by itself (moving colour fields, gradients, fractals, cellular patterns: no licence to ask about) it does not help, it hurts a little: F1 0.778 / 0.859 with 30 made clips and 0.773 / 0.824 with 100, against 0.802 / 0.858 without. Colour fields do not move like people, so the net learns what a cut looks like against the wrong kind of movement. Real footage that is free to use is what is left to try. **The tempo fly** (`node train/tempofly.mjs --native --aug=0`): the same net taught to say where the beats are from the pictures alone, the beat grid of the sound as teacher (33 clips, 1306 beats). It does mark beats better than a regular beat at the true tempo with a random start (F1 0.38 against 0.23) but only by firing often (recall 0.67, precision 0.27), and the tempo read from where its beats fall is within 4 % of the true one for 2 of 33 clips and within 8 % for 5, against 7 and 13 for always guessing 380 ms. A plain periodicity measure of the movement does no better (6 to 10 of 33). With 33 clips and a beat that the picture shows only now and then (authors cut to the melody, dancers do not move on every beat), the tempo does not come out of the pictures; the sound is where it is.
- **The cut fly on footage with no cuts at all** (`node tools/check-uncut.mjs <folder>`, `node tools/make-trainclips.mjs --from=<folder> --out=made-free2`, `node train/cutfly.mjs --cv --native --made=60 --made-file=made-free2`): the made clips' answers are only as good as the sources being one unbroken shot, and until now that was left to the cut finder. `check-uncut` reads a video at 30 a second as the small pictures and flags a picture whose change is a single jump (over 4.5 times the middle of the 90 around it, over 2.5 times its neighbours, and the picture still different three pictures later, so a flash or a shake does not count), plus every cut the cut finder sees; numbers only. Of ten free videos from Wikimedia Commons (public domain, CC0 or CC BY, one of them a street-camera livestream recording) five passed (a folk dance festival, Yoruba dancers, a street dance in Manchester, break dancers, the first 4 minutes of the street camera: about 9 minutes) and five had cuts (a film with a splice, a mix with 6 cuts, an Austrian folk dance with 2, a Macedonian one with 1, a dance video with 15): those are kept apart in `clips/local/free2/has-cuts`. The first version of the check missed the Austrian and Macedonian cuts (it counted the calm pictures round them as repeats), so the check now treats a repeat as calm; the 1906 Market Street film used before has 17 cuts of its own by the finder and is no longer used. Measured on clips it had not seen (F1, a cut within one picture, 5 folds): trained on your clips only 0.802 (all) / 0.858 (tuned); with 60 made clips from the Market Street film 0.830 / 0.859; **with 60 made from the five uncut videos 0.840 / 0.870**, which also beats the best single threshold on the tuned clips (0.857). `--advanced` (pieces played backwards, at half or double speed, with a two-picture flash that must not count) did not help: 0.840 / 0.846. `fly/cut.json` was trained on the uncut set (`--final --native --made=60 --made-file=made-free2`); it is now a swarm of 5 trained the same way, see below. The videos stay in the git-ignored `clips/local/free2`; the credit list for the CC BY ones is kept there.
- **Split points for long videos** (`tools/split-points.mjs`, `js/clipsplit.js`). A long video such as a stream with several songs has no single tempo, so this proposes the places to cut it: where the sound changes (the band spectrum before and after differs by more than it does inside a song, at 8 and 16 seconds), where it goes quiet, where the tempo changes (a doubling, halving, 3:2 or 4:3 counts as the same tempo, since a tempo finder swaps between those), and where the picture cuts. Every place is marked `sure` (a clear sound change, seen two ways, or a picture cut) or `maybe`. `node tools/split-points.mjs <video>` writes `clips/local/split/<name>.split.json`; `--export` cuts the parts out as small 480-line files (picture only, `--audio` keeps the sound), `--sure` and `--kinds=` choose which places count, `--reuse` skips the slow picture pass. `tools/split-review.html` plays 4 seconds either side of each place so you can keep or drop it or add your own; its saved file goes back in with `--review=` to cut exactly those parts. Nothing here is uploaded: the videos stay on your computer and the outputs are in the git-ignored `clips/local/`. Checked by `tools/test-clipsplit.mjs` (made-up songs of 100, 128 and 150 bpm with a gap). On a 44-minute stream it found 10 sound changes (strongest 4:34, 13:38, 36:26) and 52 picture cuts, and the parts between cuts gave 41 minutes of footage the strict uncut check passes, which the cut fly can train on.
- **Jump cuts in the made clips** (`node tools/make-trainclips.mjs --jump=0.7`). Besides joining pieces of different videos, a share of the joins cut a stretch of the same video away (0.2 to 12 seconds, mostly short, mostly inside one shot) and carry on after it, so the pictures either side are alike: the hardest cut to see. The answers are still exact, since we made the cut. Measured on your 38 hand-set clips (5 folds, clips left out): F1 0.852 to 0.857 with them against 0.840 to 0.851 without, which is inside the noise (about 0.02), so the shipped swarm is unchanged. The neurons that fire: on your clips about 42 of the swarm's 180 per picture (24 %), about 69 (38 %) on a picture with a cut.
- **Bigger flies, jitter, and what did not help** (all on your 38 clips, 5 folds with the clips left out; noise about 0.02; the shipped swarm of five 36-neuron flies scores 0.869 / 0.867 on all / tuned clips). Neurons per fly: 36 gives 0.840 / 0.870, 108 gives 0.832 / 0.852, 216 gives 0.839 / 0.856, 360 gives 0.863 / 0.859 (fewer wrong marks, 43 against 57, but the same misses). A swarm of three 360-neuron flies (`train/cutswarm.mjs --fly=f` trains one fly of a fold, `--combine` puts them together) gives 0.843 / 0.843, no better than one. A 360-neuron fly takes about 5 hours per fold to train, so the shipped swarm stays small. Jitter at test time (`train/cuttta.mjs`: one trained fly answers on shifted and scaled copies of the movement and the margins are added): without made clips it lifts 0.802 to 0.847, with made clips 0.840 to 0.852 / 0.870 to 0.871, so it mostly stands in for data the fly lacks. The new clips and jump-cut clips also changed nothing beyond noise.
- **Judges over the swarm** (`train/cutjudge.mjs`, after the fly lab's judges). A fifth of the clips a fold may learn from is set aside; the flies never practise on them and a judge learns from the flies' answers on them. Judges: equal votes with the level fitted on the set-aside clips, Hebbian trust (weight by how far apart a fly's margin is on a cut and on no cut), logistic regression with any weights, and with weights of 0 or more only (trust or ignore). Nine flies, your 38 clips with the clips left out, F1 on all / tuned clips: the shipped way (equal votes, level on the flies' own practice clips) 0.870 / 0.869; equal votes with the level on the set-aside clips 0.857 / 0.868; Hebbian 0.857 / 0.868; any-weights regression 0.842 / 0.842; trust-or-ignore regression 0.861 / 0.854 (it used 5.6 of the 9 flies). With flies that also practise on the swarm's mistakes the judges score 0.845 to 0.861 / 0.844 to 0.858 against 0.844 / 0.866 for equal votes. As in the fly lab, no judge beats equal votes (noise about 0.02, and the set-aside fifth costs the flies some practice), so the shipped swarm keeps equal votes. With `--judge-made=made-free3+made-jump3` the judge instead practises on about 200 clips we made ourselves from footage the flies never saw (exact cuts, thousands of them) and the flies keep every real clip: equal votes 0.867 / 0.871, judges 0.853 to 0.862 / 0.863 to 0.868, and with flies that practise on mistakes 0.841 to 0.850 / 0.857 to 0.865 against 0.850 / 0.865 for equal votes. The judge then trusts 8.4 of 9 flies, i.e. almost equal weights: the flies are about equally good and err in the same places, so there is nothing for a judge to choose between. The limit is what one fly sees (a movement number per picture), not how the flies are combined.
- **Two eyes** (`tools/eyefeat.mjs`, `train/cuteyes.mjs`, `make-trainclips.mjs --eyes`). Instead of one number per picture the fly is given what the two pictures look like, 6 x 6 colour each (numbers only, 108 per picture): eye A is picture i - 1, eye B is picture i, and the net decides from them and the five movement inputs whether a cut lies between. Same net, 5 folds on your 38 clips with the clips left out, trained on the real clips plus 120 made ones with their pictures, no spliced extras (they have no pictures), F1 on all / tuned clips: movement only (the control) 0.807 / 0.867, plus |B - A| 0.808 / 0.862, plus A, B and |B - A| 0.747 / 0.852 (178 wrong marks against 96). More to look at made it more eager to mark and no better at finding cuts, with 28 real clips to learn what a scene change looks like. The shipped fly stays on movement.
- **Review the labels** (`node tools/label-review.mjs`, then `http://localhost:8089/tools/label-review.html`). One timeline per clip: your labels (top lane), the fly's marks (bottom lane), a green line where the two are on the same picture, a ring where one side has nothing, and how much the picture jumps behind them. 35 clips, 104 rings: 37 marks the fly makes where you have no label and 67 of your labels it did not find; the clips with most rings come first. Click the timeline to go there (zoom with + and -), click a ring to play 1.5 s before to 1.5 s after in slow motion (, and . = one picture back and forward) and decide with y / n / s (a mark: add the label, or not; a label: keep it, or take it away). "Save" downloads label-verdicts.json and `node tools/label-apply.mjs <that file> [--dry]` puts it into the labels the way the lab's Save does (with a copy of what it replaces; reload the lab afterwards). `--repair` puts the lab's record with the names (clips/local/clips.full.json) back from the published one when it is out of date.
- **Where the cut fly is wrong** (`node tools/label-audit.mjs`, after `train/cutswarm.mjs --fold=k`). On the clips left out of each fold 346 of 413 labelled cuts are marked on the exact picture, so timing is not the problem. 44 of the 67 missed cuts sit in three clips: one with 9 labels in a strobe stretch where the picture does not jump (a gate effect: the labels are on fewer places than there are flashes), and two fast clips cut on a steady beat every 0.7 s where each jump is only 3 to 7 times the local pace (the fly finds 1 of 20 and 1 of 17). With the 4 clips that have a burst of 6 or more jumps in a second or a black stretch of 1.5 s or more left out, F1 goes from 0.869 to 0.891. The tool also lists, per clip, the marks the fly makes where there is no label, to look at in the lab: 62 % of them are sharp jumps, so some are probably cuts nobody labelled.
- **Rhythm and sound for the cut fly** (`train/cutbeat.mjs`, `make-trainclips.mjs --beat`, `train/cutfly.mjs --native --sound`). Cuts follow the music: at a cut the new sound ranks 0.80 to 0.95 of all moments of the clip in every band (low, low-mid, high-mid, high), so melody counts as much as the kick. Two ways to use it, both on your 38 clips, 5 folds, clips left out. Rhythm from the picture alone (the clip's cut spacing from the autocorrelation of its jumps; what the jumps one beat before and after look like): with made clips cut on a beat, 0.835 / 0.853 against 0.860 / 0.858 without it; with made clips cut on a beat inside one video (small jumps, like your fast clips) 0.836 / 0.867 against 0.815 / 0.839. The sound itself as 5 extra inputs (new sound in four bands and the loudness rise, the clips that have sound): 0.780 / 0.831 against 0.795 / 0.858 for the same clips without it. New sound is much more common than a cut, so on 28 clips of practice it adds eagerness, not skill. The made clips have no soundtrack, which is the missing piece: cuts snapped to the onsets of a soundtrack would teach it.
- **A swarm of cut flies** (`train/cutswarm.mjs`, `fly/eye.js`): the tricks of the fly lab (`nomsams/flyfy`, "A swarm of flies" and "Pushing past 66%"; `nomsams/flykart`, "what the fly lab learned") tried on the cut fly, every one measured on the clips left out of each of 5 folds (the 35 clips you set, trained with 60 made clips from the uncut videos; one fly and the swarms come from the same folds; a result is good to about ±0.02, as the lab says of its own). Flies that see differently: each fly practises on a random 80 % of the clips and compares a jump with a neighbourhood of 6, 12 or 24 pictures (`reach`, the cut fly's gaze circle). Results (F1, all clips / clips you tuned): one fly 0.851 / 0.858. **Voting is what matters, as in the lab**: a plain majority of the flies (a share above 0.5) 0.837 / 0.845 for 9 flies, the average of their answers 0.859 / 0.862, the average of their margins (logits, "scaled margins summed") **0.866 / 0.868** for 9 and **0.869 / 0.867** for 5, the median 0.871 / 0.862 (9) and 0.871 / 0.869 (5). So 5 flies with margins added is as good as 9 and it gains about 0.015 over one fly (about +0.01 on the clips you tuned): small and near the noise, but the same way in every size and vote that was tried, so `fly/cut.json` is now a swarm of 5 (75 kB; `makeEye` takes `{ nets }`, `cutCurve` adds up their margins; the lab reads it as before). **Boosting did not work here** (flies added in rounds, counting the cuts the swarm misses 2.5 to 4 times and the places it marks wrongly 3 times as much): 0.821 / 0.841 with 3 flies, 0.840 / 0.861 with 9, against 0.851 / 0.858 for one fly, with 70 to 80 wrong marks against 46: it leans to marking too much (the lab found the same kind of small, noisy gain: "promising, not proven"). Not tried: a learned judge (the lab found it overfits), more flies (it levels off at 9 to 15 there).
- **Visual DJ: video clips with a rhythm** (`tools/clip-lab.html`, `js/clip*.js`): `node tools/serve.mjs 8089` (it reads the videos from `~/Downloads/visualdj/downloads`, or `--clips=<folder>`), open `http://localhost:8089/tools/clip-lab.html` and press *Scan all*. Each clip is looked at once: its look (hue, saturation, brightness, contrast), pace (hits and cuts per second), style (*reveal*: stretches blacked out to the music, *scratch*: back-and-forth), sound (beats found by the beat net when the clip has music) and picture (movement and impacts every ~30 ms), and a first rhythm is made from the sound or, if there is none, from the picture. In the lab the picture is big with *TAP* right under it, the timeline under that zooms (wheel, + and -, scroll with shift or the strip), and BPM, ÷2 / ×2, spacing, start nudges, loop in/out, taps and *Whole beats* sit beside it; sound is on and the loop repeats by itself. *Map* (G) shows every clip as a dot, the closer the more alike (look, pace, tempo, how the last picture of one meets the first of the other), with the tree of nearest links. Everything is kept in ms of the clip, so it holds for a GIF made from the video later: `clips/clips.json` (lean, what the app reads), `clips/clips.full.json` (with the movement of every picture and the beats: what a model for seeing rhythm would train on), `clips/compat.json` (`node tools/clip-compat.mjs`: how well each clip follows each, positions on the map). **No video is ever stored in the repository.** In the app, videos are added next to GIFs (*Add GIFs or videos…*, kept in this browser only); a video is played over the loop of its rhythm, faster or slower so that its hits land on the song beats (`js/clipvideo.js`, `js/clipmix.js`), and with *Mix by look, pace and tempo* the next clip is the one whose first picture joins the last of the one before, with a similar look, a pace that suits how loud the song is and a tempo that needs the least speeding up; fast clips are cut in on the beat, calm ones fade. A clip stays only a few bars (a busy loop fewer, a calm one more; *This one plays* sets it per clip, *Cut after up to* is the longest) and the next comes in on a bar line from its own beginning. *Cuts inside a clip* (`node tools/recut.mjs` finds them again from the saved movement, `✂ cut here` marks one by hand in the lab) split it into parts on the beat grid; each time through the loop the parts are played in another order (k parts: k! orders, all different before one comes back), and what was shown in the last 47 s (the average time a person stays on one screen, Gloria Mark) counts as seen when the next clip is chosen. A blink of black of a quarter of a beat (60 to 160 ms, like the clips that do it themselves) covers each cut and each change of clip (*Black between cuts*). A loop edge that sits right before or after a cut is moved onto it. The lab marks clips as checked (*✓ Checked*, `N` for the next unchecked). In the lab, the time bar on top of the timeline (click: go there, drag: make a loop, drag the loop: move it, right-click: remove it), zooming in to single frames with a filmstrip (Z) and Undo / Redo (Ctrl+Z / Ctrl+Y), the waveform of the clip's sound under the timeline and the *Cut pins* mode of TAP (taps become pink pins in the CUTS strip instead of beat taps) help with the checking; *Grid from taps* rounds the BPM to a whole number, a half or a tenth, the roundest one that does not drift more than 25 ms over the clip; the published files (`clips/clips.json`, `clips.full.json`, `edits.json`, `compat.json`) name no clip: each is under an id (`js/clipid.js`, a hash of the file name without folder, extension and capitals, which the app works out from the name of the file you give it), and the record with the real names stays in `clips/local/` (not in git); a rhythm always has a loop (a grid from taps on a clip that had none gets the whole clip); a grid (*Sound's grid*, *Picture's grid*) makes the whole clip the loop, from the first beat to the last whole beat, and nothing is cropped unless you move the red ends (the old *Auto loop*, which cut the clip down to a window of 1 to 32 beats, is gone; *Whole clip* puts the ends back); clips whose cuts do not follow the beat are played on their own cut grid by default (*parts follow: automatic*), and the lab says at what rhythm the cuts repeat; *Snap to frame change* (and *Snap all cuts*) looks at the frames around each cut and puts it exactly between the old and the new shot; the waveform is coloured like the DJ screen (red kick and bass, yellow tone, blue hats); *play at half speed* (a clip can be marked in the lab; *Half speed* in the player panel: clips marked / all / never; the same loop over twice the beats, only where it fits), the *cut tap lag* (a cut pin is put 100 ms before the tap, then moved to the frame change that is really there) and *beat tap lag* (20 ms) boxes, the *sound delay* box (how much later your headphones or speakers play the sound than the picture is seen; the waveform and kick ticks are drawn where you hear them, taps are moved back by it, and it is remembered); *Align grid to the kicks* (and *…and BPM*) moves, or refits, the grid to the kicks the sound analysis found; *Export / Import* write and read every clip (or one) as .json, and every save also writes the small hand-made part to `clips/edits.json` (rhythms, cuts, marks) and keeps copies of the old data in `clips/backup/` (not in git); a clip whose pictures were read too coarsely to see its cuts is marked and rescanned without losing your edits; *cuts sit N ms after the beat* (*Measure*) tells that the editors of these clips cut a little after the kick, so that the parts start at the cut; *Cuts* finds cuts where neighbouring pictures differ by more than a level you set (the orange line on the timeline), and the strips on top of the timeline are for taps and cuts: click to add, hold to move, right-click to remove. *Parts follow* chooses between the beat grid and the clip's own cut grid (cuts that are off the beat). *Effects at the cuts* (`js/clipfx.js`: scan line, blinds, heartbeat, flash, red / cyan split, glitch, mosaic, tape) and *Bouncing layers over the back* (`js/clipbeat.js`: hearts, rings, stars, and with *Full* a grid floor and bars) are drawn over the backdrop in a neon pink / violet / cyan look; *Sharp backdrop* (off by default) plays the video itself instead of the small kept pictures. *Play behind the bars* paints the clips over the whole backdrop instead of the cover art (bars and effects stay on top). Each clip is `sfw` or `nssfw` (`content` in the clip data: video clips are `nssfw` unless the lab says otherwise) and *Show: SFW only* leaves the others out.
- **Smooth GIF changes** (`js/gifdancer.js`): two canvases, the leaving GIF shrinks and fades while the new one grows in (520 ms), the box eases between their aspect ratios; a GIF still being read is never shown half-ready, the old one stays up. The next GIF is decoded 32 beats ahead, the one after it is only fetched. Hits (`impactOf` in `js/giftime.js`) follow Davis & Agrawala, *Visual Rhythm and Beat* (2018): the moment the motion stops short.
- **Download once, keep until cleared** (`sw.js`, `js/store.js`): songs live in the Cache Storage `wavecloud-audio-v1`, covers, analysis files (.wcdata) and GIFs in `wavecloud-media-v1`; both are served from the device (songs with Range support) and
  never revalidated, and an app update only replaces `wavecloud-shell-*`, so a new release never throws them away (keep those two names). `CONFIG.audioCacheMaxMB` is 0: no limit, nothing is pushed out; a number in MB brings the
  old LRU eviction back. The first saved song asks the browser for persistent storage. A replaced song is noticed by its size in `songs/index.json` (analysis files and GIFs carry `?v=<size>` in their address), and the list of saved songs
  is rebuilt from Cache Storage if localStorage lost it. Settings → Offline cache → Clear empties both caches. `node tools/test-sw.mjs` runs the real `sw.js` against a mock Cache Storage.
- **Swipe to change song**: a sideways swipe on the full player (not on the waveform, seek bar, queue, dancers or the DJ page) or on the mini bar goes to the next song (left) or the previous one (right); it takes 100 px or a quick flick (`swipeSong` in `js/app.js`).
  The settings panels of Disco mode close on a tap outside them (`closePanelsOnOutsideTap` in `js/stage.js`); the tap is used up by closing, and a drag does not count.
- **Full screen** (the button beside the view tabs, or `F`, `js/immersive.js`): the controls fade away after 3 seconds and the first tap only
  brings them back. Disco and Spectrogram also fade into it after 10 seconds without a touch while a song plays (*Settings → Full screen
  when idle*). On iPhone, which has no browser full screen, the page does it alone.
- **Disco mode** (the *Disco* tab, or `D`): a live FFT of the output drives the lights. The kick blinks (screen flash,
  burst, ring) on the song's precomputed beat grid, and the frequency bars fall with gravity, keep floating peak caps and bounce on the
  kick. The *Bars* button chooses their style (LED, neon tubes, neon wave, liquid blob, lasers), place (mirror: the bass in the middle of the screen and the bars growing up and down from the middle line, the standard; middle, bottom, sides, top and bottom,
  ring), extras (a bead on every bar, a ghost of the bars a moment ago, sparks off the tops on every kick, light running out along the middle line) and colours (mixed: bass in the theme colour, the rest full colour; theme; synthwave); neon tubes in a synthwave mirror are the
  standard, see `js/bars.js`;
  and melodic hits throw sparkles. Flashes are capped (soft, ≤ 3 per second at 180 BPM), but skip it if you are sensitive
  to flashing light.
- **Precomputed, so phones stay light**: `node tools/build-manifest.mjs` analyses every song once (waveform peaks,
  spectrogram, BPM + beat grid, key) and saves it as `<song>.wcdata` (~100 KB, compressed) next to the song, plus peaks,
  BPM and key in `songs/index.json`. The app fetches the small file lazily and **never decodes a song** in the browser
  (it only falls back to that for files without a `.wcdata`). Audio is streamed straight into the offline cache, and
  artwork / spectrogram memory is capped. Commit the `.wcdata` files so CI does not recompute them.
- **Likes and playlists, saved on your device**: the ♥ on any track likes it (see *Library → Likes*). The **＋** button on a
  track adds it to your own playlists (create one on the spot); open a playlist under *Library* or in the sidebar to
  play, shuffle, reorder (↑ ↓), remove tracks, rename or delete it, or save the current queue as a playlist from the
  player. Everything is stored in your browser (localStorage), so use *Settings → Backup* to export / import
  a JSON copy when you want to keep it safe or move it to another device. The folders inside \`songs/\` still show up as
  *Folders*.
- **Background playback**: lock-screen / notification controls (Media Session with a proper playing state), the next
  track is preloaded and the service worker plays cached songs straight from the device (with Range support), so songs change instantly even with the screen off, and *Settings → Keep
  screen on while playing* (Screen Wake Lock; Disco mode always uses it). Note: audio effects (Bass Boost, Disco) route
  audio through Web Audio, which iPhones can suspend when the screen locks.
- **Quality labels**: each track shows its bitrate (track page; a yellow chip on lists for anything under 200 kbps).
  WAVs imported through the pairing app become 320 kbps MP3s; files that were already low-bitrate MP3s stay as they were.
- **Themes**: Match device, Light, Dark, Black & white (black + white text), Red/black/white; the half-circle button in
  the header cycles them
- Waveforms for lists and the track page, plus an **Artwork view** (cover panning behind the whole waveform)
- **Bass Boost**: one button (low-shelf + sub peak + limiter, with headroom so it doesn't clip)
- **Snappy**: waveforms ship precomputed in `index.json`, the next track is preloaded and cached offline,
  service worker for the app shell, lock-screen controls (Media Session)
- **Linkable from anywhere**: deep links, direct audio URLs (CORS-enabled), embeddable player, JSON API, `.m3u` playlist
- Formats: mp3, wav, ogg/opus, m4a/aac, flac (whatever the visitor's browser can decode)

## 1. Deploy

1. Create a GitHub repo and push this folder to `main`.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. Done. Every push runs `.github/workflows/pages.yml`, which rebuilds `songs/index.json` (titles, durations, waveform
   peaks via ffmpeg) and publishes the site.

> Limits: a Pages site should stay under ~1 GB and GitHub rejects files over 100 MB (warns at 50 MB). WAV is ~10 MB per
> minute, so convert long WAVs to mp3/m4a first (`ffmpeg -i in.wav -b:a 256k out.mp3`).

## 2. Add music

Put audio into `songs/` and push. Naming: `Artist - Title.mp3`. Sub-folders become playlists.

Artwork (any of these):

| Convention | Result |
| --- | --- |
| `Artist - Title.jpg` next to the song | cover |
| `cover.jpg` / `folder.jpg` in the folder | cover |
| `Artist - Title.art/` folder with `01-a.jpg`, `02-b.jpg` … | first = cover, all of them crossfade along the track in order |

A song without artwork gets a **generated cover** (`js/art.js`): four glowing colour blobs on a dark base. Colours are chosen in OKLCH (perceptually
uniform, so no blob outshines another) along a colour-harmony scheme (analogous, split-complementary, triad, complement); the base hue comes from the
artist, so one artist's songs look related, the track id only nudges it and places the blobs (golden-ratio spread). Deterministic: the same song always
gets the same cover, also for the lock screen (`artDataURL`).

### Pairing app (songs ↔ artwork by file dates)

Got a messy folder of audio and images? The local pairing tool groups them by creation/modified time (plus a fuzzy
name match), lets you fix the pairs, optimises the images and imports everything into `songs/`:

```powershell
node tools/pairing/server.mjs "C:\path\to\your\folder"
```

Open http://localhost:8090 → check the pairs → **Import**. Thumbnails are blurred until hover (toggle in the header).
Nothing leaves your machine; it only copies files into `songs/` and rebuilds `songs/index.json`.

- **Autosave**: pairs, names, tags, scramble flags, import choices and all settings are saved to
  `tools/pairing/.cache/session.json` as you go (status shown in the header). Changing a setting never resets pairs.
  *Suggest pairs* only fills in what is still unpaired; *Reset pairs…* is the only thing that clears them (it asks first).
- **Edit names and tags**: title, artist and comma-separated tags per song; they are written to `<song>.meta.json` next
  to the song and merged into `index.json`. Tags become filter chips on the site; the site can also sort by title,
  artist, length, BPM or key (Camelot order).
- **Artwork**: *＋ Choose artwork* opens a picker with every image (unpaired first); reorder with ◀ ▶ (first = cover) or
  unpair with ✕.
- **🔒 Scramble name** (per song): the published title/artist are shuffled, and the audio file is renamed to an opaque id
  (artwork file names too), so it won't be found by searching for the real name. The real name stays only in your local
  session. (ID3 tags *inside* an MP3 are not rewritten; strip them first if they contain the real title.)
- **File details**: format, bitrate (CBR/VBR), sample rate, channels, bit depth, plus length / BPM / key / Camelot code.
  Sort by bitrate or size.
- **Versions of the same song**: click *Analyse songs* once (cached afterwards). Every song is fingerprinted: exact
  length, tempo, key, harmony over time and average spectrum. Likely versions are grouped with the **newest first**
  (older ones are skipped on import unless you tick them), showing length/tempo/key and a "% same song" score (hover for
  the breakdown). Artwork paired with an older version moves to the newest. *Similarity ≥* controls how strict it is.
- **WAV → MP3 320 kbps** on import (pure JS encoder via `npm install`, several songs in parallel). Also available
  standalone: `node tools/convert-to-mp3.mjs <folder-or-file> [--delete]`.

### CMS (edit songs that are already published)

To change a title, artist, album, tags or the artwork of songs that are already in `songs/`, use the local CMS. It reads your
local `songs/` folder (nothing is imported or downloaded again) and only touches the files that changed:

```
node tools/cms/server.mjs "C:\path\to\your\pictures"      # then open http://localhost:8095/   (the folder is remembered)
```

- Every song is a row with editable title / artist / album / tags (saved as you type into `<song>.meta.json`).
- **Artwork…** opens a picker with the pictures from your folder. It shows which ones are **unused** and which are **used**
  (hover: by which songs), so you can pick unused ones. *Replace* swaps the song's artwork, *Add as extra* adds one more
  (several pictures crossfade along the song). You can also drop or upload a picture.
- Which source picture went to which song is remembered in `songs/artworks.json` (pictures imported earlier are recognised by
  file name or identical content).
- **Rebuild index** recomputes `songs/index.json` (audio analysis is reused, so it is quick); **Publish** runs
  `git add songs`, commit and push, and GitHub rebuilds and publishes the site.

## 3. Run locally

```powershell
node tools/build-manifest.mjs   # rebuild songs/index.json (done automatically by the pairing app)
node tools/serve.mjs            # http://localhost:8080  (Range-request capable, like GitHub Pages)
```

`node tools/make-demo-tracks.mjs` regenerates the three synthetic demo tracks in `songs/demo/` (delete that folder when
you add your own music). Without ffmpeg the builder reads wav (duration + peaks) and mp3 (duration) natively; other
formats get their waveform in the browser on first play (then cached).

## 4. Use your music from other apps

Replace `USER` / `REPO`:

| What | URL |
| --- | --- |
| Library API (JSON) | `https://USER.github.io/REPO/songs/index.json` |
| A track file (stream in any `<audio>`, player, bot …) | `https://USER.github.io/REPO/songs/<file>` |
| Playlist for VLC / mpv / foobar | `https://USER.github.io/REPO/songs/playlist.m3u` |
| Link to a track (optionally at 1:23) | `https://USER.github.io/REPO/#/track/<id>?t=83` |
| Playlist link | `https://USER.github.io/REPO/#/playlist/<folder>` |
| Embeddable player | `<iframe src="https://USER.github.io/REPO/embed.html?track=<id>" width="100%" height="166" style="border:0" allow="autoplay"></iframe>` |

Embed options: `track`, `list=<folder>`, `t=<seconds>`, `autoplay=1`, `mode=art|wave|spec`. Every share button in the app
shows these links ready to copy. GitHub Pages sends `Access-Control-Allow-Origin: *` and supports Range requests, so
`fetch()`, `<audio>`, and Web Audio from other origins all work.

To stream from a different repo, set `songsDir` in `js/config.js` to its absolute `songs/` URL.

## Video clips on the site (visual DJ)

Clips that may be shared (your own, or a licence that allows it) can come with the site and play like the clips you add yourself. They are NOT the
clips on your computer: those are never uploaded.

```powershell
winget install Gyan.FFmpeg                      # once
node tools/build-clips.mjs                      # reads ~/Downloads/visualdj/web, writes clips/video/*.mp4 and clips/video/index.json
node tools/build-clips.mjs --from=D:\clips\web --to=media/video --set-config    # other folders
```

* A folder of videos holds `credits.json`: `{ "_default": { "licence": "CC0", "author": "…" }, "some-clip.mp4": { "source": "https://…", "licence": "CC-BY 4.0" } }`.
  A clip without a licence and a source, a clip not scanned in the clip lab, or one not marked SFW there, is skipped (and the tool says why).
* Each clip is re-encoded to H.264, the short side at most 480 px, no sound, and every picture keeps its time (no resampling); each copy is checked against its original (same number of pictures, same start and length, the same picture at some of the cuts) and a copy that fails is deleted.
* **Where the folder is** is `clipsDir` in `js/config.js` (default `clips/video/`; `--set-config` writes it for you). It has to be a folder of this site.
  The rhythm, cuts and labels come from `clips/clips.json` (written by the lab), matched by the id of the file name, so rename the file freely but keep the name you scanned.
* Budget: GitHub Pages holds 1 GB in all and git keeps every version of a file for good. The tool warns above 150 MB (`--budget=`).
* The service worker fetches each clip once and keeps it (a replaced clip gets a new `?v=`; removed clips are dropped from the device).
* Then: `git add clips && git commit && git push`.

## Source videos and slow motion

Most clips are short pieces of longer videos. In the clip lab give clips cut from the same video the same **source** label (A, B, 1, 2…; not real names). The player then shows a few clips
of one source in a row, then moves to the source it has shown least lately (GIF settings → *Same source together*). Without a label a clip is grouped by size and look: a guess.
*Slow motion ×2* plays the marked clips (or all, or none) at half speed, the same loop over twice the beats.

## When a clip changes, and where it goes next

- **A clip stays at least two bars, and at least about 5 seconds** (the loop of the clip, two to three passes, at most the *Switch* setting; at 176 BPM two bars are only 2.7 s), and always comes in on a bar line, from its own start.
- **How fast a clip plays** is the song's beat against the clip's own: a loop is fitted to whole (or half) beats of the song, stretched by at most 4 % for that. Before, a loop of 11.9 or 31.9 beats did not count as whole and the clip was played at up to 10.7x (at 176 BPM; 5 of the 38 clips were outside 0.6x–1.7x); now every clip is between 0.7x and 1.5x at any tempo from 90 to 176 BPM.
- **Inside a clip that is cut into parts** (many of these clips were cut from a longer video, with a cut every beat or two): each shot stays at least **one bar**
  (*Shortest shot*: one bar, two beats, or as cut). Short parts are joined to their shorter neighbour, the lengths are rounded to whole bars (whole half bars when the
  loop is not whole bars), so every cut falls on beat 1. The clip speeds up or slows down a little for that, never beyond 0.6x–1.7x. On the 38 clips, 62 % of the shots
  were shorter than a bar at 128 BPM; now none are. The footage's own cut between two joined parts stays (it is the author's).
- **Which clip comes next:** a few clips of one source video, then a *neighbouring* source video: one of the four nearest in look and pace (70 % look, 30 % pace),
  so the look changes step by step, and the direction follows the song: when it builds up (the energy rose since the last change) towards the faster sources, when it calms
  down towards the calmer ones; the ones seen lately wait. Over 80 changes on the 38 clips: each move is 0.08–0.09 away (any two sources: 0.20 on average) and the pace of
  what plays is 0.47 while the song builds, 0.29 when flat, 0.18 when calming down.
- **Light mode** (on by default, GIF settings): kept pictures of 240 px and at most 100 per clip (not 320 and 160), two clips in memory (not three), no soft glows, half the
  hearts and stars, 16 bars (not 28), no scan-line grade, never the sharp second video. *Things that rise* can be hearts, diamonds, notes, glow dots or none; the jumping bars
  can be switched off; the frequency bars have a *Hidden* style.

## Why it was slow, and the picture sheets

Measured on the 38 clips (a desktop browser, 60 frames a second, the dancer's drawing itself costs 0.4 ms a frame): changing the speed of a clip is only a choice of which kept
picture to show, so it costs nothing. What cost a lot was **reading a clip**: every time a clip came in, the app played its video through (at 2x, one picture kept for every
step) to make its small pictures, and that takes 4 to 14 seconds of decoding per clip. With a clip change every 2 to 4 bars, that was the work the phone was doing the whole time
(decoders in memory, canvases made and thrown away), the likely reason for the slowness and the "Something went wrong while displaying this web page" crashes.

Now the small pictures of a clip (100 of them, 240 px in light mode) are kept on the device as **one WebP sheet per clip** (`js/framedb.js`, in the same IndexedDB as the clips,
about 350 to 400 KB each, 14 MB for 38 clips) with the times and the motion that go with it. A clip is then one image to decode (about 0.12 s, not 4 to 14 s) and no video is
played while the song is on. Clips that have no sheet yet are made ready in the background, one at a time, a pause between, and only while no clip is being read for the song
(the line under *Clips from Dropbox* says "getting N clips ready to play"); only one video is played through at a time.

**Hero (the highway).** A fifth view next to Waveform / Spectrogram / Disco / DJ (`S` cycles through them): five lanes (KICK, SNARE, HATS, TUNE, LEAD, named under the frets: the kick is the bass band on the song's own kick-locked beat grid, so it falls on the beat to the millisecond; the snare is the broad mid body, the hats the highs, both put on the nearest eighth or sixteenth; TUNE and LEAD are the pitched peaks of the spectrum, a peak that stands out from both neighbouring sides so drums are not taken for it, a new note each time the pitch moves more than about 1.5 semitones, and a drum hit over a held pitch does not end it; the low half of the song's own pitches goes to TUNE, the high half to LEAD; each fret lights with what is playing in its lane) and the song's notes come down a neon road to a hit line, with the
beat lines of the song's own grid on the floor (a stronger one on the first beat of each bar). It is made for looking at, not for playing: low-bit on purpose, a note has only three strengths (soft, medium, strong: different size and
brightness) and the lights at the hit line step in four levels, there are few chunky notes (about 4 a second, never closer than 0.2 s in a lane) and a held sound gets a tail in quarter seconds. `js/hero.js` `extractNotes` finds them from
the same spectrogram the Spectrogram view uses (a band rising clearly above the last 0.3 s and above a share of how much it moves around there), so a song needs nothing extra; `tools/test-hero.mjs` checks it on a made-up spectrogram
with known hits. The road is only added to the cover or the clip behind it (no box) and fades out at the top and the sides.

**TikTok dances and the swinging skirt (3.48.0).** Zero Two dance, Mwa, Hip sway, Hip shake and Shoulder flicks (`zerotwo`, `mwa`, `hipsway`, `hipshake`, `shoulderflick` in `js/dancemoves.js`) were traced off reference clips without a pose model (no download): `node tools/trace-sway.mjs <clip> <w> <h> --bands ... --spectrum` measures how bands of the figure (head, chest, hips) move sideways in a clip (period, size, and phase against each other; only numbers come out, the clip is never stored), the poses of arms and torso were read off frames with a labelled grid, and each dance is a small JSON of landmarks and waves in `tools/traces/`. `node tools/trace-moves.mjs` turns those into `js/movedata.js`, a **model-free move format**: per key the hips' travel in torso lengths, torso lean and head tilt in degrees, and for each arm the direction from the shoulder to the hand (degrees from straight down), how far the hand is of what the arm could stretch (0 to 1), which way the elbow bends and how much the hand is on the head. `js/movefmt.js` plays it (periodic Catmull-Rom between the keys) and `skeleton` in `js/dancerig.js` turns it into joints with the bone lengths of any character, so a long-armed and a short-armed one reach the same way. The sway is scaled up a little per dance (`gain`) for the small figure, and the cycle length in beats is a choice (the clips have no music). A second tool, `tools/dance-lab.html` (`node tools/serve.mjs 8090`), shows a move's cycle as 8 snapshots or plays it, with the skirt. **The skirt** (`js/dancecloth.js`): the hem is a chain of 7 spring points hanging from the hips, pulled by the hips' sideways and vertical acceleration (the outer points swing more, neighbours drag at each other, a hem out to the side rises a little), about 7 microseconds a frame; both built-in characters wear one (`skirt: true`, they draw their hem through `cloth.at(u)`). The hem is also kept over the legs (`legCover` and `hemPoint` in `js/dancerig.js`, 3.48.1): where a leg crosses the hem's height, the hem's end is pushed out to the leg's outer edge, so hip sways, wide stances and kicks never show a leg outside the skirt (measured over every move before the fix: the legs stuck out of the hem on 85 of 140 move and look combinations, up to 14 units on the Zero Two sway of the classic look and 7 on the anime one; after it, none). It is off in light mode (`gifLight` not `off`) and with reduced motion. Checks: `tools/test-movetrace.mjs`, `tools/test-dancecloth.mjs`.

**Cuts in regular videos, not just the labelled clips.** Most of the labelled clips are from one creator, so the score on them says little about other footage. `node tools/make-trainclips.mjs --trans=0.5` now also joins with dissolves, wipes and dips to white (the cut is marked in the middle), the transitions of ordinary edited video. Made sets from the first half of the free footage teach, sets from the second half (hard cuts, and with transitions) test, with exact answers: `node train/cutfly.mjs --cv --native --fold=k --made-file=<set> --made=N --aug=0 --eval-made=<test set>+<test set>` (within 1, 4 and 9 pictures), `--no-real` learns from the made clips only, `node tools/cv-merge.mjs` adds the folds up. Result on your 35 clips (F1 all / tuned) and on the made test sets (hard cuts / with transitions): made hard cuts only 0.853 / 0.859, 0.965, 0.57; with transitions too 0.847 / 0.857, 0.966, 0.63; made clips only, none of your labels 0.794 / 0.821, 0.956, 0.63. So hard cuts in other footage are already found (96 %), your labels add about 6 points on your own clips, and dissolves and wipes are the gap: the fly sees only how much each picture moves, and a dissolve is a slow change with no jump. `--wide` (the movement averaged over 5 and 11 pictures) gives 0.835 / 0.862, 0.961, 0.68; `--long` (how much the 6 x 6 colour grids of `tools/eyefeat.mjs` differ between 3 and 6 pictures before and after each picture) alone is worse on your clips (0.802 / 0.825); `--long --wide` together 0.842 / 0.859, 0.963, **0.73** on transitions, hard cuts and your clips unchanged. **Shipped as 3.59.0 (the dissolve eyes).** `fly/cut.json` is now a swarm of 5 flies with 13 inputs (5 movement, `mean5`, `mean11`, `gap3`, `gap6`; `info.extra` names them) trained on your 35 clips and 240 made clips with hard cuts, jump cuts, dissolves, wipes and dips to white (`node train/cutswarm.mjs --native --wide --long --made=240 --made-file=made-regBe --aug=0 --K=5 --final-fly=f`, then `--final-merge`; the five flies train on separate cores in about 17 minutes). `fly/eye.js` has `wideOf`, `longOf`, `gridOf` (the 6 x 6 colour grid of a scanned picture) and `extraOf`; a scan records `picture.gap3` and `picture.gap6` (the lean `clips.json` leaves them out) and `node tools/backfill-gaps.mjs` filled them for the 38 clips from the colour grids at the times of the lab's pictures. A clip without them is read by the old movement-only swarm (`fly/cut-motion.json`) and the lab says so. On made test sets the shipped swarm never saw: hard cuts F1 0.970 (old 0.972); dissolves, wipes and dips to white 54 % found, F1 0.70 (old 41 %, 0.56 within 1 picture, 0.63 within 9). On the 38 lab clips it learnt from, F1 0.83 against 0.84 for the old one (within the noise of about 0.02; not a test).

**The black fly (3.58.0).** 60 of your 425 cut labels sit at a dark dip (a fade to black and back, the label on the darkest picture) and the cut fly finds 13 of them (96 % of the others): a fade has no sharp jump in it. `fly/black.json` is a second fly, the same net as the cut fly (`fly/eye.js`) with another eye: `depthOf` in `fly/dark.js` (how far below the brightest picture within half a second each picture is), which peaks at the bottom of every dip. `node train/blackfly.mjs` teaches it on made-up brightness only (the brightness of your clips with no dip of their own, with fades of 60 to 320 ms in and out, with and without a stretch of black, some on a steady beat, and look-alikes not to mark: a flash, a slow dimming, a long dark stretch): none of your labels is used, so they are a fair test. On 100 made-up test clips F1 0.989; on your clips it marks 16 of the 20 labels of `c81020` and 13 of 17 of `ca83d4`, with 2 wrong marks in the 33 clips without a gate effect. It also learns the edges of a clip (a clip that starts in black and fades in, or fades out into black at its end; the label is where the picture is about 60 % there): `c81020`'s first label, at the end of its fade-in at 0.83 s, is found; its last one, an abrupt cut to black at 13.07 s (no fade), is not (a version taught that too lost the first one, so it is left out). `node tools/dark-check.mjs` scores the cut fly, the black fly and both as an OR against your labels: 0.889 → 0.940 on those 33 clips (missed 60 → 23, wrong 22 → 24); on `cb8cbd` and `c2fc5f`, where the black dips are a gate effect and not cuts, it adds 37 wrong marks, which is what the switch is for. In the clip lab: "+ black fly (fades through black)" next to the fly's level (on by default, remembered); a scan records `picture.bright` and `node tools/backfill-bright.mjs` gives the clips scanned before it from the colour grids of `tools/eyefeat.mjs` (numbers only). `node tools/test-blackfly.mjs` has 4 checks.

**The rest of the move review (3.57.0).** C-walk toes-in stands tall with the feet under the hips (knees in made the shins cross like an X); `legOrder` in `js/dancerig.js` draws a foot that is off the floor behind the standing one; `skeleton` keeps the knees side by side instead of through each other; shy wiggle has its feet 36 units apart; the small pumps (`smallness` in `js/dancemoves.js`) aim the hand at (38, 8)-(38, 0) from the neck, where the forearm stays within 8 degrees of upright; the finger snaps change hands in a 34-unit arc instead of a 100-unit one. `tools/test-dancecloth.mjs` checks all four on every move.

**Dancer fixes from the move review (3.56.0).** From the second review: the anime skirt (`js/dancechan.js`) keeps its sides and every hem point over the legs at that point's own height (`hemPoint` takes a function of the height as `cover`) and the white belt line runs between the sides of the coloured frill; the arm that reaches furthest across the body is drawn last; `clapfling` is eight beats instead of a two-beat loop; the build-up's hands use the new `flat` hand (palm to the floor, fingers together and pointing out). `tools/test-dancecloth.mjs` now checks every hanging leg against the drawn outline of the skirt (it failed on the old one by 6.5 units). `tools/dance-lab.html?size=2` draws the snapshots bigger.

**The map in 3D** (clip lab, *Map* → view *3D*; `js/clip3d.js`, `tools/test-clip3d.mjs`): the floor is how the clips look (the same flat layout as the walk uses), up is the intensity, the pace or the energy (*up =*), the size of a dot is its energy, its colour the look; the links join each clip to its 3 closest in the whole space (look, pace and energy) and a line drops from every dot to the floor so the height can be read. Drag turns it, the wheel zooms, *turn* spins it slowly. *Walk a song* runs the picker through a made-up song (8 bars calm, 8 build-up, 8 drop, again) from the selected clip and draws the path: blue for calm, orange for the build-up (the ladder), red for the drop, the clip it is at now ringed with its intensity.
**Walking through the clips as points (3.55.0).** `js/clipwalk.js`: every clip is a node with its look (the real `lookDistance`; a flat layout of looks gives x and y for the heading), its pace and its energy (`energyOf`: tempo folded into 70 to 190 and the loudness of its sound, or the pace when it has neither); the distance between nodes is the three together (`SPACE` weights) and intensity is pace and energy, stretched over the set so the calmest clip is 0 and the busiest 1. `targetFor` gives the intensity the song wants (breakdown 0.2, drop 0.88, flow follows the loudness, a build-up one rung (`RUNG`) above the clip before and never under its progress up the build-up, `sectionAt` now returns `p`). `walkScore` adds to a candidate's score: a penalty for being further than `NEAR` away, how close its intensity is to the target (counting more when going up) and a turn of `SPIN` from the way the path went (the spiral). With the walk on (`gifWalk`) the source-video neighbour rule is replaced by the nodes (every other clip is a candidate), the run of one source video is left early when the song wants another intensity, a calm clip is held twice as long and a drop's clips 3/4 as long. `tools/test-clipwalk.mjs` walks a made-up song of calm, build-up and drop parts with your clips. Fillers (mirrored or backwards): `fillerMode` allows half of a source video's bars and picks 45 % of the clips with room (about 2 in 7 over a song).
**Every clip gets played (3.54.0).** `pickNext` (`js/clipmix.js`) gets `ctx.plays` (how often each clip has played in the song so far, counted over all stretches by `segAt` in `js/gifdancer.js`): a clip played more often than the least played one waits (−0.3 a play, up to 3), and when the song moves to another source video only the least played source videos are candidates (`pickMother` `count`), the nearest of those first. `recent` is now the last 10 clips with no time limit and the penalty no longer turns into a bonus. `tools/test-clipcover.mjs` plays 61 stretches with your clips and checks that every clip plays, none more than 3 times.
**Drive restyled as a calm synthwave drive (3.53.0).** `drawDrive` in `js/drive.js`: sky gradient and stars, a striped low sun (`destination-out` stripes inside a clip), a skyline from a hash of the building number (the same every frame), a faint violet grid whose horizontal lines are the beat lines, lamps on the beat, dashes at one steady speed, a scanline pattern made once (`scanlines`). Blocks are traffic cars coloured from `CARS`, orbs are small pale lights. The levels leave more room (`gap` 1.1 s and 0.6 s).
**Drive on autopilot, as a DeLorean (3.52.0).** The car drives itself: `DriveGame.route` keeps the lane of the last thing it passed and moves to the lane of the next block (the free lane) or orb 0.4 s before it arrives; `tools/test-drive.mjs` runs it over a whole made-up song at both levels and it never crashes and takes every orb. A touch or an arrow key (`steer`) takes the wheel and the autopilot comes back after 3 s without one. The car is drawn as a DeLorean from behind, and a combo over 4 leaves two tracks of fire on the road.
**Drive and a steady clock for Hero (3.51.0).** The Hero view has a second game next to the guitar one: Drive and Drive hard (`js/drive.js`, tests in `tools/test-drive.mjs`). Three lanes in a synthwave road; `makeDrive` turns the song's notes into rows of blocks (kick and snare notes, thinned to at least 0.85 s apart, 0.42 s on hard; one lane blocked, two on hard) and orbs (melody notes). The free lane moves by at most one lane from row to row, so the road is always fair (the test drives the free lane and never crashes, and sitting still does). A finger over a lane steers the car there, the arrow keys and A/D move one lane. `Stage.game` is whichever of `guitar` and `drive` is on. The notes used to shake near the pads because `player.smoothTime` is the media clock plus the time since it last changed, and the media clock of a phone moves in coarse steps that arrive late by different amounts, so the guess jumped by tens of milliseconds, which near the hit line is many pixels. Hero and Drive now read `SmoothClock` (`js/clock.js`, `tools/test-clock.mjs`): it runs by itself from frame to frame and is only pulled gently (0.25 s) towards the media clock, a seek (over 0.35 s) moves it at once. The time also has the speaker delay and the listener's own correction taken off (`player.outputOffset`), so a note is at the pad when it is heard; taps are judged on the same clock.
**Move review (3.50.0).** After a review of all 70 moves seven were removed (Hip shake, Mr. Bean and Mr. Bean: leg strut, Baby shark, Shuffle, Hardstyle stomp, Heart over the head; 63 are left, `hipshake` is out of `tools/traces/` and `js/movedata.js` too). Fixes: the elbow or knee no longer jumps when a hand swings past the shoulder or feet cross (`reach()` in `js/dancerig.js` slides between the two bends inside a band of 14 for arms and 30 for legs instead of switching at once), the small fist pumps keep the elbow down so the fist goes straight up and down, Finger snaps swap hands over the top of the shoulders, both hands are drawn after both arms (a shoulder puff never covers a hand reaching across), Shy wiggle's legs no longer cross, and the build-up's hands rise flat, palms down, pushing up on each beat like hitting an air drum.

**Skeleton traces (3.60.0).** The dances can also be traced as a skeleton, for bodies that are not the one the clip shows (longer arms and legs, a smaller head). `tools/trace-skeleton.mjs <joints.json> --name n --fps 10 --cycle 4 --wave 2.22:1 [--amp x=0.06,tilt=12]` takes the joints of every picture of a clip (a pose model's 33 points, `fromMediaPipe`, or joints read off pictures by hand) and writes a `wavemove` 2 trace to `tools/traces/`: per key the hips' travel (torso lengths), hip roll, torso lean, head tilt and turn, shoulder lift, both arms as `[theta, reach, bend, ear, crown]` (the direction from the shoulder to the hand in degrees from straight down, how far of the arm's own stretch, which side the elbow goes, how much the hand rests on the ear or the crown) and both legs as `[x, up, knee]` (the foot's place and height in leg lengths); `rig` keeps the traced figure's proportions, so a trace can be told from the body that plays it. Every channel is fitted with the repeats of the clip (`--wave seconds:times-per-cycle`, harmonics included), so a clip that is not a clean loop still gives a loop, and the clip's length alone is never a cycle. The pose model was MediaPipe's Pose Landmarker (full), run once on the extracted pictures in the browser pane on this computer: the model, the clips and the pictures stay out of the repo, only numbers are kept. It found the three real-person clips (Hip sway, Shoulder flicks and the blue dress one that is no longer a move) and could not read the two anime ones (Zero Two: a pose in 33 of 63 pictures and a skeleton off the body, Mwa: 4 of 26), so those stay traced by hand (landmarks and waves, as before). A pose model puts the hips inside the dress, where they move far less than the visible figure (0.011 against 0.06 torso lengths on the oriental dress), so `--amp` keeps the model's shape of a channel and sets its size from the outline measurement of `tools/trace-sway.mjs`. `moveOf(trace, rest, body)` in `js/movefmt.js` plays a trace on a body's own proportions (the hand's reach is its own arm, a foot's lift is a part of its own leg, `body.shoulderHalf`/`shoulderAt` place the shoulder); without a body it plays in the hand-made figure's proportions (`REF`), as the moves of `js/dancemoves.js` are written. New pose fields: `roll` (the hip line tilted) and, as optional data in a trace's `fx`, `skirt` (a kick the cloth sees, in pixels of hip height) and `hair` (a swing of the hair, radians), besides any prop field (`piano`, `play`, `keys`, `bl`, `br`, `flick`...) as a number or one number per key. Zero Two and Mwa carry a hair and a skirt kick. A lowest foot of a trace is put on the floor, the knee side is continuous (outwards at 0, inwards from -0.15), `--hands-out` moves hands that rest on a wide hip of the clip's figure onto the narrower character's hip, and a mirrored pose mirrors `roll` and `hair` too. Checks: `tools/test-skeleton.mjs` (the fit, a known figure read back, twice the size, long-limbed and small-headed bodies, roll, the optional data, every shipped trace complete with a closing loop).
**Stacked backdrops, the stage without her, a shorter skirt (3.49.0).** In the dancer panel the backdrops are chips: tap one to add it, tap again to take it out, up to three at once, drawn on top of each other (`stackOf` in `js/dancestage.js`; the pref `dancerBack` is the names joined with `+`). *Show the dancer* off hides her and leaves the party stage and the effects (with the party stage on Auto it then stays on all the time). The anime look's skirt ends halfway between the hip and the knee. Picture sheets: a clip that was played through on the device (light mode off) could come out as a few distinct pictures copied into many places (a still that changes now and then, most visible in drops); `readVideoLoop` now takes one picture per callback and plays safe with exact seeking when pictures were missed, and the ready-made small sheets from the pack serve in both modes.
**Party stage backdrops (3.47.0).** Besides the Caramelldansen lights there are seven more looks for the stage behind the dancer: Sakura sunset, Synthwave sun, Kawaii hearts, Rainbow burst, Confetti, Star warp and Disco floor (`js/dancestage.js`, `STAGE_STYLES`). The *Backdrop* setting of the dancer panel picks one, or *Mix* (the default) changes look every 32 beats. *Backdrop see-through* lets the video or picture behind the stage show: *Old (solid)* is as it was, *Slightly* (the default) and *More* thin out the dark base and the whole stage (`SEE`). Prefs `dancerBack`, `dancerSee`.
**The standard look (3.45.0).** Settings picked earlier are put back once to: small kept pictures (sharp backdrop off), NSSFW shown, cut after up to 16 bars, feel "lingers on the hits", bouncing layers off, rising dots on, jumping bottom bars off, light mode off, shortest shot one bar, reeded glass off, neon glow very subtle on, no black between cuts, slow motion on all clips, any clip (not grouped by source).
**Things that rise** also have a Symbols mode: stars, hearts, spades, clubs, sparkles, notes, bolts, flowers and dots mixed. They rise on their own even when the bouncing layers are off. A new Circles row in the Bars panel turns off the kick ring, the burst and the droplets.
**R tag.** Songs in Russian carry the tag #R (Cyrillic in the title, artist or album, plus a hand-made list of titles written in Latin letters: see `RUSSIAN_TITLES` in js/library.js). The R chip on the Stream page switches them out of everything that plays from the whole library (lists, shuffle, queue, Auto-DJ, search); the #R tag shows only them. **Choose next** in the queue opens a search where a song goes next or last.
**Reeded glass (off by default, stronger now).** The clip backdrop is seen through fluted glass with the flutes lying: 40 to 110 thin horizontal strips (by the height of the screen), each one a little lens (the middle magnified, the edges squeezed) that shows its piece of the picture
slightly shifted, with a faint lighter edge, drifting slowly. The strips are drawn at half size and scaled up smooth, with a hair of blur where the browser allows it (not in light mode) and a faint haze (the whole picture, very soft, laid over itself at 9 %),
so the roughness of the small pictures is softened while the clip stays clear: strength 0.3, `reededStrips` / `reededLook` / `drawReeded` in js/clipfx.js. A checkbox in the GIF panel turns it off. The *blinds* cut effect is gone.
**Calm parts.** In a breakdown (and in flow while the song is quiet) clips play at half speed more often (3 in 4 clips of a slow pace in a breakdown, 2 in 5 in quiet flow; the setting Slow motion x2 still rules: None never, All always), stay on half as long again, and the choice prefers slow, long clips.

**Hero as a game (Easy / Hard).** The view is for watching; tap the highway and a game starts on it (a small bar shows Easy, Hard, the score, ×combo, accuracy, and ✕ to stop; dragging no longer scrubs while a game is on, the seek bar still does). A tap on a lane when a note is at the hit line is Perfect (within half the window) or Good.
Easy: only the strong notes, never two within half a second (about one a second), a wide 0.26 s window, and a wrong tap costs nothing. Hard: every note (about 4 a second), a 0.13 s window, and a wrong tap breaks the combo. Missed notes fade away, hit ones go, and the score grows with the note's strength and the combo (up to x4).
A note is hit by tapping on its lane's column of the road. `HeroGame` in js/hero.js holds it (no screen needed: tools/test-hero.mjs). The notes are found from the spectrogram at 10 columns a second, so a note can be about 50 ms off; the audio latency of a phone is not compensated.

**The look, and fillers.** Out of the box (set once, each can be turned on again in the panels): no frequency bars, no hearts / bouncing layers over the back, no black between cuts (the clips crossfade). A very subtle pink bloom
(the picture shrunk and added back over itself, no blur filter) is on; the *blinds* cut effect is now thin neon shutters that slide open one after the other, not black bars.
Clips of one source video are mostly played as they are. About one clip in seven (never the first of a source video, and at most a third of the bars so far) is a filler: mirrored left to right, or played backwards
(backwards more in build-ups and breakdowns, mirrored more in drops). What part of the song it is decides which clips come: `sectionAt` finds a drop (16 bars from where the bass returns), a build-up (8 bars before one),
a breakdown or just flow from the song's analysis (or from loudness and its trend when there is none), and `sectionFit` scores each clip by what the lab found out about it (pace, cuts a second, reveal): drops want fast and busy, build-ups
medium and revealing, breakdowns calm. In those parts pace counts for more in the choice of the next clip.

**Ready-made sheets from your own Dropbox (nothing to play through on the phone):** `node tools/build-sheets.mjs` makes `clips/local/sheets.pack` on a computer, from the small copies and
`clips/clips.json` (1 s a clip with ffmpeg; 38 clips = 17 MB, against 104 MB of videos). Upload that one file to your Dropbox, make a link for it, and give the link to the list:
`node tools/dropbox-list.mjs --links=links.txt --sheets=<link of sheets.pack>`; upload the new `clips-list.json` over the old one (same name, so the link stays). From then on the app
reads the pack named in the list, once, and installs the sheet of every clip that has none (the line under *Clips from Dropbox* says "getting the picture sheets"), before it
would make any by playing the video. A sheet is only used when it was made for the same loop and the same file (the key holds the loop, the size of the file and light mode), so a
clip whose rhythm you changed in the lab is read from its video again until the pack is made again. Checked against exact seeks into the videos: a picture of the sheet is the picture
at the time it says (mean difference 5 of 255, the rest is the rounding to the nearest picture). Only the pack of your own clips goes in your own Dropbox, never in the repo.

## Your own clips from your own Dropbox (never GitHub)

The clips of the clip lab are yours and stay off the repo. To have them on every device without copying files around:

1. `node tools/convert-clips.mjs` makes small copies in `~/Downloads/visualdj/small` (no sound, short side 720 px, every picture keeps its time; each copy is checked against its original
   and a copy that does not match picture for picture is refused). The names stay the same, so the lab's rhythm and cuts still find them (by the id of the name and a length within 50 ms).
2. Upload that folder to your Dropbox and make a link for **each file** (a file link, `…/scl/fi/…`; a folder link cannot be used by a web page: its first redirect has no CORS header).
   Put the links in a text file, one per line.
3. `node tools/dropbox-list.mjs --links=links.txt` writes `clips/local/clips-list.json` (names, sizes, links; not tracked by git). Upload it to the Dropbox too and make a link for it.
4. In the app: GIF settings → **Clips from Dropbox…**, paste the link of the list. It says how many MB, asks once, and downloads each clip once into the browser's own storage.
   From then on a start of the app looks at the list and fetches clips that are not there yet by itself (not on data saver). **Forget the Dropbox link** stops that; the clips stay.
   The link lives only in that browser's settings, never in the repo.

## Mix lab

`mixlab.html` (the **Mix lab** button in the DJ panel) shows the mix the Auto-DJ plans for any two songs and lets you change it:

- **Change the whole mix**: move it earlier or later by any number of bars, make it longer or shorter, move the bass swap, take
  another part of the new song, switch style. Use the buttons, type it ("mix in 8 bars earlier", "swap later", "clean cut"), drag
  on the Stage row or the song maps, or use the keys (Shift + arrows, [ ], - +, S, /).
- **Draw and zoom**: a bar at the bottom holds Play, Draw, Undo and zoom. In Draw mode a finger or the mouse draws a lane's curve.
  Pinch, drag the ruler up or down, or turn the wheel over it to zoom.
- **Fine steps**: hold Shift or Ctrl while dragging a curve, a point, a clip, a cue flag or a waveform and it moves five times slower.
- **Practice pairs**: 18 pairs of songs (`js/practice.js`) with the mix the Auto-DJ plans. Answer **Good as it is**, **Save my version** (the
  Auto-DJ then plays that pair your way) or **Skip**, and press **Send results** whenever you like: with the local server they are appended to
  `feedback/mix-feedback.jsonl`, on the published site they are copied to the clipboard.
- **Move one song** against the other by beats or bars (audio and knobs together, or only one of them).
- **Loops**: put the cursor on a spot, choose the song, length and number of passes, press **Loop from the cursor**. The waveform
  repeats and the lanes run on across the passes (`js/mixloop.js`). A saved loop is played by both Auto-DJs: the player's from a decoded buffer (no gap at the seam), the DJ controller's as a beat loop of the deck (it jumps back in the song, like the loop pads).
- **Learn this mix**: your example is kept as a shape counted from its bass swap. The pair it was made on plays exactly like it;
  other outro-into-intro mixes take the shape and, where the songs have room, the lengths. One example at a time, in this browser.
- **Better options**: variations of the mix that the estimate finds fewer faults in.
- **Self-check**: before a planned mix is played, the Auto-DJ estimates how both waveforms will sound together and, when bass
  goes missing, the level sags or voices meet, takes another phrase or swap point if that is clearly better (player, controller, lab).
- **Mix in** (also in the DJ panel): the Auto-DJ starts every mix some bars earlier or later, where the song allows it.
- **What the Auto-DJ is doing**: the technique it picked and why, a step by step list, a Stage row, and a strip that follows the
  playhead or your pointer (volume and bass of both songs, what is moving, what comes next).
- **Song maps** of both songs, coloured by what the analysis found (intro, melody, main part / drop, break, outro, singing, drops).
- **Result row**: bass and loudness of the two songs together, estimated from the waveform data, with warnings (bass missing,
  level dip, two basses, voices colliding). It is a guide, not a rendering of the audio.
- **Automation lanes** for tempo, volume, bass, mid, high, high-pass, low-pass and echo of both songs. Drag points, drag the ring
  between two points to bend the line, double-click to add a point, right-click to delete one or change its shape. Drag a clip by its
  title strip to move it, by its ends to make it shorter or longer (the whole mix, or one lane).
- **Cue points**: drag the OUT flag of the outgoing song and the IN flag of the incoming one.
- **Tempo and beat grid** per song: type the BPM or tap it, nudge the grid, set beat 1 (or double-click a kick on the waveform), and
  hear a click on every beat. The grid is used by the Auto-DJ and the DJ controller too.
- **Use this mix in the Auto-DJ** plays your version whenever those two songs meet (beat-matched mixes only).
- **Feedback**: a verdict, tags, a comment and notes pinned to a moment. With `node tools/serve.mjs` it is appended to
  `feedback/mix-feedback.jsonl` (not committed); on the published site use **Export all feedback**.

Saved mixes, cue points, grids and feedback live in the browser's local storage.

## Keyboard (desktop)

`Space` play/pause · `←/→` seek 5 s · `↑/↓` volume · `N`/`P` next/previous · `B` bass boost · `S` cycle
artwork/waveform/spectrogram · `M` mute · `/` search

## How the speed works

- `index.json` carries 400-bar waveform peaks, so lists render waveforms without downloading audio.
- Press play → streams immediately (or plays from the offline cache). In the background the full file is cached, the
  next track in the queue is preloaded, and hovering/touching a card warms it up.
- Peaks and spectrograms of decoded tracks are stored in IndexedDB; audio lives in Cache Storage (LRU, 500 MB cap,
  *Settings* to clear or enable Data saver).

## Layout

```
index.html, embed.html   app + embeddable player
js/                      app, player (queue, Bass Boost, equalizer, sleep timer, Media Session), loader (cache/preload/decode),
                         viz + waveform (artwork/waveform/spectrogram), disco, eq, ctl-engine + ctl-ui (DJ controller), local (files from the device), mix*.js (the Mix lab: lab, edit, view, story, sim, ops, say, controls, draw, learn, loop), keylock-worklet, pwa
                         (install, offline, new-track alerts), spectro-worker, library, store
css/style.css            mobile first, desktop ≥ 900px
sw.js, manifest.webmanifest, assets/   PWA
songs/                   your music (+ generated index.json, playlist.m3u)
tools/                   build-manifest, pairing app, CMS, serve, demo/icon generators
.github/workflows/       build + deploy to Pages
```
