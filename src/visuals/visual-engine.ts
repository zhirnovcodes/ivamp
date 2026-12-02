/**
 * Butterchurn on one canvas. Runs in the visuals Worker, or on the main thread
 * in browsers without WebGL2 in Workers.
 */
import butterchurn, { type AudioSamples, type Visualizer } from 'butterchurn';
import pack, { type Preset } from 'butterchurn-presets';

export interface VisualEngineOptions {
  width: number;
  height: number;
  meshWidth?: number;
  meshHeight?: number;
}

/** Give up waiting for the GPU after this long, ms. */
const MAX_GPU_WAIT_MS = 1000;

/** Both packages are UMD: depending on the bundler the API is the import itself or its `default`. */
function unwrap<T>(m: T): T {
  return (m as T & { default?: T }).default ?? m;
}

/** Flags the parts of a preset whose equations need Butterchurn's big arrays (see butterchurnMemory() in vite.config.ts). */
function markMegabufs(preset: Preset) {
  const uses = (part: object, name: RegExp) => name.test(JSON.stringify(part));
  for (const part of [...preset.waves, ...preset.shapes]) part.usesMegabuf = uses(part, /[^g]megabuf/);
  preset.usesMegabuf = uses({ ...preset, waves: [], shapes: [] }, /[^g]megabuf/);
  preset.usesGmegabuf = uses(preset, /gmegabuf/);
}

export class VisualEngine {
  readonly names: string[];
  private readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private readonly opts: VisualEngineOptions;
  private readonly presets = unwrap(pack).getPresets();
  private readonly gl: WebGL2RenderingContext;
  private visualizer: Visualizer | null = null;
  private preset: string | undefined;

  /** Throws if WebGL2 is not available. */
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: VisualEngineOptions) {
    this.canvas = canvas;
    this.opts = { ...opts };
    this.names = Object.keys(this.presets);
    Object.values(this.presets).forEach(markMegabufs);
    this.build();
    this.gl = canvas.getContext('webgl2') as WebGL2RenderingContext; // the context Butterchurn created
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  loadPreset(name: string, blendSec: number) {
    this.preset = name;
    if (!this.visualizer) return;
    // Butterchurn replaces the shaders of the preset before the current one, but doesn't free them.
    const { prevWarpShader, prevCompShader } = this.visualizer.renderer;
    const replaced = [prevWarpShader.shaderProgram, prevCompShader.shaderProgram];
    this.visualizer.loadPreset(this.presets[name], blendSec);
    for (const program of replaced) {
      for (const shader of this.gl.getAttachedShaders(program) ?? []) this.gl.deleteShader(shader);
      this.gl.deleteProgram(program);
    }
  }

  resize(width: number, height: number) {
    this.opts.width = this.canvas.width = width;
    this.opts.height = this.canvas.height = height;
    if (!this.visualizer) return;
    const { renderer } = this.visualizer;
    const texture = renderer.targetTexture;
    this.visualizer.setRendererSize(width, height);
    if (renderer.targetTexture !== texture) this.gl.deleteTexture(texture); // replaced, but not freed, by Butterchurn
  }

  /** Draws a frame. Resolves once the GPU has finished it, with the time (ms) that took after the CPU's part. */
  async render(audioLevels: AudioSamples): Promise<number> {
    if (!this.visualizer) return 0;
    this.visualizer.render({ audioLevels });
    const { gl } = this;
    const start = performance.now();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) return 0;
    gl.flush();
    // Polled, as blocking on the GPU would defeat the purpose. The status only changes between tasks.
    do {
      await new Promise((r) => setTimeout(r, 1));
    } while (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() - start < MAX_GPU_WAIT_MS);
    gl.deleteSync(fence);
    return performance.now() - start;
  }

  destroy() {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.visualizer = null;
    // Butterchurn has no destroy(): drop its GPU resources with the context.
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private build() {
    this.canvas.width = this.opts.width;
    this.canvas.height = this.opts.height;
    // No AudioContext: the samples are passed to render().
    this.visualizer = unwrap(butterchurn).createVisualizer(null, this.canvas, { ...this.opts, pixelRatio: 1 });
  }

  private onContextLost = (e: Event) => {
    e.preventDefault(); // allow the browser to restore it
    this.visualizer = null;
  };

  private onContextRestored = () => {
    this.build();
    if (this.preset !== undefined) this.loadPreset(this.preset, 0);
  };
}
