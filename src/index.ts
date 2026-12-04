/**
 * Public API.
 *
 *   import { mount } from 'ivamp';
 *   const player = mount(el, { manifestUrl: '/tracks/manifest.json' });
 *   player.destroy();
 *
 * or <ivamp-player manifest="/tracks/manifest.json"></ivamp-player>
 */
import { Controller } from './controller.ts';
import { loadManifest, loadTicker } from './engine/loader.ts';
import { createA11yMirror } from './ui/a11y.ts';
import { attachInput, scrollIntoView } from './ui/input.ts';
import { HEIGHT, MOBILE, VISUAL_SCREEN, WIDTH } from './ui/layout.ts';
import { Renderer } from './ui/renderer.ts';
import { createViewState } from './ui/view-state.ts';
import { VisualHost } from './visuals/host.ts';

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(4)}%`;
const S = VISUAL_SCREEN;
/**
 * Mobile: 20px less than the screen allows, narrower (down to 300px) if needed to fit its height.
 * 786 is the height the player had before its playlist was shortened: the space saved is left free, not used to widen it.
 */
const MOBILE_WIDTH = `calc(min(100vw - 16px, 560px, max(320px, (100svh - 24px) * ${WIDTH / 786})) - 20px)`;
/** How often to check whether the browser is the active app. */
const ACTIVE_CHECK_MS = 300;

/**
 * Whether the browser window has the focus. Inside the portfolio's window the whole page is asked, as the
 * plugin's own document loses focus when the user clicks next to it. Polled rather than listened to: the
 * plugin can be removed at any moment and must leave nothing on the parent page.
 */
function browserActive(): boolean {
  try {
    return window.top!.document.hasFocus();
  } catch {
    return true; // embedded by another origin: can't tell
  }
}

export interface IvampOptions {
  /** URL of tracks/manifest.json. */
  manifestUrl?: string;
  /** Base URL for track files (defaults to the manifest's folder). */
  baseUrl?: string;
  /** URL of the running line's text file (text + link). */
  tickerUrl?: string;
  /** Initial volume 0…1 (a volume saved in localStorage takes precedence). */
  initialVolume?: number;
  /** Play the next track when one ends. */
  autoAdvance?: boolean;
  /** CSS width of the player in px (height follows the 424×742 ratio). Ignored in the mobile layout (?mobile=true). */
  width?: number;
}

export interface IvampPlayer {
  readonly element: HTMLElement;
  play(): void;
  pause(): void;
  stop(): void;
  next(): void;
  prev(): void;
  destroy(): Promise<void>;
}

const STYLE = `
.ivamp { position: relative; display: inline-block; vertical-align: top; max-width: 100%; line-height: 0; outline: none; user-select: none; -webkit-user-select: none; }
.ivamp-main { display: block; width: 100%; height: auto; aspect-ratio: ${WIDTH} / ${HEIGHT}; touch-action: pan-y; -webkit-tap-highlight-color: transparent; }
.ivamp-screen { position: absolute; left: ${pct(S.x, WIDTH)}; top: ${pct(S.y, HEIGHT)}; width: ${pct(S.w, WIDTH)}; height: ${pct(S.h, HEIGHT)};
  border-radius: ${pct(S.radius, S.w)} / ${pct(S.radius, S.h)}; overflow: hidden; background: #06101f; cursor: zoom-in;
  touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.ivamp-screen::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.75), inset 0 0 2px rgba(0, 0, 0, 0.6); }
.ivamp-visual { display: block; width: 100%; height: 100%; }
.ivamp-fullscreen { position: fixed; inset: 0; z-index: 2147483647; background: #000; line-height: 0; cursor: zoom-out; outline: none;
  touch-action: none; -webkit-tap-highlight-color: transparent; }
.ivamp-fs-hint { position: absolute; left: 50%; top: 24px; transform: translate(-50%, -6px); padding: 8px 14px; border-radius: 6px;
  background: rgba(6, 16, 31, 0.82); border: 1px solid #2b4a78; color: #cfe8ff; font: 13px Tahoma, Verdana, "Segoe UI", sans-serif;
  line-height: 1.2; letter-spacing: 0.5px; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity 0.2s, transform 0.2s; }
