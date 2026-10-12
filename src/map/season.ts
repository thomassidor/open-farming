// The seasons on the map. The aerial photo is a summer picture, so through the year it is graded
// (bare and grey in winter, fresh in spring, golden in late summer, brown in autumn), woods and
// shelterbelts change colour, and lying snow or a morning's rime whitens the land.
import type { Map as MLMap } from 'maplibre-gl';
import { mix } from '../assets';

/** Everything the season sets on the map; plain numbers and colours, so it can be compared and tested. */
export interface SeasonLook {
  /** `raster-saturation` of the photo, -1 to 1. */
  saturation: number;
  /** `raster-hue-rotate` in degrees; negative turns greens towards gold. */
  hue: number;
  /** `raster-contrast`, -1 to 1. */
  contrast: number;
  /** `raster-brightness-min`: lifting it greys the shadows. */
  brightMin: number;
  /** `raster-brightness-max`. */
  brightMax: number;
  /** A pale wash over all the land (snow, rime), 0 to 1. */
  wash: number;
  /** Snow on the open fields, 0 to 1. */
  fieldSnow: number;
  /** A tint over the woods: fresh green in spring, brown in autumn, bare and dark in winter. */
  woods: string;
  woodsOpacity: number;
  /** Ice on lakes and ponds, 0 to 1. */
  ice: number;
  /** Shelterbelt band and crown colours. */
  hedge: string;
  hedgeCrown: string;
}

type Key = Omit<SeasonLook, 'wash' | 'fieldSnow' | 'ice'> & { day: number };

// Keyframes by day of the year (1 = 1 January), between which the look is blended. 1 July is the photo as taken.
const BARE = '#4b4239';
const KEYS: Key[] = [
  { day: 15, saturation: -0.6, hue: -6, contrast: -0.1, brightMin: 0.04, brightMax: 0.94, woods: BARE, woodsOpacity: 0.42, hedge: '#463d2f', hedgeCrown: '#6b5f48' },
  { day: 70, saturation: -0.45, hue: -4, contrast: -0.07, brightMin: 0.03, brightMax: 0.96, woods: BARE, woodsOpacity: 0.36, hedge: '#4a4532', hedgeCrown: '#6f6a4a' },
  { day: 110, saturation: -0.15, hue: 2, contrast: 0, brightMin: 0, brightMax: 1, woods: '#9cc25a', woodsOpacity: 0.16, hedge: '#3a5226', hedgeCrown: '#7aa04a' },
  { day: 140, saturation: 0.18, hue: 5, contrast: 0.02, brightMin: 0, brightMax: 1, woods: '#8cc24a', woodsOpacity: 0.12, hedge: '#2f4f24', hedgeCrown: '#6a9a40' },
  { day: 182, saturation: 0, hue: 0, contrast: 0, brightMin: 0, brightMax: 1, woods: '#4e6b2e', woodsOpacity: 0, hedge: '#2f4f24', hedgeCrown: '#5f8a3e' },
  { day: 228, saturation: 0.05, hue: -12, contrast: 0.05, brightMin: 0, brightMax: 1, woods: '#6a6a2b', woodsOpacity: 0.1, hedge: '#3a4f24', hedgeCrown: '#7a8a3e' },
  { day: 290, saturation: -0.12, hue: -10, contrast: 0.03, brightMin: 0, brightMax: 0.98, woods: '#b0702a', woodsOpacity: 0.36, hedge: '#5a4a24', hedgeCrown: '#a07a3a' },
  { day: 322, saturation: -0.38, hue: -8, contrast: -0.05, brightMin: 0.02, brightMax: 0.96, woods: '#6b4a30', woodsOpacity: 0.38, hedge: '#4d4230', hedgeCrown: '#7a6440' },
  { day: 352, saturation: -0.55, hue: -6, contrast: -0.09, brightMin: 0.04, brightMax: 0.94, woods: BARE, woodsOpacity: 0.42, hedge: '#463d2f', hedgeCrown: '#6b5f48' },
];
const YEAR = 365;

/** How the land looks in high summer: the aerial photo as it is, with nothing over it. */
export const SUMMER_DAY = 182;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The two keyframes around `day` (wrapping over the new year) and how far between them it is. */
function around(day: number): [Key, Key, number] {
  const d = ((day % YEAR) + YEAR) % YEAR;
  for (let i = 0; i < KEYS.length; i++) {
    const a = KEYS[i];
    const b = KEYS[(i + 1) % KEYS.length];
    const span = (b.day - a.day + YEAR) % YEAR;
    const into = (d - a.day + YEAR) % YEAR;
    if (into <= span) return [a, b, span ? into / span : 0];
  }
  return [KEYS[0], KEYS[0], 0];
}

/**
 * The map's look on `day` of the year (fractional; 1 = 1 January), with `snow` lying (0–1),
 * `rime` from a frosty morning (0–1) and `ice` on the water (0–1).
 */
export function seasonLook(day: number, snow = 0, rime = 0, ice = 0): SeasonLook {
  const [a, b, t] = around(day);
  // Ease between keyframes, so the look turns smoothly rather than at each keyframe.
  const e = t * t * (3 - 2 * t);
  const n = (k: 'saturation' | 'hue' | 'contrast' | 'brightMin' | 'brightMax' | 'woodsOpacity') => lerp(a[k], b[k], e);
  const s = Math.min(1, Math.max(0, snow));
  const r = Math.min(1, Math.max(0, rime)) * (1 - s);
  return {
    // Snow drains the colour and lifts the shadows; what is left of the photo shows tracks, hedgerows and houses.
    saturation: lerp(n('saturation'), -0.85, s) - 0.25 * r,
    hue: lerp(n('hue'), 0, s),
    contrast: lerp(n('contrast'), 0.12, s),
    brightMin: lerp(n('brightMin'), 0.16, s) + 0.06 * r,
    brightMax: lerp(n('brightMax'), 1, s),
    wash: 0.22 * s + 0.16 * r,
    fieldSnow: 0.7 * s + 0.32 * r,
    // In snow the woods stand out dark against the white fields, as on a real winter photo.
    woods: mix(mix(a.woods, b.woods, e), BARE, s),
    woodsOpacity: lerp(n('woodsOpacity'), 0.5, s),
    ice: Math.min(1, Math.max(0, ice)),
    hedge: mix(mix(a.hedge, b.hedge, e), '#3b342b', s),
    hedgeCrown: mix(mix(a.hedgeCrown, b.hedgeCrown, e), '#d9dde0', 0.6 * s),
  };
}

