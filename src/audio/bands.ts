import { FFT } from './fft.ts';
import { BAND_FREQS, BAND_COUNT, DB_CEIL, DB_FLOOR } from '../shared/constants.ts';

/** [firstBin, lastBin] (inclusive) for each band, log-spaced around BAND_FREQS. */
export function bandBinRanges(sampleRate: number, fftSize: number): Array<[number, number]> {
  const binHz = sampleRate / fftSize;
  const maxBin = fftSize / 2 - 1;
  const f = BAND_FREQS;
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < BAND_COUNT; i++) {
    const lo = i === 0 ? f[0] / Math.sqrt(f[1] / f[0]) : Math.sqrt(f[i - 1] * f[i]);
    const hi = i === BAND_COUNT - 1 ? f[i] * Math.sqrt(f[i] / f[i - 1]) : Math.sqrt(f[i] * f[i + 1]);
    let a = Math.ceil(lo / binHz);
    let b = Math.min(maxBin, Math.ceil(hi / binHz) - 1);
    if (b < a) {
      // Band narrower than one bin (low end): use the bin nearest to the centre.
      a = b = Math.min(maxBin, Math.max(1, Math.round(f[i] / binHz)));
    }
    ranges.push([a, b]);
  }
  return ranges;
}

/**
 * 16-band analyser. Feed it the last `fftSize` samples (as a ring buffer) and it
 * writes normalised levels (0 = DB_FLOOR, 1 = DB_CEIL) with attack/release smoothing.
 * No allocations after construction.
 */
export class BandAnalyser {
  readonly fftSize: number;
  readonly levels = new Float32Array(BAND_COUNT);
  private readonly fft: FFT;
  private readonly re: Float32Array;
  private readonly im: Float32Array;
  private readonly window: Float32Array;
  private readonly ranges: Array<[number, number]>;
  /** Fraction of the previous level kept per update when the signal falls. */
  release = 0.88;

  constructor(sampleRate: number, fftSize: number) {
    this.fftSize = fftSize;
    this.fft = new FFT(fftSize);
    this.re = new Float32Array(fftSize);
    this.im = new Float32Array(fftSize);
    this.window = new Float32Array(fftSize);
    for (let i = 0; i < fftSize; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1));
    this.ranges = bandBinRanges(sampleRate, fftSize);
  }

  /** `ring` holds the most recent samples; `writeIndex` is where the next sample would go (= oldest sample). */
  update(ring: Float32Array, writeIndex: number): Float32Array {
    const n = this.fftSize;
    const re = this.re;
    const im = this.im;
    for (let i = 0; i < n; i++) {
      re[i] = ring[(writeIndex + i) % n] * this.window[i];
      im[i] = 0;
    }
    this.fft.forward(re, im);
    // Amplitude per bin: |X| * 2 / (N * coherentGain(0.5)) → a full-scale sine reads ≈ 1 at its peak bin.
    const scale = 4 / n;
    const range = DB_CEIL - DB_FLOOR;
    for (let b = 0; b < BAND_COUNT; b++) {
      const [lo, hi] = this.ranges[b];
      let power = 0;
      for (let k = lo; k <= hi; k++) {
        const a = Math.hypot(re[k], im[k]) * scale;
        power += a * a;
      }
      // Hann leakage spreads a pure tone over ~3 bins (1 + ¼ + ¼); /1.5 brings it back to 0 dB.
      const db = 10 * Math.log10(power / 1.5 + 1e-12);
      const v = Math.min(1, Math.max(0, (db - DB_FLOOR) / range));
      const prev = this.levels[b];
      this.levels[b] = v > prev ? v : Math.max(v, prev * this.release);
    }
    return this.levels;
  }
}
