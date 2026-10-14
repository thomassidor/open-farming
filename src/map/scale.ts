// Metres to screen pixels. MapLibre uses 512 px tiles, so at zoom z one CSS pixel covers
// mpp(z) metres. mpp halves every zoom level, so an exponential base-2 interpolation
// between two zoom stops follows it exactly: sizes built here stay true between stops.

/** A MapLibre expression, or a plain number where one is allowed. */
export type Expr = number | unknown[];

/** Metres per CSS pixel at zoom `z` and latitude `lat`. */
export function mpp(z: number, lat: number): number {
  return (78271.52 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

/** A size multiplier per zoom: `[zoom, boost]`, where boost 1 is true size. */
export type Stops = readonly (readonly [number, number])[];

/** True size at every zoom: one stop at each end of the map's zoom range is enough. */
export const TRUE_SIZE: Stops = [
  [10, 1],
  [24, 1],
];
/** Farm sprites (animals, machines): boosted when zoomed out so they stay visible. */
export const SPRITE_BOOST: Stops = [
  [13, 14],
  [15, 7],
  [17, 3],
  [19, 1.5],
  [22, 1],
];
/** Leaping fish: about the same size on screen at every zoom, so one can be caught when zoomed out. */
export const FISH_BOOST: Stops = [
  [13, 70],
  [15, 18],
  [17, 5],
  [19, 1.3],
  [22, 1],
];
/** Cars: a milder boost, so they read as traffic rather than blobs when zoomed out. */
export const CAR_BOOST: Stops = [
  [13, 8],
  [15, 4],
  [17, 2],
  [19, 1.3],
  [22, 1],
];
/** Shelterbelts: a few metres wide, boosted when zoomed out so the farm's hedges still show. */
export const HEDGE_BOOST: Stops = [
  [13, 5],
  [15, 3],
  [17, 1.6],
  [19, 1],
  [22, 1],
];
/** Night lights: a little larger when zoomed out, so towns still twinkle. */
export const LIGHT_BOOST: Stops = [
  [11, 4],
  [15, 1.3],
  [18, 1],
  [22, 1],
];

/**
 * A zoom expression for `metres` (a number or a data expression) in screen pixels, times
 * each stop's boost. `minPx` keeps the first (most zoomed-out) stop from vanishing.
 * Used for icon sizes (with metres per sprite px) as well as line widths and radii.
 */
export function metresExpr(lat: number, metres: Expr, stops: Stops = TRUE_SIZE, minPx?: number): unknown[] {
  const out: unknown[] = ['interpolate', ['exponential', 2], ['zoom']];
  stops.forEach(([z, boost], i) => {
    let px: Expr = typeof metres === 'number' ? (metres * boost) / mpp(z, lat) : ['*', metres, boost / mpp(z, lat)];
    if (i === 0 && minPx !== undefined) px = typeof px === 'number' ? Math.max(minPx, px) : ['max', minPx, px];
    out.push(z, px);
  });
  return out;
}
