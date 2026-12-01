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
import gemSpiral from './shaders/lostjared/gem-spiral-full-audio.glsl?raw';
import plasmaStorm from './shaders/lostjared/random_x_audio_plasma_storm.glsl?raw';
import bassTunnel from './shaders/lostjared/random_x_audio_bass_tunnel.glsl?raw';
import freqKaleidoscope from './shaders/lostjared/random_x_audio_freq_kaleidoscope.glsl?raw';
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
  {
    id: 'lostjared-gem-spiral-full-audio',
    name: 'Gem Spiral',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/G/gem-spiral-full-audio.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: gemSpiral,
  },
  {
    id: 'lostjared-plasma-storm',
    name: 'Plasma Storm',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_plasma_storm.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: plasmaStorm,
  },
  {
    id: 'lostjared-bass-tunnel',
    name: 'Bass Tunnel',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_bass_tunnel.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: bassTunnel,
  },
  {
    id: 'lostjared-freq-kaleidoscope',
    name: 'Freq Kaleidoscope',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_freq_kaleidoscope.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: freqKaleidoscope,
  },
];

export const SHADER_VISUALS = SHADER_LIBRARY.map(shaderVisual);
