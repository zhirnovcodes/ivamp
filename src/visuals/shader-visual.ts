/**
 * Wrapper that turns a GLSL fragment shader from an outside library into an
 * Ivamp Visual. The shader source is used unmodified; the wrapper rewrites the
 * header for WebGL2, supplies the uniforms the shader expects and derives the
 * audio values from Ivamp's 16-band spectrum.
 *
 * Dialects:
 *  - 'acidcam'   lostjared/shaders (Acid Cam) style: `#version 330 core`, `in vec2 tc`,
 *                `out vec4 color`, uniforms time_f, iResolution (vec2), samp, amp_* …
 *                `samp` normally holds a webcam/video frame; here it is a generated
 *                pattern texture in the player's colours.
 *  - 'shadertoy' `void mainImage(out vec4 fragColor, in vec2 fragCoord)` with iTime,
 *                iResolution (vec3), iChannel0 = Shadertoy-style 512×2 audio texture
 *                (row 0 spectrum; row 1 waveform, which Ivamp doesn't have: flat 0.5).
 */
import type { ScreenSize, SpectrumData, Visual, VisualDefinition } from './types.ts';

export type ShaderDialect = 'acidcam' | 'shadertoy';

export interface ShaderEntry {
  id: string;
  name: string;
  author?: string;
  link?: string;
  license?: string;
  dialect: ShaderDialect;
  /** GLSL fragment source, as published. */
  source: string;
}

export function shaderVisual(entry: ShaderEntry): VisualDefinition {
  return {
    id: entry.id,
    name: entry.name,
    author: entry.author,
    link: entry.link,
    license: entry.license,
    create: (canvas) => new ShaderVisual(canvas, entry),
  };
}

// ------------------------------------------------------------------ pure helpers (unit tested)

const GLSL_PRELUDE = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';

const SHADERTOY_HEADER = `uniform vec3 iResolution;
uniform float iTime;
uniform float iTimeDelta;
uniform float iFrameRate;
uniform int iFrame;
uniform vec4 iMouse;
uniform vec4 iDate;
uniform float iSampleRate;
uniform vec3 iChannelResolution[4];
uniform sampler2D iChannel0;
uniform sampler2D iChannel1;
uniform sampler2D iChannel2;
uniform sampler2D iChannel3;
out vec4 ivampFragColor;
`;

const SHADERTOY_MAIN = `
void main() {
  ivampFragColor = vec4(0.0, 0.0, 0.0, 1.0);
  mainImage(ivampFragColor, gl_FragCoord.xy);
  ivampFragColor.a = 1.0;
}
`;

