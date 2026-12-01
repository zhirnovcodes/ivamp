# Ivamp — Features & Technical Implementation

Ivamp is a canvas-rendered music player styled after classic late-90s/2000s desktop players (Winamp/AIMP look: brushed metal chrome, blue LCD, glossy round buttons).
It is built as a standalone repository and embedded into the portfolio site on release. The title bar reads **V91**; "Ivamp" remains the project/package name. Hosting: **Cloudflare Pages (free plan)**.

![UI frame](../design/ivamp-frame.png)

Vector source: [`design/ivamp-frame.svg`](../design/ivamp-frame.svg) (400 × 664 logical px).

---

## 1. Features

### In scope

| Area | Behaviour |
|---|---|
| **LCD display** | Play-state icon (▶ / ❚❚ / ■), elapsed time `mm:ss`, total duration, `TRACK n / N`, scrolling track name (marquee when it doesn't fit). |
| **Visual screen** | Shows the active visual (§6a). Default visual "Spectrum": 16 read-only bands (25 Hz … 20 kHz), segmented LED bars with falling peak caps, dB grid 0 … −48. Data comes from the audio thread. **Double-click** opens the visual fullscreen; single clicks do nothing. |
| **Visual panel** | Thin strip below the screen: **PREV** / **NEXT** (cycle visuals), **RANDOM** (jump to a random other visual), **PLAY RND** toggle (LED; switches to a random visual every 5 s), **FULLSCREEN**. |
| **Fullscreen** | A new full-viewport canvas running the current visual (browser fullscreen where available, fixed overlay otherwise). Close with Esc or double-click; a single click shows a small "double click to exit fullscreen" popup for 3 s. The small screen stops rendering while fullscreen is open. |
| **Seek slider** | Shows playback position. Click or drag to seek; while dragging the LCD time previews the target, the seek is sent on release. |
| **Transport** | Prev, Play, Pause, Stop, Next. Active state is highlighted (e.g. Play glows blue while playing). |
| **Volume** | Horizontal slider 0–100 %, click or drag. Applied on the audio thread with a short ramp, so changes don't click. |
| **Playlist** | Track number, name and length per row; current track highlighted; click a row to play it; mouse-wheel / scrollbar scrolling when the list overflows. |
| **Footer** | Track count and total playlist length. |
| **Tracks** | MP3 files, **max 16 MB each**, committed to the repo (`public/tracks/`). Every file must carry ID3 metadata: **song name** (TIT2), **author** (TPE1), **length** (TLEN). Listed in a generated manifest. |

### Out of scope (by design)

- No equaliser sliders or any way to change frequency gains — the spectrum view is display-only.
- No kbps/kHz/stereo indicators, no presets, no DSP manager, no file upload by users. Only the existing Spectrum visual for now — shader visuals come later through the interface in §6a.

### Prev / Next / end-of-track rules

- **Next** at the last track wraps to the first.
- **Prev** restarts the current track if more than 3 s have played, otherwise goes to the previous track.
- When a track ends, the next one starts automatically. After the last track, playback stops (no repeat).
- **Stop** resets the position to 0:00 and clears the spectrum. **Play** after Stop starts from 0:00, after Pause it resumes.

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

A 10–16 MB MP3 decodes to raw 32-bit float PCM of roughly **85 MB (320 kbps, ~4 min) up to ~230 MB (128 kbps, ~11 min)**, which is too much for phones. Streaming keeps the cost per active track at about **12–18 MB** (see §7).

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
| `unload` | — | Fade out and drop the current track (sent when another track starts loading). |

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

- One `<canvas>`, logical size **400 × 664**, backing store scaled by `devicePixelRatio` (`ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`), CSS-scaled to fit the portfolio container while keeping aspect ratio.
- **Two layers:**
  - *Static layer* — everything marked `data-layer="static"` in the SVG (metal body, title bars, LCD panels, grooves, buttons, grid, labels). Drawn once to an `OffscreenCanvas` (or loaded from the SVG as an `Image`) and re-blitted each frame. Re-rendered only on resize/DPR change.
  - *Dynamic layer* — elements marked `data-layer="dynamic"`: time, duration, track index, marquee, seek fill + thumb, volume fill + thumb, button active/pressed states, visual-panel hover/pressed and PLAY RND LED, playlist rows, scroll thumb, footer.
  - *Visual layer* — `data-layer="visual"` in the SVG (spectrum title, grid, labels, bars) is what the Spectrum visual draws; it is stripped from the static layer and rendered by the active visual into its own canvas placed over the screen (§6a).
- `requestAnimationFrame` loop draws the dynamic layer from the latest `tick`. When paused with nothing animating (bands at 0, no marquee, no drag), the loop goes idle and restarts on the next message or input.
- **Peak caps:** held ~400 ms, then fall at ~60 % of full height per second; computed per frame by the Spectrum visual.
- **Marquee:** scrolls at ~30 px/s only if the text is wider than the LCD; text drawn twice separated by `  ***  ` for a seamless loop.
- **Buffering:** while `buffering` is true the time digits blink.
- **Fonts:** currently system fonts (Tahoma/Verdana for UI, Consolas/Courier New for the LCD), the same stacks the SVG uses. *Planned:* bundle self-hosted `.woff2` fonts (loaded via `document.fonts.load()` before the first draw) so the canvas looks identical on every OS.
- **Static layer source:** the SVG is imported as text, `data-layer="dynamic"` and `data-layer="visual"` elements are stripped, Play is reset to its neutral look, and the result is rasterised at the current scale.

### Layout map (logical px, from the SVG)

| Element | Rect / geometry | Hit id |
|---|---|---|
| Title bar ("V91") | `8, 6, 384×20` | — |
| LCD | `12, 32, 376×86`; time baseline y=76; marquee clip `16, 92, 368×22` | — |
| Seek slider | groove `12, 126, 376×10`; thumb 28×14; hit area padded to `12, 120, 376×22` | `seek` |
| Prev / Play / Pause / Stop / Next | circles r=17 at x = 32, 72, 112, 152, 192; y = 164 | `prev` `play` `pause` `stop` `next` |
| Volume | groove `244, 160, 140×8`; thumb 14×18; hit `240, 152, 148×24` | `volume` |
| Visual screen | panel `12, 194, 376×152`; visual canvas over the inner rect `14, 196, 372×148` (Spectrum: bar i at x = 49 + 21·i, w = 15, baseline y = 318, max h = 100) | dblclick → fullscreen |
| Visual panel | strip `12, 350, 376×22`; pills y = 353, h = 16 (x / width): PREV `18/50`, NEXT `72/50`, RANDOM `126/62`, PLAY RND `192/76` (LED at 203, 361), FULLSCREEN `290/92` | `vis-prev` `vis-next` `vis-random` `vis-auto` `vis-fullscreen` |
| Playlist | list `12, 400, 376×224`; row i: y = 404 + 18·i, h = 18 (12 visible rows); scrollbar `375, 404, 9×216` | `track:i`, `scroll` |
| Footer | `12, 630, 376×24` | — |

Hit-testing is a flat list of rects/circles checked in reverse draw order; pointer events use `setPointerCapture` so slider drags keep working outside the canvas.

### Input

| Input | Action |
|---|---|
| Click button | Command (button shows pressed state on pointerdown). |
| Click / drag seek | Preview position while dragging, send `seek` on pointerup. |
| Click / drag volume | Send `volume` while dragging (throttled to one per frame). |
| Click playlist row | Open + play that track. |
| Wheel over playlist | Scroll by rows. |
| Double-click visual screen | Open fullscreen visual (double-click / Esc closes it). |
| Visual panel pills | PREV / NEXT / RANDOM / PLAY RND toggle / FULLSCREEN. |
| Keyboard (player focused) | `Space` play/pause, `←/→` seek ±5 s, `↑/↓` volume ±5 %, `N`/`P` next/prev. |

### Accessibility

A canvas is invisible to screen readers, so the component also renders a visually hidden DOM mirror: real `<button>`s for transport and the visual panel (PLAY RND with `aria-pressed`), `<input type="range">` for seek and volume, and an `<ol>` of track buttons, all wired to the same controller. The canvas gets `role="img"` with a live `aria-label` (“Playing: <track> 01:07 of 03:04”).

---

## 6a. Visuals

The visual screen and the fullscreen view run **visuals**: plug-ins that draw into a canvas the host gives them. Shader visuals (WebGL2) are the goal; the only visual today is **Spectrum** (the original bars, 2D canvas). Source: `src/visuals/`.

```ts
interface Visual {
  /** Start rendering at `screen` size, reading `spectrum` every frame.
   *  Called again (without stop) when the screen is resized. */
  play(screen: ScreenSize, spectrum: SpectrumData): void;
  /** Stop rendering and release GPU resources. The instance is not reused. */
  stop(): void;
}

interface ScreenSize { width: number; height: number; pixelRatio: number }  // CSS px + DPR

interface SpectrumData {                   // live object, updated in place ~30×/s
  readonly bands: Float32Array;            // 16 levels, 0…1 (0 = −48 dB, 1 = 0 dB)
  readonly frequencies: readonly number[]; // band centres, Hz
  readonly position: number;               // seconds
  readonly playing: boolean;
}

interface VisualDefinition { id: string; name: string; create(canvas: HTMLCanvasElement): Visual }
```

- **Registry:** `src/visuals/registry.ts` lists the definitions in PREV/NEXT order; add a visual by appending to it.
- **Host** (`src/visuals/host.ts`): creates a **fresh canvas** per visual instance (so each visual may pick its own context type), calls `create(canvas)` then `play(...)`, and `stop()` + removes the canvas when switching, closing fullscreen, or when the player goes off-screen / the tab is hidden. Resizes call `play()` again with the new size. Only one instance runs at a time.
- **Render loop:** each visual owns its `requestAnimationFrame` loop between `play` and `stop`.
- **Data path:** audio-thread `tick` → controller → host copies bands/position/state into the live `SpectrumData`.
- **PLAY RND:** `setInterval` of 5 s calling RANDOM; RANDOM never picks the current visual (no-op with a single visual).
- **Persistence:** the selected visual id is stored in `localStorage` (`ivamp.visual`).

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

1. Click play / row → main thread `fetch`es the MP3 as an `ArrayBuffer` (≤ 16 MB).
2. Bytes are transferred to the Decoder Worker with `open`.
3. Worker indexes frames, sends `format` to the worklet, starts streaming `pcm` chunks.
4. Worklet posts `loaded`; playback starts as soon as the first chunk arrives (typically < 100 ms after the download completes).

While the download is in progress the LCD shows the track name and `--:--`.

### Memory budget (per active track)

| Item | Size |
|---|---|
| MP3 bytes (held by the Worker for seeking) | ≤ 16 MB |
| Frame index | ~40 KB |
| PCM queue (3 s × 2 ch × 44 100 × 4 B) + recycled chunks | ~1.1 MB |
| WASM decoder | ~0.1 MB |
| **Total** | **~12–18 MB** (e.g. ~16 MB for the current 15 MB track) |

The previous track's bytes are released on `open`. **No prefetch by default**; optionally the next track's bytes can be fetched during the last 20 s of the current one (adds ≤ 16 MB briefly, gives a near-gapless transition).

### Autoplay policy

Browsers start `AudioContext` suspended. The context, worklet module and Worker are created on load, but `audioContext.resume()` is called on the first user gesture (any click on the player). Until then the LCD shows the first track at `00:00`.

---

## 8. Hosting — Cloudflare Pages (free)

Relevant free-plan limits: 25 MiB per static asset, 20 000 files per deployment, 500 builds/month, static asset bandwidth not metered. All comfortably fit.

**Build settings:** framework preset *None*, build command `npm run build`, output directory `dist`, `NODE_VERSION` env var set to the project's Node version.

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
│  │  └─ loader.ts             manifest + fetch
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

The player is consumed **as a dependency and built into the portfolio** (Git dependency or npm package), not loaded from a separate Ivamp deployment. Reason: `new Worker()` requires a same-origin script, and `audioWorklet.addModule()` cross-origin needs CORS — bundling keeps everything same-origin. Tracks may live on another origin (Ivamp's own Pages project or R2) as long as that origin sends `Access-Control-Allow-Origin` for the portfolio.

```ts
import { mount } from 'ivamp';
const player = mount(document.querySelector('#player')!, {
  manifestUrl: '/ivamp/tracks/manifest.json',
});
player.destroy(); // terminates the Worker, closes the AudioContext, stops rAF, removes listeners
```

or

```html
<ivamp-player manifest="/ivamp/tracks/manifest.json"></ivamp-player>
```

Options: `manifestUrl`, `baseUrl` for track files, `initialVolume`, `autoAdvance`. Ivamp's own Pages deployment serves the standalone demo.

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
