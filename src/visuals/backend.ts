/** Where the visuals run: a Worker if the browser can, else the main thread. */
import type { AudioSamples } from 'butterchurn';
import type { VisualEngineOptions } from './visual-engine.ts';
import type { MainToVisual, VisualToMain } from './visual.worker.ts';

export interface VisualBackend {
  readonly names: string[];
  loadPreset(name: string, blendSec: number): void;
  resize(width: number, height: number): void;
  /** Draws a frame; resolves with the GPU's time (ms) once it is finished. */
  render(audio: AudioSamples): Promise<number>;
  destroy(): void;
}

/** Rejects if the Worker can't run the visuals. The canvas is unusable afterwards. */
function startWorker(canvas: HTMLCanvasElement, opts: VisualEngineOptions): Promise<VisualBackend> {
  return new Promise((resolve, reject) => {
    const offscreen = canvas.transferControlToOffscreen();
    const worker = new Worker(new URL('./visual.worker.ts', import.meta.url), { type: 'module' });
    const post = (msg: MainToVisual, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);
    const fail = (reason: string) => {
      worker.terminate();
      reject(new Error(reason));
    };
    /** One per frame being drawn, oldest first. */
    const pending: Array<(gpuMs: number) => void> = [];
    worker.onerror = (e) => fail(e.message || 'worker failed to load');
    worker.onmessage = ({ data: msg }: MessageEvent<VisualToMain>) => {
      if (msg.type === 'done') pending.shift()?.(msg.gpuMs);
      else if (msg.type === 'failed') fail(msg.reason);
      else {
        worker.onerror = null; // from here on an error costs a frame or a preset, not the Worker
        resolve({
          names: msg.names,
          loadPreset: (name, blendSec) => post({ type: 'preset', name, blendSec }),
          resize: (width, height) => post({ type: 'resize', width, height }),
          render: (audio) =>
            new Promise((r) => {
              pending.push(r);
              post({ type: 'frame', audio });
            }),
          destroy: () => worker.terminate(),
        });
      }
    };
    post({ type: 'init', canvas: offscreen, opts }, [offscreen]);
  });
}

/** `newCanvas` puts a fresh canvas on the page, replacing the previous one. Rejects if there is no WebGL2 at all. */
export async function startVisuals(newCanvas: () => HTMLCanvasElement, opts: VisualEngineOptions): Promise<VisualBackend> {
  if ('transferControlToOffscreen' in HTMLCanvasElement.prototype) {
    try {
      return await startWorker(newCanvas(), opts);
    } catch (e) {
      console.info('[ivamp] visuals run on the main thread', e);
    }
  }
  const { VisualEngine } = await import('./visual-engine.ts');
  return new VisualEngine(newCanvas(), opts);
}