/**
 * Rime on a frosty morning, 0 to 1: white at dawn, burnt off by late morning. `hour` is the hour
 * of the day, fractional.
 */
export function rimeAt(frost: boolean, hour: number): number {
  if (!frost) return 0;
  if (hour < 8) return 1;
  return Math.max(0, (11.5 - hour) / 3.5);
}

/** Layers the season adds above the imagery; see `addSeasonLayers`. */
export const SEASON_LAYERS = ['season-wash', 'season-woods', 'season-ice', 'season-fields', 'season-farm'];

const WORLD = { type: 'Polygon' as const, coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] };

/**
 * The season's layers. A wash over all the land, tints on the woods and water and snow on the
 * fields go just above the photo, under the dimming beyond the round map (`groundBefore`). Snow
 * on the farms' own crops (`farm` source) goes above them but below the field outlines
 * (`farmBefore`), so the farm stays readable. Sources `woods`, `water`, `fields` and `farm` are
 * added by MapView.
 */
export function addSeasonLayers(m: MLMap, groundBefore: string, farmBefore: string) {
  const now = { duration: 0, delay: 0 };
  m.addSource('season-wash', { type: 'geojson', data: WORLD });
  const fill = (id: string, source: string, paint: Record<string, unknown>, before: string) =>
    m.addLayer({ id, type: 'fill', source, layout: { visibility: 'none' }, paint: { 'fill-antialias': false, 'fill-opacity': 0, 'fill-opacity-transition': now, ...paint } as any }, before);
  fill('season-wash', 'season-wash', { 'fill-color': '#eef2f5' }, groundBefore);
  fill('season-fields', 'fields', { 'fill-pattern': 'snow-cover' }, groundBefore);
  fill('season-woods', 'woods', { 'fill-color': BARE, 'fill-color-transition': now }, groundBefore);
  fill('season-ice', 'water', { 'fill-color': '#d7e3ea' }, groundBefore);
  fill('season-farm', 'farm', { 'fill-pattern': 'snow-cover' }, farmBefore);
}

const applied = new WeakMap<MLMap, string>();
/** Each paint and layout value as last sent, per map, so only those that changed are sent. */
const sentValues = new WeakMap<MLMap, Map<string, unknown>>();

/** A season layer shows above this opacity and hides below the lower one; the gap stops it flickering on and off. */
const SHOW_ABOVE = 0.02;
const HIDE_BELOW = 0.005;

/**
 * Show `look` on the map. Cheap to call every frame: nothing is sent unless it has changed, and
 * then only the values that did. A layer is shown or hidden only when it crosses the thresholds,
 * since MapLibre reloads a layer's whole source when its visibility changes.
 */
export function setSeason(m: MLMap, look: SeasonLook) {
  const r = (v: number, k = 100) => Math.round(v * k) / k;
  const key = JSON.stringify(look, (_, v) => (typeof v === 'number' ? r(v) : v));
  if (applied.get(m) === key) return;
  applied.set(m, key);
  let sent = sentValues.get(m);
  if (!sent) sentValues.set(m, (sent = new Map()));
  const paint = (id: string, prop: string, v: unknown) => {
    const k = `${id}|${prop}`;
    if (sent.get(k) === v || !m.getLayer(id)) return;
    sent.set(k, v);
    m.setPaintProperty(id, prop as any, v);
  };
  paint('imagery', 'raster-saturation', r(look.saturation));
  paint('imagery', 'raster-hue-rotate', r(look.hue, 10));
  paint('imagery', 'raster-contrast', r(look.contrast));
  paint('imagery', 'raster-brightness-min', r(look.brightMin));
  paint('imagery', 'raster-brightness-max', r(look.brightMax));
  const opacity = (id: string, v: number) => {
    if (!m.getLayer(id)) return;
    const k = `${id}|visibility`;
    const shown = sent.get(k) === 'visible';
    const want = v > (shown ? HIDE_BELOW : SHOW_ABOVE) ? 'visible' : 'none';
    if (want !== (sent.get(k) ?? 'none')) {
      sent.set(k, want);
      m.setLayoutProperty(id, 'visibility', want);
    }
    paint(id, 'fill-opacity', r(v));
  };
  opacity('season-wash', look.wash);
  opacity('season-fields', look.fieldSnow);
  opacity('season-farm', look.fieldSnow);
  opacity('season-woods', look.woodsOpacity);
  opacity('season-ice', 0.75 * look.ice);
  paint('season-woods', 'fill-color', look.woods);
  paint('hedges', 'line-color', look.hedge);
  paint('hedges-crown', 'line-color', look.hedgeCrown);
}

/** Forget what the imagery was last sent, so the next `setSeason` grades the re-added imagery layer. */
export function resetSeason(m: MLMap) {
  applied.delete(m);
  // Only the imagery layer is new; the season's own layers keep what they were sent.
  const sent = sentValues.get(m);
  if (sent) for (const k of [...sent.keys()]) if (k.startsWith('imagery|')) sent.delete(k);
}
