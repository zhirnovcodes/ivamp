/**
 * Shader library: third-party fragment shaders run through the shader wrapper.
 * Sources are kept unmodified next to their licence in ./shaders/<author>/.
 *
 * To add one: drop the .glsl file (and its LICENSE) in ./shaders/<author>/, import
 * it with `?raw` and add an entry below. `author` and `link` are optional; without
 * them the panel shows just the name and the name is not clickable.
 */
import dispersionX from './shaders/lostjared/DispersionX_Audio.glsl?raw';
import fractalAudio from './shaders/lostjared/fractal_audio.glsl?raw';
import { shaderVisual, type ShaderEntry } from './shader-visual.ts';

export const SHADER_LIBRARY: ShaderEntry[] = [
  {
    id: 'lostjared-dispersionx-audio',
    name: 'DispersionX Audio',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/D/DispersionX_Audio.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: dispersionX,
  },
  {
    id: 'lostjared-fractal-audio',
    name: 'Fractal Audio',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/F/fractal_audio.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: fractalAudio,
  },
];

export const SHADER_VISUALS = SHADER_LIBRARY.map(shaderVisual);
