/**
 * Geometry of the player in logical pixels. Mirrors design/ivamp-frame.svg —
 * if you move something in the SVG, update it here too.
 *
 * The mobile layout (page opened with ?mobile=true) has a taller running line and
 * bigger visual controls; everything below them moves down. Its SVG counterpart is
 * the `data-m-*` attributes.
 */

export function isMobileUrl(search: string): boolean {
  return new URLSearchParams(search).get('mobile') === 'true';
}

export const MOBILE = typeof location !== 'undefined' && isMobileUrl(location.search);

/** How far things below the running line / below the visual controls move down. */
const DY_LCD = MOBILE ? 26 : 0;
const DY_LIST = MOBILE ? 44 : 0;
/** The mobile playlist is this much shorter; the footer and the links move up with its bottom edge. */
const LIST_CUT = MOBILE ? 30 : 0;
const DY_FOOT = DY_LIST - LIST_CUT;

export const WIDTH = 424;
export const HEIGHT = 742 + DY_FOOT;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LCD = {
  stateIcon: { x: 36, y: 65 + DY_LCD },
  time: { x: 58, y: 83 + DY_LCD },
  duration: { x: 148, y: 83 + DY_LCD },
  /** Right end of the LOADING label. */
  loading: { x: 390, y: 83 + DY_LCD },
  marqueeClip: { x: 28, y: 90 + DY_LCD, w: 368, h: 22 },
  marqueeX: 34,
  marqueeY: 107 + DY_LCD,
  marqueeWidth: 356,
};

/** Running line at the top of the LCD; the whole strip is a link. */
export const TICKER: Rect & { textY: number; fontSize: number; speed: number } = MOBILE
  ? { x: 28, y: 45, w: 368, h: 40, textY: 71.3, fontSize: 18, speed: 50 }
  : { x: 28, y: 45, w: 368, h: 14, textY: 55.5, fontSize: 10, speed: 30 };

export const SEEK = {
  hit: { x: 24, y: 117 + DY_LCD, w: 376, h: 24 },
  inner: { x: 25, y: 125 + DY_LCD, w: 374, h: 8 },
  thumb: { w: 28, h: 14, y: 122 + DY_LCD },
};

export const VOLUME = {
  hit: { x: 258, y: 151 + DY_LCD, w: 146, h: 28 },
  inner: { x: 265, y: 162 + DY_LCD, w: 134, h: 6 },
  thumb: { w: 14, h: 18, y: 156 + DY_LCD },
};

export type ButtonId = 'prev' | 'play' | 'pause' | 'stop' | 'next';

export const BUTTONS: Array<{ id: ButtonId; cx: number; cy: number; icon: string; label: string }> = [
  { id: 'prev', cx: 47, cy: 165 + DY_LCD, icon: 'M39 159 h3 v12 h-3 Z M53 159 L43 165 L53 171 Z', label: 'Previous track' },
  { id: 'play', cx: 87, cy: 165 + DY_LCD, icon: 'M82 157 L95 165 L82 173 Z', label: 'Play' },
  { id: 'pause', cx: 127, cy: 165 + DY_LCD, icon: 'M121 158 h4 v14 h-4 Z M129 158 h4 v14 h-4 Z', label: 'Pause' },
  { id: 'stop', cx: 167, cy: 165 + DY_LCD, icon: 'M161 159 h12 v12 h-12 Z', label: 'Stop' },
  { id: 'next', cx: 207, cy: 165 + DY_LCD, icon: 'M201 159 L211 165 L201 171 Z M212 159 h3 v12 h-3 Z', label: 'Next track' },
];
/** The `icon` paths are in desktop coordinates; move them down by this. */
export const BUTTON_ICON_DY = DY_LCD;
export const BUTTON_RADIUS = 17;
export const BUTTON_FACE_RADIUS = 15;

/** Inner rect of the visual screen; the active visual's canvas is placed exactly here. */
export const VISUAL_SCREEN: Rect & { radius: number } = { x: 36, y: MOBILE ? 274 : 238, w: 352, h: 148, radius: 2 };

export type VisButtonId = 'credit' | 'toggle' | 'info' | 'next' | 'auto' | 'fullscreen';

/**
 * Controls around the visual screen. `credit` is the LCD label above it, which opens the
 * site of the visuals' author, and `toggle` (HIDE / SHOW VISUALS) sits right of it; the rest
 * sit below the screen. `info` is the LCD label with the
 * preset's name and author, which opens the preset's source when it has one; `next`
 * jumps to the next random preset.
 */
