import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioToMain } from '../src/shared/protocol.ts';

/** Stands in for the audio thread: tracks open at once; a 3-byte file is "unreadable". */
const fake = vi.hoisted(() => ({
  log: [] as string[],
  events: null as null | { onStatus(m: AudioToMain): void; onError(id: string, message: string): void },
}));
vi.mock('../src/engine/engine.ts', () => ({
  AudioEngine: class {
    constructor(events: typeof fake.events) {
      fake.events = events;
    }
    async unlock() {}
    async destroy() {}
    async open(id: string, bytes: ArrayBuffer) {
      fake.log.push(`open ${id}`);
      await Promise.resolve();
      if (bytes.byteLength === 3) fake.events!.onError(id, 'bad file');
      else fake.events!.onStatus({ type: 'loaded', trackId: id, duration: 100 });
    }
    unload() {
      fake.log.push('unload');
    }
    play() {
      fake.log.push('play');
    }
    pause() {
      fake.log.push('pause');
    }
    stop() {
      fake.log.push('stop');
    }
    seek(s: number) {
      fake.log.push(`seek ${s}`);
    }
    setVolume() {}
  },
}));

import { Controller } from '../src/controller.ts';
import { createViewState } from '../src/ui/view-state.ts';

/** Requests in flight, by track id. */
const requests = new Map<string, { ok(size?: number): Promise<unknown>; fail(): Promise<unknown> }>();
const started: string[] = [];
const flush = () => vi.advanceTimersByTimeAsync(1);
const finishAll = async () => {
  while (requests.size) await [...requests.values()][0].ok();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  requests.clear();
  started.length = fake.log.length = 0;
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    started.push(url);
    return new Promise((resolve, reject) => {
      const settle = (fn: () => void) => {
        requests.delete(url);
        fn();
        return flush();
      };
      const request = {
        ok: (size = 8) =>
          settle(() => resolve(new Response(new Uint8Array(size).fill(1)))),
        fail: () => settle(() => resolve({ ok: false, status: 404 })),
      };
      signal.addEventListener('abort', () => {
        if (requests.get(url) === request) requests.delete(url);
        reject(signal.reason);
      });
      requests.set(url, request);
    });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(n = 5) {
  const c = new Controller(createViewState(), { autoAdvance: true, onChange() {} });
  c.setTracks(Array.from({ length: n }, (_, i) => ({ id: `t${i}`, url: `t${i}`, title: `t${i}`, artist: '', duration: 100 })));
  return { c, v: c.view };
}
const tick = (position: number) =>
  fake.events!.onStatus({ type: 'tick', position, duration: 100, state: 'playing', buffering: false, bands: new Float32Array(16) });
const ended = (id: string) => fake.events!.onStatus({ type: 'ended', trackId: id });
/** Track 0 playing, 1 and 4 in memory. */
async function playing() {
  const s = setup();
  s.c.play();
  await finishAll();
  tick(50);
  fake.log.length = 0;
  return s;
}

describe('Controller: downloads', () => {
  it('downloads nothing before the first interaction, then current, next, previous, one at a time', async () => {
    const { c, v } = setup();
    expect(started).toEqual([]);
    c.play();
    expect([...requests.keys()]).toEqual(['t0']);
    expect(v).toMatchObject({ state: 'playing', loading: true, downloading: 0 });
    await requests.get('t0')!.ok();
    expect(fake.log).toContain('open t0');
    expect([...requests.keys()]).toEqual(['t1']);
    await requests.get('t1')!.ok();
    expect([...requests.keys()]).toEqual(['t4']);
    await requests.get('t4')!.ok();
    expect([...requests.keys()]).toEqual([]);
    expect(v.downloading).toBe(-1);
  });

  it('switching to random loads the tracks of the new order', async () => {
    const { c, v } = setup();
    expect(v.random).toBe(false);
    c.toggleRandom();
    expect(v).toMatchObject({ random: true, state: 'stopped' });
    await finishAll();
    expect(started[0]).toBe('t0');
    expect(new Set(started).size).toBeGreaterThanOrEqual(2); // next and previous may be the same track
    expect(started.length).toBeLessThanOrEqual(3);
  });

  it('drops tracks that left the window', async () => {
    const { c } = await playing();
    c.next(); // 1: keeps 0, loads 2
    await finishAll();
    c.next(); // 2: drops 0, loads 3
    await finishAll();
    started.length = 0;
    c.playTrack(0);
    expect(started).toEqual(['t0']);
  });
});

describe('Controller: waiting for a track', () => {
  it('the current track keeps playing until the picked one is ready', async () => {
    const { c, v } = await playing();
    c.playTrack(2);
    c.playTrack(2); // double click
    tick(51);
    expect(v).toMatchObject({ current: 0, state: 'playing', loading: false, position: 51, downloading: 2 });
    expect(fake.log).toEqual([]);
    await requests.get('t2')!.ok();
    expect(v.current).toBe(2);
    expect(fake.log.at(-1)).toBe('open t2');
  });

  it('next and prev interrupt the download', async () => {
    const { c, v } = await playing();
    c.playTrack(2);
    c.next();
    expect([...requests.keys()]).toEqual(['t3']);
    c.prev();
    expect([...requests.keys()]).toEqual(['t2']);
    expect(v.current).toBe(0);
    c.playTrack(0); // back to the playing track: no restart
    expect(v).toMatchObject({ current: 0, position: 50 });
    await finishAll();
    expect(fake.log).toEqual([]);
  });

  it('rnd interrupts the download; the current track goes on', async () => {
    const { c, v } = await playing();
    c.playTrack(2);
    c.toggleRandom();
    await finishAll();
    expect(v).toMatchObject({ current: 0, state: 'playing' });
    expect(fake.log).toEqual([]);
  });

  it('rnd while nothing plays gives up on the track and plays another', async () => {
    const { c, v } = setup();
    c.play();
    c.toggleRandom();
    expect(v.current).not.toBe(0);
    expect(v).toMatchObject({ state: 'playing', loading: true });
    expect([...requests.keys()]).toEqual([`t${v.current}`]);
  });

  it('when the current track ends first, the player waits in PLAY mode; stop cancels', async () => {
    const { c, v } = await playing();
    c.playTrack(2);
    ended('t0');
    expect(v).toMatchObject({ current: 2, state: 'playing', loading: true });
    c.stop();
    expect(v).toMatchObject({ current: 2, state: 'stopped', loading: false });
    await finishAll();
    expect(fake.log).not.toContain('open t2');
    c.play();
    expect(fake.log.at(-1)).toBe('open t2');
  });

  it('pausing the current track cancels the pending one', async () => {
    const { c, v } = await playing();
    c.playTrack(2);
    c.pause();
    expect(fake.log.at(-1)).toBe('pause');
    await finishAll();
    expect(v.current).toBe(0);
    expect(fake.log).not.toContain('open t2');
  });
});

describe('Controller: errors', () => {
  it('fails after 10 s without data, marks the track and never tries it again', async () => {
    const { c, v } = await playing();
    c.playTrack(2);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(v.failed.has(2)).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(v.failed.has(2)).toBe(true);
    expect(v).toMatchObject({ current: 0, state: 'playing' });
    started.length = 0;
    c.playTrack(2);
    expect(v.current).toBe(0);
    c.next(); // 1
    c.next(); // skips 2
    expect(started).toEqual(['t3']);
  });

  it('play and next move on from a failed track; a failed pick just stops', async () => {
    const a = setup();
    a.c.play();
    await requests.get('t0')!.fail();
    expect(a.v).toMatchObject({ current: 1, state: 'playing', loading: true });
    a.c.destroy();

    const b = setup();
    b.c.playTrack(3);
    await requests.get('t3')!.fail();
    expect(b.v).toMatchObject({ current: 3, state: 'stopped', loading: false });
    b.c.play();
    expect(b.v.current).toBe(4);
  });

  it('a file the decoder rejects counts as a loading error', async () => {
    const { c, v } = setup();
    c.play();
    await requests.get('t0')!.ok(3);
    expect([...v.failed]).toEqual([0]);
    expect(v).toMatchObject({ current: 1, state: 'playing', loading: true });
  });

  it('stops when every track has failed', async () => {
    const { c, v } = setup(3);
    c.play();
    while (requests.size) await [...requests.values()][0].fail();
    expect(v.failed.size).toBe(3);
    expect(v).toMatchObject({ state: 'stopped', loading: false, downloading: -1 });
    c.play();
    c.next();
    expect(v.state).toBe('stopped');
  });
});

describe('Controller: end of the playlist', () => {
  it('starts over, with the first track already in memory', async () => {
    const { c, v } = await playing();
    c.playTrack(4);
    await finishAll();
    tick(99);
    started.length = 0;
    ended('t4');
    expect(v.current).toBe(0);
    expect(fake.log.at(-1)).toBe('open t0');
    expect(started).toEqual(['t1']);
  });
});
