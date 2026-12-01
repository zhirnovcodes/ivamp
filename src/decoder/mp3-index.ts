/**
 * MP3 frame indexer.
 *
 * Walks an MPEG audio Layer III byte stream once and records where each frame
 * starts. This gives an exact duration and sample-accurate seeking for both CBR
 * and VBR files, without decoding anything.
 *
 * Also reads the Xing/Info + LAME header (if present) for encoder delay/padding,
 * so the silent priming/padding samples can be trimmed.
 */

export interface Mp3Index {
  /** Byte offset of every audio frame (Xing/Info frame excluded). */
  offsets: Uint32Array;
  /** Byte length of every audio frame. */
  sizes: Uint32Array;
  frameCount: number;
  sampleRate: number;
  channels: 1 | 2;
  /** Samples per channel per frame: 1152 (MPEG-1) or 576 (MPEG-2/2.5). */
  samplesPerFrame: number;
  /** Decoded samples to drop at the start (encoder delay + decoder delay). */
  startSkip: number;
  /** Decoded samples to drop at the end (encoder padding). */
  endTrim: number;
  /** Playable samples per channel after trimming. */
  totalSamples: number;
}

interface FrameHeader {
  size: number;
  sampleRate: number;
  channels: 1 | 2;
  samplesPerFrame: number;
  mpeg1: boolean;
}

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

/** mpg123 decoder delay for Layer III, added on top of the LAME encoder delay. */
const DECODER_DELAY = 529;

export function parseFrameHeader(b: Uint8Array, i: number): FrameHeader | null {
  if (i + 4 > b.length) return null;
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 0x03; // 0=2.5, 1=reserved, 2=2, 3=1
  const layer = (b[i + 1] >> 1) & 0x03; // 1 = Layer III
  if (version === 1 || layer !== 1) return null;
  const bitrateIdx = (b[i + 2] >> 4) & 0x0f;
  const srIdx = (b[i + 2] >> 2) & 0x03;
  if (bitrateIdx === 0 || bitrateIdx === 15 || srIdx === 3) return null;
  const padding = (b[i + 2] >> 1) & 0x01;
  const channelMode = (b[i + 3] >> 6) & 0x03;
  const mpeg1 = version === 3;
  const bitrate = (mpeg1 ? BITRATES_V1_L3 : BITRATES_V2_L3)[bitrateIdx] * 1000;
  const sampleRate = SAMPLE_RATES[version][srIdx];
  const size = Math.floor(((mpeg1 ? 144 : 72) * bitrate) / sampleRate) + padding;
  return {
    size,
    sampleRate,
    channels: channelMode === 3 ? 1 : 2,
    samplesPerFrame: mpeg1 ? 1152 : 576,
    mpeg1,
  };
}

/** Size of an ID3v2 tag at offset 0 (0 if none). */
export function id3v2Size(b: Uint8Array): number {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0; // "ID3"
  const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
  const footer = b[5] & 0x10 ? 10 : 0;
  return 10 + size + footer;
}

function ascii(b: Uint8Array, i: number, n: number): string {
  let s = '';
  for (let k = 0; k < n && i + k < b.length; k++) s += String.fromCharCode(b[i + k]);
  return s;
}

/** If the frame at `i` is a Xing/Info frame, returns LAME delay/padding (or zeros). */
function readXing(b: Uint8Array, i: number, h: FrameHeader): { delay: number; padding: number } | null {
  const sideInfo = h.mpeg1 ? (h.channels === 1 ? 17 : 32) : h.channels === 1 ? 9 : 17;
  let p = i + 4 + sideInfo;
  const tag = ascii(b, p, 4);
  if (tag !== 'Xing' && tag !== 'Info') return null;
  const flags = (b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7];
  p += 8;
  if (flags & 0x1) p += 4; // frames
  if (flags & 0x2) p += 4; // bytes
  if (flags & 0x4) p += 100; // TOC
  if (flags & 0x8) p += 4; // quality
  const enc = ascii(b, p, 4);
  if (enc === 'LAME' || enc === 'Lavf' || enc === 'Lavc' || enc === 'L3.9') {
    const q = p + 21;
    if (q + 3 <= i + h.size) {
      const delay = (b[q] << 4) | (b[q + 1] >> 4);
      const padding = ((b[q + 1] & 0x0f) << 8) | b[q + 2];
      return { delay, padding };
    }
  }
  return { delay: 0, padding: 0 };
}

