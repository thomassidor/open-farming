// Where beehives stand on a field: in short rows round a spot, every hive inside the field and
// clear of its edge. The map draws them here, and the placement preview shows the same layout.
import type { Feature, Polygon } from 'geojson';
import { hash01 } from './hash';
import { metresPerDeg, type XY } from './local';
import { randomPointIn } from './placement';
import { insideRings } from './polygon';

/** Metres between hives along a row, and between rows. */
export const HIVE_GAP = 3.5;
export const HIVE_ROW_GAP = 5;
/** Metres a hive keeps from the field's edge (its hedge, fence or a pond). */
const EDGE = 2.5;
/** Rows are kept short: a row's length counts this much less than the depth of rows behind it. */
const ROW_STRETCH = 2.2;

/**
 * Spots for `count` hives in even rows centred on `centre` (about two and a half times as many
 * hives to a row as there are rows), in row order: north to south, west to east. Only spots inside the field
 * and clear of its edge are used: where the block would cross the edge, the hives that don't fit
 * take the nearest free spots instead. A field too small for them all gets as many as fit.
 */
export function hiveSpots(field: Feature<Polygon>, centre: XY, count: number): XY[] {
  if (count <= 0) return [];
  const rings = field.geometry.coordinates;
  const [kx, ky] = metresPerDeg(centre[1]);
  const rows = Math.ceil(Math.sqrt(count / 2.5));
  const perRow = Math.ceil(count / rows);
  // Cell (0, 0) is the block's north-west corner; the block is centred on `centre`.
  const ox = (perRow - 1) / 2, oy = (rows - 1) / 2;
  const at = (i: number, j: number): XY => [centre[0] + ((i - ox) * HIVE_GAP) / kx, centre[1] - ((j - oy) * HIVE_ROW_GAP) / ky];
  const clear = (p: XY) =>
    insideRings(p, rings) &&
    insideRings([p[0] + EDGE / kx, p[1]], rings) &&
    insideRings([p[0] - EDGE / kx, p[1]], rings) &&
    insideRings([p[0], p[1] + EDGE / ky], rings) &&
    insideRings([p[0], p[1] - EDGE / ky], rings);
  const inBlock = (i: number, j: number) => i >= 0 && i < perRow && j >= 0 && j < rows && j * perRow + i < count;
  // Search a little wider than the block, then much wider for a ragged or narrow field.
  const base = perRow + rows + 4;
  let found: { i: number; j: number; p: XY }[] = [];
  for (const n of [base, base * 3]) {
    const cells: { i: number; j: number; d: number }[] = [];
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        // The block's own cells first, then the rest by distance from the centre, rows kept short.
        const d = inBlock(i, j) ? -1 : ((i - ox) * HIVE_GAP) ** 2 + (ROW_STRETCH * (j - oy) * HIVE_ROW_GAP) ** 2;
        cells.push({ i, j, d });
      }
    }
    cells.sort((a, b) => a.d - b.d || a.j - b.j || a.i - b.i);
    found = [];
    for (const c of cells) {
      const p = at(c.i, c.j);
      if (clear(p)) found.push({ i: c.i, j: c.j, p });
      if (found.length === count) break;
    }
    if (found.length === count) break;
  }
  return found.sort((a, b) => a.j - b.j || a.i - b.i).map((c) => c.p);
}

/** Where hives nobody has set down stand: a spot in the field picked from the herd's id, so it stays put between visits. */
export function defaultHiveCentre(field: Feature<Polygon>, herdId: string): XY {
  let seed = 7;
  for (let i = 0; i < herdId.length; i++) seed = Math.imul(seed ^ herdId.charCodeAt(i), 16777619);
  let k = 0;
  return randomPointIn(field, () => hash01(seed + k++));
}
