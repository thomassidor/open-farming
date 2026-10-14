// The sea around a region: a coarse grid of sea and land cells, baked from OpenStreetMap's
// coastline (`scripts/sea.ts`). Lakes and ponds are never coastline, so they aren't sea; fjords are.
import { metresPerDeg, type XY } from './local';

/** The sea as baked into a region file: a grid of `cellM` cells from the north-west corner, run-length encoded. */
export interface SeaFile {
  cellM: number;
  /** `[west, north]` corner of the grid. */
  origin: [number, number];
  cols: number;
  rows: number;
  /** Lengths of alternating land and sea runs over the cells row by row from the north, starting with land. */
  runs: number[];
}

/** The sea, decoded: `cells[r * cols + c]` is 1 for sea. Row 0 is the northernmost. */
export interface SeaMask {
  cellM: number;
  origin: [number, number];
  cols: number;
  rows: number;
  /** Metres per degree of longitude and latitude at the grid's latitude. */
  kx: number;
  ky: number;
  cells: Uint8Array;
}

/** Decode a baked sea, or null when the region has none. */
export function decodeSea(file: SeaFile | undefined | null): SeaMask | null {
  if (!file) return null;
  const cells = new Uint8Array(file.cols * file.rows);
  let i = 0;
  let sea = false;
  for (const n of file.runs) {
    if (sea) cells.fill(1, i, i + n);
    i += n;
    sea = !sea;
  }
  if (!cells.includes(1)) return null;
  const [kx, ky] = metresPerDeg(file.origin[1]);
  return { cellM: file.cellM, origin: file.origin, cols: file.cols, rows: file.rows, kx, ky, cells };
}

/** The cell `[col, row]` that `[lon, lat]` falls in (it may lie off the grid). */
export function cellAt(m: SeaMask, [lon, lat]: number[]): XY {
  return [Math.floor(((lon - m.origin[0]) * m.kx) / m.cellM), Math.floor(((m.origin[1] - lat) * m.ky) / m.cellM)];
}

/** Whether `[lon, lat]` is on the sea. Off the grid counts as land. */
export function isSea(m: SeaMask, p: number[]): boolean {
  const [c, r] = cellAt(m, p);
  return c >= 0 && r >= 0 && c < m.cols && r < m.rows && m.cells[r * m.cols + c] === 1;
}

/** `[lon, lat]` at `[fx, fy]` (0–1) across cell `i`. */
export function cellPoint(m: SeaMask, i: number, fx = 0.5, fy = 0.5): XY {
  const c = i % m.cols, r = Math.floor(i / m.cols);
  return [m.origin[0] + ((c + fx) * m.cellM) / m.kx, m.origin[1] - ((r + fy) * m.cellM) / m.ky];
}

/**
 * Indexes of the sea cells at least `minShoreM` from land (and from the grid's edge, which may be
 * land beyond), measured in steps between cell centres: open water for boats and jumping fish.
 */
export function openSeaCells(m: SeaMask, minShoreM: number): number[] {
  const { cols, rows, cells } = m;
  const need = Math.ceil(minShoreM / m.cellM);
  // Steps to the nearest land cell, by a breadth-first walk out from all land and the border.
  const dist = new Int32Array(cols * rows).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    if (!cells[i] || c === 0 || r === 0 || c === cols - 1 || r === rows - 1) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    if (dist[i] >= need) break;
    const c = i % cols;
    for (const j of [i - cols, i + cols, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1]) {
      if (j >= 0 && j < dist.length && dist[j] < 0) {
        dist[j] = dist[i] + 1;
        queue.push(j);
      }
    }
  }
  const out: number[] = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] && (dist[i] < 0 || dist[i] >= need)) out.push(i);
  return out;
}

/**
 * Bake the sea in the box `[w, s, e, n]` from coastline ways (`[lon, lat]` lines). OpenStreetMap
 * draws coastline with the land on its left, so each stretch of cells walled off by the coastline
 * is sea when it lies to the right of its nearest coastline. Returns null when there is no sea.
 * Pass coastline from well past the box, so the nearest coastline to every cell is among them.
 */
export function bakeSea(coastlines: number[][][], [w, s, e, n]: [number, number, number, number], cellM: number): SeaFile | null {
  const [kx, ky] = metresPerDeg(n);
  const cols = Math.ceil(((e - w) * kx) / cellM), rows = Math.ceil(((n - s) * ky) / cellM);
  // Local metres east and north of the north-west corner (north up, so "left of the line" keeps its meaning).
  const lines = coastlines.map((l) => l.map(([lon, lat]): XY => [(lon - w) * kx, (lat - n) * ky]));
  const centre = (i: number): XY => [((i % cols) + 0.5) * cellM, -(Math.floor(i / cols) + 0.5) * cellM];

  // Cells the coastline passes through wall the rest off into stretches of land or sea.
  const shore = new Uint8Array(cols * rows);
  for (const l of lines) {
    for (let k = 1; k < l.length; k++) {
      const [x0, y0] = l[k - 1], [x1, y1] = l[k];
      const steps = Math.max(1, Math.ceil((Math.hypot(x1 - x0, y1 - y0) / cellM) * 3));
      for (let t = 0; t <= steps; t++) {
        const c = Math.floor((x0 + ((x1 - x0) * t) / steps) / cellM), r = Math.floor(-(y0 + ((y1 - y0) * t) / steps) / cellM);
        if (c >= 0 && r >= 0 && c < cols && r < rows) shore[r * cols + c] = 1;
      }
    }
  }

  const cells = new Uint8Array(cols * rows);
  const seen = new Uint8Array(cols * rows);
  for (let start = 0; start < cells.length; start++) {
    if (seen[start] || shore[start]) continue;
    // One walled-off stretch, flooded four ways so it never slips through a diagonal of shore cells.
    const part = [start];
    seen[start] = 1;
    for (let q = 0; q < part.length; q++) {
      const i = part[q], c = i % cols;
      for (const j of [i - cols, i + cols, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1]) {
        if (j >= 0 && j < cells.length && !seen[j] && !shore[j]) {
          seen[j] = 1;
          part.push(j);
        }
      }
    }
    if (!lines.length) continue;
    // A vote of a few cells spread through the stretch: one cell nearest a coastline corner can be misjudged.
    const samples = Math.min(part.length, 15);
    let votes = 0;
    for (let k = 0; k < samples; k++) votes += seaSide(lines, centre(part[Math.floor((k * part.length) / samples)])) ? 1 : -1;
    if (votes > 0) for (const i of part) cells[i] = 1;
  }
  if (!cells.includes(1)) return null;

  const runs: number[] = [];
  let sea = 0, len = 0;
  for (const v of cells) {
    if (v === sea) len++;
    else {
      runs.push(len);
      sea = v;
      len = 1;
    }
  }
  runs.push(len);
  return { cellM, origin: [w, n], cols, rows, runs };
}

/** Whether `p` lies to the right of its nearest coastline segment, the sea side. */
export function seaSide(lines: XY[][], [px, py]: XY): boolean {
  // When the nearest point is a corner shared by several segments, each of them has a say.
  let best = Infinity, side = 0;
  for (const l of lines) {
    for (let k = 1; k < l.length; k++) {
      const [ax, ay] = l[k - 1], [bx, by] = l[k];
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (len * len)));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > best + 1e-6) continue;
      const cross = (dx * (py - ay) - dy * (px - ax)) / len;
      if (d < best - 1e-6) side = 0;
      best = Math.min(best, d);
      side += cross;
    }
  }
  return side < 0;
}
