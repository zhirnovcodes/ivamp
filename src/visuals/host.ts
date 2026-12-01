/**
 * Runs the active visual on the player's small screen or in fullscreen.
 * Owns the visual list position, RANDOM, PLAY RND (auto-switch every 5 s)
 * and the fullscreen view. Only one visual instance runs at a time.
 */
import { BAND_FREQS, BAND_COUNT } from '../shared/constants.ts';
import type { ViewState } from '../ui/view-state.ts';
import { VISUALS } from './registry.ts';
import type { ScreenSize, SpectrumData, Visual, VisualDefinition } from './types.ts';

export const AUTO_SWITCH_MS = 5000;
/** RANDOM / PLAY RND never show a visual again until this many others have been shown. */
export const RANDOM_NO_REPEAT = 8;
/** How long the "double click to exit fullscreen" hint stays up after a single click. */
export const EXIT_HINT_MS = 3000;

/** Mutable implementation of the read-only SpectrumData handed to visuals. */
class SpectrumFeed implements SpectrumData {
  bands = new Float32Array(BAND_COUNT);
  frequencies: readonly number[] = BAND_FREQS;
  position = 0;
  playing = false;
}

export interface VisualHostOptions {
  /** Element the small-screen canvas is placed in. */
  slot: HTMLElement;
  /** Element the fullscreen view is appended to. */
  fullscreenParent: HTMLElement;
  /** Called when the index / auto / fullscreen state changes (redraw the panel). */
  onChange(): void;
}

export class VisualHost {
  readonly visuals: VisualDefinition[];
  private readonly opts: VisualHostOptions;
  private readonly feed = new SpectrumFeed();
  private index = 0;
  /** Indices of the most recently shown visuals, newest last (at most RANDOM_NO_REPEAT). */
  private recent: number[] = [];
  private auto = false;
  private autoTimer = 0;
  private visible = true;

  private current: { visual: Visual; canvas: HTMLCanvasElement; where: 'slot' | 'fullscreen' } | null = null;
  private fullscreen: HTMLElement | null = null;
  private hintTimer = 0;
  private readonly slotObserver: ResizeObserver;
  private fsObserver: ResizeObserver | null = null;

  constructor(opts: VisualHostOptions, visuals: VisualDefinition[] = VISUALS) {
    this.opts = opts;
    this.visuals = visuals;
    try {
      const saved = localStorage.getItem('ivamp.visual');
      const i = visuals.findIndex((v) => v.id === saved);
      if (i >= 0) this.index = i;
    } catch {
      /* storage unavailable */
    }
    this.remember(this.index);
    this.slotObserver = new ResizeObserver(() => this.replay());
    this.slotObserver.observe(opts.slot);
    opts.slot.addEventListener('dblclick', this.onSlotDblClick);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    this.start();
  }

  // ------------------------------------------------------------- state for the UI

  get name(): string {
    return this.visuals[this.index]?.name ?? '';
  }
  /** The active visual's definition (name, author, link). */
  get definition(): VisualDefinition | undefined {
    return this.visuals[this.index];
  }
  get autoRandom(): boolean {
    return this.auto;
  }
  get isFullscreen(): boolean {
    return this.fullscreen !== null;
  }

  /** Copy the latest audio-thread status into the live SpectrumData. */
  sync(view: ViewState) {
    this.feed.bands.set(view.bands);
    this.feed.position = view.position;
    this.feed.playing = view.state === 'playing';
  }

  /** Stop rendering while the player is off-screen / the tab is hidden (fullscreen keeps running). */
  setVisible(visible: boolean) {
    if (visible === this.visible) return;
    this.visible = visible;
    if (this.fullscreen) return;
    if (visible) this.start();
    else this.halt();
  }

  // ------------------------------------------------------------- panel actions

  next() {
    this.select((this.index + 1) % this.visuals.length);
  }

  prev() {
    this.select((this.index - 1 + this.visuals.length) % this.visuals.length);
  }

  /** Picks a visual not among the last RANDOM_NO_REPEAT shown (fewer when the list is short). */
  random() {
    const n = this.visuals.length;
    if (n < 2) return;
    const blocked = new Set(this.recent.slice(-Math.min(RANDOM_NO_REPEAT, n - 1)));
    blocked.add(this.index);
    const pool: number[] = [];
    for (let i = 0; i < n; i++) if (!blocked.has(i)) pool.push(i);
    this.select(pool[Math.floor(Math.random() * pool.length)]);
  }

  toggleAuto() {
    this.auto = !this.auto;
    clearInterval(this.autoTimer);
    if (this.auto) this.autoTimer = window.setInterval(() => this.random(), AUTO_SWITCH_MS);
    this.opts.onChange();
  }

  /** Opens the active visual's source link (if it has one) in a new tab. */
  openSource() {
    const link = this.definition?.link;
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
  }

