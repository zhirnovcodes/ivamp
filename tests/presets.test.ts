import { describe, expect, it } from 'vitest';
import { PresetDeck, presetInfo } from '../src/visuals/presets.ts';

const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const take = (d: PresetDeck, n: number) => Array.from({ length: n }, () => d.next());

describe('PresetDeck', () => {
  it('deals three disjoint decks of 32 out of 100 presets', () => {
    expect(new Set(take(new PresetDeck(names(100)), 96)).size).toBe(96);
  });

  it('never repeats a preset from the previous deck', () => {
    const d = new PresetDeck(names(100));
    let previous = take(d, 32);
    for (let i = 0; i < 20; i++) {
      const deck = take(d, 32);
      expect(new Set([...previous, ...deck]).size).toBe(64);
      previous = deck;
    }
  });

  it('copes with short and empty lists, without immediate repeats', () => {
    expect(new PresetDeck([]).next()).toBeUndefined();
    expect(take(new PresetDeck(['a']), 3)).toEqual(['a', 'a', 'a']);
    for (const n of [2, 3, 33, 40]) {
      const seq = take(new PresetDeck(names(n)), 300);
      expect(seq).not.toContain(undefined);
      for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    }
  });
});

describe('presetInfo', () => {
  it('splits "Author - Title" at the first separator and links to the preset file', () => {
    expect(presetInfo('_Geiss - Artifact 01')).toEqual({
      name: 'Artifact 01',
      author: 'Geiss',
      link: 'https://github.com/jberg/butterchurn-presets/blob/master/presets/converted/_Geiss%20-%20Artifact%2001.json',
    });
  });

  it('keeps names without an author', () => {
    expect(presetInfo('sawtooth grin roam')).toMatchObject({ name: 'sawtooth grin roam', author: '' });
  });

  it('has no link for the preset missing from the repository', () => {
    expect(presetInfo('flexi + amandio c - organic12-3d-2.milk').link).toBe('');
  });
});
