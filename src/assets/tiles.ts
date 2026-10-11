// Seamless texture tiles with crop rows at an angle.
//
// Rows run along small integer vectors, so the whole family of row lines maps onto itself
// when shifted by one tile in x or y: a rotated stripe pattern that still tiles exactly.
// Motifs are snapped onto those rows and drawn wrapped round the tile edges, so nothing is
// cut off at a seam.
import { hash, type Ctx } from './draw';

/** Side of a texture tile in CSS px. */
export const PATTERN_PX = 48;

/** Row directions (screen x right, y down): roughly 0°, 27°, 45°, 63°, 90°, 117°, 135° and 153°. */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [2, 1],
  [1, 1],
  [1, 2],
  [0, 1],
  [-1, 2],
  [-1, 1],
  [-2, 1],
];

/** Rows of one texture: their direction and spacing. */
export interface Frame {
  /** Row direction in radians, clockwise from screen east. */
  angle: number;
  /** Distance between rows in px. */
  gap: number;
  /** Rows per repeat: anything that varies by row must repeat every `period` rows to tile. */
  period: number;
  /** Unit vector along the rows. */
  ux: number;
  uy: number;
  /** Unit normal to the rows. */
  nx: number;
  ny: number;
}

/** Rows along `DIRS[dir]`, as near `target` px apart as tiling allows. */
export function rowFrame(dir: number, target: number): Frame {
  const [a, b] = DIRS[dir];
  const len = Math.hypot(a, b);
  // A gap of S / (m·len) makes one tile's shift move the rows by a whole number (a·m or b·m) of rows.
  const m = Math.max(1, Math.round(PATTERN_PX / (target * len)));
  return { angle: Math.atan2(b, a), gap: PATTERN_PX / (m * len), period: m, ux: a / len, uy: b / len, nx: -b / len, ny: a / len };
}

const mod = (k: number, m: number) => ((k % m) + m) % m;

/**
 * Call `fn` for every row line that touches the tile (plus `margin` px), with the context
 * rotated so rows run along x: the row is the line y = `v`, from x = `u0` to `u1`.
 * `row` is the row's place in the repeat (0 … period − 1).
 */
export function eachRow(g: Ctx, f: Frame, margin: number, fn: (v: number, row: number, u0: number, u1: number) => void) {
  const S = PATTERN_PX;
  const us: number[] = [], vs: number[] = [];
  for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S]]) {
    us.push(f.ux * x + f.uy * y);
    vs.push(f.nx * x + f.ny * y);
  }
  const u0 = Math.min(...us) - margin, u1 = Math.max(...us) + margin;
  const k0 = Math.floor((Math.min(...vs) - margin) / f.gap), k1 = Math.ceil((Math.max(...vs) + margin) / f.gap);
  g.save();
  g.rotate(f.angle);
  for (let k = k0; k <= k1; k++) fn(k * f.gap, mod(k, f.period), u0, u1);
  g.restore();
}

/** A place for a motif: tile position, row in the repeat, and a random 0..1 value of its own. */
export interface Spot {
  x: number;
  y: number;
  row: number;
  r: number;
}

/**
 * Evenly spread spots, one per cell of a `cells`×`cells` grid, each moved onto its nearest row.
 * `across` (0..1 of a gap) lets them stray off the row line. Without a frame they stay where they fall.
 */
export function scatter(f: Frame | null, cells: number, seed: number, across = 0): Spot[] {
  const S = PATTERN_PX, c = S / cells;
  const out: Spot[] = [];
  let i = 0;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++, i++) {
      let x = (cx + hash(seed + i * 3)) * c, y = (cy + hash(seed + i * 3 + 1)) * c;
      const r = hash(seed + i * 3 + 2);
      let row = 0;
      if (f) {
        const v = f.nx * x + f.ny * y;
        const k = Math.round(v / f.gap);
        const dv = k * f.gap - v + (r - 0.5) * across * f.gap;
        x += dv * f.nx;
        y += dv * f.ny;
        row = mod(k, f.period);
      }
      out.push({ x, y, row, r });
    }
  }
  return out;
}

/** Draw a motif of radius `r` centred on (x, y), and again on the far side of any tile edge it crosses. */
export function wrapped(g: Ctx, x: number, y: number, r: number, draw: () => void) {
  const S = PATTERN_PX;
  for (const ox of [-S, 0, S]) {
    for (const oy of [-S, 0, S]) {
      const px = x + ox, py = y + oy;
      if (px + r < 0 || px - r > S || py + r < 0 || py - r > S) continue;
      g.save();
      g.translate(px, py);
      draw();
      g.restore();
    }
  }
}

/** Colour picker handed to a motif: the real colour, or the shadow colour on the shadow pass. */
export type Ink = (color: string) => string;

/**
 * Stamp a motif on every spot, turned to the rows, with a soft shadow to the south-east
 * (light from the north-west, like the buildings and machines).
 */
export function stamp(g: Ctx, f: Frame | null, spots: Spot[], r: number, draw: (s: Spot, ink: Ink) => void, shadow: string | null = 'rgba(35,22,8,0.3)') {
  const pass = (ink: Ink, dx: number, dy: number) => {
    for (const s of spots) {
      wrapped(g, s.x + dx, s.y + dy, r + 1, () => {
        if (f) g.rotate(f.angle);
        draw(s, ink);
      });
    }
  };
  if (shadow) pass(() => shadow, 0.6, 0.9);
  pass((c) => c, 0, 0);
}
