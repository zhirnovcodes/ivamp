/** Minimal typings for the parts of Butterchurn we use (the packages ship none). */
declare module 'butterchurn' {
  /** Unsigned 8-bit time-domain samples, 1024 each: the mix, left and right. */
  export interface AudioSamples {
    timeByteArray: Uint8Array<ArrayBuffer>;
    timeByteArrayL: Uint8Array<ArrayBuffer>;
    timeByteArrayR: Uint8Array<ArrayBuffer>;
  }
  export interface Visualizer {
    loadPreset(preset: object, blendSeconds?: number): void;
    setRendererSize(width: number, height: number): void;
    render(opts: { audioLevels: AudioSamples }): void;
  }
  const butterchurn: {
    createVisualizer(
      ctx: AudioContext | null,
      canvas: HTMLCanvasElement | OffscreenCanvas,
      opts: { width: number; height: number; pixelRatio?: number; textureRatio?: number; meshWidth?: number; meshHeight?: number },
    ): Visualizer;
  };
  export default butterchurn;
}

declare module 'butterchurn-presets' {
  const presets: { getPresets(): Record<string, object> };
  export default presets;
}
