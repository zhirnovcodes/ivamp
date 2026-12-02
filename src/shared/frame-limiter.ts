/** Skips animation frames to keep a loop at `fps` or less, whatever the screen's refresh rate. */
export class FrameLimiter {
  private readonly interval: number;
  private next = 0;

  constructor(fps: number) {
    this.interval = 1000 / fps;
  }

  /** Whether the frame at `now` (ms) should be drawn. */
  due(now: number): boolean {
    if (now < this.next - 2) return false; // 2 ms: frame times jitter
    // Keep the average rate, but don't catch up after a slow frame or a pause.
    this.next = Math.max(this.next, now - 2) + this.interval;
    return true;
  }
}
