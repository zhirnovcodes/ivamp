/**
 * Geometry of the player in logical pixels. Mirrors design/ivamp-frame.svg —
 * if you move something in the SVG, update it here too.
 */

export const WIDTH = 400;
export const HEIGHT = 664;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LCD = {
  stateIcon: { x: 24, y: 54 },
  time: { x: 46, y: 76 },
  duration: { x: 152, y: 76 },
  trackIndex: { x: 376, y: 52 },
  marqueeClip: { x: 16, y: 92, w: 368, h: 22 },
  marqueeX: 22,
  marqueeY: 108,
  marqueeWidth: 356,
};

export const SEEK = {
  hit: { x: 12, y: 118, w: 376, h: 24 },
  inner: { x: 13, y: 127, w: 374, h: 8 },
  thumb: { w: 28, h: 14, y: 124 },
};

export const VOLUME = {
  hit: { x: 238, y: 150, w: 152, h: 28 },
  inner: { x: 245, y: 161, w: 138, h: 6 },
  thumb: { w: 14, h: 18, y: 155 },
};

export type ButtonId = 'prev' | 'play' | 'pause' | 'stop' | 'next';

export const BUTTONS: Array<{ id: ButtonId; cx: number; cy: number; icon: string; label: string }> = [
  { id: 'prev', cx: 32, cy: 164, icon: 'M24 158 h3 v12 h-3 Z M38 158 L28 164 L38 170 Z', label: 'Previous track' },
  { id: 'play', cx: 72, cy: 164, icon: 'M67 156 L80 164 L67 172 Z', label: 'Play' },
  { id: 'pause', cx: 112, cy: 164, icon: 'M106 157 h4 v14 h-4 Z M114 157 h4 v14 h-4 Z', label: 'Pause' },
  { id: 'stop', cx: 152, cy: 164, icon: 'M146 158 h12 v12 h-12 Z', label: 'Stop' },
  { id: 'next', cx: 192, cy: 164, icon: 'M186 158 L196 164 L186 170 Z M197 158 h3 v12 h-3 Z', label: 'Next track' },
];
export const BUTTON_RADIUS = 17;
export const BUTTON_FACE_RADIUS = 15;

/** Inner rect of the visual screen; the active visual's canvas is placed exactly here. */
export const VISUAL_SCREEN: Rect & { radius: number } = { x: 14, y: 196, w: 372, h: 148, radius: 5 };

export type VisButtonId = 'prev' | 'next' | 'info' | 'random' | 'auto' | 'fullscreen';

/**
 * Controls on the thin panel below the visual screen. Prev / next / fullscreen are
 * icon-only pills; `info` is the LCD label with the visual's name and author, which
 * opens the visual's source link when it has one.
 */
export const VIS_BUTTONS: Array<{ id: VisButtonId; x: number; w: number; label: string }> = [
  { id: 'prev', x: 18, w: 22, label: 'Previous visual' },
  { id: 'next', x: 44, w: 22, label: 'Next visual' },
  { id: 'info', x: 70, w: 148, label: 'Open visual source' },
  { id: 'random', x: 222, w: 56, label: 'Random visual' },
  { id: 'auto', x: 282, w: 72, label: 'Play random visuals (change every 5 seconds)' },
  { id: 'fullscreen', x: 358, w: 24, label: 'Fullscreen visual' },
];
export const VIS_BUTTON_Y = 353;
export const VIS_BUTTON_H = 16;
export const VIS_AUTO_LED = { cx: 292, cy: 361, r: 3 };
/** Text inside the `info` label. */
export const VIS_INFO = { x: 75, y: 364.5, w: 138 };

/** Playlist and footer are 24 px lower than in the first mockup (visual panel above them). */
const DY = 24;

export const PLAYLIST = {
  clip: { x: 14, y: 378 + DY, w: 358, h: 220 },
  firstRowY: 380 + DY,
  rowHeight: 18,
  viewHeight: 216,
  textX: 20,
  durationX: 366,
  scrollTrack: { x: 375, y: 380 + DY, w: 9, h: 216 },
  scrollHit: { x: 373, y: 378 + DY, w: 13, h: 220 },
  scrollInner: { x: 376, y: 381 + DY, w: 7, h: 214 },
};

export const FOOTER = {
  countX: 22,
  totalX: 378,
  y: 622 + DY,
};

export const FONT_UI = 'Tahoma, Verdana, "Segoe UI", sans-serif';
export const FONT_LCD = 'Consolas, "Courier New", monospace';

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
