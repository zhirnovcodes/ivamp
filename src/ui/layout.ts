/**
 * Geometry of the player in logical pixels. Mirrors design/ivamp-frame.svg —
 * if you move something in the SVG, update it here too.
 */

export const WIDTH = 424;
export const HEIGHT = 714;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LCD = {
  stateIcon: { x: 36, y: 65 },
  time: { x: 58, y: 83 },
  duration: { x: 148, y: 83 },
  marqueeClip: { x: 28, y: 90, w: 368, h: 22 },
  marqueeX: 34,
  marqueeY: 107,
  marqueeWidth: 356,
};

/** Running line at the top of the LCD; the whole strip is a link. */
export const TICKER: Rect & { textY: number } = { x: 28, y: 45, w: 368, h: 14, textY: 55.5 };

export const SEEK = {
  hit: { x: 24, y: 117, w: 376, h: 24 },
  inner: { x: 25, y: 125, w: 374, h: 8 },
  thumb: { w: 28, h: 14, y: 122 },
};

export const VOLUME = {
  hit: { x: 258, y: 151, w: 146, h: 28 },
  inner: { x: 265, y: 162, w: 134, h: 6 },
  thumb: { w: 14, h: 18, y: 156 },
};

export type ButtonId = 'prev' | 'play' | 'pause' | 'stop' | 'next';

export const BUTTONS: Array<{ id: ButtonId; cx: number; cy: number; icon: string; label: string }> = [
  { id: 'prev', cx: 47, cy: 165, icon: 'M39 159 h3 v12 h-3 Z M53 159 L43 165 L53 171 Z', label: 'Previous track' },
  { id: 'play', cx: 87, cy: 165, icon: 'M82 157 L95 165 L82 173 Z', label: 'Play' },
  { id: 'pause', cx: 127, cy: 165, icon: 'M121 158 h4 v14 h-4 Z M129 158 h4 v14 h-4 Z', label: 'Pause' },
  { id: 'stop', cx: 167, cy: 165, icon: 'M161 159 h12 v12 h-12 Z', label: 'Stop' },
  { id: 'next', cx: 207, cy: 165, icon: 'M201 159 L211 165 L201 171 Z M212 159 h3 v12 h-3 Z', label: 'Next track' },
];
export const BUTTON_RADIUS = 17;
export const BUTTON_FACE_RADIUS = 15;

/** Inner rect of the visual screen; the active visual's canvas is placed exactly here. */
export const VISUAL_SCREEN: Rect & { radius: number } = { x: 36, y: 210, w: 352, h: 148, radius: 2 };

export type VisButtonId = 'info' | 'next' | 'auto' | 'fullscreen';

/**
 * Controls below the visual screen. `info` is the LCD label with the
 * preset's name and author, which opens the preset's source when it has one; `next`
 * jumps to the next random preset.
 */
export const VIS_BUTTONS: Array<{ id: VisButtonId; x: number; w: number; label: string }> = [
  { id: 'info', x: 34, w: 177, label: 'Open visual source' },
  { id: 'next', x: 221, w: 56, label: 'Next random visual' },
  { id: 'auto', x: 280, w: 72, label: 'Play random visuals (change every 5 seconds)' },
  { id: 'fullscreen', x: 364, w: 24, label: 'Fullscreen visual' },
];
export const VIS_BUTTON_Y = 372;
export const VIS_BUTTON_H = 16;
export const VIS_AUTO_LED = { cx: 290, cy: 380, r: 3 };
/** Text inside the `info` label. */
export const VIS_INFO = { x: 40, y: 383.5, w: 165 };

export const PLAYLIST = {
  clip: { x: 26, y: 438, w: 358, h: 166 },
  firstRowY: 440,
  rowHeight: 18,
  viewHeight: 162,
  textX: 32,
  durationX: 378,
  scrollTrack: { x: 387, y: 440, w: 9, h: 162 },
  scrollHit: { x: 385, y: 438, w: 13, h: 166 },
  scrollInner: { x: 388, y: 441, w: 7, h: 160 },
};

export const FOOTER = {
  countX: 34,
  totalX: 390,
  y: 629.5,
};

export type LinkId = 'bandcamp' | 'soundcloud' | 'spotify' | 'applemusic' | 'itunes' | 'youtubemusic' | 'youtube';

/** Links below the playlist: icon buttons (drawn in the SVG) that open the artist's pages in a new tab. */
export const LINKS: Array<Rect & { id: LinkId; radius: number; label: string; url: string }> = [
  { id: 'bandcamp', x: 28, y: 652, w: 38, h: 30, radius: 8, label: 'Bandcamp', url: 'https://iamv91.bandcamp.com/track/777exorcism' },
  { id: 'soundcloud', x: 72, y: 652, w: 38, h: 30, radius: 8, label: 'SoundCloud', url: 'https://soundcloud.com/epvwzpdyv3pt' },
  { id: 'spotify', x: 116, y: 652, w: 38, h: 30, radius: 8, label: 'Spotify', url: 'https://spotify.app.link/ELl4iBNpNXb?_p=c11029c39e057af1e51990fcefb4' },
  { id: 'applemusic', x: 160, y: 652, w: 38, h: 30, radius: 8, label: 'Apple Music', url: 'https://music.apple.com/us/album/777exorcism-single/1844213442' },
  { id: 'itunes', x: 204, y: 652, w: 38, h: 30, radius: 8, label: 'iTunes', url: 'https://music.apple.com/us/album/777exorcism-single/1844213442?ls=1&app=itunes' },
  { id: 'youtubemusic', x: 248, y: 652, w: 38, h: 30, radius: 8, label: 'YouTube Music', url: 'https://www.youtube.com/watch?v=1T66QohX6Wo&list=RD1T66QohX6Wo&start_radio=1' },
  { id: 'youtube', x: 302, y: 648, w: 94, h: 38, radius: 11, label: 'YouTube', url: 'https://www.youtube.com/@iamv91' },
];

export const FONT_UI = 'Tahoma, Verdana, "Segoe UI", sans-serif';
export const FONT_LCD = 'Consolas, "Courier New", monospace';

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
