/**
 * Canvas renderer. Each frame: blit the static frame (from the SVG), then draw
 * the dynamic layer from the ViewState. The rAF loop idles when nothing moves.
 */
import { FrameLimiter } from '../shared/frame-limiter.ts';
import { renderFrame } from './frame.ts';
import {
  BUTTONS,
  BUTTON_FACE_RADIUS,
  BUTTON_ICON_DY,
  BUTTON_RADIUS,
  COLLAPSE,
  FONT_LCD,
  FONT_UI,
  FOOTER,
  HEIGHT,
  LCD,
  LINKS,
  MOBILE,
  PLAYLIST,
  RANDOM,
  SEEK,
  TICKER,
  VIS_AUTO_LED,
  VIS_BUTTONS,
  VIS_CREDIT,
  VIS_INFO,
  VIS_TOGGLE_TEXT,
  VOLUME,
  WIDTH,
  type VisButtonId,
} from './layout.ts';
import { VISUAL_CREDIT, type PresetInfo } from '../visuals/presets.ts';
import { formatLength, formatTime, maxScroll, sameHit, trackLabel, type HitId, type ViewState } from './view-state.ts';

const MARQUEE_SPEED = 30; // px/s
/** Most frames per second; a phone's CPU is needed for the visuals. Not applied while a control is held. */
const MAX_FPS = MOBILE ? 20 : Infinity;
const MARQUEE_SEP = '   ***   ';
/** Time the panels take to close up over the visual screen (or open again). */
const COLLAPSE_SEC = 0.3;
/** Focus rings of these are drawn with the playlist panel, which moves up while the visuals are hidden. */
const BELOW_FOLD = new Set<HitId['kind']>(['row', 'scroll', 'random', 'link']);

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly view: ViewState;
  private readonly onHeight: () => void;
  private frame: HTMLCanvasElement | null = null;
  private frameScale = 0;
  private scale = 1;
  private raf = 0;
  private lastTime = 0;
  private visible = true;
  private covered = false;
  private readonly limiter = new FrameLimiter(MAX_FPS);
  private destroyed = false;

  private marqueeOffset = 0;
  private marqueeText = '';
  private marqueeWidth = 0;
  private tickerOffset = 0;
  private visInfoOffset = 0;
  private visInfoText = '';
  private readonly titleFit = new Map<string, string>();
  private readonly icons = new Map<string, Path2D>();
  private readonly randomLines = new Path2D(RANDOM.lines);
  private readonly randomArrows = new Path2D(RANDOM.arrows);

  /** `onHeight` runs when the canvas' logical height changes (visuals hidden / shown). */
  constructor(canvas: HTMLCanvasElement, view: ViewState, onHeight: () => void = () => {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.view = view;
    this.onHeight = onHeight;
    for (const b of BUTTONS) {
      const icon = new Path2D();
      icon.addPath(new Path2D(b.icon), { f: BUTTON_ICON_DY });
      this.icons.set(b.id, icon);
    }
  }

  /** Called on resize / DPR change with the canvas' CSS width. */
  async resize(cssWidth: number, dpr: number): Promise<void> {
    const scale = (cssWidth / WIDTH) * dpr;
    if (!(scale > 0)) return;
    this.scale = scale;
    this.canvas.width = Math.round(WIDTH * scale);
    this.canvas.height = Math.round((HEIGHT - this.view.collapse) * scale);
    if (Math.abs(scale - this.frameScale) > 1e-3) {
      const frame = await renderFrame(scale);
      if (this.destroyed || scale !== this.scale) return;
      this.frame = frame;
      this.frameScale = scale;
    }
    this.draw(0);
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    if (visible) this.invalidate();
  }

  /** No drawing while the fullscreen visual covers the player. */
  setCovered(covered: boolean) {
    this.covered = covered;
  }

  /** Request a redraw; the loop keeps running while anything animates. */
  invalidate() {
    if (this.raf || this.destroyed || !this.visible || this.covered) return;
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
  }

  private loop = (now: number) => {
    this.raf = 0;
    if (this.covered) return;
    if (!this.limiter.due(now) && !this.view.pressed) {
      this.raf = requestAnimationFrame(this.loop);
      return;
    }
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const closing = this.stepCollapse(dt);
    const animating = this.draw(dt) || closing;
    if (animating && this.visible && !this.destroyed) this.raf = requestAnimationFrame(this.loop);
  };

  /** Moves `view.collapse` towards where HIDE / SHOW VISUALS wants it. Returns true until it gets there. */
  private stepCollapse(dt: number): boolean {
    const v = this.view;
    const target = v.visualsHidden ? COLLAPSE.cut : 0;
    if (v.collapse === target) return false;
    const step = (COLLAPSE.cut / COLLAPSE_SEC) * Math.max(dt, 1 / 60);
    v.collapse = target > v.collapse ? Math.min(target, v.collapse + step) : Math.max(target, v.collapse - step);
    const h = HEIGHT - v.collapse;
    this.canvas.height = Math.round(h * this.scale);
    this.canvas.style.aspectRatio = `${WIDTH} / ${h}`;
    this.onHeight();
    return v.collapse !== target;
  }

  /** Draws one frame. Returns true if something is still animating. */
  private draw(dt: number): boolean {
    const ctx = this.ctx;
    const v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Visuals hidden: the frame below the fold is shown `shift` px higher, over the visual screen.
    const shiftPx = Math.round(v.collapse * this.scale);
    const shift = shiftPx / this.scale;
    const f = this.frame;
    if (f && shiftPx === 0) ctx.drawImage(f, 0, 0);
    else if (f) {
      const foldPx = Math.round(COLLAPSE.top * this.scale);
      const restPx = f.height - foldPx - shiftPx;
      ctx.drawImage(f, 0, 0, f.width, foldPx, 0, 0, f.width, foldPx);
      if (restPx > 0) ctx.drawImage(f, 0, foldPx + shiftPx, f.width, restPx, 0, foldPx, f.width, restPx);
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    let animating = v.state === 'playing' || v.loading || v.pressed !== null;
    animating = this.drawLcd(dt) || animating;
    animating = this.drawTicker(dt) || animating;
    this.drawSeek();
    this.drawButtons();
    this.drawVolume();
    animating = this.drawVisPanel(dt) || animating;
    this.drawFocus(false);

    ctx.save();
    if (shift > 0) {
      ctx.beginPath();
      ctx.rect(0, COLLAPSE.top, WIDTH, HEIGHT);
      ctx.clip();
      ctx.translate(0, -shift);
    }
    this.drawPlaylist();
    this.drawRandom();
    this.drawFooter();
    this.drawLinks();
    this.drawFocus(true);
    ctx.restore();
    return animating;
  }

  // ------------------------------------------------------------------ LCD

  private drawLcd(dt: number): boolean {
    const ctx = this.ctx;
    const v = this.view;
    const track = v.tracks[v.current];
    let animating = false;

    ctx.save();
    ctx.shadowColor = 'rgba(110, 180, 255, 0.85)';
    ctx.shadowBlur = 4 * this.scale;

    // State icon
    ctx.fillStyle = '#9fd2ff';
    const { x, y } = LCD.stateIcon;
    if (v.state === 'playing') {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12, y + 7);
      ctx.lineTo(x, y + 14);
      ctx.closePath();
      ctx.fill();
    } else if (v.state === 'paused') {
      ctx.fillRect(x, y, 4, 14);
      ctx.fillRect(x + 7, y, 4, 14);
    } else {
      ctx.fillRect(x, y + 1, 12, 12);
    }

    // Elapsed time (blinks while buffering or paused)
    const t = v.seekPreview ?? v.position;
    const blinkOff = (v.buffering || v.state === 'paused') && Math.floor(performance.now() / 500) % 2 === 1;
    if (v.buffering || v.state === 'paused') animating = true;
    ctx.font = `bold 30px ${FONT_LCD}`;
    ctx.fillStyle = '#cfe8ff';
    ctx.textBaseline = 'alphabetic';
    if (!blinkOff) ctx.fillText(v.loading ? '--:--' : formatTime(t), LCD.time.x, LCD.time.y);

    const total = v.duration || track?.duration || 0;
    const timeW = ctx.measureText(formatTime(Math.max(t, total))).width;
    ctx.font = `13px ${FONT_LCD}`;
    ctx.fillStyle = '#6f9fd6';
    ctx.fillText(`/ ${formatTime(total)}`, Math.max(LCD.duration.x, LCD.time.x + timeW + 8), LCD.duration.y);

    if (v.loading) {
      ctx.font = `bold 12px ${FONT_UI}`;
      ctx.fillStyle = '#8fc4ff';
      ctx.textAlign = 'right';
      ctx.fillText('LOADING', LCD.loading.x, LCD.loading.y);
      ctx.textAlign = 'left';
    }

    // Marquee
    const text = track
      ? `${v.current + 1}. ${trackLabel(track)}  ::  ${formatLength(total)}${v.loading ? '  ::  LOADING…' : ''}`
      : 'V91';
    ctx.font = `14px ${FONT_UI}`;
    ctx.fillStyle = '#cfe8ff';
    if (text !== this.marqueeText) {
      this.marqueeText = text;
      this.marqueeWidth = ctx.measureText(text).width;
      this.marqueeOffset = 0;
    }
    const c = LCD.marqueeClip;
    ctx.beginPath();
    ctx.rect(c.x, c.y, c.w, c.h);
    ctx.clip();
    if (this.marqueeWidth <= LCD.marqueeWidth) {
      ctx.fillText(text, LCD.marqueeX, LCD.marqueeY);
    } else {
      const loopW = this.marqueeWidth + ctx.measureText(MARQUEE_SEP).width;
      this.marqueeOffset = (this.marqueeOffset + dt * MARQUEE_SPEED) % loopW;
      const x0 = LCD.marqueeX - this.marqueeOffset;
      ctx.fillText(text + MARQUEE_SEP + text, x0, LCD.marqueeY);
      animating = true;
    }
    ctx.restore();
    return animating;
  }

  /** Running line at the top of the LCD. Always scrolls; holds still under the pointer or keyboard focus. */
  private drawTicker(dt: number): boolean {
    const ctx = this.ctx;
    const v = this.view;
    const { text, link } = v.ticker;
    if (!text) return false;
    const id: HitId = { kind: 'ticker' };
    const active = link !== '' && (sameHit(v.hover, id) || sameHit(v.focus, id));

    ctx.save();
    ctx.beginPath();
    ctx.rect(TICKER.x, TICKER.y, TICKER.w, TICKER.h);
    ctx.clip();
    ctx.font = `${TICKER.fontSize}px ${FONT_UI}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = active ? '#e6f4ff' : '#8fc4ff';
    const textW = ctx.measureText(text).width;
    const loopW = textW + ctx.measureText(MARQUEE_SEP).width;
    if (!active) this.tickerOffset = (this.tickerOffset + dt * TICKER.speed) % loopW;
    for (let x = LCD.marqueeX - this.tickerOffset; x < TICKER.x + TICKER.w; x += loopW) {
      ctx.fillText(text + MARQUEE_SEP, x, TICKER.textY);
      if (active) ctx.fillRect(x, TICKER.textY + 1.5, textW, 0.6);
    }
    ctx.restore();
    return !active;
  }

  // ------------------------------------------------------------------ sliders

  private drawSeek() {
    const ctx = this.ctx;
    const v = this.view;
    const total = v.duration || v.tracks[v.current]?.duration || 0;
    const t = v.seekPreview ?? v.position;
    const frac = total > 0 ? Math.min(1, Math.max(0, t / total)) : 0;
    const r = SEEK.inner;
    const w = r.w * frac;
    if (w > 0.5) {
      ctx.fillStyle = blueFill(ctx, r.y, r.y + r.h);
      roundRect(ctx, r.x, r.y, Math.max(w, r.h), r.h, r.h / 2);
      ctx.fill();
    }
    const tx = clamp(r.x + w - SEEK.thumb.w / 2, r.x - 1, r.x + r.w - SEEK.thumb.w + 1);
    const active = sameHit(v.pressed, { kind: 'seek' }) || sameHit(v.hover, { kind: 'seek' });
    drawThumb(ctx, tx, SEEK.thumb.y, SEEK.thumb.w, SEEK.thumb.h, 7, active);
    ctx.strokeStyle = '#7d8792';
    ctx.lineWidth = 1;
    for (const dx of [10, 14, 18]) {
      ctx.beginPath();
      ctx.moveTo(tx + dx + 0.5, SEEK.thumb.y + 4);
      ctx.lineTo(tx + dx + 0.5, SEEK.thumb.y + 10);
      ctx.stroke();
    }
  }

  private drawVolume() {
    const ctx = this.ctx;
    const v = this.view;
    const r = VOLUME.inner;
    const w = r.w * v.volume;
    if (w > 0.5) {
      ctx.fillStyle = blueFill(ctx, r.y, r.y + r.h);
      roundRect(ctx, r.x, r.y, Math.max(w, r.h), r.h, r.h / 2);
      ctx.fill();
    }
    const tx = clamp(r.x + w - VOLUME.thumb.w / 2, r.x - 1, r.x + r.w - VOLUME.thumb.w + 1);
    const active = sameHit(v.pressed, { kind: 'volume' }) || sameHit(v.hover, { kind: 'volume' });
    drawThumb(ctx, tx, VOLUME.thumb.y, VOLUME.thumb.w, VOLUME.thumb.h, 4, active);
  }

  // ------------------------------------------------------------------ buttons

  private drawButtons() {
    const ctx = this.ctx;
    const v = this.view;
    for (const b of BUTTONS) {
      const id: HitId = { kind: 'button', id: b.id };
      const active = (b.id === 'play' && v.state === 'playing') || (b.id === 'pause' && v.state === 'paused');
      const pressed = sameHit(v.pressed, id) && sameHit(v.hover, id);
      const hover = sameHit(v.hover, id) && !v.pressed;
      if (!active && !pressed && !hover) continue;

      if (active) {
        const g = ctx.createRadialGradient(b.cx - 3, b.cy - 6, 0, b.cx - 3, b.cy - 6, 24);
        g.addColorStop(0, '#e6f2ff');
        g.addColorStop(0.55, '#8fbcf0');
        g.addColorStop(1, '#2f69c2');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, BUTTON_FACE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2a5aa6';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        const gloss = ctx.createLinearGradient(0, b.cy - 13, 0, b.cy - 2);
        gloss.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
        gloss.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
        ctx.fillStyle = gloss;
        ctx.beginPath();
        ctx.ellipse(b.cx, b.cy - 7.5, 10, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f2b55';
        ctx.fill(this.icons.get(b.id)!);
      }
      if (hover) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, BUTTON_FACE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
      if (pressed) {
        // Pushed in: the cavity's upper edge casts a shadow on the face.
        const g = ctx.createLinearGradient(0, b.cy - BUTTON_FACE_RADIUS, 0, b.cy + BUTTON_FACE_RADIUS);
        g.addColorStop(0, 'rgba(10, 20, 35, 0.6)');
        g.addColorStop(0.45, 'rgba(20, 40, 70, 0.25)');
        g.addColorStop(1, 'rgba(20, 40, 70, 0.1)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, BUTTON_FACE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // ------------------------------------------------------------------ visual panel

  private drawVisPanel(dt: number): boolean {
    const ctx = this.ctx;
    const v = this.view;
    // While the panels close up (or open), only the credit row is drawn: the rest is under the playlist.
    const open = v.collapse === 0;
    if (open && v.visualAuto) {
      const { cx, cy, r } = VIS_AUTO_LED;
      ctx.save();
      ctx.shadowColor = 'rgba(95, 180, 255, 0.9)';
      ctx.shadowBlur = 5 * this.scale;
      ctx.fillStyle = '#5fb4ff';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#2a5aa6';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
    let active: VisButtonId | null = null;
    for (const b of VIS_BUTTONS) {
      if (!open && b.id !== 'credit' && b.id !== 'toggle') continue;
      const id: HitId = { kind: 'vis', id: b.id };
      const pressed = sameHit(v.pressed, id) && sameHit(v.hover, id);
      const hover = sameHit(v.hover, id) && !v.pressed;
      if (!pressed && !hover) continue;
      if (b.id === 'info' || b.id === 'credit') {
        active = b.id;
        ctx.fillStyle = pressed ? 'rgba(0, 0, 0, 0.25)' : 'rgba(120, 180, 255, 0.12)';
        roundRect(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 3);
        ctx.fill();
        continue;
      }
      ctx.fillStyle = pressed ? 'rgba(20, 40, 70, 0.22)' : 'rgba(255, 255, 255, 0.18)';
      roundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2);
      ctx.fill();
    }
    this.drawVisLabel('credit', VISUAL_CREDIT, VIS_CREDIT, active === 'credit');
    this.drawVisToggle();
    if (!open) return false;
    if (VIS_INFO.scroll) return this.drawVisInfoRunning(active === 'info', dt);
    this.drawVisLabel('info', v.visual, VIS_INFO, active === 'info');
    return false;
  }

  /** HIDE VISUALS / SHOW VISUALS on the button right of the credit (the button is in the static frame). */
  private drawVisToggle() {
    const ctx = this.ctx;
    const { cx, y, fontSize } = VIS_TOGGLE_TEXT;
    ctx.save();
    ctx.font = `bold ${fontSize}px ${FONT_UI}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0.8px';
    ctx.fillStyle = '#2a3440';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(this.view.visualsHidden ? 'SHOW VISUALS' : 'HIDE VISUALS', cx, y);
    ctx.restore();
  }

  /** "Name · Author" in an LCD label; just the name when there is no author. */
  private drawVisLabel(id: 'info' | 'credit', info: PresetInfo, at: { x: number; y: number; w: number; fontSize: number }, active: boolean) {
    const ctx = this.ctx;
    const { name, author, link } = info;
    if (!name) return;
    const { x, y, w, fontSize } = at;
    const label = VIS_BUTTONS.find((b) => b.id === id)!;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 1, label.y, w + 2, label.h);
    ctx.clip();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.font = `bold ${fontSize}px ${FONT_UI}`;
    const shownName = this.fit(name, w, true);
    const nameW = ctx.measureText(shownName).width;
    ctx.fillStyle = active ? '#c9ecff' : '#8fc4ff';
    ctx.fillText(shownName, x, y);
    let end = x + nameW;

    if (author && shownName === name) {
      ctx.font = `${fontSize}px ${FONT_UI}`;
      const room = w - nameW;
      const shownAuthor = this.fit(` · ${author}`, room, false);
      if (shownAuthor.length > 3) {
        ctx.fillStyle = active ? '#9fc4ec' : '#5b87bd';
        ctx.fillText(shownAuthor, end, y);
        end += ctx.measureText(shownAuthor).width;
      }
    }

    // Underline on hover: the label is a link.
    if (active && link) {
      ctx.fillStyle = '#c9ecff';
      ctx.fillRect(x, y + 1.5, end - x, 0.6);
    }
    ctx.restore();
  }

  /** The `info` label as a running line (mobile layout). Holds still under the pointer or keyboard focus. */
  private drawVisInfoRunning(active: boolean, dt: number): boolean {
    const ctx = this.ctx;
    const { name, author, link } = this.view.visual;
    if (!name) return false;
    const { x: x0, y, fontSize } = VIS_INFO;
    const label = VIS_BUTTONS.find((b) => b.id === 'info')!;
    const hold = active || (link !== '' && sameHit(this.view.focus, { kind: 'vis', id: 'info' }));
    const rest = (author ? ` · ${author}` : '') + MARQUEE_SEP;
    if (name + rest !== this.visInfoText) {
      this.visInfoText = name + rest;
      this.visInfoOffset = 0;
    }
    const bold = `bold ${fontSize}px ${FONT_UI}`;
    const normal = `${fontSize}px ${FONT_UI}`;

    ctx.save();
    ctx.beginPath();
    ctx.rect(label.x + 3, label.y, label.w - 6, label.h);
    ctx.clip();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = bold;
    const nameW = ctx.measureText(name).width;
    ctx.font = normal;
    const loopW = nameW + ctx.measureText(rest).width;
    if (!hold) this.visInfoOffset = (this.visInfoOffset + dt * MARQUEE_SPEED) % loopW;
    for (let x = x0 - this.visInfoOffset; x < label.x + label.w; x += loopW) {
      ctx.font = bold;
      ctx.fillStyle = hold ? '#c9ecff' : '#8fc4ff';
      ctx.fillText(name, x, y);
      ctx.font = normal;
      ctx.fillStyle = hold ? '#9fc4ec' : '#5b87bd';
      ctx.fillText(rest, x + nameW, y);
    }
    ctx.restore();
    return !hold;
  }

  // ------------------------------------------------------------------ playlist

  private drawPlaylist() {
    const ctx = this.ctx;
    const v = this.view;
    const p = PLAYLIST;
    const scroll = clamp(v.scroll, 0, maxScroll(v, p.rowHeight, p.viewHeight));

    ctx.save();
    ctx.beginPath();
    ctx.rect(p.clip.x, p.clip.y, p.clip.w, p.clip.h);
    ctx.clip();
    ctx.font = `${PLAYLIST.fontSize}px ${FONT_UI}`;
    ctx.textBaseline = 'alphabetic';

    const first = Math.max(0, Math.floor(scroll / p.rowHeight));
    const last = Math.min(v.tracks.length - 1, Math.ceil((scroll + p.viewHeight) / p.rowHeight));
    for (let i = first; i <= last; i++) {
      const track = v.tracks[i];
      const y = p.firstRowY + i * p.rowHeight - scroll;
      const isCurrent = i === v.current;
      const id: HitId = { kind: 'row', index: i };
      if (isCurrent) {
        const g = ctx.createLinearGradient(0, y, 0, y + p.rowHeight);
        g.addColorStop(0, '#6f93c6');
        g.addColorStop(1, '#46699c');
        ctx.fillStyle = g;
        ctx.fillRect(p.clip.x, y, p.clip.w, p.rowHeight);
      } else if (sameHit(v.hover, id)) {
        ctx.fillStyle = 'rgba(160, 200, 255, 0.12)';
        ctx.fillRect(p.clip.x, y, p.clip.w, p.rowHeight);
      }
      ctx.font = `${isCurrent ? 'bold ' : ''}${PLAYLIST.fontSize}px ${FONT_UI}`;
      ctx.fillStyle = isCurrent ? (v.failed.has(i) ? '#c3d0e2' : '#ffffff') : v.failed.has(i) ? '#6c7f99' : '#d9e6f5';
      const len = formatLength(track.duration);
      ctx.textAlign = 'right';
      ctx.fillText(len, p.durationX, y + p.baseline);
      const lenW = ctx.measureText(len).width;
      ctx.textAlign = 'left';
      const label = `${i + 1}. ${trackLabel(track)}`;
      let labelEnd = p.durationX - lenW - 10;
      // Load status, between the name and the length.
      const failed = v.failed.has(i);
      const status = failed ? 'ERROR LOADING' : v.downloading === i ? 'LOADING' : '';
      if (status) {
        ctx.save();
        ctx.font = `bold 9px ${FONT_UI}`;
        labelEnd -= ctx.measureText(status).width;
        // Dark blue on the highlighted row; a step lighter on the (dark blue) list, where it would vanish.
        ctx.fillStyle = failed ? (isCurrent ? '#5c0f1c' : '#c4606a') : isCurrent ? '#0f2b55' : '#3f7fd0';
        ctx.fillText(status, labelEnd, y + p.baseline - 1);
        ctx.restore();
        labelEnd -= 8;
      }
      ctx.fillText(this.fit(label, labelEnd - p.textX, isCurrent), p.textX, y + p.baseline);
    }
    // The bezel's shadow also falls on the rows.
    const shade = ctx.createLinearGradient(0, p.clip.y, 0, p.clip.y + 6);
    shade.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(p.clip.x, p.clip.y, p.clip.w, 6);
    ctx.restore();

    // Scroll thumb
    const content = v.tracks.length * p.rowHeight;
    const inner = p.scrollInner;
    const thumbH = content > p.viewHeight ? Math.max(20, (inner.h * p.viewHeight) / content) : inner.h;
    const ms = maxScroll(v, p.rowHeight, p.viewHeight);
    const thumbY = inner.y + (ms > 0 ? ((inner.h - thumbH) * scroll) / ms : 0);
    const active = sameHit(v.pressed, { kind: 'scroll' }) || sameHit(v.hover, { kind: 'scroll' });
    ctx.globalAlpha = 0.85;
    drawThumb(ctx, inner.x, thumbY, inner.w, thumbH, 3.5, active, false);
    ctx.globalAlpha = 1;
  }

  /** Truncates with an ellipsis to fit `maxW` (cached). */
  private fit(text: string, maxW: number, bold: boolean): string {
    const key = `${this.ctx.font}|${bold ? 'b' : 'n'}|${maxW.toFixed(0)}|${text}`;
    const hit = this.titleFit.get(key);
    if (hit !== undefined) return hit;
    const ctx = this.ctx;
    let out = text;
    if (ctx.measureText(text).width > maxW) {
      let lo = 0;
      let hi = text.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
        else hi = mid - 1;
      }
      out = text.slice(0, lo).trimEnd() + '…';
    }
    this.titleFit.set(key, out);
    return out;
  }

  // ------------------------------------------------------------------ footer & focus

  private drawFooter() {
    const ctx = this.ctx;
    const v = this.view;
    ctx.font = `11px ${FONT_UI}`;
    ctx.fillStyle = '#2a3440';
    ctx.textAlign = 'left';
    ctx.fillText(`Tracks: ${v.tracks.length}`, FOOTER.countX, FOOTER.y);
    const total = v.tracks.reduce((a, t) => a + t.duration, 0);
    ctx.textAlign = 'right';
    ctx.fillText(`Total: ${formatLength(total)}`, FOOTER.totalX, FOOTER.y);
    ctx.textAlign = 'left';
  }

  /** Random toggle: blue face while on, plus hover / pressed shading. The idle button is in the static frame. */
  private drawRandom() {
    const ctx = this.ctx;
    const v = this.view;
    const { x, y, w, h, radius } = RANDOM.face;
    const id: HitId = { kind: 'random' };
    if (v.random) {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, '#d6e8ff');
      g.addColorStop(0.5, '#8fbcf0');
      g.addColorStop(1, '#3f78cc');
      ctx.fillStyle = g;
      roundRect(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.strokeStyle = '#2a5aa6';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.strokeStyle = ctx.fillStyle = '#0f2b55';
      ctx.lineWidth = 1.5;
      ctx.save();
      ctx.translate(0, RANDOM.iconDy);
      ctx.stroke(this.randomLines);
      ctx.fill(this.randomArrows);
      ctx.restore();
    }
    const pressed = sameHit(v.pressed, id) && sameHit(v.hover, id);
    if (pressed || (sameHit(v.hover, id) && !v.pressed)) {
      ctx.fillStyle = pressed ? 'rgba(20, 40, 70, 0.22)' : 'rgba(255, 255, 255, 0.25)';
      roundRect(ctx, x, y, w, h, radius);
      ctx.fill();
    }
  }

  /** Hover / pressed shading; the buttons themselves are in the static frame. */
  private drawLinks() {
    const ctx = this.ctx;
    const v = this.view;
    for (const l of LINKS) {
      const id: HitId = { kind: 'link', id: l.id };
      const pressed = sameHit(v.pressed, id) && sameHit(v.hover, id);
      const hover = sameHit(v.hover, id) && !v.pressed;
      if (!pressed && !hover) continue;
      ctx.fillStyle = pressed ? 'rgba(20, 40, 70, 0.22)' : 'rgba(255, 255, 255, 0.25)';
      roundRect(ctx, l.x, l.y, l.w, l.h, l.radius);
      ctx.fill();
    }
  }

  /** The focus ring of the focused control above the fold, or (`belowFold`) below it. */
  private drawFocus(belowFold: boolean) {
    const f = this.view.focus;
    if (!f || BELOW_FOLD.has(f.kind) !== belowFold) return;
    // Visual controls closed up under the playlist have no ring.
    if (f.kind === 'vis' && this.view.collapse > 0 && f.id !== 'credit' && f.id !== 'toggle') return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    if (f.kind === 'button') {
      const b = BUTTONS.find((b) => b.id === f.id)!;
      ctx.arc(b.cx, b.cy, BUTTON_RADIUS + 2, 0, Math.PI * 2);
    } else if (f.kind === 'seek') {
      ctx.rect(SEEK.hit.x, SEEK.hit.y + 3, SEEK.hit.w, SEEK.hit.h - 6);
    } else if (f.kind === 'volume') {
      ctx.rect(VOLUME.hit.x + 2, VOLUME.hit.y + 2, VOLUME.hit.w - 4, VOLUME.hit.h - 4);
    } else if (f.kind === 'vis') {
      const b = VIS_BUTTONS.find((b) => b.id === f.id)!;
      roundRect(ctx, b.x - 2, b.y - 2, b.w + 4, b.h + 4, b.id === 'info' || b.id === 'credit' ? 5 : b.h / 2 + 2);
    } else if (f.kind === 'link') {
      const l = LINKS.find((l) => l.id === f.id)!;
      roundRect(ctx, l.x - 2, l.y - 2, l.w + 4, l.h + 4, l.radius + 2);
    } else if (f.kind === 'random') {
      const r = RANDOM.face;
      roundRect(ctx, r.x - 2, r.y - 2, r.w + 4, r.h + 4, r.radius + 2);
    } else if (f.kind === 'ticker') {
      ctx.rect(TICKER.x, TICKER.y, TICKER.w, TICKER.h);
    } else if (f.kind === 'row') {
      const y = PLAYLIST.firstRowY + f.index * PLAYLIST.rowHeight - this.view.scroll;
      ctx.rect(PLAYLIST.clip.x + 1, y + 1, PLAYLIST.clip.w - 2, PLAYLIST.rowHeight - 2);
    }
    ctx.stroke();
    ctx.restore();
  }
}

// ------------------------------------------------------------------ helpers

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function blueFill(ctx: CanvasRenderingContext2D, y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#8fc4ff');
  g.addColorStop(1, '#2d6fd0');
  return g;
}

function drawThumb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  active: boolean,
  stroke = true,
) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.5, active ? '#e4ecf5' : '#d7dde3');
  g.addColorStop(1, active ? '#a9b9cc' : '#97a1ac');
  ctx.fillStyle = g;
  // Canvas shadows ignore the transform, so scale them by hand.
  const scale = ctx.getTransform().a;
  ctx.save();
  ctx.shadowColor = 'rgba(10, 18, 28, 0.6)';
  ctx.shadowBlur = 2.5 * scale;
  ctx.shadowOffsetY = 1.5 * scale;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.restore();
  if (stroke) {
    ctx.strokeStyle = active ? '#4a78b8' : '#6b7580';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 0.8;
    roundRect(ctx, x + 1, y + 1, w - 2, h - 2, r - 1);
    ctx.stroke();
  }
}
