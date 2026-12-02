/**
 * Glue between the UI and the audio engine. Owns the playlist and the
 * prev/next/end-of-track rules; decides which tracks are kept in memory;
 * mirrors audio-thread status into the ViewState.
 */
import { AudioEngine } from './engine/engine.ts';
import { TrackCache, type AudioCache } from './engine/track-cache.ts';
import { PlaylistOrder, type Direction, type TrackOrder } from './engine/track-order.ts';
import type { AudioToMain } from './shared/protocol.ts';
import type { Track, ViewState } from './ui/view-state.ts';

/** Prev restarts the current track if more than this many seconds have played. */
export const PREV_RESTART_SEC = 3;
/** The second click of a double-click on a row doesn't restart a track that began this recently. */
const DOUBLE_CLICK_SEC = 0.5;

export interface ControllerOptions {
  autoAdvance: boolean;
  onChange(): void;
}

/** A track to be played as soon as it is downloaded. */
interface Pending {
  index: number;
  /** Where to look for another track if this one fails; null = nowhere (the user picked this very track). */
  dir: Direction | null;
}

export class Controller {
  readonly view: ViewState;
  private readonly engine: AudioEngine;
  private readonly opts: ControllerOptions;
  private readonly cache: AudioCache = new TrackCache();
  private order: TrackOrder = new PlaylistOrder(0);
  /** Puts the order back to where the track in the engine started playing. */
  private restoreOrder: () => void = () => {};
  /** Track in the engine (always the view's current one), -1 if none. */
  private loadedIndex = -1;
  /** Id of the track the engine is opening. */
  private openingId: string | null = null;
  /** `dir` of the request that started it, in case the file turns out to be unreadable. */
  private openingDir: Direction | null = null;
  /** Whether playback should start once the track is open. */
  private wantPlay = false;
  /**
   * While set, the engine either plays another track (which goes on until this one is ready)
   * or is empty (`loadedIndex` = -1) and the player waits in PLAY mode.
   */
  private pending: Pending | null = null;

  constructor(view: ViewState, opts: ControllerOptions) {
    this.view = view;
    this.opts = opts;
    this.engine = new AudioEngine({
      onStatus: (msg) => this.onStatus(msg),
      onError: (id, message) => this.onDecodeError(id, message),
    });
  }

