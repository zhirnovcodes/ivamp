import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MPEGDecoder } from 'mpg123-decoder';
import { indexMp3, readId3Text, parseFrameHeader } from '../src/decoder/mp3-index.ts';
import { BandAnalyser, bandBinRanges } from '../src/audio/bands.ts';
import { PlayerCore } from '../src/audio/player-core.ts';
import { BAND_COUNT, FFT_SIZE } from '../src/shared/constants.ts';
import type { AudioToDecoder, AudioToMain } from '../src/shared/protocol.ts';
import { formatLength, formatTime } from '../src/ui/view-state.ts';

// Short synthesized MP3 with an ID3v2.4 tag (TIT2 "Neon Harbor", TPE1 "Ivamp Demo").
const mp3 = new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'demo.mp3')));

describe('mp3-index', () => {
  it('parses a known MPEG-1 Layer III header', () => {
    // 0xFFFB9064: MPEG-1 L3, 128 kbps, 44.1 kHz, no padding, joint stereo
    const h = parseFrameHeader(new Uint8Array([0xff, 0xfb, 0x90, 0x64]), 0)!;
    expect(h).toMatchObject({ sampleRate: 44100, size: 417, samplesPerFrame: 1152, channels: 2 });
  });

  it('indexes every frame of a real file', () => {
    const idx = indexMp3(mp3);
    expect(idx.sampleRate).toBe(44100);
    expect(idx.frameCount).toBeGreaterThan(100);
    for (let k = 0; k < idx.frameCount - 1; k++) expect(idx.offsets[k] + idx.sizes[k]).toBe(idx.offsets[k + 1]);
  });

  it('reads ID3 title/artist', () => {
    const tags = readId3Text(mp3);
    expect(tags.title).toBe('Neon Harbor');
    expect(tags.artist).toBe('Ivamp Demo');
  });

  it('decoding from a seek point (2 priming frames) matches a full decode', async () => {
    const idx = indexMp3(mp3);
    const frame = (k: number) => mp3.subarray(idx.offsets[k], idx.offsets[k] + idx.sizes[k]);
    const d = new MPEGDecoder({ enableGapless: false });
    await d.ready;
    const target = 300;
    const full: Float32Array[] = [];
    for (let k = 0; k <= target; k++) full.push(d.decodeFrame(frame(k)).channelData[0]);
    const ref = full[target];
    await d.reset();
    d.decodeFrames([frame(target - 2), frame(target - 1)]);
    const out = d.decodeFrame(frame(target)).channelData[0];
    let err = 0;
    for (let i = 0; i < ref.length; i++) err = Math.max(err, Math.abs(ref[i] - out[i]));
    expect(err).toBeLessThan(1e-5);
    d.free();
  });
});

describe('band analysis', () => {
  it('every band maps to a valid bin range', () => {
    const ranges = bandBinRanges(44100, FFT_SIZE);
    expect(ranges).toHaveLength(BAND_COUNT);
    for (const [a, b] of ranges) {
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThanOrEqual(a);
      expect(b).toBeLessThan(FFT_SIZE / 2);
    }
  });

  it('a full-scale 1 kHz sine lights the 1k band near 0 dB and little else', () => {
    const an = new BandAnalyser(44100, FFT_SIZE);
    const ring = new Float32Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i++) ring[i] = Math.sin((2 * Math.PI * 1000 * i) / 44100);
    const levels = an.update(ring, 0);
    const k1 = 8; // 1000 Hz
    expect(levels[k1]).toBeGreaterThan(0.95);
    expect(levels[2]).toBeLessThan(0.3);
    expect(levels[15]).toBeLessThan(0.3);
  });

  it('silence gives zero levels after release', () => {
    const an = new BandAnalyser(44100, FFT_SIZE);
    const ring = new Float32Array(FFT_SIZE);
    for (let i = 0; i < 100; i++) an.update(ring, 0);
    expect(Math.max(...an.levels)).toBe(0);
  });
});

