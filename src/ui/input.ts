/**
 * Pointer / wheel / keyboard input on the canvas → controller actions.
 */
import type { Controller } from '../controller.ts';
import type { VisualHost } from '../visuals/host.ts';
import {
  BUTTONS,
  BUTTON_RADIUS,
  COLLAPSE,
  HEIGHT,
  LINKS,
  PLAYLIST,
  RANDOM,
  SEEK,
  TICKER,
  VIS_BUTTONS,
  VIS_HIT_PAD,
  VOLUME,
  WIDTH,
  inRect,
  type VisButtonId,
} from './layout.ts';
import { maxScroll, sameHit, type HitId, type ViewState } from './view-state.ts';

export function hitTest(v: ViewState, x: number, y: number): HitId | null {
  for (const b of BUTTONS) {
    if ((x - b.cx) ** 2 + (y - b.cy) ** 2 <= BUTTON_RADIUS ** 2) return { kind: 'button', id: b.id };
  }
  for (const b of VIS_BUTTONS) {
    if (b.id === 'info' && !v.visual.link) continue; // name without a link is just a label
    if (v.collapse > 0 && b.id !== 'credit' && b.id !== 'toggle') continue; // closed up under the playlist
    const pad = b.id === 'info' || b.id === 'credit' ? 0 : VIS_HIT_PAD;
    if (inRect({ x: b.x, y: b.y - pad, w: b.w, h: b.h + 2 * pad }, x, y)) return { kind: 'vis', id: b.id };
  }
  for (const l of LINKS) {
    if (inRect(l, x, y)) return { kind: 'link', id: l.id };
  }
  if (v.ticker.text && v.ticker.link && inRect(TICKER, x, y)) return { kind: 'ticker' };
  if (inRect(RANDOM.hit, x, y)) return { kind: 'random' };
  if (inRect(SEEK.hit, x, y)) return { kind: 'seek' };
  if (inRect(VOLUME.hit, x, y)) return { kind: 'volume' };
  if (inRect(PLAYLIST.scrollHit, x, y) && v.tracks.length * PLAYLIST.rowHeight > PLAYLIST.viewHeight) {
    return { kind: 'scroll' };
  }
  if (inRect(PLAYLIST.clip, x, y) && y >= PLAYLIST.firstRowY && y < PLAYLIST.firstRowY + PLAYLIST.viewHeight) {
    const index = Math.floor((y - PLAYLIST.firstRowY + v.scroll) / PLAYLIST.rowHeight);
    if (index >= 0 && index < v.tracks.length) return { kind: 'row', index };
  }
  return null;
}

/** Scroll the playlist so row `index` is visible. */
export function scrollIntoView(v: ViewState, index: number) {
  const top = index * PLAYLIST.rowHeight;
  if (top < v.scroll) v.scroll = top;
  else if (top + PLAYLIST.rowHeight > v.scroll + PLAYLIST.viewHeight) v.scroll = top + PLAYLIST.rowHeight - PLAYLIST.viewHeight;
  v.scroll = clampScroll(v, v.scroll);
}

function clampScroll(v: ViewState, s: number) {
  return Math.max(0, Math.min(s, maxScroll(v, PLAYLIST.rowHeight, PLAYLIST.viewHeight)));
}

/** Runs a visual-panel button. */
export function visAction(vis: VisualHost, id: VisButtonId) {
  ({
    credit: () => vis.openCredit(),
    toggle: () => vis.toggleHidden(),
    info: () => vis.openSource(),
    next: () => vis.next(),
    auto: () => vis.toggleAuto(),
    fullscreen: () => vis.toggleFullscreen(),
  })[id]();
}