/** Rewrites a published fragment shader into a WebGL2 (GLSL ES 3.00) fragment shader. */
export function prepareFragment(source: string, dialect: ShaderDialect): string {
  // Drop any desktop `#version` line; the ES prelude replaces it.
  const body = source.replace(/^\s*#version[^\n]*\n/, '');
  if (dialect === 'shadertoy') return GLSL_PRELUDE + SHADERTOY_HEADER + '#line 1\n' + body + SHADERTOY_MAIN;
  return GLSL_PRELUDE + '#line 2\n' + body;
}

export interface AudioFeatures {
  /** Bass energy, bands below 300 Hz. 0…1 */
  low: number;
  /** Mid energy, 300 Hz – 3 kHz. 0…1 */
  mid: number;
  /** Treble energy, above 3 kHz. 0…1 */
  high: number;
  /** Overall energy. 0…1 */
  rms: number;
  /** Loudest band. 0…1 */
  peak: number;
  /** Centre frequency of the loudest band, Hz (0 when silent). */
  dominant: number;
}

/**
 * Band levels are dB-scaled (0 = −48 dB, 1 = 0 dB), so almost all music sits high
 * on that scale. Remove the bottom ~14 dB and square the rest so the shaders get
 * values that move with the music instead of sitting near their maximum.
 */
function shape(level: number): number {
  const x = Math.min(1, Math.max(0, (level - 0.3) / 0.7));
  return x * x;
}

export function audioFeatures(bands: ArrayLike<number>, freqs: readonly number[], playing: boolean): AudioFeatures {
  if (!playing || bands.length === 0) return { low: 0, mid: 0, high: 0, rms: 0, peak: 0, dominant: 0 };
  const sum = [0, 0, 0];
  const count = [0, 0, 0];
  let all = 0;
  let peak = 0;
  let peakIndex = -1;
  for (let i = 0; i < bands.length; i++) {
    const level = bands[i];
    const f = freqs[i] ?? 0;
    const group = f < 300 ? 0 : f < 3000 ? 1 : 2;
    sum[group] += level;
    count[group]++;
    all += level * level;
    if (level > peak) {
      peak = level;
      peakIndex = i;
    }
  }
  const mean = (g: number) => (count[g] ? sum[g] / count[g] : 0);
  return {
    low: shape(mean(0)),
    mid: shape(mean(1)),
    high: shape(mean(2)),
    rms: shape(Math.sqrt(all / bands.length)),
    peak: shape(peak),
    dominant: peak > 0 && peakIndex >= 0 ? (freqs[peakIndex] ?? 0) : 0,
  };
}

/** Shadertoy's spectrum row: 512 bins spread linearly over 0 … 22 050 Hz. */
export const AUDIO_TEX_WIDTH = 512;
const NYQUIST = 22050;

/** Fills `out` (length AUDIO_TEX_WIDTH, bytes) by interpolating the bands on a log-frequency axis. */
export function spectrumRow(bands: ArrayLike<number>, freqs: readonly number[], out: Uint8Array): Uint8Array {
  const n = Math.min(bands.length, freqs.length);
  if (n === 0) return out.fill(0);
  const logs = freqs.slice(0, n).map(Math.log2);
  let j = 0;
  for (let x = 0; x < out.length; x++) {
    const lf = Math.log2(((x + 0.5) / out.length) * NYQUIST);
    let v: number;
    if (lf <= logs[0]) v = bands[0];
    else if (lf >= logs[n - 1]) v = bands[n - 1];
    else {
      while (j < n - 2 && lf > logs[j + 1]) j++;
      const t = (lf - logs[j]) / (logs[j + 1] - logs[j]);
      v = bands[j] + (bands[j + 1] - bands[j]) * t;
    }
    out[x] = Math.round(Math.min(1, Math.max(0, v)) * 255);
  }
  return out;
}

// ------------------------------------------------------------------ WebGL2 visual

const VERTEX = `#version 300 es
in vec2 pos;
out vec2 tc;
void main() {
  tc = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const UNIT_PATTERN = 0;
const UNIT_AUDIO = 1;
const SMOOTH_TAU = 0.4; // s, for amp_smooth

interface UniformSlot {
  loc: WebGLUniformLocation;
  type: number;
}

class ShaderVisual implements Visual {
  private readonly canvas: HTMLCanvasElement;
  private readonly entry: ShaderEntry;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buffers: WebGLBuffer[] = [];
  private textures: WebGLTexture[] = [];
  private vao: WebGLVertexArrayObject | null = null;
  private uniforms = new Map<string, UniformSlot>();
  private audioTex: WebGLTexture | null = null;
  private readonly audioData = new Uint8Array(AUDIO_TEX_WIDTH * 2).fill(128);
  private screen: ScreenSize = { width: 1, height: 1, pixelRatio: 1 };
  private spectrum: SpectrumData | null = null;
  private raf = 0;
  private start = 0;
  private last = 0;
  private frameCount = 0;
  private smooth = 0;

  constructor(canvas: HTMLCanvasElement, entry: ShaderEntry) {
    this.canvas = canvas;
    this.entry = entry;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.init();
  }

  play(screen: ScreenSize, spectrum: SpectrumData): void {
    this.screen = screen;
    this.spectrum = spectrum;
    this.canvas.width = Math.max(1, Math.round(screen.width * screen.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(screen.height * screen.pixelRatio));
    if (!this.gl) {
      this.drawUnavailable();
      return;
    }
    if (!this.raf) {
      this.start = this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
    this.render(this.last);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.spectrum = null;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    const gl = this.gl;
    if (!gl) return;
    for (const t of this.textures) gl.deleteTexture(t);
    for (const b of this.buffers) gl.deleteBuffer(b);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    // Browsers cap live WebGL contexts; the host makes a new canvas per visual, so free this one now.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }

  // ---------------------------------------------------------------- setup

  private init() {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false });
    if (!gl) return;
    this.gl = gl;

    const vs = this.compile(gl.VERTEX_SHADER, VERTEX);
    const fs = this.compile(gl.FRAGMENT_SHADER, prepareFragment(this.entry.source, this.entry.dialect));
    if (!vs || !fs) return;
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'pos');
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(`[ivamp] shader "${this.entry.id}" failed to link:\n${gl.getProgramInfoLog(program)}`);
      gl.deleteProgram(program);
      return;
    }
    this.program = program;

    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      const loc = info && gl.getUniformLocation(program, info.name);
      if (info && loc) this.uniforms.set(info.name.replace(/\[0\]$/, ''), { loc, type: info.type });
    }

    // Full-screen triangle
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer()!;
    this.buffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Unit 0: pattern texture (`samp`, iChannel1…3)
    const pattern = gl.createTexture()!;
    this.textures.push(pattern);
    gl.activeTexture(gl.TEXTURE0 + UNIT_PATTERN);
    gl.bindTexture(gl.TEXTURE_2D, pattern);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, makePattern());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    // Unit 1: Shadertoy-style audio texture (iChannel0)
    this.audioTex = gl.createTexture()!;
    this.textures.push(this.audioTex);
    gl.activeTexture(gl.TEXTURE0 + UNIT_AUDIO);
    gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, AUDIO_TEX_WIDTH, 2, 0, gl.RED, gl.UNSIGNED_BYTE, this.audioData);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.useProgram(program);
    this.set('samp', UNIT_PATTERN);
    this.set('iChannel0', UNIT_AUDIO);
    this.set('iChannel1', UNIT_PATTERN);
    this.set('iChannel2', UNIT_PATTERN);
    this.set('iChannel3', UNIT_PATTERN);
    this.set('iChannelResolution', AUDIO_TEX_WIDTH, 2, 1);
    this.set('iSampleRate', 44100);
    this.set('iMouse', 0, 0, 0, 0);
    this.set('time_speed', 1);
  }

  private compile(type: number, source: string): WebGLShader | null {
    const gl = this.gl!;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
    console.error(`[ivamp] shader "${this.entry.id}" failed to compile:\n${gl.getShaderInfoLog(sh)}`);
    gl.deleteShader(sh);
    return null;
  }

  /** Sets a uniform if the shader uses it; picks the call from the declared type. */
  private set(name: string, ...v: number[]) {
    const u = this.uniforms.get(name);
    const gl = this.gl;
    if (!u || !gl) return;
    switch (u.type) {
      case gl.FLOAT:
        return gl.uniform1f(u.loc, v[0] ?? 0);
      case gl.FLOAT_VEC2:
        return gl.uniform2f(u.loc, v[0] ?? 0, v[1] ?? 0);
      case gl.FLOAT_VEC3:
        return gl.uniform3f(u.loc, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
      case gl.FLOAT_VEC4:
        return gl.uniform4f(u.loc, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
      case gl.INT:
      case gl.BOOL:
      case gl.SAMPLER_2D:
        return gl.uniform1i(u.loc, Math.round(v[0] ?? 0));
    }
  }

  // ---------------------------------------------------------------- frame

  private frame = (now: number) => {
    this.render(now);
    this.raf = requestAnimationFrame(this.frame);
  };

  private render(now: number) {
    const gl = this.gl;
    const s = this.spectrum;
    if (!gl || !s) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    if (!this.program) {
      gl.clearColor(0.024, 0.063, 0.122, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }

    const a = audioFeatures(s.bands, s.frequencies, s.playing);
    this.smooth += (a.rms - this.smooth) * (1 - Math.exp(-dt / SMOOTH_TAU));
    const t = (now - this.start) / 1000;
    const d = new Date();

    gl.useProgram(this.program);
    // Shadertoy
    this.set('iTime', t);
    this.set('iTimeDelta', dt);
    this.set('iFrame', this.frameCount);
    this.set('iFrameRate', dt > 0 ? 1 / dt : 60);
    this.set('iResolution', w, h, 1);
    this.set('iDate', d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000);
    // Acid Cam
    this.set('time_f', t);
    this.set('amp', a.rms * 2.5);
    this.set('uamp', this.smooth * 2.5);
    this.set('amp_peak', a.peak);
    this.set('amp_rms', a.rms);
    this.set('amp_smooth', this.smooth);
    this.set('amp_low', a.low);
    this.set('amp_mid', a.mid);
    this.set('amp_high', a.high);
    this.set('iamp', a.dominant);

    if (this.uniforms.has('iChannel0') && this.audioTex) {
      spectrumRow(s.playing ? s.bands : new Float32Array(s.bands.length), s.frequencies, this.audioData.subarray(0, AUDIO_TEX_WIDTH));
      gl.activeTexture(gl.TEXTURE0 + UNIT_AUDIO);
      gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AUDIO_TEX_WIDTH, 1, gl.RED, gl.UNSIGNED_BYTE, this.audioData);
    }

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.frameCount++;
  }

  private drawUnavailable() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const { width, height, pixelRatio } = this.screen;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = '#06101f';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#6f9fd6';
    ctx.font = '11px Tahoma, Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WebGL2 not available', width / 2, height / 2);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.program = null;
  };
}

/**
 * Stand-in for the camera frame Acid Cam shaders expect in `samp`: a 512×512
 * pattern in the player's blues with neon accents. Drawn once per visual instance.
 */
function makePattern(): HTMLCanvasElement {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#06101f');
  bg.addColorStop(0.5, '#0f2547');
  bg.addColorStop(1, '#1a0f3a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Soft glowing blobs (deterministic positions)
  const blobs: Array<[number, number, number, string]> = [
    [0.22, 0.28, 0.32, '#1fb8ff'],
    [0.74, 0.22, 0.26, '#ff2fb4'],
    [0.62, 0.7, 0.34, '#4f8dff'],
    [0.18, 0.78, 0.22, '#19ff73'],
    [0.5, 0.48, 0.16, '#c9ecff'],
  ];
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y, r, col] of blobs) {
    const g = ctx.createRadialGradient(x * size, y * size, 0, x * size, y * size, r * size);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // Grid
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(160, 210, 255, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  // Concentric rings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  for (let r = 24; r < size * 0.7; r += 40) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return c;
}
