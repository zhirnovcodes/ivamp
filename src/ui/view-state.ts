import { BAND_COUNT } from '../shared/constants.ts';
import type { PlayState } from '../shared/protocol.ts';
import type { ButtonId, LinkId, VisButtonId } from './layout.ts';

export interface Track {
  id: string;
  url: string;
  /** Song name. */
  title: string;
  /** Author. */
  artist: string;
  /** Seconds, from the manifest. */
  duration: number;
}

/** "Author - Song name", as shown in the LCD and the playlist. */
export function trackLabel(t: Track): string {
  return t.artist ? `${t.artist} - ${t.title}` : t.title;
}

export type HitId =
  | { kind: 'button'; id: ButtonId }
  | { kind: 'seek' }
  | { kind: 'volume' }
  | { kind: 'row'; index: number }
  | { kind: 'scroll' }
  | { kind: 'random' }
  | { kind: 'vis'; id: VisButtonId }
  | { kind: 'link'; id: LinkId }
  | { kind: 'ticker' };

/** Running line at the top of the LCD. Empty link → plain text. */
export interface Ticker {
  text: string;
  link: string;
}

/** Everything the renderer needs to draw a frame. Owned by the controller. */
export interface ViewState {
  tracks: Track[];
  current: number;
  /** Tracks that failed to load: marked "ERROR LOADING", never tried again until the page is reloaded. */
  failed: Set<number>;
  /** Track being downloaded (marked "LOADING" in the playlist), -1 if none. */
  downloading: number;
  /** Random play order (toggle button left of the footer). */
  random: boolean;
  state: PlayState;
  /** Nothing is audible yet: the current track is being downloaded or opened. */
  loading: boolean;
  buffering: boolean;
  position: number;
  duration: number;
  bands: Float32Array;
  volume: number;
  /** Seconds shown while the seek thumb is dragged, otherwise null. */
  seekPreview: number | null;
  pressed: HitId | null;
  hover: HitId | null;
  /** Keyboard focus coming from the accessible DOM mirror. */
  focus: HitId | null;
  /** Playlist scroll offset in px. */
  scroll: number;
  /** PLAY RND toggle (lit LED on the visual panel). */
  visualAuto: boolean;
  /** HIDE VISUALS: the visual panel is closed. */
  visualsHidden: boolean;
  /** How far the panels have closed up over the visual screen, logical px (0 = open, COLLAPSE.cut = closed). Animated by the renderer. */
  collapse: number;
  /** Active visual, shown on the visual panel. Empty author/link → only the name is shown. */
  visual: { name: string; author: string; link: string };
  ticker: Ticker;
}

export function createViewState(): ViewState {
  return {
    tracks: [],
    current: 0,
    failed: new Set(),
    downloading: -1,
    random: false,
    state: 'stopped',
    loading: false,
    buffering: false,
    position: 0,
    duration: 0,
    bands: new Float32Array(BAND_COUNT),
    volume: 0.75,
    seekPreview: null,
    pressed: null,
    hover: null,
    focus: null,
    scroll: 0,
    visualAuto: false,
    visualsHidden: false,
    collapse: 0,
    visual: { name: '', author: '', link: '' },
    ticker: { text: '', link: '' },
  };
}

export function sameHit(a: HitId | null, b: HitId | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'button' && b.kind === 'button') return a.id === b.id;
  if (a.kind === 'row' && b.kind === 'row') return a.index === b.index;
  if (a.kind === 'vis' && b.kind === 'vis') return a.id === b.id;
  if (a.kind === 'link' && b.kind === 'link') return a.id === b.id;
  return true;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (h > 0 ? `${h}:` : '') + `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** Playlist-style length: "3:04", "1:02:03". */
export function formatLength(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function maxScroll(v: ViewState, rowHeight: number, viewHeight: number): number {
  return Math.max(0, v.tracks.length * rowHeight - viewHeight);
}
