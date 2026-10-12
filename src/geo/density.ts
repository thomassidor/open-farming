import { metresPerDeg, type XY } from './local';

const CELL = 100; // metres
const RADIUS = 2; // cells either side, so roughly 250 m
const FULL = 130; // buildings within that radius for a spot to count as a town centre

/**
 * How built-up the area around a point is, from 0 (open country) to 1 (town centre),
 * by counting the real buildings within about 250 m. The grid spans the buildings
 * themselves, which reach past the region's bbox (the bake keeps OSM a little beyond the circle).
 */
export function buildingDensity(buildings: readonly { first: XY }[]) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const b of buildings) {
    const [x, y] = b.first;
    w = Math.min(w, x), s = Math.min(s, y), e = Math.max(e, x), n = Math.max(n, y);
  }
  if (!buildings.length) return () => 0;
  const [kx, ky] = metresPerDeg((s + n) / 2);
  const cols = Math.floor(((e - w) * kx) / CELL) + 1, rows = Math.floor(((n - s) * ky) / CELL) + 1;
  const grid = new Uint16Array(cols * rows);
  const cell = (p: number[]) => [Math.floor(((p[0] - w) * kx) / CELL), Math.floor(((p[1] - s) * ky) / CELL)];
  for (const b of buildings) {
    const [cx, cy] = cell(b.first);
    if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) grid[cy * cols + cx]++;
  }
  return (p: number[]): number => {
    const [cx, cy] = cell(p);
    let count = 0;
    for (let y = cy - RADIUS; y <= cy + RADIUS; y++)
      for (let x = cx - RADIUS; x <= cx + RADIUS; x++) if (x >= 0 && y >= 0 && x < cols && y < rows) count += grid[y * cols + x];
    return Math.min(1, count / FULL);
  };
}
