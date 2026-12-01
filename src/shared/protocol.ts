/**
 * Message protocol shared by the three execution contexts:
 *   main thread (UI) ⇄ audio thread (AudioWorklet) ⇄ decoder Worker.
 * See docs/IVAMP.md §3.
 */

export type PlayState = 'playing' | 'paused' | 'stopped';

// ---------- Main thread → Decoder Worker ----------

export type MainToDecoder =
  | { type: 'connect'; port: MessagePort }
  | { type: 'open'; trackId: string; bytes: ArrayBuffer; autoplay: boolean }
  | { type: 'close' };

// ---------- Decoder Worker → Main thread ----------

export type DecoderToMain = { type: 'error'; trackId: string; message: string };

// ---------- Main thread → Audio thread (commands) ----------

export type MainToAudio =
  | { type: 'connect'; port: MessagePort }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'stop' }
  | { type: 'seek'; seconds: number }
  | { type: 'volume'; value: number }
  | { type: 'unload' };

// ---------- Audio thread → Main thread (status) ----------

export interface TickMessage {
  type: 'tick';
  /** Seconds. */
  position: number;
  /** Seconds (0 when nothing is loaded). */
  duration: number;
  state: PlayState;
  /** True while playing but the PCM queue is empty (e.g. right after a seek). */
  buffering: boolean;
  /** 16 band levels, 0…1 (0 = −48 dB, 1 = 0 dB). */
  bands: Float32Array;
}

export type AudioToMain =
  | TickMessage
  | { type: 'loaded'; trackId: string; duration: number }
  | { type: 'ended'; trackId: string };

// ---------- Decoder Worker ⇄ Audio thread (private channel) ----------

export type DecoderToAudio =
  | {
      type: 'format';
      trackId: string;
      sampleRate: number;
      totalSamples: number;
      autoplay: boolean;
    }
  | { type: 'pcm'; generation: number; left: Float32Array; right: Float32Array; length: number }
  | { type: 'eof'; generation: number };

export type AudioToDecoder =
  /** Start (or restart) decoding at `sample` for a new generation, queuing at least `frames`. */
  | { type: 'seek'; generation: number; sample: number; frames: number }
  /** Decode `frames` more samples for the current generation. */
  | { type: 'need'; generation: number; frames: number }
  /** Played chunk buffers returned for reuse. */
  | { type: 'recycle'; buffers: Float32Array[] };
