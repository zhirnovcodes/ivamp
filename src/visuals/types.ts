/**
 * Visual plug-in interface.
 *
 * A visual draws into the canvas it is created with: the small screen in the
 * player, or the fullscreen canvas. It owns its render loop between `play()` and
 * `stop()`, and may use any context type (WebGL2 for shader visuals, or 2D).
 * The host creates a fresh canvas for every visual instance.
 */

export interface ScreenSize {
  /** CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel: size the backing store as width × pixelRatio. */
  pixelRatio: number;
}

/**
 * Live spectrum data. The host updates this object in place (~30×/s, from the
 * audio thread's ticks), so a visual keeps the reference and reads it every frame.
 */
export interface SpectrumData {
  /** 16 band levels, 0…1 (0 = −48 dB, 1 = 0 dB). */
  readonly bands: Float32Array;
  /** Centre frequency of each band, Hz. */
  readonly frequencies: readonly number[];
  /** Playback position, seconds. */
  readonly position: number;
  readonly playing: boolean;
}

export interface Visual {
  /**
   * Start rendering at `screen` size, reading `spectrum` every frame.
   * Called again (without `stop()`) when the screen is resized.
   */
  play(screen: ScreenSize, spectrum: SpectrumData): void;
  /** Stop rendering and release GPU resources. The instance is not reused. */
  stop(): void;
}

export interface VisualDefinition {
  id: string;
  /** Shown on the visual panel (and to screen readers). */
  name: string;
  /** Shown next to the name on the visual panel. Optional. */
  author?: string;
  /** Source of the visual (e.g. the original shader). Clicking the name on the panel opens it. Optional. */
  link?: string;
  /** SPDX licence id of the visual's source, for reference. Optional. */
  license?: string;
  create(canvas: HTMLCanvasElement): Visual;
}