export const VIS_BUTTONS: Array<Rect & { id: VisButtonId; label: string }> = [
  { id: 'credit', ...(MOBILE ? { x: 34, y: 234, w: 242, h: 28 } : { x: 34, y: 209, w: 250, h: 16 }), label: "Open the visuals author's site" },
  { id: 'toggle', ...(MOBILE ? { x: 282, y: 236, w: 108, h: 24 } : { x: 290, y: 209, w: 100, h: 16 }), label: 'Hide visuals' },
  { id: 'info', ...(MOBILE ? { x: 34, y: 434, w: 198, h: 28 } : { x: 34, y: 400, w: 177, h: 16 }), label: 'Open visual source' },
  { id: 'next', ...(MOBILE ? { x: 242, y: 436, w: 40, h: 24 } : { x: 221, y: 400, w: 56, h: 16 }), label: 'Next random visual' },
  {
    id: 'auto',
    ...(MOBILE ? { x: 286, y: 436, w: 56, h: 24 } : { x: 280, y: 400, w: 72, h: 16 }),
    label: `Play random visuals (change every ${MOBILE ? 20 : 10} seconds)`,
  },
  { id: 'fullscreen', ...(MOBILE ? { x: 352, y: 436, w: 36, h: 24 } : { x: 364, y: 400, w: 24, h: 16 }), label: 'Fullscreen visual' },
];
/** Extra touch area above and below the buttons (not the labels). */
export const VIS_HIT_PAD = MOBILE ? 8 : 0;
export const VIS_AUTO_LED = MOBILE ? { cx: 298, cy: 448, r: 4 } : { cx: 290, cy: 408, r: 3 };
/** Text inside the `info` label: a running line if `scroll`, else cut to fit. */
export const VIS_INFO = MOBILE ? { x: 42, y: 452.5, w: 182, fontSize: 13, scroll: true } : { x: 40, y: 411.5, w: 165, fontSize: 8.5, scroll: false };
/** Text inside the `credit` label. */
export const VIS_CREDIT = MOBILE ? { x: 42, y: 252.5, w: 226, fontSize: 13 } : { x: 40, y: 220.5, w: 238, fontSize: 8.5 };
/** Text inside the `toggle` button (centred). */
export const VIS_TOGGLE_TEXT = MOBILE ? { cx: 336, y: 252, fontSize: 10 } : { cx: 340, y: 220.5, fontSize: 8.5 };

/**
 * Visuals hidden: the player shows the frame above `top` (everything down to the credit row),
 * then the frame from `top + cut` on (the playlist panel), so the panels close up over the
 * visual screen. Both lines run through plain deck, where the two halves meet without a seam.
 */
export const COLLAPSE = MOBILE ? { top: 266, cut: 198 } : { top: 231, cut: 189 };

export const PLAYLIST = {
  clip: { x: 26, y: 466 + DY_LIST, w: 358, h: 166 - LIST_CUT },
  firstRowY: 468 + DY_LIST,
  rowHeight: 22,
  fontSize: 14,
  /** Text baseline within a row. */
  baseline: 16,
  viewHeight: 162 - LIST_CUT,
  textX: 32,
  durationX: 378,
  scrollTrack: { x: 387, y: 468 + DY_LIST, w: 9, h: 162 - LIST_CUT },
  scrollHit: { x: 385, y: 466 + DY_LIST, w: 13, h: 166 - LIST_CUT },
  scrollInner: { x: 388, y: 469 + DY_LIST, w: 7, h: 160 - LIST_CUT },
};

/** Random-order toggle, left of the footer. `hit` is taller than the button so it is easy to tap on phones. */
export const RANDOM = {
  hit: { x: 20, y: 636 + DY_FOOT, w: 51, h: 34 },
  face: { x: 26, y: 644 + DY_FOOT, w: 40, h: 18, radius: 5 },
  /** The icon paths are in desktop coordinates; move them down by this. */
  iconDy: DY_FOOT,
  lines: 'M36 649.5 h4 L49 656.5 h4 M36 656.5 h4 L49 649.5 h4',
  arrows: 'M52.5 646.7 L57 649.5 L52.5 652.3 Z M52.5 653.7 L57 656.5 L52.5 659.3 Z',
};

export const FOOTER = {
  countX: 84,
  totalX: 390,
  y: 657.5 + DY_FOOT,
};

export type LinkId = 'bandcamp' | 'soundcloud' | 'spotify' | 'applemusic' | 'itunes' | 'youtubemusic' | 'youtube';

/** Links below the playlist: icon buttons (drawn in the SVG) that open the artist's pages in a new tab. */
export const LINKS: Array<Rect & { id: LinkId; radius: number; label: string; url: string }> = [
  { id: 'bandcamp', x: 28, y: 680 + DY_FOOT, w: 38, h: 30, radius: 8, label: 'Bandcamp', url: 'https://iamv91.bandcamp.com/track/777exorcism' },
  { id: 'soundcloud', x: 72, y: 680 + DY_FOOT, w: 38, h: 30, radius: 8, label: 'SoundCloud', url: 'https://soundcloud.com/epvwzpdyv3pt' },
  { id: 'spotify', x: 116, y: 680 + DY_FOOT, w: 38, h: 30, radius: 8, label: 'Spotify', url: 'https://spotify.app.link/ELl4iBNpNXb?_p=c11029c39e057af1e51990fcefb4' },
  { id: 'applemusic', x: 160, y: 680 + DY_FOOT, w: 38, h: 30, radius: 8, label: 'Apple Music', url: 'https://music.apple.com/us/album/777exorcism-single/1844213442' },
  { id: 'itunes', x: 204, y: 680 + DY_FOOT, w: 38, h: 30, radius: 8, label: 'iTunes', url: 'https://music.apple.com/us/album/777exorcism-single/1844213442?ls=1&app=itunes' },
  { id: 'youtubemusic', x: 248, y: 680 + DY_FOOT, w: 38, h: 30, radius: 8, label: 'YouTube Music', url: 'https://www.youtube.com/watch?v=1T66QohX6Wo&list=RD1T66QohX6Wo&start_radio=1' },
  { id: 'youtube', x: 302, y: 676 + DY_FOOT, w: 94, h: 38, radius: 11, label: 'YouTube', url: 'https://www.youtube.com/@iamv91' },
];

export const FONT_UI = 'Tahoma, Verdana, "Segoe UI", sans-serif';
export const FONT_LCD = 'Consolas, "Courier New", monospace';

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
