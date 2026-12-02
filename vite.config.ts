import { defineConfig, type Plugin } from 'vite';

/**
 * Butterchurn gives every preset, and every wave and shape in it, arrays of 2^20 numbers: up to 40 MB
 * per preset change. Few equations use them, so the others get empty ones (the flags are set by
 * markMegabufs() in visual-engine.ts).
 */
const MEGABUFS = [
  ['this.gmegabuf', 'this.preset.usesGmegabuf'],
  ['this.mdVS.megabuf', 'this.preset.usesMegabuf'],
  ['mdVSWave.megabuf', 'wave.usesMegabuf'],
  ['mdVSShape.megabuf', 'shape.usesMegabuf'],
];

function butterchurnMemory(): Plugin {
  return {
    name: 'butterchurn-memory',
    transform(code, id) {
      if (!/butterchurn\/lib\/butterchurn\.js/.test(id)) return;
      for (const [target, flag] of MEGABUFS) {
        const parts = code.split(`${target} = new Array(1048576).fill(0)`);
        if (parts.length !== 2) this.error('Butterchurn has changed: check its megabuf allocations');
        code = parts.join(`${target} = ${flag} ? new Float64Array(1048576) : []`);
      }
      return { code, map: null };
    },
  };
}

export default defineConfig({
  // Relative asset URLs so the demo works from any sub-path.
  base: './',
  plugins: [butterchurnMemory()],
  worker: {
    // Both the decoder Worker and the AudioWorklet module are built as ES modules.
    format: 'es',
    plugins: () => [butterchurnMemory()],
  },
  // The dev server bundles dependencies separately.
  optimizeDeps: { rolldownOptions: { plugins: [butterchurnMemory()] } },
  build: {
    target: 'es2022',
  },
});
