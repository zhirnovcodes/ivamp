import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs so the demo works from any sub-path.
  base: './',
  worker: {
    // Both the decoder Worker and the AudioWorklet module are built as ES modules.
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
});
