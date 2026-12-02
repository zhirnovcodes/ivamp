import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TrackCache } from '../src/engine/track-cache.ts';

const track = { id: 'a', url: 'a' };
let body: ReadableStreamDefaultController<Uint8Array>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async (_url: string, { signal }: { signal: AbortSignal }) => {
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (body = c) });
    signal.addEventListener('abort', () => body.error(signal.reason));
    return new Response(stream);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('a slow but steady download may take longer than 10 s', async () => {
  const cache = new TrackCache();
  const done = cache.load(track);
  for (let i = 1; i <= 5; i++) {
    await vi.advanceTimersByTimeAsync(9_000);
    body.enqueue(new Uint8Array([i, i]));
  }
  expect(cache.isLoading('a')).toBe(true);
  body.close();
  expect([...new Uint8Array((await done)!)]).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  expect(cache.isLoading('a')).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('fails when the data stops for 10 s', async () => {
  const cache = new TrackCache();
  const failed = expect(cache.load(track)).rejects.toThrow('no data for 10 s');
  await vi.advanceTimersByTimeAsync(5_000);
  body.enqueue(new Uint8Array([1]));
  await vi.advanceTimersByTimeAsync(9_900);
  expect(cache.isLoading('a')).toBe(true);
  await vi.advanceTimersByTimeAsync(200);
  await failed;
  expect(cache.isLoading('a')).toBe(false);
});

it('an unloaded download resolves to null', async () => {
  const cache = new TrackCache();
  const done = cache.load(track);
  await vi.advanceTimersByTimeAsync(1);
  cache.unload('a');
  expect(await done).toBeNull();
});
