/**
 * Playback core that runs on the audio thread. Kept free of AudioWorklet globals
 * so it can be unit-tested; `ivamp-processor.ts` is a thin wrapper around it.
 *
 * Responsibilities:
 *  - PCM chunk queue fed by the decoder Worker (with generation filtering)
 *  - play / pause / stop / seek / volume, with short fades to avoid clicks
 *  - linear-interpolation resampling when track rate ≠ context rate
 *  - flow control (`need` requests between low/high water marks)
 *  - 16-band analysis and periodic status ticks
 */
import { BandAnalyser } from './bands.ts';
import { FFT_SIZE, HIGH_WATER_SEC, LOW_WATER_SEC, TICK_HZ } from '../shared/constants.ts';
import type { AudioToDecoder, AudioToMain, DecoderToAudio, MainToAudio, PlayState } from '../shared/protocol.ts';

interface Chunk {
  left: Float32Array;
  right: Float32Array;
  length: number;
}

type Pending = { kind: 'pause' } | { kind: 'stop' } | { kind: 'seek'; sample: number } | { kind: 'unload' };

export interface PlayerCoreIO {
  toMain(msg: AudioToMain): void;
  toDecoder(msg: AudioToDecoder, transfer?: Transferable[]): void;
}

const FADE_SEC = 0.005;
const VOLUME_SMOOTH_SEC = 0.02;

export class PlayerCore {
  private readonly ctxRate: number;
  private readonly io: PlayerCoreIO;

  // Track
  private trackId = '';
  private loaded = false;
  private trackRate = 44100;
  private totalSamples = 0;
  private step = 1;

  // Queue
  private queue: Chunk[] = [];
  private readOffset = 0;
  private queued = 0;
  private requested = 0;
  private eof = false;
  private generation = 0;
  private lowWater = 0;
  private highWater = 0;

  // Resampler / position (in track samples)
  private srcPos = 0;
  private frac = 2;
  private prevL = 0;
  private prevR = 0;
  private curL = 0;
  private curR = 0;

  // Transport
  private state: PlayState = 'stopped';
  private running = false;
  private buffering = false;
  private pending: Pending | null = null;
  private fade = 0;
  private fadeTarget = 0;
  private readonly fadeStep: number;

  // Volume
  private gain = 0.75;
  private targetGain = 0.75;
  private readonly gainCoef: number;

  // Analysis
  private readonly analyser: BandAnalyser;
  private readonly ring = new Float32Array(FFT_SIZE);
  private ringIndex = 0;
  private readonly tickEvery: number;
  private sinceTick = 0;
  private recycleBin: Float32Array[] = [];

  constructor(ctxRate: number, io: PlayerCoreIO) {
    this.ctxRate = ctxRate;
    this.io = io;
    this.fadeStep = 1 / (FADE_SEC * ctxRate);
    this.gainCoef = 1 - Math.exp(-1 / (VOLUME_SMOOTH_SEC * ctxRate));
    this.analyser = new BandAnalyser(ctxRate, FFT_SIZE);
    this.tickEvery = Math.round(ctxRate / TICK_HZ);
  }

  // ---------------------------------------------------------------- commands

  onCommand(msg: MainToAudio): void {
    switch (msg.type) {
      case 'play':
        if (!this.loaded) return;
        if (this.pending && this.pending.kind !== 'unload') {
          // Cancel a pause/stop that is still fading out.
          if (this.pending.kind === 'seek') return; // seek keeps playing anyway
          this.pending = null;
          this.fadeTarget = 1;
          this.state = 'playing';
          return;
        }
        if (!this.running) {
          this.running = true;
          this.state = 'playing';
          this.fade = 0;
          this.fadeTarget = 1;
        }
        break;
      case 'pause':
        if (this.running) this.beginFadeOut({ kind: 'pause' });
        break;
      case 'stop':
        if (this.running) this.beginFadeOut({ kind: 'stop' });
        else if (this.loaded) this.applyStop();
        break;
      case 'seek': {
        if (!this.loaded) return;
        const sample = Math.round(Math.max(0, Math.min(msg.seconds * this.trackRate, this.totalSamples)));
        if (this.running) this.beginFadeOut({ kind: 'seek', sample });
        else this.restartAt(sample);
        break;
      }
      case 'volume':
        this.targetGain = Math.max(0, Math.min(1, msg.value));
        break;
      case 'unload':
        if (this.running) this.beginFadeOut({ kind: 'unload' });
        else this.applyUnload();
        break;
    }
    this.sinceTick = this.tickEvery; // report the new state on the next quantum
  }

  onDecoder(msg: DecoderToAudio): void {
    switch (msg.type) {
      case 'format':
        this.trackId = msg.trackId;
        this.trackRate = msg.sampleRate;
        this.totalSamples = msg.totalSamples;
        this.step = msg.sampleRate / this.ctxRate;
        this.lowWater = Math.round(LOW_WATER_SEC * msg.sampleRate);
        this.highWater = Math.round(HIGH_WATER_SEC * msg.sampleRate);
        this.loaded = true;
        this.pending = null;
        this.restartAt(0);
        if (msg.autoplay) {
          this.running = true;
          this.state = 'playing';
          this.fade = 0;
          this.fadeTarget = 1;
        } else {
          this.running = false;
          this.state = 'stopped';
        }
        this.io.toMain({ type: 'loaded', trackId: msg.trackId, duration: this.totalSamples / this.trackRate });
        this.sinceTick = this.tickEvery;
        break;
      case 'pcm':
        if (msg.generation !== this.generation || !this.loaded) {
          this.recycle(msg.left, msg.right);
          return;
        }
        this.queue.push({ left: msg.left, right: msg.right, length: msg.length });
        this.queued += msg.length;
        this.requested = Math.max(0, this.requested - msg.length);
        break;
      case 'eof':
        if (msg.generation !== this.generation) return;
        this.eof = true;
        this.requested = 0;
        break;
    }
  }

