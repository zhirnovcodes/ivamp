/// <reference lib="webworker" />
/**
 * Decoder Worker: owns the MP3 bytes of the current track, decodes on demand
 * and streams PCM chunks directly to the audio thread over a private MessagePort.
 *
 * The audio thread drives everything: it sends `seek` (new generation) and
 * `need` (more frames), and returns played buffers with `recycle`.
 */
import { MPEGDecoder } from 'mpg123-decoder';
import { indexMp3, type Mp3Index } from './mp3-index.ts';
import { CHUNK_FRAMES } from '../shared/constants.ts';
import type { AudioToDecoder, DecoderToAudio, DecoderToMain, MainToDecoder } from '../shared/protocol.ts';

declare const self: DedicatedWorkerGlobalScope;

let audio: MessagePort | null = null;
const decoder = new MPEGDecoder({ enableGapless: false });

/** Bumped by every `open` / `close`, so an `open` that was overtaken never reaches the audio thread. */
let latestOpen = 0;

let trackId = '';
let bytes: Uint8Array | null = null;
let index: Mp3Index | null = null;

let generation = -1;
/** Next MPEG frame to decode. */
let nextFrame = 0;
/** Raw (untrimmed) sample index of the next decoded sample. */
let rawPos = 0;
/** Raw samples before this index are discarded (seek target / encoder delay). */
let skipUntil = 0;
/** Raw sample index where playable audio ends. */
let rawEnd = 0;
/** Samples still owed to the audio thread for this generation. */
let owed = 0;
let eofSent = true;

let chunkL: Float32Array | null = null;
let chunkR: Float32Array | null = null;
let chunkFill = 0;
const pool: Float32Array[] = [];

function take(): Float32Array {
  const b = pool.pop();
  return b && b.length === CHUNK_FRAMES ? b : new Float32Array(CHUNK_FRAMES);
}

function sendAudio(msg: DecoderToAudio, transfer: Transferable[] = []) {
  audio?.postMessage(msg, transfer);
}

function flushChunk() {
  if (!chunkL || !chunkR || chunkFill === 0) return;
  sendAudio({ type: 'pcm', generation, left: chunkL, right: chunkR, length: chunkFill }, [chunkL.buffer, chunkR.buffer]);
  owed -= chunkFill;
  chunkL = chunkR = null;
  chunkFill = 0;
}

function frameBytes(k: number): Uint8Array {
  return bytes!.subarray(index!.offsets[k], index!.offsets[k] + index!.sizes[k]);
}

/** Decode until `owed` is satisfied or the track ends. */
function pump() {
  if (!index || !bytes || eofSent) return;
  while (owed > 0) {
    if (nextFrame >= index.frameCount || rawPos >= rawEnd) {
      flushChunk();
      sendAudio({ type: 'eof', generation });
      eofSent = true;
      return;
    }
    const out = decoder.decodeFrame(frameBytes(nextFrame++));
    const n = out.samplesDecoded;
    const L = out.channelData[0];
    const R = out.channelData[1] ?? L;
    let i = 0;
    if (rawPos < skipUntil) i = Math.min(n, skipUntil - rawPos);
    const end = Math.min(n, rawEnd - rawPos);
    while (i < end) {
      if (!chunkL) {
        chunkL = take();
        chunkR = take();
      }
      const count = Math.min(end - i, CHUNK_FRAMES - chunkFill);
      chunkL.set(L.subarray(i, i + count), chunkFill);
      chunkR!.set(R.subarray(i, i + count), chunkFill);
      chunkFill += count;
      i += count;
      if (chunkFill === CHUNK_FRAMES) flushChunk();
    }
    rawPos += n;
  }
}

function seek(gen: number, sample: number, frames: number) {
  if (!index) return;
  generation = gen;
  if (chunkL) pool.push(chunkL);
  if (chunkR) pool.push(chunkR);
  chunkL = chunkR = null;
  chunkFill = 0;
  owed = frames;
  eofSent = false;

  const spf = index.samplesPerFrame;
  const target = Math.max(0, Math.min(sample, index.totalSamples)) + index.startSkip;
  const k = Math.min(Math.floor(target / spf), index.frameCount);
  // Layer III bit reservoir: decode (and discard) up to 2 preceding frames first.
  const prime = Math.max(0, k - 2);
  for (let f = prime; f < k; f++) decoder.decodeFrame(frameBytes(f));
  nextFrame = k;
  rawPos = k * spf;
  skipUntil = target;
  pump();
}

async function open(msg: Extract<MainToDecoder, { type: 'open' }>, seq: number) {
  if (seq !== latestOpen) return;
  trackId = msg.trackId;
  bytes = null;
  index = null;
  eofSent = true;
  try {
    const b = new Uint8Array(msg.bytes);
    const idx = indexMp3(b);
    await decoder.reset();
    if (seq !== latestOpen) return;
    bytes = b;
    index = idx;
    rawEnd = idx.startSkip + idx.totalSamples;
    sendAudio({
      type: 'format',
      trackId,
      sampleRate: idx.sampleRate,
      totalSamples: idx.totalSamples,
      autoplay: msg.autoplay,
    });
  } catch (e) {
    const err: DecoderToMain = { type: 'error', trackId, message: e instanceof Error ? e.message : String(e) };
    self.postMessage(err);
  }
}

function onAudioMessage(msg: AudioToDecoder) {
  switch (msg.type) {
    case 'seek':
      seek(msg.generation, msg.sample, msg.frames);
      break;
    case 'need':
      if (msg.generation !== generation) return;
      owed = Math.max(owed, 0) + msg.frames;
      pump();
      break;
    case 'recycle':
      for (const b of msg.buffers) if (pool.length < 64) pool.push(b);
      break;
  }
}

// Messages are handled strictly in order, even though `open` awaits the decoder.
let queue: Promise<void> = decoder.ready;
function enqueue(fn: () => void | Promise<void>) {
  queue = queue.then(fn).catch((e) => console.error('[ivamp decoder]', e));
}

self.onmessage = (e: MessageEvent<MainToDecoder>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'connect':
      audio = msg.port;
      audio.onmessage = (ev: MessageEvent<AudioToDecoder>) => enqueue(() => onAudioMessage(ev.data));
      break;
    case 'open': {
      const seq = ++latestOpen;
      enqueue(() => open(msg, seq));
      break;
    }
    case 'close':
      latestOpen++;
      enqueue(() => {
        bytes = null;
        index = null;
        eofSent = true;
      });
      break;
  }
};
