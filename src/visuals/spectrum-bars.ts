/**
 * "Spectrum": the 16-band LED bars from the original design, as a Visual.
 * Layout is defined on the 372×148 small screen (see design/ivamp-frame.svg,
 * layer "visual") and stretches to any size; text scales with the smaller axis.
 */
import type { ScreenSize, SpectrumData, Visual, VisualDefinition } from './types.ts';

const REF_W = 372;
const REF_H = 148;
const PEAK_HOLD = 0.4; // s
const PEAK_FALL = 0.6; // fraction of full height per second
const FONT_UI = 'Tahoma, Verdana, "Segoe UI", sans-serif';
const FONT_LCD = 'Consolas, "Courier New", monospace';
const DB_LABELS = ['0', '-12', '-24', '-36', '-48'];

function freqLabel(f: number): string {
  if (f < 1000) return String(f);
  const k = f / 1000;
  return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
}

class SpectrumBars implements Visual {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private screen: ScreenSize = { width: REF_W, height: REF_H, pixelRatio: 1 };
  private spectrum: SpectrumData | null = null;
  private raf = 0;
  private last = 0;
  private peaks = new Float32Array(16);
  private hold = new Float32Array(16);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  play(screen: ScreenSize, spectrum: SpectrumData): void {
    this.screen = screen;
    this.spectrum = spectrum;
    if (this.peaks.length !== spectrum.bands.length) {
      this.peaks = new Float32Array(spectrum.bands.length);
      this.hold = new Float32Array(spectrum.bands.length);
    }
    this.canvas.width = Math.max(1, Math.round(screen.width * screen.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(screen.height * screen.pixelRatio));
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
    this.draw(0);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.spectrum = null;
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.draw(dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  private draw(dt: number) {
    const s = this.spectrum;
    if (!s) return;
    const ctx = this.ctx;
    const { width: w, height: h, pixelRatio } = this.screen;
    const sx = w / REF_W;
    const sy = h / REF_H;
    const ts = Math.min(sx, sy); // text / stroke scale
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    // Background (same LCD gradient as the frame)
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#06101f');
    bg.addColorStop(1, '#0f2547');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const plotL = 30 * sx;
    const plotR = w - 4 * sx;
    const top = 22 * sy;
    const base = 122 * sy;
    const plotH = base - top;

    // Title
    ctx.font = `bold ${9 * ts}px ${FONT_UI}`;
    ctx.fillStyle = '#6f9fd6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.letterSpacing = `${1.5 * ts}px`;
    ctx.fillText('SPECTRUM · 16 BAND', 8 * sx, 13 * ts);
    ctx.letterSpacing = '0px';

    // dB grid + labels
    ctx.strokeStyle = '#1d3a63';
    ctx.lineWidth = 1 * ts;
    ctx.setLineDash([2 * ts, 3 * ts]);
    ctx.font = `${8 * ts}px ${FONT_LCD}`;
    ctx.fillStyle = '#5b87bd';
    ctx.textAlign = 'right';
    for (let i = 0; i < DB_LABELS.length; i++) {
      const y = top + (plotH * i) / (DB_LABELS.length - 1);
      if (i < DB_LABELS.length - 1) {
        ctx.beginPath();
        ctx.moveTo(plotL, y);
        ctx.lineTo(plotR, y);
        ctx.stroke();
      }
      ctx.fillText(DB_LABELS[i], 26 * sx, y + 3 * ts);
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = '#2b4a78';
    ctx.beginPath();
    ctx.moveTo(plotL, base + 0.5);
    ctx.lineTo(plotR, base + 0.5);
    ctx.stroke();

    // Bars
    const n = s.bands.length;
    const slot = (plotR - plotL - 2 * sx) / n;
    const barW = slot * (15 / 21);
    const x0 = plotL + 5 * sx;
    const seg = 4 * sy;
    const segFill = 3 * sy;
    const g = ctx.createLinearGradient(0, base, 0, top - 4 * sy);
    g.addColorStop(0, '#1fb8ff');
    g.addColorStop(0.6, '#4f8dff');
    g.addColorStop(1, '#c9ecff');

    ctx.font = `${7.5 * ts}px ${FONT_LCD}`;
    ctx.textAlign = 'center';
    for (let i = 0; i < n; i++) {
      const level = s.bands[i];
      if (level >= this.peaks[i]) {
        this.peaks[i] = level;
        this.hold[i] = PEAK_HOLD;
      } else if (this.hold[i] > 0) {
        this.hold[i] -= dt;
      } else {
        this.peaks[i] = Math.max(level, this.peaks[i] - PEAK_FALL * dt);
      }

      const x = x0 + i * slot;
      const barTop = base - level * plotH;
      ctx.fillStyle = g;
      for (let bottom = base; bottom > barTop; bottom -= seg) {
        const segTop = Math.max(barTop, bottom - segFill);
        ctx.fillRect(x, segTop, barW, bottom - segTop);
      }
      if (this.peaks[i] > 0.01) {
        ctx.fillStyle = '#e6f5ff';
        ctx.fillRect(x, base - this.peaks[i] * plotH - 4 * sy, barW, 2 * sy);
      }
      ctx.fillStyle = '#6f9fd6';
      ctx.fillText(freqLabel(s.frequencies[i]), x + barW / 2, base + 15 * ts);
    }
  }
}

export const spectrumBars: VisualDefinition = {
  id: 'spectrum',
  name: 'Spectrum',
  create: (canvas) => new SpectrumBars(canvas),
};
