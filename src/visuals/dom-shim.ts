/**
 * The few DOM pieces Butterchurn expects, for running it in a Worker.
 * Must be imported before Butterchurn.
 */

/** Stands in for `new Image()`: a canvas (which WebGL accepts as an image) that loads a base64 data URL set as `src`. */
function ImageShim() {
  const canvas = new OffscreenCanvas(1, 1) as OffscreenCanvas & { onload?: () => void };
  Object.defineProperty(canvas, 'src', {
    set(url: string) {
      const [, type, data] = /^data:([^;,]+);base64,(.*)$/s.exec(url)!;
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      createImageBitmap(new Blob([bytes], { type }))
        .then((bitmap) => {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          bitmap.close();
          canvas.onload?.();
        })
        .catch((e) => console.warn('[ivamp] visual texture failed to load', e));
    },
  });
  return canvas;
}

Object.assign(globalThis, {
  window: globalThis,
  Image: ImageShim,
  document: { createElement: () => new OffscreenCanvas(1, 1) }, // only ever asked for a canvas
});
