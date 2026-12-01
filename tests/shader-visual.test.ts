import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIO_TEX_WIDTH, audioFeatures, prepareFragment, spectrumRow } from '../src/visuals/shader-visual.ts';
import { BAND_COUNT, BAND_FREQS } from '../src/shared/constants.ts';

const shaderDir = join(__dirname, '..', 'src', 'visuals', 'shaders', 'lostjared');

describe('prepareFragment', () => {
  it('swaps the desktop #version line for the WebGL2 prelude and keeps the body', () => {
    const src = readFileSync(join(shaderDir, 'DispersionX_Audio.glsl'), 'utf8');
    const out = prepareFragment(src, 'acidcam');
    expect(out.startsWith('#version 300 es\n')).toBe(true);
    expect(out).not.toContain('#version 330');
    expect(out).toContain('precision highp float;');
    expect(out).toContain('uniform float amp_low;');
    expect(out.match(/#version/g)).toHaveLength(1);
  });

  it('wraps a Shadertoy mainImage with uniforms and a main()', () => {
    const out = prepareFragment('void mainImage(out vec4 c, in vec2 f) { c = vec4(1.0); }', 'shadertoy');
    expect(out).toContain('uniform vec3 iResolution;');
    expect(out).toContain('uniform sampler2D iChannel0;');
    expect(out).toContain('mainImage(ivampFragColor, gl_FragCoord.xy);');
  });
});

describe('audioFeatures', () => {
  it('is all zero when not playing', () => {
    const f = audioFeatures(new Float32Array(BAND_COUNT).fill(1), BAND_FREQS, false);
    expect(f).toEqual({ low: 0, mid: 0, high: 0, rms: 0, peak: 0, dominant: 0 });
  });

  it('splits energy into low / mid / high and finds the loudest band', () => {
    const bands = new Float32Array(BAND_COUNT);
    BAND_FREQS.forEach((f, i) => (bands[i] = f < 300 ? 1 : 0.2));
    const f = audioFeatures(bands, BAND_FREQS, true);
    expect(f.low).toBe(1);
    expect(f.mid).toBe(0);
    expect(f.high).toBe(0);
    expect(f.peak).toBe(1);
    expect(f.dominant).toBe(25);
    expect(f.rms).toBeGreaterThan(0);
    expect(f.rms).toBeLessThan(1);
  });
});

describe('spectrumRow', () => {
  it('fills 512 bytes, interpolated between bands', () => {
    const bands = new Float32Array(BAND_COUNT);
    bands[BAND_COUNT - 1] = 1; // only the top band
    const row = spectrumRow(bands, BAND_FREQS, new Uint8Array(AUDIO_TEX_WIDTH));
    expect(row[0]).toBe(0);
    expect(row[AUDIO_TEX_WIDTH - 1]).toBe(255); // above 20 kHz → top band
    const mid = row[Math.round((18000 / 22050) * AUDIO_TEX_WIDTH)];
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(255);
  });
});
