import { SHADER_VISUALS } from './shader-library.ts';
import { spectrumBars } from './spectrum-bars.ts';
import type { VisualDefinition } from './types.ts';

/**
 * All visuals, in PREV/NEXT order. Shader visuals come from shader-library.ts.
 * The first entry is the default.
 */
export const VISUALS: VisualDefinition[] = [spectrumBars, ...SHADER_VISUALS];
