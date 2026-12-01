/**
 * AudioWorkletProcessor entry. Runs on the browser's audio rendering thread.
 * Main thread talks to it through `node.port`; the decoder Worker through a
 * private MessagePort handed over in the `connect` message.
 */
import { PlayerCore } from './player-core.ts';
import type { AudioToDecoder, DecoderToAudio, MainToAudio } from '../shared/protocol.ts';

class IvampProcessor extends AudioWorkletProcessor {
  private decoderPort: MessagePort | null = null;
  private readonly core: PlayerCore;

  constructor() {
    super();
    this.core = new PlayerCore(sampleRate, {
      toMain: (msg) => this.port.postMessage(msg),
      toDecoder: (msg: AudioToDecoder, transfer: Transferable[] = []) => this.decoderPort?.postMessage(msg, transfer),
    });
    this.port.onmessage = (e: MessageEvent<MainToAudio>) => {
      const msg = e.data;
      if (msg.type === 'connect') {
        this.decoderPort = msg.port;
        this.decoderPort.onmessage = (ev: MessageEvent<DecoderToAudio>) => this.core.onDecoder(ev.data);
        return;
      }
      this.core.onCommand(msg);
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const l = out[0];
    const r = out[1] ?? out[0];
    this.core.render(l, r);
    return true;
  }
}

registerProcessor('ivamp-processor', IvampProcessor);