export function attachInput(
  canvas: HTMLCanvasElement,
  keyTarget: HTMLElement,
  c: Controller,
  vis: VisualHost,
  redraw: () => void,
) {
  const v = c.view;
  let scrollGrab = 0; // pointer offset inside the scroll thumb

  /** Canvas → layout coordinates. Below the fold the frame is shown `v.collapse` px higher (visuals hidden). */
  const toLogical = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    const y = ((e.clientY - r.top) * (HEIGHT - v.collapse)) / r.height;
    return { x: ((e.clientX - r.left) * WIDTH) / r.width, y: y >= COLLAPSE.top ? y + v.collapse : y };
  };
  const total = () => v.duration || v.tracks[v.current]?.duration || 0;
  const seekAt = (x: number) => Math.max(0, Math.min(1, (x - SEEK.inner.x) / SEEK.inner.w)) * total();
  const volumeAt = (x: number) => Math.max(0, Math.min(1, (x - VOLUME.inner.x) / VOLUME.inner.w));

  const scrollGeometry = () => {
    const content = v.tracks.length * PLAYLIST.rowHeight;
    const inner = PLAYLIST.scrollInner;
    const thumbH = Math.max(20, (inner.h * PLAYLIST.viewHeight) / content);
    const ms = maxScroll(v, PLAYLIST.rowHeight, PLAYLIST.viewHeight);
    const thumbY = inner.y + (ms > 0 ? ((inner.h - thumbH) * v.scroll) / ms : 0);
    return { inner, thumbH, thumbY, ms };
  };
  const scrollTo = (y: number) => {
    const { inner, thumbH, ms } = scrollGeometry();
    v.scroll = clampScroll(v, ((y - scrollGrab - inner.y) / (inner.h - thumbH)) * ms);
  };

  const onClick = () => {};

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    c.unlock();
    const { x, y } = toLogical(e);
    const hit = hitTest(v, x, y);
    v.hover = hit;
    v.pressed = hit;
    if (!hit) return;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (hit.kind === 'seek') v.seekPreview = seekAt(x);
    if (hit.kind === 'volume') c.setVolume(volumeAt(x));
    if (hit.kind === 'scroll') {
      const { thumbH, thumbY } = scrollGeometry();
      // Grab the thumb where clicked; clicking the track centres the thumb there.
      scrollGrab = y >= thumbY && y <= thumbY + thumbH ? y - thumbY : thumbH / 2;
      scrollTo(y);
    }
    redraw();
  };

  const onMove = (e: PointerEvent) => {
    const { x, y } = toLogical(e);
    const p = v.pressed;
    if (p?.kind === 'seek') v.seekPreview = seekAt(x);
    else if (p?.kind === 'volume') c.setVolume(volumeAt(x));
    else if (p?.kind === 'scroll') scrollTo(y);
    const hit = hitTest(v, x, y);
    // While dragging a slider, keep it highlighted.
    v.hover = p && (p.kind === 'seek' || p.kind === 'volume' || p.kind === 'scroll') ? p : hit;
    const inert = !hit || hit.kind === 'scroll' || (hit.kind === 'row' && v.failed.has(hit.index));
    canvas.style.cursor = inert ? 'default' : 'pointer';
    canvas.title = hit?.kind === 'link' ? LINKS.find((l) => l.id === hit.id)!.label : hit?.kind === 'random' ? 'Random order' : '';
    redraw();
  };

  const onUp = (e: PointerEvent) => {
    const p = v.pressed;
    if (!p) return;
    const { x, y } = toLogical(e);
    const hit = hitTest(v, x, y);
    v.pressed = null;
    if (p.kind === 'seek') {
      const target = seekAt(x);
      v.seekPreview = null;
      c.seek(target);
    } else if (p.kind === 'button' && sameHit(p, hit)) {
      ({ prev: () => c.prev(), play: () => c.play(), pause: () => c.pause(), stop: () => c.stop(), next: () => c.next() })[p.id]();
    } else if (p.kind === 'vis' && sameHit(p, hit)) {
      visAction(vis, p.id);
    } else if (p.kind === 'link' && sameHit(p, hit)) {
      window.open(LINKS.find((l) => l.id === p.id)!.url, '_blank', 'noopener,noreferrer');
    } else if (p.kind === 'ticker' && sameHit(p, hit)) {
      window.open(v.ticker.link, '_blank', 'noopener,noreferrer');
    } else if (p.kind === 'random' && sameHit(p, hit)) {
      c.toggleRandom();
    } else if (p.kind === 'row' && sameHit(p, hit)) {
      c.playTrack(p.index);
    }
    v.hover = hit;
    redraw();
  };

  const onCancel = () => {
    v.pressed = null;
    v.seekPreview = null;
    redraw();
  };

  const onLeave = () => {
    if (!v.pressed) {
      v.hover = null;
      redraw();
    }
  };

  const onWheel = (e: WheelEvent) => {
    const { x, y } = toLogical(e);
    if (!inRect(PLAYLIST.clip, x, y)) return;
    const ms = maxScroll(v, PLAYLIST.rowHeight, PLAYLIST.viewHeight);
    if (ms <= 0) return;
    const dy = e.deltaMode === 1 ? e.deltaY * PLAYLIST.rowHeight : e.deltaMode === 2 ? e.deltaY * PLAYLIST.viewHeight : e.deltaY;
    const next = clampScroll(v, v.scroll + dy * 0.5);
    if (next === v.scroll) return; // at the edge: let the page scroll
    e.preventDefault();
    v.scroll = next;
    v.hover = hitTest(v, x, y);
    redraw();
  };

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    // Native controls in the accessible mirror handle their own keys.
    if (t.tagName === 'INPUT' || (t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'))) return;
    let handled = true;
    switch (e.key) {
      case ' ':
        c.togglePlay();
        break;
      case 'ArrowLeft':
        c.seekBy(-5);
        break;
      case 'ArrowRight':
        c.seekBy(5);
        break;
      case 'ArrowUp':
        c.setVolume(v.volume + 0.05);
        break;
      case 'ArrowDown':
        c.setVolume(v.volume - 0.05);
        break;
      case 'n':
      case 'N':
        c.next();
        break;
      case 'p':
      case 'P':
        c.prev();
        break;
      default:
        handled = false;
    }
    if (handled) {
      e.preventDefault();
      redraw();
    }
  };

  // Chrome moves a finger's tap to the nearest element with a click listener. Without one here,
  // taps on the controls below the visual screen would land on the screen instead.
  canvas.addEventListener('click', onClick);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  keyTarget.addEventListener('keydown', onKey);

  return () => {
    canvas.removeEventListener('click', onClick);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onCancel);
    canvas.removeEventListener('pointerleave', onLeave);
    canvas.removeEventListener('wheel', onWheel);
    keyTarget.removeEventListener('keydown', onKey);
  };
}
