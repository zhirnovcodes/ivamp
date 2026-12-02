/// <reference lib="webworker" />
/** Visuals Worker: keeps Butterchurn's heavy work (shader compilation, preset equations) off the main thread. */
import './dom-shim.ts'; // first: Butterchurn needs it while loading
import type { AudioSamples } from 'butterchurn';
import { VisualEngine, type VisualEngineOptions } from './visual-engine.ts';

export type MainToVisual =
  | { type: 'init'; canvas: OffscreenCanvas; opts: VisualEngineOptions }
  | { type: 'preset'; name: string; blendSec: number }
  | { type: 'resize'; width: number; height: number }
  | { type: 'frame'; audio: AudioSamples };

export type VisualToMain =
  | { type: 'ready'; names: string[] }
  | { type: 'failed'; reason: string }
  /** The GPU finished a `frame`. */
  | { type: 'done'; gpuMs: number };

declare const self: DedicatedWorkerGlobalScope;

let engine: VisualEngine | null = null;
const post = (msg: VisualToMain) => self.postMessage(msg);

self.onmessage = async ({ data: msg }: MessageEvent<MainToVisual>) => {
  switch (msg.type) {
    case 'init':
      try {
        engine = new VisualEngine(msg.canvas, msg.opts);
        post({ type: 'ready', names: engine.names });
      } catch (e) {
        post({ type: 'failed', reason: String(e) });
      }
      break;
    case 'preset':
      engine?.loadPreset(msg.name, msg.blendSec);
      break;
    case 'resize':
      engine?.resize(msg.width, msg.height);
      break;
    case 'frame': {
      let gpuMs = 0;
      try {
        gpuMs = (await engine?.render(msg.audio)) ?? 0;
      } finally {
        post({ type: 'done', gpuMs });
      }
    }
  }
};
