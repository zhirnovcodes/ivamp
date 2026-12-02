/** Preset order (no repeats) and the label/link derived from a preset's name. */

/** How many presets are drawn at a time. */
export const DECK_SIZE = 32;

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Deals presets from a random list of `size` distinct names. When the list is used
 * up, a new one is drawn from names not dealt yet; once too few of those are left,
 * from everything except the previous list.
 */
export class PresetDeck {
  private readonly all: readonly string[];
  private readonly size: number;
  private undealt: string[];
  private deck: string[] = [];
  private at = 0;

  constructor(names: readonly string[], size = DECK_SIZE) {
    this.all = names;
    this.size = Math.min(size, names.length);
    this.undealt = shuffle([...names]);
  }

  next(): string | undefined {
    if (this.at >= this.deck.length) this.deal();
    return this.deck[this.at++];
  }

  private deal() {
    if (this.undealt.length < this.size) {
      const previous = new Set(this.deck);
      const last = this.deck[this.deck.length - 1];
      this.undealt = shuffle(this.all.filter((n) => !previous.has(n)));
      // Short preset list: reuse the previous deck, but never the same preset twice in a row.
      if (!this.undealt.length) this.undealt = shuffle(this.all.filter((n) => n !== last || this.all.length === 1));
    }
    this.deck = this.undealt.splice(0, this.size);
    this.at = 0;
  }
}

const SOURCE_BASE = 'https://github.com/jberg/butterchurn-presets/blob/master/presets/converted/';
/** Presets in the pack that have no file of the same name in the repository. */
const NO_SOURCE = new Set(['flexi + amandio c - organic12-3d-2.milk']);

export interface PresetInfo {
  name: string;
  author: string;
  link: string;
}

/** Credit for the visuals engine, shown above the visual screen. */
export const VISUAL_CREDIT: PresetInfo = {
  name: 'Butterchurn',
  author: 'visuals by Jordan Berg',
  link: 'https://butterchurnviz.com/',
};

/**
 * Presets carry no metadata besides their name, "Author - Title" by convention.
 * The link is the preset's file in the butterchurn-presets repository.
 */
export function presetInfo(presetName: string): PresetInfo {
  const split = presetName.indexOf(' - ');
  const clean = (s: string) => s.replace(/^_+/, '').trim();
  return {
    name: clean(split < 0 ? presetName : presetName.slice(split + 3)),
    author: split < 0 ? '' : clean(presetName.slice(0, split)),
    link: NO_SOURCE.has(presetName) ? '' : `${SOURCE_BASE}${encodeURIComponent(presetName)}.json`,
  };
}
