export const WINDOW_MS = 3000;
/** Share of the intended frames below which a window counts as slow. */
export const SLOW_SHARE = 0.7;

/** Tells when a loop can't keep up: two windows in a row with clearly fewer frames than intended. */
export class FpsWatch {
  private start = -1;
  private frames = 0;
  private slowWindows = 0;

  /** Call when the loop starts, or its intended rate changes: time spent stopped is not slowness. */
  reset() {
    this.start = -1;
    this.slowWindows = 0;
  }

  /** A frame was finished. */
  count() {
    this.frames++;
  }

  /** Call regularly, with the time in ms and the intended frame rate. */
  tooSlow(now: number, fps: number): boolean {
    const elapsed = now - this.start;
    if (this.start >= 0) {
      if (elapsed < WINDOW_MS) return false;
      const slow = this.frames < (fps * SLOW_SHARE * elapsed) / 1000;
      this.slowWindows = slow ? this.slowWindows + 1 : 0;
    }
    this.start = now;
    this.frames = 0;
    return this.slowWindows >= 2;
  }
}
