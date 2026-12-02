/**
 * Geometry of the player in logical pixels. Mirrors design/ivamp-frame.svg —
 * if you move something in the SVG, update it here too.
 */

export const WIDTH = 424;
export const HEIGHT = 726;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LCD = {
  stateIcon: { x: 36, y: 64 },
  time: { x: 58, y: 86 },
  duration: { x: 164, y: 86 },
  trackIndex: { x: 388, y: 62 },
  marqueeClip: { x: 28, y: 102, w: 368, h: 22 },
  marqueeX: 34,
  marqueeY: 118,
  marqueeWidth: 356,
};

export const SEEK = {
  hit: { x: 24, y: 129, w: 376, h: 24 },
  inner: { x: 25, y: 137, w: 374, h: 8 },
  thumb: { w: 28, h: 14, y: 134 },
};

export const VOLUME = {
  hit: { x: 258, y: 163, w: 146, h: 28 },
  inner: { x: 265, y: 174, w: 134, h: 6 },
  thumb: { w: 14, h: 18, y: 168 },
};

export type ButtonId = 'prev' | 'play' | 'pause' | 'stop' | 'next';

export const BUTTONS: Array<{ id: ButtonId; cx: number; cy: number; icon: string; label: string }> = [
  { id: 'prev', cx: 47, cy: 177, icon: 'M39 171 h3 v12 h-3 Z M53 171 L43 177 L53 183 Z', label: 'Previous track' },
  { id: 'play', cx: 87, cy: 177, icon: 'M82 169 L95 177 L82 185 Z', label: 'Play' },
  { id: 'pause', cx: 127, cy: 177, icon: 'M121 170 h4 v14 h-4 Z M129 170 h4 v14 h-4 Z', label: 'Pause' },
  { id: 'stop', cx: 167, cy: 177, icon: 'M161 171 h12 v12 h-12 Z', label: 'Stop' },
  { id: 'next', cx: 207, cy: 177, icon: 'M201 171 L211 177 L201 183 Z M212 171 h3 v12 h-3 Z', label: 'Next track' },
];
export const BUTTON_RADIUS = 17;
export const BUTTON_FACE_RADIUS = 15;

/** Inner rect of the visual screen; the active visual's canvas is placed exactly here. */
export const VISUAL_SCREEN: Rect & { radius: number } = { x: 26, y: 222, w: 372, h: 148, radius: 5 };

export type VisButtonId = 'info' | 'next' | 'auto' | 'fullscreen';

/**
 * Controls below the visual screen. `info` is the LCD label with the
 * preset's name and author, which opens the preset's source when it has one; `next`
 * jumps to the next random preset.
 */
export const VIS_BUTTONS: Array<{ id: VisButtonId; x: number; w: number; label: string }> = [
  { id: 'info', x: 24, w: 197, label: 'Open visual source' },
  { id: 'next', x: 231, w: 56, label: 'Next random visual' },
  { id: 'auto', x: 290, w: 72, label: 'Play random visuals (change every 5 seconds)' },
  { id: 'fullscreen', x: 374, w: 24, label: 'Fullscreen visual' },
];
export const VIS_BUTTON_Y = 384;
export const VIS_BUTTON_H = 16;
export const VIS_AUTO_LED = { cx: 300, cy: 392, r: 3 };
/** Text inside the `info` label. */
export const VIS_INFO = { x: 30, y: 395.5, w: 185 };

export const PLAYLIST = {
  clip: { x: 26, y: 450, w: 358, h: 220 },
  firstRowY: 452,
  rowHeight: 18,
  viewHeight: 216,
  textX: 32,
  durationX: 378,
  scrollTrack: { x: 387, y: 452, w: 9, h: 216 },
  scrollHit: { x: 385, y: 450, w: 13, h: 220 },
  scrollInner: { x: 388, y: 453, w: 7, h: 214 },
};

export const FOOTER = {
  countX: 34,
  totalX: 390,
  y: 695.5,
};

export const FONT_UI = 'Tahoma, Verdana, "Segoe UI", sans-serif';
export const FONT_LCD = 'Consolas, "Courier New", monospace';

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