.ivamp-fs-hint.is-visible { opacity: 1; transform: translate(-50%, 0); }
.ivamp-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0; }
`;

export function mount(container: HTMLElement | ShadowRoot, options: IvampOptions = {}): IvampPlayer {
  const defined = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const opts = {
    manifestUrl: 'tracks/manifest.json',
    tickerUrl: 'ticker.txt',
    initialVolume: 0.75,
    autoAdvance: true,
    width: WIDTH,
    ...defined,
  } as Required<Omit<IvampOptions, 'baseUrl'>> & Pick<IvampOptions, 'baseUrl'>;

  const style = document.createElement('style');
  style.textContent = STYLE;
  const root = document.createElement('div');
  root.className = 'ivamp';
  root.style.width = MOBILE ? MOBILE_WIDTH : `${opts.width}px`;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'V91 music player');
  const canvas = document.createElement('canvas');
  canvas.className = 'ivamp-main';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const screen = document.createElement('div');
  screen.className = 'ivamp-screen';
  screen.setAttribute('aria-hidden', 'true');
  screen.title = `Double-${MOBILE ? 'tap' : 'click'} for fullscreen`;
  root.append(canvas, screen);
  container.append(style, root);

  const view = createViewState();
  // The screen goes as soon as the panels start closing up over it and is back once they are fully open.
  const renderer = new Renderer(canvas, view, () => (screen.style.display = view.collapse > 0 ? 'none' : ''));
  let mirror: ReturnType<typeof createA11yMirror> | null = null;
  // `redraw` runs on every audio tick and UI change; it is only invoked after setup completes.
  const visuals: VisualHost = new VisualHost({ slot: screen, fullscreenParent: root, onChange: () => redraw() });
  const redraw = () => {
    view.visualAuto = visuals.autoRandom;
    view.visualsHidden = visuals.hidden;
    view.visual = visuals.info;
    renderer.setCovered(visuals.isFullscreen);
    renderer.invalidate();
    mirror?.update();
  };
  const controller = new Controller(view, { autoAdvance: opts.autoAdvance, onChange: redraw });
  mirror = createA11yMirror(controller, visuals, redraw);
  root.append(mirror.element);
  visuals.toggleAuto(); // PLAY RND is on by default; also fills in the visual panel before the first audio tick
  controller.restoreVolume(opts.initialVolume);

  // Size / DPR tracking
  const applySize = () => void renderer.resize(canvas.getBoundingClientRect().width || opts.width, window.devicePixelRatio || 1);
  const ro = new ResizeObserver(applySize);
  ro.observe(canvas);
  let dprQuery: MediaQueryList | null = null;
  const watchDpr = () => {
    dprQuery?.removeEventListener('change', onDpr);
    dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprQuery.addEventListener('change', onDpr);
  };
  const onDpr = () => {
    watchDpr();
    applySize();
  };
  watchDpr();
  applySize();

  // Pause drawing when off-screen or the tab is hidden.
  let onScreen = true;
  const updateVisible = () => {
    const visible = onScreen && document.visibilityState === 'visible';
    renderer.setVisible(visible);
    visuals.setVisible(visible);
  };
  const io = new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting);
    updateVisible();
  });
  io.observe(canvas);
  const activeTimer = window.setInterval(() => visuals.setActive(browserActive()), ACTIVE_CHECK_MS);
  document.addEventListener('visibilitychange', updateVisible);

  const detachInput = attachInput(canvas, root, controller, visuals, redraw);
  void visuals.init(controller.init());

  loadManifest(opts.manifestUrl, opts.baseUrl)
    .then((tracks) => {
      controller.setTracks(tracks);
      scrollIntoView(view, 0);
    })
    .catch((e) => console.error('[ivamp]', e));

  loadTicker(opts.tickerUrl)
    .then((ticker) => {
      view.ticker = ticker;
      redraw();
    })
    .catch((e) => console.warn('[ivamp]', e));

  return {
    element: root,
    play: () => controller.play(),
    pause: () => controller.pause(),
    stop: () => controller.stop(),
    next: () => controller.next(),
    prev: () => controller.prev(),
    async destroy() {
      detachInput();
      ro.disconnect();
      io.disconnect();
      clearInterval(activeTimer);
      dprQuery?.removeEventListener('change', onDpr);
      document.removeEventListener('visibilitychange', updateVisible);
      renderer.destroy();
      visuals.destroy();
      mirror?.destroy();
      root.remove();
      style.remove();
      await controller.destroy();
    },
  };
}

/** <ivamp-player manifest="…" base-url="…" ticker="…" width="400" no-auto-advance> */
export class IvampPlayerElement extends HTMLElement {
  private player: IvampPlayer | null = null;

  connectedCallback() {
    if (this.player) return;
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    const width = Number(this.getAttribute('width'));
    this.player = mount(shadow, {
      manifestUrl: this.getAttribute('manifest') ?? undefined,
      baseUrl: this.getAttribute('base-url') ?? undefined,
      tickerUrl: this.getAttribute('ticker') ?? undefined,
      autoAdvance: !this.hasAttribute('no-auto-advance'),
      width: width > 0 ? width : undefined,
    });
  }

  disconnectedCallback() {
    void this.player?.destroy();
    this.player = null;
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('ivamp-player')) {
  customElements.define('ivamp-player', IvampPlayerElement);
}
