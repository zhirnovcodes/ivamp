/**
 * Glue between the UI and the audio engine. Owns the playlist and the
 * prev/next/end-of-track rules; mirrors audio-thread status into the ViewState.
 */
import { AudioEngine } from './engine/engine.ts';
import type { AudioToMain } from './shared/protocol.ts';
import type { Track, ViewState } from './ui/view-state.ts';

/** Prev restarts the current track if more than this many seconds have played. */
export const PREV_RESTART_SEC = 3;

export interface ControllerOptions {
  autoAdvance: boolean;
  onChange(): void;
}

export class Controller {
  readonly view: ViewState;
  private readonly engine: AudioEngine;
  private readonly opts: ControllerOptions;
  /** Track currently loaded (or loading) in the engine, -1 if none. */
  private loadedIndex = -1;
  private loadingId: string | null = null;
  /** Whether playback should start once the loading track is ready. */
  private wantPlay = false;
  private consecutiveErrors = 0;

  constructor(view: ViewState, opts: ControllerOptions) {
    this.view = view;
    this.opts = opts;
    this.engine = new AudioEngine({
      onStatus: (msg) => this.onStatus(msg),
      onError: (id, message) => this.onError(id, message),
    });
  }

  setTracks(tracks: Track[]) {
    this.view.tracks = tracks;
    this.view.current = 0;
    this.view.failed.clear();
    this.loadedIndex = -1;
    this.changed();
  }

  /** Prepare the audio graph early (does not need a user gesture). Resolves to its output node, for the visuals. */
  init() {
    return this.engine.init();
  }

  /** Must be called from a user gesture. */
  unlock() {
    void this.engine.unlock();
  }

  // ------------------------------------------------------------- commands

  playTrack(index: number) {
    const v = this.view;
    if (index < 0 || index >= v.tracks.length) return;
    const track = v.tracks[index];
    v.current = index;
    v.loading = true;
    v.position = 0;
    v.duration = track.duration;
    v.seekPreview = null;
    v.state = 'playing';
    this.loadedIndex = index;
    this.loadingId = track.id;
    this.wantPlay = true;
    this.engine.unlock();
    void this.engine.open(track.id, track.url, true);
    this.changed();
  }

  play() {
    const v = this.view;
    if (!v.tracks.length) return;
    if (this.loadedIndex !== v.current) {
      this.playTrack(v.current);
      return;
    }
    if (v.loading) this.wantPlay = true;
    else this.engine.play();
    v.state = 'playing';
    this.changed();
  }

  pause() {
    const v = this.view;
    if (v.loading) {
      this.wantPlay = false;
      v.state = 'stopped';
      this.changed();
      return;
    }
    if (v.state === 'playing') this.engine.pause();
    else if (v.state === 'paused') this.engine.play();
  }

  togglePlay() {
    if (this.view.state === 'playing') this.pause();
    else this.play();
  }

  stop() {
    const v = this.view;
    // While loading, cancel the pending autoplay: the load continues but stays stopped.
    if (v.loading) this.wantPlay = false;
    else this.engine.stop();
    v.state = 'stopped';
    v.position = 0;
    this.changed();
  }

  next() {
    const n = this.view.tracks.length;
    if (n) this.playTrack((this.view.current + 1) % n);
  }

  prev() {
    const v = this.view;
    const n = v.tracks.length;
    if (!n) return;
    if (this.loadedIndex === v.current && v.position > PREV_RESTART_SEC) {
      this.seek(0);
      return;
    }
    this.playTrack((v.current - 1 + n) % n);
  }

  seek(seconds: number) {
    const v = this.view;
    if (this.loadedIndex !== v.current || v.loading) return;
    const s = Math.max(0, Math.min(seconds, v.duration));
    this.engine.seek(s);
    v.position = s;
    this.changed();
  }

  seekBy(delta: number) {
    this.seek(this.view.position + delta);
  }

  setVolume(value: number) {
    const v = Math.max(0, Math.min(1, value));
    this.view.volume = v;
    this.engine.setVolume(v);
    try {
      localStorage.setItem('ivamp.volume', String(v));
    } catch {
      /* storage unavailable */
    }
    this.changed();
  }

  restoreVolume(fallback: number) {
    let v = fallback;
    try {
      const s = localStorage.getItem('ivamp.volume');
      if (s !== null && Number.isFinite(Number(s))) v = Number(s);
    } catch {
      /* storage unavailable */
    }
    this.setVolume(v);
  }

  destroy() {
    return this.engine.destroy();
  }

  // ------------------------------------------------------------- status from audio thread

  private onStatus(msg: AudioToMain) {
    const v = this.view;
    switch (msg.type) {
      case 'tick':
        v.bands = msg.bands;
        if (!v.loading) {
          v.position = msg.position;
          if (msg.duration > 0) v.duration = msg.duration;
          v.state = msg.state;
          v.buffering = msg.buffering;
        }
        break;
      case 'loaded':
        if (msg.trackId === this.loadingId) {
          v.loading = false;
          v.duration = msg.duration;
          this.loadingId = null;
          this.consecutiveErrors = 0;
          if (!this.wantPlay) this.engine.stop();
          v.failed.delete(v.current);
        }
        break;
      case 'ended':
        if (msg.trackId !== v.tracks[this.loadedIndex]?.id || v.loading) break;
        if (this.opts.autoAdvance && v.current < v.tracks.length - 1) this.playTrack(v.current + 1);
        else {
          v.state = 'stopped';
          v.position = 0;
        }
        break;
    }
    this.changed();
  }

  private onError(trackId: string, message: string) {
    const v = this.view;
    const i = v.tracks.findIndex((t) => t.id === trackId);
    console.warn(`[ivamp] could not load track ${trackId}: ${message}`);
    if (i >= 0) v.failed.add(i);
    if (trackId !== this.loadingId) return;
    v.loading = false;
    this.loadingId = null;
    this.loadedIndex = -1;
    v.state = 'stopped';
    this.consecutiveErrors++;
    if (this.consecutiveErrors < v.tracks.length && i >= 0) this.playTrack((i + 1) % v.tracks.length);
    this.changed();
  }

  private changed() {
    this.opts.onChange();
  }
}
