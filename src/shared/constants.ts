/** Centre frequencies (Hz) of the 16 spectrum bands. Must match the labels in design/ivamp-frame.svg. */
export const BAND_FREQS = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000, 20000] as const;
export const BAND_COUNT = BAND_FREQS.length;

/** Spectrum display range. */
export const DB_FLOOR = -48;
export const DB_CEIL = 0;

/** PCM chunk size sent from the decoder to the audio thread (samples per channel). */
export const CHUNK_FRAMES = 4096;

/** Audio-thread buffering targets, in seconds of audio. */
export const LOW_WATER_SEC = 1.5;
export const HIGH_WATER_SEC = 3;

/** Status ticks per second from the audio thread. */
export const TICK_HZ = 30;

/** FFT size used for the band analysis. */
export const FFT_SIZE = 4096;

/** A track download that receives no data for this long fails with "ERROR LOADING". Slow downloads are fine. */
export const LOAD_TIMEOUT_MS = 10_000;

/** Max MP3 file size accepted by the manifest and add-track scripts (decoder Worker holds the whole file). */
export const MAX_TRACK_BYTES = 16 * 1024 * 1024;
