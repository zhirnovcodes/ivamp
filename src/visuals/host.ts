/**
 * Runs Butterchurn (MilkDrop) on the player's small screen or in fullscreen.
 * Owns the preset order, NEXT, PLAY RND (auto-switch every 5 s) and the fullscreen
 * view. There is one canvas and one visualizer; the canvas moves between the two.
 * Butterchurn and the presets are loaded lazily, so they don't delay the player.
 */
import type { Visualizer } from 'butterchurn';
import { FrameLimiter } from '../shared/frame-limiter.ts';
import { MOBILE } from '../ui/layout.ts';
import { PresetDeck, VISUAL_CREDIT, presetInfo, type PresetInfo } from './presets.ts';

export const AUTO_SWITCH_MS = 5000;
/** Cross-fade between presets, seconds. */
export const BLEND_SEC = 1.5;
/** Longest side of the backing store; larger (fullscreen) views are upscaled. */
export const MAX_RENDER_SIDE = MOBILE ? 640 : 1920;
/** Most rendered pixels per CSS pixel. Phones have 2-3 device pixels per CSS pixel, too many for their GPUs here. */
const MAX_PIXEL_RATIO = MOBILE ? { small: 0.7, fullscreen: 1 } : { small: Infinity, fullscreen: Infinity };
/** Most frames per second. */
const MAX_FPS = MOBILE ? { small: 20, fullscreen: 30 } : { small: Infinity, fullscreen: Infinity };
/** Grid on which the presets' per-vertex equations run, on the CPU. Butterchurn's default is 48x36. */
const MESH = MOBILE ? { meshWidth: 24, meshHeight: 18 } : {};
/** How long the "double click to exit fullscreen" hint stays up after a single click. */
export const EXIT_HINT_MS = 3000;

/** Two clicks / taps this close in time (ms) and space (px) are a double-click. */
export const DOUBLE_CLICK_MS = 500;
export const DOUBLE_CLICK_PX = 40;

/**
 * Click listener that calls `action` on every second click of a pair. Used instead of
 * `dblclick`, which touch browsers fire unreliably or not at all.
 */
export function onDoubleClick(action: () => void): (e: MouseEvent) => void {
  let last: { t: number; x: number; y: number } | null = null;
  return (e) => {
    const { timeStamp: t, clientX: x, clientY: y } = e;
    if (last && t - last.t <= DOUBLE_CLICK_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_CLICK_PX) {
      last = null;
      action();
    } else {
      last = { t, x, y };
    }
  };
}

/** The audio graph node the visuals listen to. */
export interface AudioTap {
  ctx: AudioContext;
  node: AudioNode;
}

export interface VisualHostOptions {
  /** Element the small-screen canvas is placed in. */
  slot: HTMLElement;
  /** Element the fullscreen view is appended to. */
  fullscreenParent: HTMLElement;
  /** Called when the preset / auto / fullscreen state changes (redraw the panel). */
  onChange(): void;
}

/** Both packages are UMD: depending on the bundler the API sits one or two `default`s deep. */
function unwrap<T>(m: { default: T }): T {
  const d = m.default as T & { default?: T };
  return d.default ?? d;
}

export class VisualHost {
  private readonly opts: VisualHostOptions;
  private readonly canvas = document.createElement('canvas');
  private create: (() => Visualizer) | null = null;
  private visualizer: Visualizer | null = null;
  private tap: AudioTap | null = null;
  private presets: Record<string, object> = {};
  private deck = new PresetDeck([]);
  private preset: string | undefined;
  private status = 'Loading visuals…';
  private raf = 0;
  private readonly limiters = { small: new FrameLimiter(MAX_FPS.small), fullscreen: new FrameLimiter(MAX_FPS.fullscreen) };
  private auto = false;
  private autoTimer = 0;
  private visible = true;
  private active = true;
  private destroyed = false;

  private fullscreen: HTMLElement | null = null;
  private hintTimer = 0;
  private readonly slotObserver: ResizeObserver;
  private fsObserver: ResizeObserver | null = null;

