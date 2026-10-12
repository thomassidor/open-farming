// Snow lying on a field, seen from above, as a seamless fill pattern.
import { circle, ellipse, hash, speckle, type Shape } from './draw';

export const SNOW_PX = 96;

/**
 * Bright snow with soft blue-grey drifts and a few specks of stubble or soil showing through.
 * Kept low in contrast, so the tile doesn't show its repeat across a whole field.
 */
export const snow: Shape = {
  w: SNOW_PX,
  h: SNOW_PX,
  draw(g) {
    g.fillStyle = '#f3f5f7';
    g.fillRect(0, 0, SNOW_PX, SNOW_PX);
    // Wind-blown drifts: long, faint shadows, drawn again a tile away so they wrap round the edges.
    for (let i = 0; i < 9; i++) {
      const x = hash(4001 + i * 3) * SNOW_PX;
      const y = hash(4002 + i * 3) * SNOW_PX;
      const rx = 16 + hash(4003 + i * 3) * 22;
      g.fillStyle = i % 3 ? 'rgba(196, 210, 224, 0.1)' : 'rgba(255, 255, 255, 0.35)';
      for (const dx of [-SNOW_PX, 0, SNOW_PX]) for (const dy of [-SNOW_PX, 0, SNOW_PX]) ellipse(g, x + dx, y + dy, rx, rx * 0.3, 0.35 + (hash(4004 + i * 3) - 0.5) * 0.6);
    }
    speckle(g, SNOW_PX, 'rgba(170, 182, 196, 0.35)', 60, 4101, 0.7);
    speckle(g, SNOW_PX, 'rgba(120, 110, 95, 0.28)', 14, 4301, 0.6);
    g.fillStyle = 'rgba(255, 255, 255, 0.7)';
    for (let i = 0; i < 20; i++) circle(g, hash(4501 + i * 2) * SNOW_PX, hash(4502 + i * 2) * SNOW_PX, 1.1);
  },
};
