/**
 * Generates public/tracks/manifest.json from the MP3 files in public/tracks.
 *   - order: by filename (prefix files with 01-, 02-, …)
 *   - title / artist: required ID3 tags TIT2 / TPE1 (add them with `npm run add-track`)
 *   - duration: exact, from the MP3 frame index (TLEN is only a cross-check)
 *   - fails if any file exceeds MAX_TRACK_BYTES (16 MB)
 *   - appends ?v=<content hash> so files can be cached as immutable
 *
 * Run with: node scripts/build-manifest.ts (Node ≥ 23.6 runs TypeScript directly)
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexMp3, readId3Text } from '../src/decoder/mp3-index.ts';
import { MAX_TRACK_BYTES } from '../src/shared/constants.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'public', 'tracks');

const files = readdirSync(dir)
  .filter((f) => f.toLowerCase().endsWith('.mp3'))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

const errors: string[] = [];
const manifest = [];

for (const file of files) {
  const bytes = new Uint8Array(readFileSync(join(dir, file)));
  if (bytes.length > MAX_TRACK_BYTES) {
    errors.push(`${file}: ${(bytes.length / 1048576).toFixed(1)} MB exceeds the ${MAX_TRACK_BYTES / 1048576} MB limit`);
    continue;
  }
  let duration: number;
  try {
    const idx = indexMp3(bytes);
    duration = Math.round((idx.totalSamples / idx.sampleRate) * 1000) / 1000;
  } catch (e) {
    errors.push(`${file}: ${e instanceof Error ? e.message : e}`);
    continue;
  }
  const tags = readId3Text(bytes);
  if (!tags.title || !tags.artist) {
    errors.push(`${file}: missing ID3 ${!tags.title ? 'title (TIT2)' : 'artist (TPE1)'} — add it with: npm run add-track -- "<file>" --title "…" --artist "…"`);
    continue;
  }
  if (tags.lengthMs && Math.abs(tags.lengthMs / 1000 - duration) > 1) {
    console.warn(`build-manifest: ${file}: TLEN says ${(tags.lengthMs / 1000).toFixed(1)} s, frames say ${duration.toFixed(1)} s (using frames)`);
  }
  const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 10);
  manifest.push({
    id: hash,
    file: `${encodeURIComponent(file)}?v=${hash}`,
    title: tags.title,
    artist: tags.artist,
    duration,
    bytes: bytes.length,
  });
}

if (errors.length) {
  console.error('build-manifest: failed\n  ' + errors.join('\n  '));
  process.exit(1);
}

writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const total = manifest.reduce((a, t) => a + t.duration, 0);
console.log(`build-manifest: ${manifest.length} tracks, ${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')} total`);