export function indexMp3(bytes: Uint8Array): Mp3Index {
  const n = bytes.length;
  let i = id3v2Size(bytes);

  // Find the first frame whose successor is also a valid frame (avoids false syncs in junk data).
  let first: FrameHeader | null = null;
  for (; i < n - 4; i++) {
    const h = parseFrameHeader(bytes, i);
    if (!h) continue;
    const next = parseFrameHeader(bytes, i + h.size);
    if (next && next.sampleRate === h.sampleRate) {
      first = h;
      break;
    }
    if (i + h.size === n) {
      first = h;
      break;
    }
  }
  if (!first) throw new Error('No MP3 frames found');

  let startSkip = 0;
  let endTrim = 0;
  const xing = readXing(bytes, i, first);
  if (xing) {
    i += first.size; // the Xing/Info frame carries no audio
    if (xing.delay || xing.padding) {
      startSkip = xing.delay + DECODER_DELAY;
      endTrim = Math.max(0, xing.padding - DECODER_DELAY);
    }
  }

  // Upper bound on frame count: the smallest Layer III frame is ~24 bytes.
  let offsets = new Uint32Array(Math.max(16, Math.ceil((n - i) / 96)));
  let sizes = new Uint32Array(offsets.length);
  let count = 0;

  while (i < n - 4) {
    const h = parseFrameHeader(bytes, i);
    if (!h || h.sampleRate !== first.sampleRate) {
      // Trailing tags (ID3v1 "TAG", APE) or garbage: try to resync, stop at tags.
      if (ascii(bytes, i, 3) === 'TAG' || ascii(bytes, i, 8) === 'APETAGEX') break;
      i++;
      continue;
    }
    if (i + h.size > n) break; // truncated last frame
    if (count === offsets.length) {
      const grow = (a: Uint32Array) => {
        const g = new Uint32Array(a.length * 2);
        g.set(a);
        return g;
      };
      offsets = grow(offsets);
      sizes = grow(sizes);
    }
    offsets[count] = i;
    sizes[count] = h.size;
    count++;
    i += h.size;
  }
  if (count === 0) throw new Error('No MP3 audio frames found');

  const raw = count * first.samplesPerFrame;
  if (startSkip + endTrim >= raw) {
    startSkip = 0;
    endTrim = 0;
  }

  return {
    offsets: offsets.slice(0, count),
    sizes: sizes.slice(0, count),
    frameCount: count,
    sampleRate: first.sampleRate,
    channels: first.channels,
    samplesPerFrame: first.samplesPerFrame,
    startSkip,
    endTrim,
    totalSamples: raw - startSkip - endTrim,
  };
}

/** Minimal ID3v2 reader for title / artist / length (TIT2 / TPE1 / TLEN). */
export function readId3Text(bytes: Uint8Array): { title?: string; artist?: string; lengthMs?: number } {
  const out: { title?: string; artist?: string; lengthMs?: number } = {};
  const tagSize = id3v2Size(bytes);
  if (!tagSize) return out;
  const major = bytes[3];
  if (major < 3) return out; // v2.2 uses 3-char ids; not supported
  let p = 10;
  if (bytes[5] & 0x40) {
    // extended header
    const ext = (bytes[10] << 24) | (bytes[11] << 16) | (bytes[12] << 8) | bytes[13];
    p += major === 4 ? ((bytes[10] & 0x7f) << 21) | ((bytes[11] & 0x7f) << 14) | ((bytes[12] & 0x7f) << 7) | (bytes[13] & 0x7f) : ext + 4;
  }
  const end = Math.min(tagSize, bytes.length);
  while (p + 10 <= end) {
    const id = ascii(bytes, p, 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size =
      major === 4
        ? ((bytes[p + 4] & 0x7f) << 21) | ((bytes[p + 5] & 0x7f) << 14) | ((bytes[p + 6] & 0x7f) << 7) | (bytes[p + 7] & 0x7f)
        : (bytes[p + 4] << 24) | (bytes[p + 5] << 16) | (bytes[p + 6] << 8) | bytes[p + 7];
    const body = bytes.subarray(p + 10, p + 10 + size);
    if (id === 'TIT2') out.title = decodeText(body);
    if (id === 'TPE1') out.artist = decodeText(body);
    if (id === 'TLEN') {
      const ms = Number(decodeText(body));
      if (Number.isFinite(ms) && ms > 0) out.lengthMs = ms;
    }
    p += 10 + size;
  }
  return out;
}

function decodeText(body: Uint8Array): string {
  if (body.length === 0) return '';
  const enc = body[0];
  const data = body.subarray(1);
  const label = enc === 0 ? 'latin1' : enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : 'utf-8';
  return new TextDecoder(label).decode(data).replace(/\0+$/g, '').split('\0')[0].trim();
}