  setTracks(tracks: Track[]) {
    const v = this.view;
    this.cache.clear();
    v.tracks = tracks;
    v.current = 0;
    v.failed.clear();
    v.downloading = -1;
    this.loadedIndex = -1;
    this.pending = null;
    this.order = new PlaylistOrder(tracks.length, (i) => v.failed.has(i));
    if (v.random) this.order.generate(true, 0);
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

  /** Plays a track picked in the playlist. */
  playTrack(index: number) {
    const v = this.view;
    if (index < 0 || index >= v.tracks.length || v.failed.has(index)) return;
    if (this.pending?.index === index) return;
    const justStarted = v.loading || v.position < DOUBLE_CLICK_SEC;
    if (!this.pending && this.loadedIndex === index && v.state === 'playing' && justStarted) return;
    this.order.jumpTo(index);
    this.request(index, null);
  }

  play() {
    const v = this.view;
    if (!v.tracks.length || this.pending) return;
    if (this.loadedIndex === v.current) {
      if (v.loading) this.wantPlay = true;
      else this.engine.play();
      v.state = 'playing';
      this.changed();
    } else if (v.failed.has(v.current)) this.step(1);
    else this.request(v.current, 1);
  }

  pause() {
    const v = this.view;
    if (this.cancelPending()) return;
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
    if (this.cancelPending()) return;
    // While opening, cancel the pending autoplay: the track stays ready, but stopped.
    if (v.loading) this.wantPlay = false;
    else this.engine.stop();
    v.state = 'stopped';
    v.position = 0;
    this.changed();
  }

  next() {
    this.step(1);
  }

  prev() {
    const v = this.view;
    if (!this.pending && this.loadedIndex === v.current && v.position > PREV_RESTART_SEC) this.seek(0);
    else this.step(-1);
  }

  /** Switches between random and sequential order, counted from the current track. */
  toggleRandom() {
    const v = this.view;
    v.random = !v.random;
    if (!v.tracks.length) return this.changed();
    const interrupted = this.pending;
    const waiting = interrupted !== null && this.loadedIndex < 0;
    this.pending = null;
    this.order.generate(v.random, waiting ? interrupted.index : v.current);
    this.restoreOrder = this.order.snapshot();
    // Nothing was playing yet: give up on that track and play the next one of the new order.
    if (waiting) this.step(1);
    else this.refill();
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
    this.cache.clear();
    return this.engine.destroy();
  }

  // ------------------------------------------------------------- switching tracks

  /** Goes to the next / previous playable track of the order. */
  private step(dir: Direction) {
    const index = dir > 0 ? this.order.moveNext() : this.order.movePrev();
    if (index === null) this.halt();
    else this.request(index, dir);
  }

  /** Plays a track now if it is in memory, otherwise once it has been downloaded. */
  private request(index: number, dir: Direction | null) {
    const v = this.view;
    this.unlock();
    if (index === this.loadedIndex) {
      // Back to the track that is still playing: just forget the one being loaded.
      if (this.pending) {
        this.pending = null;
        this.restoreOrder();
      } else this.restart();
      this.refill();
      return;
    }
    const bytes = this.cache.get(v.tracks[index].id);
    if (bytes) this.start(index, bytes, dir);
    else {
      this.pending = { index, dir };
      if (this.loadedIndex < 0 || v.state !== 'playing') this.wait(index);
    }
    this.refill();
  }

  private start(index: number, bytes: ArrayBuffer, dir: Direction | null) {
    const { id } = this.view.tracks[index];
    this.pending = null;
    this.select(index);
    this.loadedIndex = index;
    this.openingId = id;
    this.openingDir = dir;
    this.wantPlay = true;
    this.restoreOrder = this.order.snapshot();
    void this.engine.open(id, bytes.slice(0), true); // the engine takes ownership: hand over a copy
  }

  private restart() {
    const v = this.view;
    if (v.loading) this.wantPlay = true;
    else {
      this.engine.seek(0);
      this.engine.play();
      v.position = 0;
    }
    v.state = 'playing';
  }

  /** Nothing is playing: show the pending track, in PLAY mode, until it is downloaded. */
  private wait(index: number) {
    this.engine.unload();
    this.loadedIndex = -1;
    this.openingId = null;
    this.select(index);
  }

  private select(index: number) {
    const v = this.view;
    v.current = index;
    v.loading = true;
    v.buffering = false;
    v.position = 0;
    v.duration = v.tracks[index].duration;
    v.seekPreview = null;
    v.state = 'playing';
  }

  /** Forgets the pending track. Returns true if the player was waiting for it, and is now stopped. */
  private cancelPending(): boolean {
    if (!this.pending) return false;
    this.pending = null;
    if (this.loadedIndex < 0) {
      this.halt();
      return true;
    }
    this.restoreOrder();
    this.refill();
    return false;
  }

  /** There is no track to switch to: keep playing the current one, if any. */
  private halt() {
    const v = this.view;
    this.pending = null;
    if (this.loadedIndex >= 0) this.restoreOrder();
    else {
      v.loading = false;
      v.state = 'stopped';
      v.position = 0;
    }
    this.refill();
  }

  // ------------------------------------------------------------- downloads

  /**
   * Keeps three tracks in memory: the one at the cursor, the next and the previous one.
   * They are downloaded one at a time, in that order, so nothing competes with a track
   * the user is waiting for.
   */
  private refill() {
    const v = this.view;
    const { order, cache } = this;
    const keep = new Set([order.current(), order.peekNext(), order.peekPrev()]);
    let wanted = -1;
    for (const i of keep) {
      if (i === null || v.failed.has(i) || cache.get(v.tracks[i].id)) continue;
      if (i === this.loadedIndex) continue; // the decoder has it
      wanted = i;
      break;
    }
    v.tracks.forEach((t, i) => {
      if (!keep.has(i) || (i !== wanted && cache.isLoading(t.id))) cache.unload(t.id);
    });
    v.downloading = wanted;
    if (wanted >= 0 && !cache.isLoading(v.tracks[wanted].id)) void this.download(wanted);
    this.changed();
  }

  private async download(index: number) {
    const v = this.view;
    const { tracks } = v;
    let bytes: ArrayBuffer | null;
    try {
      bytes = await this.cache.load(tracks[index]);
    } catch (e) {
      if (tracks === v.tracks) this.fail(index, e instanceof Error ? e.message : String(e));
      return;
    }
    if (!bytes || tracks !== v.tracks) return; // unloaded meanwhile
    if (this.pending?.index === index) this.start(index, bytes, this.pending.dir);
    this.refill();
  }

  /** Marks a track as unplayable (until the page is reloaded) and moves on if it was being waited for. */
  private fail(index: number, message: string) {
    const v = this.view;
    console.warn(`[ivamp] could not load "${v.tracks[index].title}": ${message}`);
    v.failed.add(index);
    this.cache.unload(v.tracks[index].id);
    const p = this.pending;
    if (p?.index !== index) this.refill();
    else if (p.dir === null) this.halt();
    else this.step(p.dir);
  }

  // ------------------------------------------------------------- status from audio thread

  private onStatus(msg: AudioToMain) {
    const v = this.view;
    switch (msg.type) {
      case 'tick':
        v.bands = msg.bands;
        if (!v.loading && this.loadedIndex >= 0) {
          v.position = msg.position;
          if (msg.duration > 0) v.duration = msg.duration;
          v.state = msg.state;
          v.buffering = msg.buffering;
        }
        break;
      case 'loaded':
        if (msg.trackId === this.openingId) {
          v.loading = false;
          v.duration = msg.duration;
          this.openingId = null;
          if (!this.wantPlay) this.engine.stop();
        } else if (this.loadedIndex < 0) this.engine.unload(); // was dropped while opening
        break;
      case 'ended':
        if (msg.trackId !== v.tracks[this.loadedIndex]?.id || v.loading) break;
        v.state = 'stopped';
        v.position = 0;
        if (this.pending) this.wait(this.pending.index);
        else if (this.opts.autoAdvance) this.step(1);
        break;
    }
    this.changed();
  }

  /** The file was downloaded, but the decoder can't read it. The previous track is already gone. */
  private onDecodeError(trackId: string, message: string) {
    const index = this.view.tracks.findIndex((t) => t.id === trackId);
    if (index < 0) return;
    if (trackId === this.openingId) {
      this.openingId = null;
      this.loadedIndex = -1;
      if (this.pending) this.wait(this.pending.index);
      else if (this.wantPlay) this.pending = { index, dir: this.openingDir };
      else this.view.loading = false;
    }
    this.fail(index, message);
  }

  private changed() {
    this.opts.onChange();
  }
}
