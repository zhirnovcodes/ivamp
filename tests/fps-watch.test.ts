import { expect, it } from 'vitest';
import { FpsWatch } from '../src/shared/fps-watch.ts';

/** Runs a 60 Hz loop that draws `fps` frames per second; returns whether it was ever too slow for 20 fps. */
const run = (watch: FpsWatch, from: number, seconds: number, fps: number) => {
  let slow = false;
  let drawn = 0;
  for (let t = 0; t < seconds * 1000; t += 1000 / 60) {
    if (drawn < (t / 1000) * fps) {
      drawn++;
      watch.count();
    }
    slow = watch.tooSlow(from + t, 20) || slow;
  }
  return slow;
};

it('accepts the intended rate and small dips', () => {
  expect(run(new FpsWatch(), 0, 30, 20)).toBe(false);
  expect(run(new FpsWatch(), 0, 30, 16)).toBe(false);
});

it('notices a lasting drop, but not a short one', () => {
  expect(run(new FpsWatch(), 0, 4, 8)).toBe(false);
  expect(run(new FpsWatch(), 0, 10, 8)).toBe(true);
});

it('does not count time spent stopped', () => {
  const watch = new FpsWatch();
  for (let i = 0; i < 5; i++) {
    expect(run(watch, i * 60_000, 4, 20)).toBe(false);
    watch.reset();
  }
});
