import type { AudioSamples } from 'butterchurn';

/** The audio graph node the visuals listen to. */
export interface AudioTap {
  ctx: AudioContext;
  node: AudioNode;
}

/** Samples per channel Butterchurn works on. */
const SAMPLES = 1024;

/** Reads what is playing now, the way Butterchurn's own audio processor does (which only works on the main thread). */
export class AudioSampler {
  private readonly node: AudioNode;
  private readonly mix: AnalyserNode;
  private readonly left: AnalyserNode;
  private readonly right: AnalyserNode;
  private readonly splitter: ChannelSplitterNode;
  private readonly samples: AudioSamples = {
    timeByteArray: new Uint8Array(SAMPLES),
    timeByteArrayL: new Uint8Array(SAMPLES),
    timeByteArrayR: new Uint8Array(SAMPLES),
  };

  constructor({ ctx, node }: AudioTap) {
    const analyser = () => new AnalyserNode(ctx, { fftSize: SAMPLES, smoothingTimeConstant: 0 });
    this.node = node;
    this.mix = analyser();
    this.left = analyser();
    this.right = analyser();
    this.splitter = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    node.connect(this.mix);
    node.connect(this.splitter);
    this.splitter.connect(this.left, 0);
    this.splitter.connect(this.right, 1);
  }

  /** The returned arrays are reused by the next call. */
  read(): AudioSamples {
    this.mix.getByteTimeDomainData(this.samples.timeByteArray);
    this.left.getByteTimeDomainData(this.samples.timeByteArrayL);
    this.right.getByteTimeDomainData(this.samples.timeByteArrayR);
    return this.samples;
  }

  destroy() {
    this.node.disconnect(this.mix);
    this.node.disconnect(this.splitter);
  }
}
