import { describe, expect, it } from 'vitest';
import { PlaylistOrder } from '../src/engine/track-order.ts';

const take = (o: PlaylistOrder, n: number) => Array.from({ length: n }, () => o.moveNext());

describe('PlaylistOrder', () => {
  it('goes through the playlist in order and starts over, both ways', () => {
    const o = new PlaylistOrder(3);
    expect(take(o, 4)).toEqual([1, 2, 0, 1]);
    expect([o.movePrev(), o.movePrev(), o.movePrev()]).toEqual([0, 2, 1]);
  });

  it('peeks at exactly what the next move returns, across random rounds', () => {
    const o = new PlaylistOrder(5);
    o.generate(true, 2);
    for (let i = 0; i < 100; i++) {
      const before = o.current();
      const next = o.peekNext();
      o.peekPrev();
      expect(o.moveNext()).toBe(next);
      expect(next).not.toBe(before);
      expect(o.peekPrev()).toBe(before);
    }
  });

  it('a random round starts with the current track and plays each track once', () => {
    for (let i = 0; i < 50; i++) {
      const o = new PlaylistOrder(6);
      o.generate(true, 4);
      expect(o.current()).toBe(4);
      expect(new Set([4, ...take(o, 5)]).size).toBe(6);
    }
  });

  it('back to sequential order continues from the current track', () => {
    const o = new PlaylistOrder(4);
    o.generate(true, 0);
    o.generate(false, 2);
    expect(take(o, 2)).toEqual([3, 0]);
  });

  it('a picked track does not drop the rest of a random round', () => {
    for (let i = 0; i < 50; i++) {
      const o = new PlaylistOrder(6);
      o.generate(true, 0);
      const first = o.moveNext()!;
      const pick = [1, 2, 3, 4, 5].find((t) => t !== first)!;
      o.jumpTo(pick);
      expect(o.current()).toBe(pick);
      expect(new Set([0, first, pick, ...take(o, 3)]).size).toBe(6);
    }
  });

  it('skips unplayable tracks; falls back to the current one, then to nothing', () => {
    const bad = new Set([1, 2]);
    const o = new PlaylistOrder(4, (i) => bad.has(i));
    expect(take(o, 3)).toEqual([3, 0, 3]);
    bad.add(0);
    expect([o.peekNext(), o.peekPrev()]).toEqual([3, 3]);
    bad.add(3);
    expect([o.peekNext(), o.peekPrev()]).toEqual([null, null]);
    expect(new PlaylistOrder(0).moveNext()).toBeNull();
  });

  it('a snapshot puts the order and the cursor back', () => {
    const o = new PlaylistOrder(5);
    o.generate(true, 0);
    const next = o.peekNext();
    const restore = o.snapshot();
    o.jumpTo(3);
    take(o, 7);
    restore();
    expect([o.current(), o.peekNext()]).toEqual([0, next]);
  });
});
