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

At most three tracks are kept in memory (current, next, previous), downloaded one at a time
and only after the first interaction. When a download receives no data for 10 s
(`LOAD_TIMEOUT_MS` in [src/shared/constants.ts](src/shared/constants.ts)), the track is marked
ERROR LOADING and skipped until the page is reloaded.

## Running line

The line scrolling at the top of the LCD comes from [public/ticker.txt](public/ticker.txt):

```
text - Anything you want to show
link - https://example.com
```

Clicking the line opens the link in a new tab. Without a `link` it is plain text; without
`text` the line is empty. Another file can be set with `tickerUrl` / the `ticker` attribute.

## Mobile version

Add `?mobile=true` to the page's URL. The player then fits the screen, with a taller running
line and bigger visual controls. The geometry is in [src/ui/layout.ts](src/ui/layout.ts)
(`MOBILE`); the frame's matching values are the `data-m-*` attributes in the SVG.

## Visuals

The visual screen runs [Butterchurn](https://github.com/jberg/butterchurn) (MilkDrop in
WebGL2) with the 100 presets of the base `butterchurn-presets` pack (both MIT). Both are
loaded lazily after the player and run in a Worker, so they don't slow down the UI. **NEXT**
cross-fades to the next random preset; **PLAY RND** does so every 10 s (20 s on mobile) and is on by default.

Presets are dealt from a random list of 32 distinct ones (`DECK_SIZE` in
[src/visuals/presets.ts](src/visuals/presets.ts)); when it runs out, a new list is drawn
that shares nothing with the previous one.

Presets have no metadata except their name ("Author - Title"). The panel shows title and
author, and clicking it opens the preset's file in the butterchurn-presets repository.

Butterchurn compiles preset equations with `new Function`, so a page with a
Content-Security-Policy must allow `'unsafe-eval'` in `script-src`.

## Release

Ivamp is a plugin of ivancodes.dev, served from `https://ivancodes.dev/plugins/ivamp/`. The
contract and the release rules are in `docs/plugins.md` of the portfolio repository.
Only a `vX.Y.Z` tag on `main` releases; pushing `main` alone changes nothing on the site:

```
npm version patch        # or minor / major
git push --follow-tags
```

The workflow needs the repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
Cache headers are in `public/_headers`.

## Embedding

```ts
import { mount } from './src/index.ts';
const player = mount(document.querySelector('#player')!, { manifestUrl: 'tracks/manifest.json' });
```

or `<ivamp-player manifest="tracks/manifest.json"></ivamp-player>`.
