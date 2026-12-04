# Ivamp — Features & Technical Implementation

Ivamp is a canvas-rendered music player styled after classic late-90s/2000s desktop players (Winamp/AIMP look: brushed metal chrome, blue LCD, glossy round buttons).
It is built as a standalone repository and shown in a window of the portfolio site, ivancodes.dev (§10). The title bar reads **V91**; "Ivamp" remains the project/package name. Hosting: **Cloudflare (free plan)**.

![UI frame](../design/ivamp-frame.png)

Vector source: [`design/ivamp-frame.svg`](../design/ivamp-frame.svg) (424 × 742 logical px).

---

## 1. Features

### In scope

| Area | Behaviour |
|---|---|
| **LCD display** | Play-state icon (▶ / ❚❚ / ■), elapsed time `mm:ss`, total duration, scrolling track name (marquee when it doesn't fit). `LOADING` at the right of the time while the current track is loading. |
| **Running line** | Always-scrolling line at the top of the LCD; clicking it opens its link in a new tab. Holds still while hovered or focused. Text and link come from `public/ticker.txt` (`text - …` / `link - …`). |
| **Visual screen** | Butterchurn (MilkDrop) presets driven by the player's audio (§6a). **Double-click** opens the visual fullscreen; single clicks do nothing. |
| **Visual credit** | Label above the visual screen crediting Butterchurn and its author, Jordan Berg. Click opens the author's site (`VISUAL_CREDIT` in `src/visuals/presets.ts`). |
| **Hide / show visuals** | Button right of the credit. **HIDE VISUALS** stops the visuals and slides the playlist panel up over the visual screen (0.3 s), leaving only the credit row between the panels; **SHOW VISUALS** opens it again. Visuals are shown on load. |
| **Visual panel** | Thin strip below the screen: preset name / author (opens its source), **NEXT** (next random preset), **PLAY RND** toggle (LED; next preset every 10 s, 20 s on mobile; on by default), **FULLSCREEN**. |
| **Fullscreen** | The visual canvas moved to a full-viewport view (browser fullscreen where available, fixed overlay otherwise). Close with Esc or double-click; a single click shows a small "double click to exit fullscreen" popup for 3 s. |
| **Seek slider** | Shows playback position. Click or drag to seek; while dragging the LCD time previews the target, the seek is sent on release. |
| **Transport** | Prev, Play, Pause, Stop, Next. Active state is highlighted (e.g. Play glows blue while playing). |
| **Volume** | Horizontal slider 0–100 %, click or drag. Applied on the audio thread with a short ramp, so changes don't click. |
| **Playlist** | Track number, name and length per row; current track highlighted; click a row to play it; mouse-wheel / scrollbar scrolling when the list overflows. |
| **Random** | Toggle button with a shuffle icon, left of the footer; off by default. Lit blue while on. |
| **Load status** | `LOADING` / `ERROR LOADING` between the name and the length of a playlist row (§7). |
| **Footer** | Track count and total playlist length. |
| **Links** | Icon buttons at the bottom of the playlist panel: Bandcamp, SoundCloud, Spotify, Apple Music, iTunes, YouTube Music and a larger YouTube button. Each opens in a new tab. URLs are in `LINKS` (`src/ui/layout.ts`). |
| **Tracks** | MP3 files, **max 16 MB each**, committed to the repo (`public/tracks/`). Every file must carry ID3 metadata: **song name** (TIT2), **author** (TPE1), **length** (TLEN). Listed in a generated manifest. |

### Out of scope (by design)

- No equaliser sliders or any way to change frequency gains.
- No kbps/kHz/stereo indicators, no equaliser presets, no DSP manager, no file upload by users.

### Prev / Next / end-of-track rules

- **Next** at the last track wraps to the first; tracks that failed to load are skipped.
- **Prev** restarts the current track if more than 3 s have played, otherwise goes to the previous track.
- When a track ends, the next one starts automatically. After the last track the playlist starts over; in random order, with a new shuffle.
- **Random** counts from the current track: every other track plays once before any repeats. A track picked by hand is played next and the rest of the shuffle stays ahead. Switching random off continues from the current track in playlist order.
- **Stop** resets the position to 0:00. **Play** after Stop starts from 0:00, after Pause it resumes.

---

## 2. Architecture

Three execution contexts:

```
                         commands (play, pause, stop, seek, volume)
   Main thread  ───────────────────────────────────────────────────►  Audio rendering thread
   canvas UI,   ◄───────────────────────────────────────────────────  IvampProcessor (AudioWorklet)
   playlist,         status: tick (time + 16 bands) / loaded / ended     ▲            │
   controller                                                            │ PCM chunks │ need / seek / recycled buffers
        │                                                                │            ▼
        │  open { MP3 bytes }                                       Decoder Worker
        └─────────────────────────────────────────────────────────► (WASM MP3 decoder, frame index)
```

- **Audio plays on the audio rendering thread** inside an `AudioWorkletProcessor`. It is the source of truth for playback state and time.
- **The UI only sends commands** and **only draws what the audio thread reports** (position, duration, state, 16 band levels). It never estimates the position from a timer.
- **MP3 decoding runs in a dedicated Web Worker**, never on the audio thread (decoding cost is uneven and would risk audio dropouts) and never on the main thread (it would cause UI jank).
- The Worker and the worklet talk **directly** through a `MessageChannel`: on startup the main thread transfers `port1` to the Worker and `port2` to the worklet, so PCM never passes through the main thread.
- All bulk data (MP3 bytes, PCM chunks) moves as **transferable** `ArrayBuffer`s — moved, not copied.

### Why stream instead of decoding the whole file

A 10–16 MB MP3 decodes to raw 32-bit float PCM of roughly **85 MB (320 kbps, ~4 min) up to ~230 MB (128 kbps, ~11 min)**, which is too much for phones. Streaming keeps the cost of the playing track at about **12–18 MB**, plus the MP3 bytes in the track cache (see §7).

### Why AudioWorklet and not `<audio>` + `AnalyserNode`

An `<audio>` element plays on its own pipeline; the UI would have to poll `currentTime` and an `AnalyserNode` from the main thread. The requirement is that the audio thread itself plays, keeps time and produces the frequency data — which is what an AudioWorklet is for.

---

## 3. Message protocol

All messages are plain objects with a `type` field. Types live in `src/shared/protocol.ts` and are shared by all three contexts.

### Main thread → Decoder Worker

| `type` | Payload | Effect |
|---|---|---|
| `open` | `{ trackId, bytes: ArrayBuffer, autoplay }` | Take ownership of the MP3 bytes (transferred), build the frame index, announce the format to the worklet, start decoding from frame 0. Replaces any previous track. |

### Main thread → Audio thread (commands)

| `type` | Payload | Effect |
|---|---|---|
| `play` | — | Start / resume. |
| `pause` | — | Pause, keep position. |
| `stop` | — | Pause and seek to 0. |
| `seek` | `{ seconds }` | Jump to position (clamped to `[0, duration]`). |
| `volume` | `{ value }` (0…1) | Target gain; ramped over ~20 ms. |
| `unload` | — | Fade out and drop the current track (sent when another track is opened, or when the player has to wait for a download). |

Prev / Next / playlist-click are resolved on the main thread (it owns the playlist) and turn into `open` (+ `play` via `autoplay`).

### Decoder Worker ⇄ Audio thread (private channel)

| Direction | `type` | Payload | Meaning |
|---|---|---|---|
| W → A | `format` | `{ trackId, sampleRate, totalSamples, autoplay }` | New track: worklet clears its queue, starts a new generation and replies with `seek` to sample 0. |
| W → A | `pcm` | `{ generation, left, right, length }` | One decoded chunk (4096 frames ≈ 93 ms), buffers transferred. |
| W → A | `eof` | `{ generation }` | No more chunks for this track. |
| A → W | `need` | `{ generation, frames }` | Buffer is below the low-water mark; decode more. |
| A → W | `seek` | `{ generation, frame }` | Flush and restart decoding at `frame`. |
| A → W | `recycle` | `{ buffers: Float32Array[] }` | Played chunks returned for reuse (no allocation churn). |

**Generation number:** owned by the audio thread. Every new track (`format`), seek, stop and `unload` bumps it, and the Worker adopts it from the `seek` message. The worklet drops any `pcm` whose generation is older than the current one, so chunks that were in flight during a seek or track change are never played.

### Audio thread → Main thread (status)

| `type` | Payload | When |
|---|---|---|
| `tick` | `{ position, duration, state, buffering, bands: Float32Array(16) }` | ~30 Hz while playing; once after any command while paused/stopped. |
| `loaded` | `{ trackId, duration }` | After a `format` is accepted. |
| `ended` | `{ trackId }` | Last sample of the track played. |

`state` is `"playing" | "paused" | "stopped"`. `buffering` is `true` when the queue ran dry (e.g. right after a seek); the position does not advance while buffering. `bands` are normalised 0…1 (0 = −48 dB, 1 = 0 dB).

Tick rate: the worklet renders in 128-frame quanta and posts every `round(sampleRate / 30 / 128)` quanta (~33 ms).

> **SharedArrayBuffer is not used by default.** It needs `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` (cross-origin isolation). Cloudflare Pages *can* send these via `_headers`, but once the player lives inside the portfolio the headers would apply to the whole portfolio page and break any cross-origin embeds (YouTube, CodePen, third-party images without CORP). `postMessage` with transferables is fast enough at these data rates. SAB ring buffers remain an optional upgrade when `crossOriginIsolated === true`.

---

## 4. Decoder Worker

- **Decoder:** WASM MP3 decoder [`mpg123-decoder`](https://github.com/eshaz/wasm-audio-decoders) (MIT, ~80 KB, works in every browser that has AudioWorklet). WebCodecs `AudioDecoder` could replace it later, but MP3 support there is not uniform across browsers yet.
- **Frame index:** on `open`, scan the MP3 once (skip ID3v2 tag, walk the frame headers) and record each frame's byte offset. With 1152 samples per frame this gives **exact duration** and **sample-accurate seeking** for both CBR and VBR files. Cost: ~10 000 frames for 4 min ≈ 40 KB of `Uint32Array`. If a Xing/LAME header is present, its encoder delay/padding is used to trim the silent start and end.
- **Seeking:** start decoding 2 frames *before* the target frame (MP3's bit reservoir needs the preceding frames), discard the samples before the exact target, then send chunks.
- **Flow control:** keep decoding while the worklet has less than **3 s** queued (high-water); the worklet sends `need` when it drops below **1.5 s** (low-water). Decoding is far faster than real time, so this only takes a few ms per second of audio.
- **Sample rate:** decoded PCM stays at the file's rate (normally 44.1 kHz). The `AudioContext` is created with `{ sampleRate: 44100 }` so no resampling is needed in the common case; the browser converts to the device rate at the output. The worklet still supports linear-interpolation resampling for files at other rates.

## 5. Audio thread (`IvampProcessor`)

### Playback

- Holds a queue of PCM chunks (`Float32Array` per channel), the current `positionFrame`, `playing`, `gain`, `targetGain`, `generation`.
- `process(inputs, outputs)`: copy 128 frames from the queue head to the output, multiplied by the ramped gain; mono sources are copied to both output channels. Fully played chunks go back to the Worker via `recycle`.
- If the queue is empty while playing → output silence, `buffering = true`, position does not advance.
- At end of track (`eof` received and queue empty) → `playing = false`, post `ended`.
- Seek/stop: bump `generation`, clear the queue, set `positionFrame`, post `seek` to the Worker. A 5 ms fade-out before and fade-in after avoids clicks.

### 16-band analysis

- Mono mix of the **post-volume** output goes into a 2048-sample ring buffer.
- On each tick: Hann window → 2048-point real FFT (small radix-2 implementation) → magnitude per bin.
- Band edges are log-spaced around the centre frequencies
  `25, 40, 63, 100, 160, 250, 400, 630, 1k, 1.6k, 2.5k, 4k, 6.3k, 10k, 16k, 20k` Hz (edges at the geometric midpoints between neighbours). Each band takes the **RMS of the bins in its range**; low bands that fall between bins use the nearest bin.
- Convert to dB, clamp to −48 … 0 dB, normalise to 0…1.
- **Smoothing:** fast attack (take the new value if higher), slow release (`v = max(new, v * 0.85)` per tick). Peak caps are a UI concern (see §6).
- When paused/stopped the bands decay to 0 over a few ticks so the display falls naturally.

All buffers (FFT scratch, window table, band ranges) are allocated once in the constructor — **nothing is allocated inside `process()`**, to avoid GC pauses on the audio thread.

---

## 6. UI (canvas)

### Rendering

- One `<canvas>`, logical size **424 × 742**, backing store scaled by `devicePixelRatio` (`ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`), CSS-scaled to fit the portfolio container while keeping aspect ratio.
- **Two layers:**
  - *Static layer* — everything marked `data-layer="static"` in the SVG (metal body, title bars, LCD panels, grooves, buttons, grid, labels). Drawn once to an `OffscreenCanvas` (or loaded from the SVG as an `Image`) and re-blitted each frame. Re-rendered only on resize/DPR change.
  - *Dynamic layer* — elements marked `data-layer="dynamic"`: time, duration, marquee, seek fill + thumb, volume fill + thumb, button active/pressed states, visual-panel hover/pressed and PLAY RND LED, playlist rows, scroll thumb, footer.
  - *Visual layer* — `data-layer="visual"` in the SVG (the old spectrum artwork) is a placeholder in the mockup; it is stripped from the static layer, and Butterchurn renders into its own canvas placed over the screen (§6a).
- `requestAnimationFrame` loop draws the dynamic layer from the latest `tick`. When paused with nothing animating (bands at 0, no marquee, no drag), the loop goes idle and restarts on the next message or input.
- **Marquee:** scrolls at ~30 px/s only if the text is wider than the LCD; text drawn twice separated by `  ***  ` for a seamless loop.
- **Buffering:** while `buffering` is true the time digits blink.
- **Fonts:** currently system fonts (Tahoma/Verdana for UI, Consolas/Courier New for the LCD), the same stacks the SVG uses. *Planned:* bundle self-hosted `.woff2` fonts (loaded via `document.fonts.load()` before the first draw) so the canvas looks identical on every OS.
- **Static layer source:** the SVG is imported as text, `data-layer="dynamic"` and `data-layer="visual"` elements are stripped, and the result is rasterised at the current scale.

### Layout map (logical px, from the SVG)

| Element | Rect / geometry | Hit id |
|---|---|---|
| Panels | player `12, 8, 400×188`; playlist + links `12, 430, 400×298`; visual `22, 186, 380×255`, square corners, lying underneath both (visible from y = 196 to 430) as if they had slid apart to reveal it — purely a look, nothing moves; transparent margins hold the drop shadows | — |
| Title caps ("V91", "PLAYLIST") | top of the player and playlist panels; title slot `142, 15.5, 140×16` / `142, 437.5, 140×16` | — |
| LCD | `24, 42, 376×74`; time baseline y=83; marquee clip `28, 90, 368×22` | — |
| Running line | `28, 45, 368×14`; baseline y=55.5 | `ticker` |
| Seek slider | groove `24, 124, 376×10`; thumb 28×14; hit `24, 117, 376×24` | `seek` |
| Prev / Play / Pause / Stop / Next | circles r=17 at x = 47, 87, 127, 167, 207; y = 165; scalloped cavity r=21.5 around them | `prev` `play` `pause` `stop` `next` |
| Volume | groove `264, 161, 136×8`; thumb 14×18; hit `258, 151, 146×28` | `volume` |
| Visual credit | label `34, 208, 250×18` | `vis-credit` |
| Hide / show visuals | button `290, 209, 100×16` in a cavity `288, 207, 104×20` | `vis-toggle` |
| Visual screen | bezel `34, 236, 356×152`; visual canvas over the inner rect `36, 238, 352×148` | dblclick → fullscreen |
| Visual controls | y = 400, h = 16 (x / width): label `34/177`, NEXT `221/56`, PLAY RND `280/72` (LED at 290, 408), FULLSCREEN `364/24` | `vis-info` `vis-next` `vis-auto` `vis-fullscreen` |
| Playlist | list `24, 464, 376×170`; row i: y = 468 + 22·i, h = 22 (7 visible rows, 6 on mobile), 14 px text; scrollbar `387, 468, 9×162` | `track:i`, `scroll` |
| Random | cavity `24, 642, 44×22` (as tall as the footer); button `26, 644, 40×18`; hit `20, 636, 51×34` | `random` |
| Footer | `74, 642, 326×22` | — |
| Links | six buttons 38×30 at x = 28 + 44·i, y = 680; YouTube `302, 676, 94×38` | `link:id` |

Depth comes from three SVG filters, rasterised once with the static layer: `panelShadow` (floating panels), `cavity` (recesses), `raised` (buttons, caps). Light comes from the top.

Hit-testing is a flat list of rects/circles checked in reverse draw order; pointer events use `setPointerCapture` so slider drags keep working outside the canvas.

### Mobile layout (`?mobile=true`)

Same player, logical size **424 × 756**. Differences from the map above:

| Element | Mobile geometry |
|---|---|
| Running line | `28, 45, 368×40`, 18 px text; the rest of the player panel moves down 26 px |
| Visual credit | label `34, 234, 242×28` |
| Hide / show visuals | button `282, 236, 108×24` |
| Visual screen | `36, 274, 352×148` |
| Visual controls | label `34, 434, 198×28`, its text is a running line; to its right, y = 436, h = 24 (touch area 8 px taller on each side; x / width): NEXT, shown as `>>`, `242/40`, PLAY RND, shown as `RNG`, `286/56` (LED at 298, 448), FULLSCREEN `352/36` |
| Playlist | moved down 44 px, 30 px shorter |
| Footer, links | moved down 14 px |

- **SVG:** `data-m-ATTR="value"` on an element replaces `ATTR` in the mobile layout (`frame.ts`).
- **Size:** 20 px narrower than the screen allows (max 540 px), narrower still if needed to fit its height, but not below 300 px; then the page scrolls.

### Input

| Input | Action |
|---|---|
| Click button | Command (button shows pressed state on pointerdown). |
| Click / drag seek | Preview position while dragging, send `seek` on pointerup. |
| Click / drag volume | Send `volume` while dragging (throttled to one per frame). |
| Click playlist row | Open + play that track (nothing happens on an `ERROR LOADING` row). |
| Click random | Toggle random order. |
| Wheel over playlist | Scroll by rows. |
| Double-click / double-tap visual screen | Open fullscreen visual (double-click / double-tap / Esc closes it). Detected from two `click`s, as touch browsers don't fire `dblclick` reliably. |
| Click visual credit | Opens the visuals author's site. |
| Click HIDE / SHOW VISUALS | Closes the visual panel (stops the visuals, the player gets shorter) or opens it again. Hidden, the frame shows y < 231 then y ≥ 420 moved up 189 px (mobile: 266 / 464, 198 px; `COLLAPSE` in `layout.ts`). |
| Visual panel | Preset label (opens source) / NEXT / PLAY RND toggle / FULLSCREEN. |
| Click running line | Open its link in a new tab. |
| Click link button | Open the platform page in a new tab. |
| Keyboard (player focused) | `Space` play/pause, `←/→` seek ±5 s, `↑/↓` volume ±5 %, `N`/`P` next/prev. |

### Accessibility

A canvas is invisible to screen readers, so the component also renders a visually hidden DOM mirror: real `<button>`s for transport and the visual panel (PLAY RND with `aria-pressed`), `<input type="range">` for seek and volume, and an `<ol>` of track buttons, all wired to the same controller. The canvas gets `role="img"` with a live `aria-label` (“Playing: <track> 01:07 of 03:04”).

---

## 6a. Visuals

The visual screen and the fullscreen view run **Butterchurn** with the base `butterchurn-presets` pack (100 presets). Source: `src/visuals/`.

- **Host** (`host.ts`): one canvas and one visualizer; the canvas moves between the small screen and the fullscreen view, so the preset keeps running. The render loop stops when the player is off-screen, the tab is hidden or the browser is not the active app (fullscreen included). The backing store is capped at 1920 px on its longest side; on mobile at 640 px and one pixel per CSS pixel, with a 24×18 mesh instead of 48×36 and at most 30 fps (20 on the small screen). The player's own canvas is limited to 20 fps on mobile, and is not drawn while the visual is fullscreen.
- **Thread** (`backend.ts`): Butterchurn (`visual-engine.ts`) runs in a Worker on an `OffscreenCanvas`, as compiling a preset's shaders and running its equations would freeze the UI; `dom-shim.ts` supplies the DOM pieces it expects. Browsers without WebGL2 in Workers run the same engine on the main thread.
- **Frame pacing:** at most one frame (two on desktop) is in flight until the GPU finished it (`fenceSync`); on mobile the GPU then also rests for as long as it worked.
- **Light mode** (mobile): when the visual stays below 70 % of its frame rate for two 3 s windows in a row (`fps-watch.ts`), it continues at 15 fps and at most 480 px on the longest side, without cross-fades and without the heavy presets (`heavy-presets.ts`), until the page is reloaded.
- **Memory:** Butterchurn never frees replaced shaders and resized textures, so `visual-engine.ts` does. Its 2^20-number arrays are only allocated for the preset parts that use them (`butterchurnMemory()` in `vite.config.ts`).
- **Loading:** both packages are part of a lazily loaded Worker, fetched after the player is set up. Without WebGL2 the panel shows "Visuals unavailable" and the player works as usual.
- **Data path:** the worklet node is connected to three analysers (post-volume signal; `audio-sampler.ts`), whose samples go to the visuals with each frame.
- **Order** (`presets.ts`): a random list of 32 distinct presets; when used up, a new list is drawn that shares nothing with the previous one. A fresh list is drawn on every page load.
- **NEXT / PLAY RND:** 1.5 s cross-fade to the next preset of the list; PLAY RND does it every 10 s (20 s on mobile).
- **Label and link:** presets have no metadata except their name ("Author - Title"); the link is the preset's file in the butterchurn-presets repository.
- **CSP:** preset equations are compiled with `new Function`, so a strict policy needs `'unsafe-eval'`.

---

## 7. Tracks & loading

### Source files

- **Format:** MP3, 44.1 kHz, stereo, CBR or VBR. **Hard limit 16 MB per file** (`MAX_TRACK_BYTES`) — enforced by the add-track and manifest scripts (build fails above it).
- **Required metadata (ID3v2):** song name `TIT2`, author `TPE1`, length `TLEN` (ms). The manifest build fails if title or author is missing; the playlist length always comes from the frame scan (TLEN is cross-checked; a mismatch > 1 s prints a warning).
- **Adding a track:** `npm run add-track -- "<file.mp3>" --title "Song" --artist "Author"` copies the file to `public/tracks/NN-author-song.mp3` (next free `NN`, which sets playlist order), replacing any existing ID3v2 tag with TIT2/TPE1/TLEN. The source file is not modified.
- Stored as plain files in Git (not Git LFS). 16 MB is under GitHub's 100 MB per-file limit and Cloudflare Pages' 25 MiB per-asset limit.

### Manifest

`scripts/build-manifest.ts` runs before every build, reads `public/tracks/*.mp3`, and writes `public/tracks/manifest.json`:

```json
[{ "id": "08f7127d41", "file": "01-v91-777exorcism.mp3?v=08f7127d41", "title": "777exorcism", "artist": "V91", "duration": 386.09, "bytes": 15443654 }]
```

`title` and `artist` come from the ID3 tags (read by the project's own parser in `src/decoder/mp3-index.ts`); `duration` from scanning frames. The UI shows "artist - title". The playlist shows names and lengths before any audio is fetched.

### Loading flow

1. Click play / row → the MP3 is taken from the track cache, or `fetch`ed into it (≤ 16 MB).
2. A copy of the bytes is transferred to the Decoder Worker with `open`.
3. Worker indexes frames, sends `format` to the worklet, starts streaming `pcm` chunks.
4. Worklet posts `loaded`; playback starts as soon as the first chunk arrives (typically < 100 ms after the download completes).

### Track cache and order

Two interfaces, both used only by `controller.ts`:

- **`AudioCache`** (`engine/track-cache.ts`): `load`, `unload`, `isLoading`, `get`.
- **`TrackOrder`** (`engine/track-order.ts`): `generate`, `current`, `moveNext` / `movePrev`, `peekNext` / `peekPrev`, `jumpTo`, `snapshot`; works with track indices. The next round is dealt when somebody peeks past the end, so its first track is loaded before the playlist starts over.

The controller keeps **three tracks** in memory: current, next, previous. It re-evaluates them on next / prev, a row click, the random toggle and at the end of a track; whatever left the window is unloaded. Downloads run one at a time in that order, so a track the user is waiting for never competes with a prefetch. Nothing is downloaded before the first interaction.

**Waiting for a download:**

- A track is playing → it keeps playing until the new one is ready. Pause or Stop drops the new one.
- Nothing is playing → the player waits in PLAY mode; the LCD shows the track name and `--:--`. Stop or Pause cancels.
- Next, Prev, Random or another row interrupts the download. Random while nothing plays moves on to the next track of the new order.

**Errors:** a network error, a non-audio response, an undecodable file or a download that receives no data for **10 s** (`LOAD_TIMEOUT_MS`; slow but steady downloads are fine) marks the track `ERROR LOADING`. It is never requested or played again until the page is reloaded. Next / Prev / Play and auto-advance go on to the next playable track; after a row click the player keeps playing the old track, or stops if there is none.

### Memory budget

| Item | Size |
|---|---|
| MP3 bytes (held by the Worker for seeking) | ≤ 16 MB |
| Frame index | ~40 KB |
| PCM queue (3 s × 2 ch × 44 100 × 4 B) + recycled chunks | ~1.1 MB |
| WASM decoder | ~0.1 MB |
| Track cache (current, next, previous) | ≤ 48 MB |
| **Total** | **≤ ~66 MB** (~50 MB with the current tracks) |

The Worker releases the previous track's bytes on `open`.

### Autoplay policy

Browsers start `AudioContext` suspended. The context, worklet module and Worker are created on load, but `audioContext.resume()` is called on the first user gesture (any click on the player). Until then the LCD shows the first track at `00:00`.

---

## 8. Hosting — Cloudflare Workers static assets (free)

Relevant free-plan limit: 25 MiB per static asset.

**Deploy:** a `vX.Y.Z` tag on `main` runs `.github/workflows/release.yml`: test, build, `scripts/stage-deploy.mjs` (puts `dist/` under `deploy/plugins/ivamp/` and prefixes the paths in `_headers`), `wrangler deploy` (`wrangler.jsonc`).

**`public/_headers`:**

```
/tracks/*.mp3
  Content-Type: audio/mpeg
  Cache-Control: public, max-age=31536000, immutable

/tracks/manifest.json
  Cache-Control: public, max-age=300

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

`immutable` on MP3s means a changed track must get a new filename (or `?v=` query in the manifest) — the manifest script appends a short content hash to each `file` URL to handle this automatically.

Cloudflare serves everything over HTTPS, which AudioWorklet requires (secure context).

**If tracks outgrow the repo** (hundreds of MB), move them to **Cloudflare R2** (free tier: 10 GB storage, free egress) behind a custom domain with CORS allowing the portfolio origin; only `baseUrl` in the player config changes.

---

## 9. Tech stack & project layout

- **TypeScript**, **Vite**, no UI framework (canvas + a small controller).
- Worklet and Worker are separate Vite entries: `audioWorklet.addModule(new URL('./audio/ivamp-processor.ts', import.meta.url))` and `new Worker(new URL('./decoder/decoder.worker.ts', import.meta.url), { type: 'module' })`.
- **Vitest** for pure logic: frame indexer, FFT, band mapping, chunk queue, generation filtering, time formatting, playlist rules, hit-testing.

```
ivamp/
├─ design/
│  ├─ ivamp-frame.svg          UI frame (source of truth for layout)
│  └─ ivamp-frame.png          preview render
├─ docs/IVAMP.md               this document
├─ public/
│  ├─ _headers                 Cloudflare Pages headers
│  ├─ fonts/
│  └─ tracks/                  *.mp3 + generated manifest.json
├─ scripts/build-manifest.ts   tags, durations, size check, content hashes
├─ scripts/add-track.ts        copy an MP3 in with TIT2/TPE1/TLEN tags
├─ src/
│  ├─ index.ts                 public API: mount(), <ivamp-player>
│  ├─ shared/protocol.ts       message types (UI ⇄ audio ⇄ decoder)
│  ├─ audio/
│  │  ├─ ivamp-processor.ts    AudioWorkletProcessor: playback + analysis
│  │  ├─ chunk-queue.ts        PCM queue, generation filtering
│  │  ├─ fft.ts                radix-2 real FFT, preallocated
│  │  └─ bands.ts              16-band edges / bin mapping
│  ├─ decoder/
│  │  ├─ decoder.worker.ts     WASM MP3 decode, flow control
│  │  └─ mp3-index.ts          ID3 skip, frame scan, Xing/LAME parsing
│  ├─ engine/
│  │  ├─ engine.ts             AudioContext, worklet node, worker, MessageChannel wiring
│  │  ├─ loader.ts             manifest + running line
│  │  ├─ track-cache.ts        downloaded MP3s: load / unload / is loading
│  │  └─ track-order.ts        sequential / random order of track indices
│  ├─ ui/
│  │  ├─ renderer.ts           static + dynamic layers, rAF loop
│  │  ├─ layout.ts             rects from the SVG (table in §6)
│  │  ├─ hit.ts                hit-testing
│  │  ├─ input.ts              pointer / wheel / keyboard
│  │  └─ a11y.ts               hidden DOM mirror
│  └─ controller.ts            playlist state, prev/next rules, glue
└─ index.html                  standalone demo page
```

## 10. Embedding in the portfolio

Ivamp is a **plugin of ivancodes.dev**: its own build, served from `https://ivancodes.dev/plugins/ivamp/` and shown in an iframe. The contract is `docs/plugins.md` in the portfolio repository. `src/embed.ts` sends the player's size to the site; `index.html` drops its margin and background inside the window.

Other pages can still mount the player themselves with `mount()` or `<ivamp-player>` (see the README). Options: `manifestUrl`, `baseUrl` for track files, `initialVolume`, `autoAdvance`.

## 11. Milestones

1. **Skeleton** — Vite + TS repo, Cloudflare Pages project connected, canvas mounted, static frame drawn from the SVG layout.
2. **Decode + play** — MP3 frame index, Worker decoding, worklet chunk queue, play/pause/stop, `tick` with position.
3. **Controls** — seek (generation handling) and volume, hit-testing, pressed states.
4. **Playlist** — manifest script with size + metadata checks, list rendering, click to play, prev/next/auto-advance.
5. **Spectrum** — FFT + 16 bands in the worklet, bars + peak caps in the renderer.
6. **Polish** — fonts, marquee, buffering indicator, keyboard, a11y mirror, DPR/resize, idle rAF.
7. **Release** — library + custom element build, `_headers`, embed in the portfolio.

## 12. Browser support

AudioWorklet, module Workers and WASM are supported in current Chrome, Edge, Firefox and Safari (15+). Secure context (HTTPS or `localhost`) is required — provided by Cloudflare Pages.
