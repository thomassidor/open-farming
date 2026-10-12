// Draws the map's images off the main thread (see `mapImagesReady`): the procedural textures and
// sprites take over a second to draw, which would otherwise hold up the page as the map loads.
import { offscreenImage } from './index';

self.onmessage = (e: MessageEvent<{ ids: string[] }>) => {
  try {
    const images = e.data.ids.map((id) => {
      const img = offscreenImage(id);
      return [id, img.width, img.height, img.data.buffer] as [string, number, number, ArrayBuffer];
    });
    (self as unknown as Worker).postMessage({ images }, images.map((i) => i[3]));
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: String((err as Error)?.message ?? err) });
  }
};