  constructor(opts: VisualHostOptions) {
    this.opts = opts;
    this.canvas.className = 'ivamp-visual';
    opts.slot.append(this.canvas);
    this.slotObserver = new ResizeObserver(() => this.resize());
    this.slotObserver.observe(opts.slot);
    opts.slot.addEventListener('click', this.onSlotClick);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  /** Loads Butterchurn and starts the first preset, listening to `source`. */
  async init(source: Promise<AudioTap>): Promise<void> {
    try {
      const [tap, butterchurn, pack] = await Promise.all([source, import('butterchurn'), import('butterchurn-presets')]);
      if (this.destroyed) return;
      this.tap = tap;
      this.presets = unwrap(pack).getPresets();
      this.deck = new PresetDeck(Object.keys(this.presets));
      this.create = () => {
        const { width, height } = this.renderSize();
        return unwrap(butterchurn).createVisualizer(tap.ctx, this.canvas, { width, height, pixelRatio: 1, ...MESH });
      };
      this.build();
      this.next();
    } catch (e) {
      this.halt();
      this.visualizer = null;
      this.preset = undefined;
      this.status = 'Visuals unavailable';
      console.warn('[ivamp] visuals could not start (WebGL2 is required)', e);
      if (!this.destroyed) this.opts.onChange();
    }
  }

  // ------------------------------------------------------------- state for the UI

  /** The active preset's name, author and source link, or a status text. */
  get info(): PresetInfo {
    return this.preset === undefined ? { name: this.status, author: '', link: '' } : presetInfo(this.preset);
  }
  get autoRandom(): boolean {
    return this.auto;
  }
  get isFullscreen(): boolean {
    return this.fullscreen !== null;
  }

  /** Stop rendering while the player is off-screen / the tab is hidden (fullscreen keeps running). */
  setVisible(visible: boolean) {
    this.visible = visible;
    this.start();
  }

  /** Stop rendering, fullscreen included, while the user is in another app. */
  setActive(active: boolean) {
    if (active === this.active) return;
    this.active = active;
    this.start();
  }

  // ------------------------------------------------------------- panel actions

  /** Cross-fades to the next preset of the random, repeat-free deck. */
  next() {
    if (!this.visualizer) return;
    const name = this.deck.next();
    if (name === undefined) return;
    this.visualizer.loadPreset(this.presets[name], this.preset === undefined ? 0 : BLEND_SEC);
    this.preset = name;
    this.start();
    this.opts.onChange();
  }

  toggleAuto() {
    this.auto = !this.auto;
    clearInterval(this.autoTimer);
    if (this.auto) {
      this.autoTimer = window.setInterval(() => {
        if (this.raf) this.next(); // don't use up the deck while nobody is watching
      }, AUTO_SWITCH_MS);
    }
    this.opts.onChange();
  }

  /** Opens the active preset's source in a new tab. */
  openSource() {
    const { link } = this.info;
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
  }

  /** Opens the site of the visuals' author in a new tab. */
  openCredit() {
    window.open(VISUAL_CREDIT.link, '_blank', 'noopener,noreferrer');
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
    // A single click shows how to get out; the first click of a double-click does too, harmlessly.
    el.addEventListener('click', () => this.showExitHint());
    el.addEventListener('click', onDoubleClick(() => this.closeFullscreen()));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeFullscreen();
    });
    this.opts.fullscreenParent.append(el);
    this.fullscreen = el;
    this.fsObserver = new ResizeObserver(() => this.resize());
    this.fsObserver.observe(el);
    el.append(this.canvas);
    this.resize();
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
    this.opts.slot.append(this.canvas);
    el.remove();
    this.resize();
    this.start();
    this.opts.onChange();
  }

  destroy() {
    this.destroyed = true;
    clearInterval(this.autoTimer);
    clearTimeout(this.hintTimer);
    this.halt();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    if (this.visualizer) {
      if (this.tap) this.visualizer.disconnectAudio(this.tap.node);
      // Butterchurn has no destroy(): drop its GPU resources with the context.
      this.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      this.visualizer = null;
    }
    this.canvas.remove();
    this.slotObserver.disconnect();
    this.fsObserver?.disconnect();
    this.fullscreen?.remove();
    this.fullscreen = null;
    this.opts.slot.removeEventListener('click', this.onSlotClick);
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
      hint.textContent = `double ${MOBILE ? 'tap' : 'click'} to exit fullscreen`;
      el.append(hint);
    }
    // Restart the fade-in even if the hint is already showing.
    hint.classList.remove('is-visible');
    void hint.offsetWidth;
    hint.classList.add('is-visible');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => hint.classList.remove('is-visible'), EXIT_HINT_MS);
  }

  /** (Re)create the visualizer on the canvas. */
  private build() {
    if (!this.create || !this.tap) return;
    this.resize();
    this.visualizer = this.create();
    this.visualizer.connectAudio(this.tap.node);
  }

  /** Runs the render loop if there is something to show and someone to see it, else stops it. */
  private start() {
    const watched = this.active && (this.visible || this.fullscreen !== null);
    if (!this.visualizer || this.preset === undefined || !watched) this.halt();
    else if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private halt() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.limiters[this.mode].due(now)) this.visualizer?.render();
  };

  private get mode(): 'small' | 'fullscreen' {
    return this.fullscreen ? 'fullscreen' : 'small';
  }

  private renderSize(): { width: number; height: number } {
    const r = (this.fullscreen ?? this.opts.slot).getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO[this.mode], MAX_RENDER_SIDE / Math.max(1, r.width, r.height));
    return { width: Math.max(1, Math.round(r.width * scale)), height: Math.max(1, Math.round(r.height * scale)) };
  }

  private resize() {
    const { width, height } = this.renderSize();
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.visualizer?.setRendererSize(width, height);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault(); // allow the browser to restore it
    this.halt();
    if (this.tap) this.visualizer?.disconnectAudio(this.tap.node);
    this.visualizer = null;
  };

  private onContextRestored = () => {
    this.build();
    if (this.preset !== undefined) this.visualizer?.loadPreset(this.presets[this.preset], 0);
    this.start();
  };

  private onSlotClick = onDoubleClick(() => this.openFullscreen());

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
