/**
 * Downloaded MP3 files, kept in memory by track id. It only does what it is told:
 * which tracks to load and unload is decided by the controller.
 */
import { LOAD_TIMEOUT_MS } from '../shared/constants.ts';

export interface AudioCache {
  /**
   * Downloads a track, or joins the download already running. Resolves to its bytes, or to
   * null if it was unloaded meanwhile. Rejects on a network error, a bad file or a timeout.
   */
  load(track: { id: string; url: string }): Promise<ArrayBuffer | null>;
  /** Forgets a track; cancels its download if it is still running. */
  unload(id: string): void;
  isLoading(id: string): boolean;
  /** Bytes of a loaded track. */
  get(id: string): ArrayBuffer | undefined;
  clear(): void;
}

interface Entry {
  abort: AbortController;
  promise: Promise<ArrayBuffer | null>;
  bytes?: ArrayBuffer;
}

export class TrackCache implements AudioCache {
  private readonly entries = new Map<string, Entry>();

  load(track: { id: string; url: string }): Promise<ArrayBuffer | null> {
    const known = this.entries.get(track.id);
    if (known) return known.promise;
    const abort = new AbortController();
    const entry: Entry = { abort, promise: this.download(track.url, abort) };
    this.entries.set(track.id, entry);
    entry.promise = entry.promise.then(
      (bytes) => {
        if (this.entries.get(track.id) !== entry) return null;
        entry.bytes = bytes ?? undefined;
        return bytes;
      },
      (e) => {
        if (this.entries.get(track.id) !== entry) return null; // unloaded, not failed
        this.entries.delete(track.id);
        throw e;
      },
    );
    return entry.promise;
  }

  unload(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.abort.abort();
  }

  isLoading(id: string): boolean {
    const entry = this.entries.get(id);
    return entry !== undefined && !entry.bytes;
  }

  get(id: string): ArrayBuffer | undefined {
    return this.entries.get(id)?.bytes;
  }

  clear() {
    for (const id of [...this.entries.keys()]) this.unload(id);
  }

  private async download(url: string, abort: AbortController): Promise<ArrayBuffer> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Restarts the countdown: called whenever data arrives. */
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(new Error(`no data for ${LOAD_TIMEOUT_MS / 1000} s`)), LOAD_TIMEOUT_MS);
    };
    alive();
    try {
      const res = await fetch(url, { signal: abort.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = res.body!.getReader();
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        alive();
        chunks.push(r.value);
        size += r.value.length;
      }
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) {
        bytes.set(c, at);
        at += c.length;
      }
      // Hosts with a single-page fallback answer a missing file with "200 OK" and an HTML page.
      if (size === 0 || bytes[0] === 0x3c) throw new Error('not an audio file');
      return bytes.buffer;
    } finally {
      clearTimeout(timer);
    }
  }
}