  // ---------------------------------------------------------------- render

  /** Fills `outL`/`outR` (same length). Called once per render quantum. */
  render(outL: Float32Array, outR: Float32Array): void {
    const n = outL.length;
    let starved = false;

    for (let i = 0; i < n; i++) {
      let l = 0;
      let r = 0;
      if (this.running && !starved) {
        // Advance the source by whole samples, then interpolate.
        while (this.frac >= 1) {
          if (!this.pull()) {
            starved = true;
            break;
          }
          this.frac -= 1;
        }
        if (!starved) {
          l = this.prevL + (this.curL - this.prevL) * this.frac;
          r = this.prevR + (this.curR - this.prevR) * this.frac;
          this.frac += this.step;
        }
      }

      // Fades (transport) and volume smoothing.
      if (this.fade !== this.fadeTarget) {
        this.fade += this.fade < this.fadeTarget ? this.fadeStep : -this.fadeStep;
        if (Math.abs(this.fade - this.fadeTarget) < this.fadeStep) this.fade = this.fadeTarget;
      }
      this.gain += (this.targetGain - this.gain) * this.gainCoef;
      const g = this.gain * this.fade;
      l *= g;
      r *= g;

      outL[i] = l;
      outR[i] = r;
      this.ring[this.ringIndex] = (l + r) * 0.5;
      this.ringIndex = (this.ringIndex + 1) % FFT_SIZE;

      if (this.pending && this.fade === 0) this.applyPending();
    }

    if (this.running) {
      if (starved && this.eof && this.queued === 0) this.applyEnded();
      this.buffering = this.running && starved && !this.eof;
    } else {
      this.buffering = false;
    }

    this.requestMore();
    this.flushRecycle();

    this.sinceTick += n;
    if (this.sinceTick >= this.tickEvery) {
      this.sinceTick = 0;
      this.tick();
    }
  }

  // ---------------------------------------------------------------- internals

  private pull(): boolean {
    let head = this.queue[0];
    while (head && this.readOffset >= head.length) {
      this.queue.shift();
      this.recycle(head.left, head.right);
      this.readOffset = 0;
      head = this.queue[0];
    }
    if (!head) return false;
    this.prevL = this.curL;
    this.prevR = this.curR;
    this.curL = head.left[this.readOffset];
    this.curR = head.right[this.readOffset];
    this.readOffset++;
    this.queued--;
    this.srcPos++;
    return true;
  }

  /** Playback position in track samples (the sample currently being heard). */
  private position(): number {
    return Math.min(this.totalSamples, Math.max(0, this.srcPos - 2 + this.frac));
  }

  private beginFadeOut(p: Pending) {
    this.pending = p;
    this.fadeTarget = 0;
  }

  private applyPending() {
    const p = this.pending!;
    this.pending = null;
    switch (p.kind) {
      case 'pause':
        this.running = false;
        this.state = 'paused';
        break;
      case 'stop':
        this.applyStop();
        break;
      case 'seek':
        this.restartAt(p.sample);
        this.fadeTarget = 1;
        break;
      case 'unload':
        this.applyUnload();
        break;
    }
    this.sinceTick = this.tickEvery;
  }

  private applyStop() {
    this.running = false;
    this.state = 'stopped';
    this.restartAt(0);
  }

  private applyUnload() {
    this.running = false;
    this.loaded = false;
    this.state = 'stopped';
    this.generation++;
    this.clearQueue();
    this.srcPos = 0;
    this.totalSamples = 0;
  }

  private applyEnded() {
    const id = this.trackId;
    this.running = false;
    this.state = 'stopped';
    this.fade = 0;
    this.fadeTarget = 0;
    this.restartAt(0);
    this.io.toMain({ type: 'ended', trackId: id });
  }

  /** New generation: drop queued audio and ask the decoder to start at `sample`. */
  private restartAt(sample: number) {
    this.generation++;
    this.clearQueue();
    this.srcPos = sample;
    this.frac = 2; // pull two samples before the first output
    this.prevL = this.prevR = this.curL = this.curR = 0;
    this.eof = false;
    this.requested = this.highWater;
    this.io.toDecoder({ type: 'seek', generation: this.generation, sample, frames: this.highWater });
  }

  private clearQueue() {
    for (const c of this.queue) this.recycle(c.left, c.right);
    this.queue.length = 0;
    this.readOffset = 0;
    this.queued = 0;
    this.requested = 0;
  }

  private requestMore() {
    if (!this.loaded || this.eof) return;
    if (this.queued + this.requested < this.lowWater) {
      const frames = this.highWater - this.queued - this.requested;
      this.requested += frames;
      this.io.toDecoder({ type: 'need', generation: this.generation, frames });
    }
  }

  private recycle(l: Float32Array, r: Float32Array) {
    this.recycleBin.push(l, r);
  }

  private flushRecycle() {
    if (this.recycleBin.length === 0) return;
    const buffers = this.recycleBin;
    this.recycleBin = [];
    this.io.toDecoder({ type: 'recycle', buffers }, buffers.map((b) => b.buffer));
  }

  private tick() {
    const bands = this.analyser.update(this.ring, this.ringIndex);
    this.io.toMain({
      type: 'tick',
      position: this.loaded ? this.position() / this.trackRate : 0,
      duration: this.loaded ? this.totalSamples / this.trackRate : 0,
      state: this.state,
      buffering: this.buffering,
      bands: bands.slice(),
    });
  }
}
