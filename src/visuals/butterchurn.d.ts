/** Minimal typings for the parts of Butterchurn we use (the packages ship none). */
declare module 'butterchurn' {
  /** Unsigned 8-bit time-domain samples, 1024 each: the mix, left and right. */
  export interface AudioSamples {
    timeByteArray: Uint8Array<ArrayBuffer>;
    timeByteArrayL: Uint8Array<ArrayBuffer>;
    timeByteArrayR: Uint8Array<ArrayBuffer>;
  }
  export interface Visualizer {
    /** Internals, used to free what Butterchurn doesn't. */
    renderer: {
      prevWarpShader: { shaderProgram: WebGLProgram };
      prevCompShader: { shaderProgram: WebGLProgram };
      targetTexture: WebGLTexture;
    };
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
  /** The `uses…` flags are ours. */
  export interface Preset {
    waves: Array<{ usesMegabuf?: boolean }>;
    shapes: Array<{ usesMegabuf?: boolean }>;
    usesMegabuf?: boolean;
    usesGmegabuf?: boolean;
  }
  const presets: { getPresets(): Record<string, Preset> };
  export default presets;
}
