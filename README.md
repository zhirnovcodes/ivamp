# Ivamp (V91 player)

Canvas music player in the style of classic desktop players. Audio plays on the
AudioWorklet thread, MP3s are decoded in a Worker, and the UI only sends commands
and draws what the audio thread reports.

- Spec: [docs/IVAMP.md](docs/IVAMP.md)
- UI frame: [design/ivamp-frame.svg](design/ivamp-frame.svg)

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Regenerate the track manifest, start the dev server |
| `npm run build` | Manifest + typecheck + production build to `dist/` |
| `npm run preview` | Serve `dist/` locally |
| `npm test` | Unit tests (Vitest) |
| `npm run manifest` | Rebuild `public/tracks/manifest.json` only |
| `npm run add-track` | Copy an MP3 into the playlist with its tags |

Requires Node ≥ 23.6 (the manifest script is run as TypeScript directly).

## Tracks

MP3s (max 16 MB each, 44.1 kHz recommended) live in `public/tracks/`. Each one
must carry ID3 metadata — song name, author, length. Add tracks with:

```
npm run add-track -- "C:/path/song.mp3" --title "Song" --artist "Author"
```

This copies the file in as `NN-author-song.mp3` (NN = playlist order) with the
tags written; your original file isn't changed. The build fails if a track has
no title/author tag or is over the size limit.

## Visuals and shaders

The visual panel shows the active visual's name and author; clicking it opens
the visual's source. Visuals without metadata show just their name.

Third-party GLSL shaders live unmodified in `src/visuals/shaders/<author>/`
next to their licence, and are listed with metadata (`name`, `author`, `link`,
`license`, `dialect`) in [src/visuals/shader-library.ts](src/visuals/shader-library.ts).
The wrapper ([src/visuals/shader-visual.ts](src/visuals/shader-visual.ts)) runs them
on WebGL2 and feeds them audio values derived from the 16-band spectrum. It reads
two dialects:

- `acidcam`: [lostjared/shaders](https://github.com/lostjared/shaders) style
  (`time_f`, `amp_low`/`amp_mid`/`amp_high`/`amp_peak`/…, `samp`). `samp` gets a
  generated pattern texture in place of the camera frame.
- `shadertoy`: `mainImage()` with `iTime`, `iResolution` and a Shadertoy-style
  audio texture in `iChannel0`. Note that Shadertoy shaders are CC BY-NC-SA unless
  their author states otherwise.

Included: *DispersionX Audio* and *Fractal Audio* by Jared Bruni (MIT).

## Cloudflare Pages

Framework preset *None*, build command `npm run build`, output directory `dist`.
Cache headers are in `public/_headers`.

## Embedding

```ts
import { mount } from './src/index.ts';
const player = mount(document.querySelector('#player')!, { manifestUrl: 'tracks/manifest.json' });
```

or `<ivamp-player manifest="tracks/manifest.json"></ivamp-player>`.
