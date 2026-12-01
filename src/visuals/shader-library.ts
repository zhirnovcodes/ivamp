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
import aurora from './shaders/lostjared/random_x_audio_aurora.glsl?raw';
import nebulaFlow from './shaders/lostjared/random_x_audio_nebula_flow.glsl?raw';
import freqRings from './shaders/lostjared/random_x_audio_freq_rings.glsl?raw';
import hexGrid from './shaders/lostjared/random_x_audio_hexgrid.glsl?raw';
import fractalBloom from './shaders/lostjared/random_x_audio_fractal_bloom.glsl?raw';
import blackholePull from './shaders/lostjared/random_x_audio_blackhole_pull.glsl?raw';
import warpTunnel from './shaders/lostjared/random_x_audio_warp_tunnel.glsl?raw';
import cycloneTwist from './shaders/lostjared/random_x_audio_cyclone_twist.glsl?raw';
import prismShatter from './shaders/lostjared/random_x_audio_prism_shatter.glsl?raw';
import crystalBreathe from './shaders/lostjared/random_x_audio_crystal_breathe.glsl?raw';
import spiralZoom from './shaders/lostjared/random_x_audio_spiral_zoom.glsl?raw';
import shockwave from './shaders/lostjared/random_x_audio_shockwave.glsl?raw';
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
  {
    id: 'lostjared-aurora',
    name: 'Aurora',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_aurora.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: aurora,
  },
  {
    id: 'lostjared-nebula-flow',
    name: 'Nebula Flow',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_nebula_flow.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: nebulaFlow,
  },
  {
    id: 'lostjared-freq-rings',
    name: 'Freq Rings',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_freq_rings.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: freqRings,
  },
  {
    id: 'lostjared-hexgrid',
    name: 'Hex Grid',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_hexgrid.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: hexGrid,
  },
  {
    id: 'lostjared-fractal-bloom',
    name: 'Fractal Bloom',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_fractal_bloom.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: fractalBloom,
  },
  {
    id: 'lostjared-blackhole-pull',
    name: 'Black Hole Pull',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_blackhole_pull.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: blackholePull,
  },
  {
    id: 'lostjared-warp-tunnel',
    name: 'Warp Tunnel',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_warp_tunnel.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: warpTunnel,
  },
  {
    id: 'lostjared-cyclone-twist',
    name: 'Cyclone Twist',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_cyclone_twist.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: cycloneTwist,
  },
  {
    id: 'lostjared-prism-shatter',
    name: 'Prism Shatter',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_prism_shatter.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: prismShatter,
  },
  {
    id: 'lostjared-crystal-breathe',
    name: 'Crystal Breathe',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_crystal_breathe.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: crystalBreathe,
  },
  {
    id: 'lostjared-spiral-zoom',
    name: 'Spiral Zoom',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_spiral_zoom.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: spiralZoom,
  },
  {
    id: 'lostjared-shockwave',
    name: 'Shockwave',
    author: 'Jared Bruni',
    link: 'https://github.com/lostjared/shaders/blob/main/R/random_x_audio_shockwave.glsl',
    license: 'MIT',
    dialect: 'acidcam',
    source: shockwave,
  },
];

export const SHADER_VISUALS = SHADER_LIBRARY.map(shaderVisual);