  toggleFullscreen() {
    if (this.fullscreen) this.closeFullscreen();
    else this.openFullscreen();
  }

  openFullscreen() {
    if (this.fullscreen) return;
    const el = document.createElement('div');
    el.className = 'ivamp-fullscreen';
    el.tabIndex = -1;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Visual, fullscreen. Press Escape or double-click to close.');
    el.addEventListener('dblclick', () => this.closeFullscreen());
    // A single click shows how to get out; the first click of a double-click does too, harmlessly.
    el.addEventListener('click', () => this.showExitHint());
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeFullscreen();
    });
    this.opts.fullscreenParent.append(el);
    this.fullscreen = el;
    this.fsObserver = new ResizeObserver(() => this.replay());
    this.fsObserver.observe(el);
    this.start();
    el.focus();
    // Real fullscreen where supported; otherwise the element stays a fixed viewport overlay.
    el.requestFullscreen?.().catch(() => {});
    this.opts.onChange();
  }

  closeFullscreen() {
    const el = this.fullscreen;
    if (!el) return;
    this.fullscreen = null;
    this.fsObserver?.disconnect();
    this.fsObserver = null;
    clearTimeout(this.hintTimer);
    if (fullscreenElementFor(el) === el) document.exitFullscreen().catch(() => {});
    el.remove();
    this.start();
    this.opts.onChange();
  }

  destroy() {
    clearInterval(this.autoTimer);
    clearTimeout(this.hintTimer);
    this.halt();
    this.slotObserver.disconnect();
    this.fsObserver?.disconnect();
    this.fullscreen?.remove();
    this.fullscreen = null;
    this.opts.slot.removeEventListener('dblclick', this.onSlotDblClick);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
  }

  // ------------------------------------------------------------- internals

  /** Small popup in fullscreen: "double click to exit fullscreen", hidden after EXIT_HINT_MS. */
  private showExitHint() {
    const el = this.fullscreen;
    if (!el) return;
    let hint = el.querySelector<HTMLElement>('.ivamp-fs-hint');
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'ivamp-fs-hint';
      hint.setAttribute('role', 'status');
      hint.textContent = 'double click to exit fullscreen';
      el.append(hint);
    }
    // Restart the fade-in even if the hint is already showing.
    hint.classList.remove('is-visible');
    void hint.offsetWidth;
    hint.classList.add('is-visible');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => hint.classList.remove('is-visible'), EXIT_HINT_MS);
  }

  private select(i: number) {
    if (i === this.index && this.current) return;
    this.index = i;
    this.remember(i);
    try {
      localStorage.setItem('ivamp.visual', this.visuals[i].id);
    } catch {
      /* storage unavailable */
    }
    this.start();
    this.opts.onChange();
  }

  private remember(i: number) {
    const at = this.recent.indexOf(i);
    if (at >= 0) this.recent.splice(at, 1);
    this.recent.push(i);
    if (this.recent.length > RANDOM_NO_REPEAT) this.recent.shift();
  }

  /** (Re)create the current visual in the right place. */
  private start() {
    this.halt();
    const def = this.visuals[this.index];
    const where = this.fullscreen ? 'fullscreen' : 'slot';
    if (!def || (where === 'slot' && !this.visible)) return;
    const parent = where === 'fullscreen' ? this.fullscreen! : this.opts.slot;
    const canvas = document.createElement('canvas');
    canvas.className = 'ivamp-visual';
    parent.append(canvas);
    const visual = def.create(canvas);
    this.current = { visual, canvas, where };
    visual.play(this.sizeOf(parent), this.feed);
  }

  private halt() {
    if (!this.current) return;
    this.current.visual.stop();
    this.current.canvas.remove();
    this.current = null;
  }

  private replay() {
    const c = this.current;
    if (!c) return;
    const parent = c.where === 'fullscreen' ? this.fullscreen : this.opts.slot;
    if (parent) c.visual.play(this.sizeOf(parent), this.feed);
  }

  private sizeOf(el: HTMLElement): ScreenSize {
    const r = el.getBoundingClientRect();
    return { width: Math.max(1, r.width), height: Math.max(1, r.height), pixelRatio: window.devicePixelRatio || 1 };
  }

  private onSlotDblClick = (e: MouseEvent) => {
    e.preventDefault();
    this.openFullscreen();
  };

  /** Leaving browser fullscreen (Esc, browser UI) closes the view too. */
  private onFullscreenChange = () => {
    if (this.fullscreen && fullscreenElementFor(this.fullscreen) !== this.fullscreen) this.closeFullscreen();
  };
}

/**
 * The fullscreen element as seen from `el`'s tree. Inside a shadow root,
 * document.fullscreenElement is retargeted to the shadow host, so ask the root node.
 */
function fullscreenElementFor(el: HTMLElement): Element | null {
  const root = el.getRootNode() as Document | ShadowRoot;
  return root.fullscreenElement ?? null;
}
