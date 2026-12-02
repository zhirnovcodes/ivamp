import { expect, it } from 'vitest';
import { FrameLimiter } from '../src/shared/frame-limiter.ts';

const drawn = (fps: number, hz: number) => {
  const limiter = new FrameLimiter(fps);
  return Array.from({ length: hz }, (_, i) => limiter.due(1000 + (i * 1000) / hz)).filter(Boolean).length;
};

it('holds the frame rate on any screen', () => {
  for (const hz of [60, 90, 120]) {
    expect(Math.abs(drawn(30, hz) - 30)).toBeLessThanOrEqual(1);
  }
  expect(drawn(Infinity, 60)).toBe(60);
});

it('does not catch up after a pause', () => {
  const limiter = new FrameLimiter(30);
  expect(limiter.due(1000)).toBe(true);
  expect(limiter.due(5000)).toBe(true);
  expect(limiter.due(5016)).toBe(false);
});
