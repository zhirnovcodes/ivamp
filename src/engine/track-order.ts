/**
 * The order tracks are played in, as indices into the playlist.
 *
 * The playlist repeats: it is dealt in rounds, each holding every track once. Sequential
 * rounds are all the same; random ones are shuffled anew. Neighbouring rounds are generated
 * when somebody looks past the edge, so the track that starts the next round is known (and
 * can be loaded) before the current round is over.
 */
export type Direction = 1 | -1;

export interface TrackOrder {
  /** Starts a new order, random or sequential, with the cursor on track `from`. */
  generate(random: boolean, from: number): void;
  current(): number;
  /** The track `moveNext` / `movePrev` would go to; null if there is nothing to play. */
  peekNext(): number | null;
  peekPrev(): number | null;
  /** Moves the cursor and returns the new current track. Unplayable tracks are skipped. */
  moveNext(): number | null;
  movePrev(): number | null;
  /** Puts the cursor on a track picked by the user. */
  jumpTo(index: number): void;
  /** Remembers the order and the cursor; the returned function puts them back. */
  snapshot(): () => void;
}

export class PlaylistOrder implements TrackOrder {
  private readonly count: number;
  private readonly isSkipped: (index: number) => boolean;
  private readonly rng: () => number;
  private random = false;
  private rounds: number[][] = [];
  private round = 0;
  private pos = 0;

  constructor(count: number, isSkipped: (index: number) => boolean = () => false, rng: () => number = Math.random) {
    this.count = count;
    this.isSkipped = isSkipped;
    this.rng = rng;
    this.generate(false, 0);
  }

  generate(random: boolean, from: number) {
    this.random = random;
    const order = this.deal();
    this.pos = Math.max(0, order.indexOf(from));
    if (random && this.count) {
      // The current track opens the round, so all the others are still to come.
      [order[0], order[this.pos]] = [order[this.pos], order[0]];
      this.pos = 0;
    }
    this.rounds = [order];
    this.round = 0;
  }

  current(): number {
    return this.rounds[this.round][this.pos] ?? 0;
  }

  peekNext() {
    return this.walk(1, false);
  }
  peekPrev() {
    return this.walk(-1, false);
  }
  moveNext() {
    return this.walk(1, true);
  }
  movePrev() {
    return this.walk(-1, true);
  }

  jumpTo(index: number) {
    const order = this.rounds[this.round];
    const at = order.indexOf(index);
    if (at < 0 || at === this.pos) return;
    if (this.random) {
      // Play it right after the current track: the rest of the round stays ahead.
      order.splice(at, 1);
      if (at < this.pos) this.pos--;
      order.splice(++this.pos, 0, index);
    } else {
      this.pos = at;
    }
  }

  snapshot() {
    const { random, round, pos } = this;
    const rounds = this.rounds.map((r) => [...r]);
    return () => {
      this.random = random;
      this.rounds = rounds.map((r) => [...r]);
      this.round = round;
      this.pos = pos;
    };
  }

  /** Nearest playable track in a direction. The current one only counts if there is no other. */
  private walk(dir: Direction, commit: boolean): number | null {
    const n = this.count;
    const from = this.current();
    let round = this.round;
    let pos = this.pos;
    let found: { round: number; pos: number } | null = null;
    // Two rounds' worth of steps reach every track, wherever the cursor is.
    for (let step = 0; step < 2 * n; step++) {
      pos += dir;
      if (pos >= n) {
        if (++round === this.rounds.length) this.rounds.push(this.deal());
        pos = 0;
      } else if (pos < 0) {
        if (round === 0) {
          this.rounds.unshift(this.deal());
          this.round++;
          if (found) found.round++;
        } else round--;
        pos = n - 1;
      }
      const index = this.rounds[round][pos];
      if (this.isSkipped(index)) continue;
      if (index !== from) {
        found = { round, pos };
        break;
      }
      found ??= { round, pos };
    }
    if (!found) return null;
    const index = this.rounds[found.round][found.pos];
    if (commit) {
      // Keep one round on each side.
      const first = Math.max(0, found.round - 1);
      this.rounds = this.rounds.slice(first, found.round + 2);
      this.round = found.round - first;
      this.pos = found.pos;
    }
    return index;
  }

  private deal(): number[] {
    const a = Array.from({ length: this.count }, (_, i) => i);
    if (this.random) {
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
    }
    return a;
  }
}
