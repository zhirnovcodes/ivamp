/**
 * Static layer: the SVG frame with every `data-layer="dynamic"` element removed,
 * rasterised once per size/DPR into an offscreen canvas.
 */
import frameSvg from '../../design/ivamp-frame.svg?raw';
import { HEIGHT, WIDTH } from './layout.ts';

let cleanedSvg: string | null = null;

function cleanSvg(): string {
  if (cleanedSvg) return cleanedSvg;
  const doc = new DOMParser().parseFromString(frameSvg, 'image/svg+xml');
  // Dynamic parts are drawn by the renderer; the visual screen's content by the active visual.
  doc.querySelectorAll('[data-layer="dynamic"], [data-layer="visual"]').forEach((el) => el.remove());
  // The mockup shows Play in its active state; the static layer needs it neutral.
  const play = doc.getElementById('btn-play');
  if (play) {
    const face = play.querySelectorAll('circle')[1];
    face?.setAttribute('fill', 'url(#btn)');
    face?.setAttribute('stroke', '#7a848f');
    play.querySelector('path')?.setAttribute('fill', '#2a3440');
  }
  doc.documentElement.setAttribute('width', '__W__');
  doc.documentElement.setAttribute('height', '__H__');
  cleanedSvg = new XMLSerializer().serializeToString(doc);
  return cleanedSvg;
}

/** Renders the static frame at `scale` device pixels per logical pixel. */
export async function renderFrame(scale: number): Promise<HTMLCanvasElement> {
  const w = Math.round(WIDTH * scale);
  const h = Math.round(HEIGHT * scale);
  const svg = cleanSvg().replace('__W__', String(w)).replace('__H__', String(h));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(w, h);
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