/** PlayerCore with an in-memory "decoder" serving a ramp signal. */
function harness(totalSamples = 44100) {
  const toMain: AudioToMain[] = [];
  const toDecoder: AudioToDecoder[] = [];
  const core = new PlayerCore(44100, {
    toMain: (m) => toMain.push(m),
    toDecoder: (m) => toDecoder.push(m),
  });
  // Serve decoder requests synchronously: sample value = index / totalSamples.
  let gen = -1;
  let pos = 0;
  const serve = () => {
    while (toDecoder.length) {
      const m = toDecoder.shift()!;
      if (m.type === 'recycle') continue;
      if (m.type === 'seek') {
        gen = m.generation;
        pos = m.sample;
      } else if (m.generation !== gen) continue;
      let need = m.frames;
      while (need > 0 && pos < totalSamples) {
        const n = Math.min(4096, need, totalSamples - pos);
        const l = new Float32Array(4096);
        for (let i = 0; i < n; i++) l[i] = (pos + i) / totalSamples;
        core.onDecoder({ type: 'pcm', generation: gen, left: l, right: l.slice(), length: n });
        pos += n;
        need -= n;
      }
      if (pos >= totalSamples) core.onDecoder({ type: 'eof', generation: gen });
    }
  };
  const L = new Float32Array(128);
  const R = new Float32Array(128);
  const render = (quanta: number) => {
    const out: number[] = [];
    for (let q = 0; q < quanta; q++) {
      core.render(L, R);
      out.push(...L);
      serve();
    }
    return out;
  };
  const load = (autoplay: boolean) => {
    core.onDecoder({ type: 'format', trackId: 't1', sampleRate: 44100, totalSamples, autoplay });
    serve();
  };
  const lastTick = () => [...toMain].reverse().find((m) => m.type === 'tick') as Extract<AudioToMain, { type: 'tick' }>;
  return { core, toMain, render, load, serve, lastTick };
}

describe('PlayerCore', () => {
  it('plays the queued PCM in order at the set volume', () => {
    const h = harness();
    h.core.onCommand({ type: 'volume', value: 1 });
    h.load(true);
    const out = h.render(200); // ~0.58 s; fade-in + volume ramp are long done by the end
    const i = out.length - 1;
    // Output sample i is source sample i (two-sample priming in the resampler).
    const gainAtEnd = out[i] / (i / 44100);
    expect(gainAtEnd).toBeGreaterThan(0.99);
    expect(gainAtEnd).toBeLessThan(1.01);
    expect(h.toMain.some((m) => m.type === 'loaded')).toBe(true);
  });

  it('reports position in ticks and stops/rewinds on stop', () => {
    const h = harness();
    h.load(true);
    h.render(345); // ~1 s
    expect(h.lastTick().state).toBe('playing');
    expect(h.lastTick().position).toBeGreaterThan(0.9);
    h.core.onCommand({ type: 'stop' });
    h.render(20);
    expect(h.lastTick().state).toBe('stopped');
    expect(h.lastTick().position).toBe(0);
  });

  it('pause keeps the position; play resumes from it', () => {
    const h = harness();
    h.load(true);
    h.render(100);
    h.core.onCommand({ type: 'pause' });
    h.render(10);
    const t = h.lastTick();
    expect(t.state).toBe('paused');
    h.render(50);
    expect(h.lastTick().position).toBeCloseTo(t.position, 5);
    h.core.onCommand({ type: 'play' });
    h.render(20);
    expect(h.lastTick().position).toBeGreaterThan(t.position);
  });

  it('seek drops stale audio and continues from the target', () => {
    const h = harness(44100 * 4);
    h.core.onCommand({ type: 'volume', value: 1 });
    h.load(true);
    h.render(100);
    h.core.onCommand({ type: 'seek', seconds: 3 });
    const out = h.render(100);
    // Ramp value = source time / 4 s. After the seek we've played ~0.29 s from the 3 s mark
    // (minus the 5 ms fade-out spent before the jump).
    const elapsed = (100 * 128) / 44100;
    expect(out[out.length - 1]).toBeCloseTo((3 + elapsed - 0.005) / 4, 2);
    expect(h.lastTick().position).toBeCloseTo(3 + elapsed - 0.005, 1);
  });

  it('emits ended at the end of the track and rewinds', () => {
    const h = harness(44100 / 2);
    h.load(true);
    h.render(250);
    expect(h.toMain.some((m) => m.type === 'ended')).toBe(true);
    expect(h.lastTick().state).toBe('stopped');
    expect(h.lastTick().position).toBe(0);
  });
});

describe('time formatting', () => {
  it('formats LCD and playlist times', () => {
    expect(formatTime(67.9)).toBe('01:07');
    expect(formatTime(3723)).toBe('1:02:03');
    expect(formatLength(184.2)).toBe('3:04');
    expect(formatLength(3723)).toBe('1:02:03');
  });
});
