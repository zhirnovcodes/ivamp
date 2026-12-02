/**
 * Main-thread side of the audio engine.
 * Creates the AudioContext, the worklet node and the decoder Worker, wires the
 * private MessageChannel between them, and exposes a small command API.
 * It never touches PCM: it only fetches MP3 bytes and hands them to the Worker.
 */
import processorUrl from '../audio/ivamp-processor.ts?worker&url';
import type { AudioToMain, DecoderToMain, MainToAudio, MainToDecoder } from '../shared/protocol.ts';

export interface EngineEvents {
  onStatus(msg: AudioToMain): void;
  onError(trackId: string, message: string): void;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private worker: Worker | null = null;
  private ready: Promise<{ ctx: AudioContext; node: AudioNode }> | null = null;
  private fetchAbort: AbortController | null = null;
  private volume = 0.75;
  private readonly events: EngineEvents;

  constructor(events: EngineEvents) {
    this.events = events;
  }

  /** Creates the audio graph. Safe to call before a user gesture (context starts suspended). */
  init(): Promise<{ ctx: AudioContext; node: AudioNode }> {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      let ctx: AudioContext;
      try {
        // Tracks are 44.1 kHz: matching the context avoids resampling in the worklet.
        ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'playback' });
      } catch {
        ctx = new AudioContext({ latencyHint: 'playback' });
      }
      this.ctx = ctx;
      await ctx.audioWorklet.addModule(processorUrl);
      const node = new AudioWorkletNode(ctx, 'ivamp-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.connect(ctx.destination);
      node.port.onmessage = (e: MessageEvent<AudioToMain>) => this.events.onStatus(e.data);

      const worker = new Worker(new URL('../decoder/decoder.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<DecoderToMain>) => {
        if (e.data.type === 'error') this.events.onError(e.data.trackId, e.data.message);
      };
      this.worker = worker;

      const channel = new MessageChannel();
      worker.postMessage({ type: 'connect', port: channel.port1 } satisfies MainToDecoder, [channel.port1]);
      node.port.postMessage({ type: 'connect', port: channel.port2 } satisfies MainToAudio, [channel.port2]);
      node.port.postMessage({ type: 'volume', value: this.volume } satisfies MainToAudio);
      this.node = node;
      return { ctx, node };
    })();
    return this.ready;
  }

  /** Call from a user gesture: browsers keep the context suspended until then. */
  async unlock(): Promise<void> {
    await this.init();
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
  }

  /** Fetches the MP3 and starts decoding it. Cancels any load still in progress. */
  async open(trackId: string, url: string, autoplay: boolean): Promise<void> {
    await this.init();
    this.fetchAbort?.abort();
    const abort = new AbortController();
    this.fetchAbort = abort;
    this.toAudio({ type: 'unload' });
    try {
      const res = await fetch(url, { signal: abort.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = await res.arrayBuffer();
      if (abort.signal.aborted) return;
      this.toDecoder({ type: 'open', trackId, bytes, autoplay }, [bytes]);
    } catch (e) {
      if (abort.signal.aborted) return;
      this.events.onError(trackId, e instanceof Error ? e.message : String(e));
    } finally {
      if (this.fetchAbort === abort) this.fetchAbort = null;
    }
  }

  play() {
    void this.unlock();
    this.toAudio({ type: 'play' });
  }
  pause() {
    this.toAudio({ type: 'pause' });
  }
  stop() {
    this.toAudio({ type: 'stop' });
  }
  seek(seconds: number) {
    this.toAudio({ type: 'seek', seconds });
  }
  setVolume(value: number) {
    this.volume = value;
    this.toAudio({ type: 'volume', value });
  }

  async destroy(): Promise<void> {
    this.fetchAbort?.abort();
    this.worker?.terminate();
    this.node?.disconnect();
    await this.ctx?.close();
    this.worker = null;
    this.node = null;
    this.ctx = null;
    this.ready = null;
  }

  private toAudio(msg: MainToAudio, transfer: Transferable[] = []) {
    if (this.node) this.node.port.postMessage(msg, transfer);
    else if (msg.type !== 'connect') void this.init().then(() => this.node?.port.postMessage(msg, transfer));
  }
  private toDecoder(msg: MainToDecoder, transfer: Transferable[] = []) {
    this.worker?.postMessage(msg, transfer);
  }
}
