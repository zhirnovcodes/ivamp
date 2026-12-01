/**
 * Adds an MP3 to public/tracks with the metadata the player needs, written as
 * ID3v2.4 tags: TIT2 (song name), TPE1 (author), TLEN (length in ms).
 * The source file is not modified; any existing ID3v2 tag in the copy is replaced.
 *
 *   npm run add-track -- "<file.mp3>" --title "Song" --artist "Author"
 *
 * The copy is named NN-artist-title.mp3, where NN is the next free number.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { id3v2Size, indexMp3 } from '../src/decoder/mp3-index.ts';
import { MAX_TRACK_BYTES } from '../src/shared/constants.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'public', 'tracks');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { title: { type: 'string' }, artist: { type: 'string' } },
});
const src = positionals[0];
if (!src || !values.title || !values.artist) {
  console.error('Usage: npm run add-track -- "<file.mp3>" --title "Song" --artist "Author"');
  process.exit(1);
}

const input = new Uint8Array(readFileSync(src));
const audio = input.subarray(id3v2Size(input));
const idx = indexMp3(audio);
const lengthMs = Math.round((idx.totalSamples / idx.sampleRate) * 1000);

const tag = buildId3v24([
  ['TIT2', values.title],
  ['TPE1', values.artist],
  ['TLEN', String(lengthMs)],
]);
const out = new Uint8Array(tag.length + audio.length);
out.set(tag, 0);
out.set(audio, tag.length);

if (out.length > MAX_TRACK_BYTES) {
  console.error(
    `add-track: ${basename(src)} is ${(out.length / 1048576).toFixed(1)} MB; the limit is ${MAX_TRACK_BYTES / 1048576} MB. ` +
      'Export it at a lower bitrate (192 kbps ≈ 1.4 MB per minute).',
  );
  process.exit(1);
}

const existing = readdirSync(dir).filter((f) => /^\d+/.test(f) && f.toLowerCase().endsWith('.mp3'));
const nextNo = existing.reduce((m, f) => Math.max(m, parseInt(f, 10)), 0) + 1;
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const name = `${String(nextNo).padStart(2, '0')}-${slug(values.artist)}-${slug(values.title)}.mp3`;
writeFileSync(join(dir, name), out);

const mm = Math.floor(lengthMs / 60000);
const ss = String(Math.floor((lengthMs % 60000) / 1000)).padStart(2, '0');
console.log(`add-track: public/tracks/${name} — "${values.artist} - ${values.title}", ${mm}:${ss}, ${(out.length / 1048576).toFixed(1)} MB`);

function buildId3v24(frames: Array<[string, string]>): Uint8Array {
  const enc = new TextEncoder();
  const syncsafe = (n: number) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
  const body: number[] = [];
  for (const [id, text] of frames) {
    const data = [3, ...enc.encode(text)]; // 3 = UTF-8
    body.push(...enc.encode(id), ...syncsafe(data.length), 0, 0, ...data);
  }
  return new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, ...syncsafe(body.length), ...body]);
}
