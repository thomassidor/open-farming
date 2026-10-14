// The map's layers, bottom to top, with their paint and layout (see docs/map-rendering.md).
// Sources are added by MapView first; each layer here reads one of them.
import type { Map as MLMap } from 'maplibre-gl';
import { PUBLIC_ROADS } from '../geo/roadKinds';
import { BUILDING_PX_PER_M, CAR_GLOW, RIVAL_COLOURS } from '../assets';
import { SpriteLayer, StripLayer, type SpriteAtlas } from './sprites';
import type { LightLayer } from './lights';
import { addNightLayers } from './night';
import { addSeasonLayers } from './season';
import { OUTSIDE_DIM } from './outside';
import { CAR_BOOST, FISH_BOOST, HEDGE_BOOST, SPRITE_BOOST, metresExpr, type Stops } from './scale';
import { HEDGE } from '../sim/data';
import { DRIVE_WIDTH_M } from '../geo/farmstead';

/** How wide a grown shelterbelt is drawn: the strip it takes, in metres. */
const HEDGE_WIDTH_M = HEDGE.width;


/** Roads are drawn 6 m wide, but never thinner than half a pixel. */
const ROAD_STOPS: Stops = [
  [12, 1],
  [22, 1],
];
/** Worked strips: nearly opaque, so the crop under them barely shows. */
const WORK_OPACITY = 0.92;
/** Car sprites: 4.5 m long over 20 px. */
export const CAR_METRES_PER_PX = 4.5 / 20;
/** Fields over the start budget while choosing a home; the pick banner's swatch matches it. */
const OVER_BUDGET = '#d2352a';

/**
 * The moving sprites, drawn by custom WebGL layers (`sprites.ts`): cars with their night glow
 * underneath, and the farm's machines and animals. Cars are boosted less than farm sprites so
 * they read as traffic, not blobs, when zoomed out; machines sort above animals.
 */
export function spriteLayers(atlas: SpriteAtlas, lat: number) {
  const traffic = new SpriteLayer(
    'traffic',
    atlas,
    lat,
    [
      { icon: (p) => p.glow, metresPerPx: () => CAR_GLOW.metresPerPx, stops: CAR_BOOST },
      { icon: (p) => p.icon, metresPerPx: () => CAR_METRES_PER_PX, stops: CAR_BOOST },
    ],
    undefined,
    12.5,
  );
  // `k` is the sprite's metres per px (assetMetresPerPx).
  const entities = new SpriteLayer('entities', atlas, lat, [{ icon: (p) => p.icon, metresPerPx: (p) => p.k, stops: SPRITE_BOOST }], (p) => p.z ?? 0);
  const workTips = new StripLayer('work-tips', lat, WORK_OPACITY);
  // Dinghies on the bay, true size but boosted like the farm's sprites when zoomed out.
  const boats = new SpriteLayer('boats', atlas, lat, [{ icon: (p) => p.icon, metresPerPx: (p) => p.k, stops: SPRITE_BOOST }], undefined, 12.5);
  // Leaping fish over the rings where they broke the water; `k` grows and shrinks as they leap.
  const fish = new SpriteLayer('fish', atlas, lat, [
    { icon: (p) => p.splash, metresPerPx: (p) => p.k, stops: FISH_BOOST },
    { icon: (p) => p.icon, metresPerPx: (p) => p.k, stops: FISH_BOOST },
  ]);
  fish.setOpacity(0, 1);
  return { traffic, entities, workTips, boats, fish };
}

/** The custom layers `spriteLayers` makes. */
export type SpriteLayers = ReturnType<typeof spriteLayers>;

/** Add every layer above the imagery; `lat` is the region's latitude, for true-size scaling. */
/**
 * How strongly each field's edge is drawn: the selected, owned, hovered and neighbours' fields
 * always; every other field only when `always` (the "field outlines" setting, or choosing a home).
 */
export function fieldOutlineOpacity(always: boolean) {
  return [
    'case',
    ['boolean', ['feature-state', 'selected'], false],
    1,
    ['boolean', ['feature-state', 'owned'], false],
    0.95,
    ['boolean', ['feature-state', 'hover'], false],
    0.85,
    ['>=', ['coalesce', ['feature-state', 'rival'], -1], 0],
    0.8,
    always ? 0.32 : 0,
  ];
}

export function addLayers(m: MLMap, lat: number, sprites: SpriteLayers, lights: LightLayer) {
  m.addLayer({
    id: 'roads',
    type: 'line',
    source: 'roads',
    filter: ['in', ['get', 'kind'], ['literal', PUBLIC_ROADS]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#f5f1e6', 'line-opacity': 0.18, 'line-width': metresExpr(lat, 6, ROAD_STOPS, 0.5) as any },
  });
  // Boats sail under the dim, so out beyond the round map they are dimmed with the land and sea there.
  m.addLayer(sprites.boats);
  // Beyond the round map: dimmed, more so while choosing a home field (MapView.setPicking).
  m.addLayer({
    id: 'outside',
    type: 'fill',
    source: 'outside',
    paint: { 'fill-color': '#1d1a16', 'fill-opacity': OUTSIDE_DIM.play, 'fill-opacity-transition': { duration: 400, delay: 0 } },
  });
  m.addLayer({
    id: 'fields-hit',
    type: 'fill',
    source: 'fields',
    paint: {
      // While choosing a home, fields over the start budget are shaded red, which reads on any crop or soil colour.
      'fill-color': ['case', ['boolean', ['feature-state', 'over'], false], OVER_BUDGET, '#ffffff'],
      'fill-opacity': [
        'case',
        ['boolean', ['feature-state', 'over'], false],
        0.42,
        ['boolean', ['feature-state', 'hover'], false],
        0.12,
        0.01,
      ],
    },
  });
  m.addLayer({
    id: 'farm-fill',
    type: 'fill',
    source: 'farm',
    // Neighbours' crops a little fainter, so your own farm stands out.
    paint: { 'fill-pattern': ['get', 'pattern'], 'fill-opacity': ['case', ['get', 'rival'], 0.6, 0.82] },
  });
  m.addLayer({
    id: 'work',
    type: 'line',
    source: 'work',
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-opacity': WORK_OPACITY,
      // The strip's true width: `w` metres, whatever the zoom.
      'line-width': metresExpr(lat, ['get', 'w']) as any,
    },
  });
  m.addLayer(sprites.workTips);
  m.addLayer({
    id: 'fields-outline',
    type: 'line',
    source: 'fields',
    paint: {
      'line-color': [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        '#ffffff',
        ['boolean', ['feature-state', 'owned'], false],
        ['case', ['==', ['feature-state', 'tenure'], 'leased'], '#9fd4ff', '#ffd34d'],
        ['>=', ['coalesce', ['feature-state', 'rival'], -1], 0],
        ['to-color', ['at', ['max', 0, ['coalesce', ['feature-state', 'rival'], 0]], ['literal', RIVAL_COLOURS]]],
        '#ffffff',
      ],
      'line-opacity': fieldOutlineOpacity(false) as any,
      'line-width': [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        3,
        ['boolean', ['feature-state', 'owned'], false],
        2,
        ['boolean', ['feature-state', 'hover'], false],
        1.6,
        ['>=', ['coalesce', ['feature-state', 'rival'], -1], 0],
        1.4,
        0.8,
      ],
    },
  });
  // Shelterbelts: a dark band of hedge with a lighter, broken crown on top, wider as it grows.
  const hedgeWidth = (share: number) => metresExpr(lat, ['*', share * HEDGE_WIDTH_M, ['+', 0.35, ['*', 0.65, ['get', 'g']]]], HEDGE_BOOST, 1) as any;
  m.addLayer({
    id: 'hedges',
    type: 'line',
    source: 'hedges',
    layout: { 'line-join': 'round' },
    paint: { 'line-color': '#2f4f24', 'line-width': hedgeWidth(1), 'line-opacity': ['+', 0.55, ['*', 0.45, ['get', 'g']]] },
  });
  m.addLayer({
    id: 'hedges-crown',
    type: 'line',
    source: 'hedges',
    // Round dots along the band read as bushes.
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#5f8a3e', 'line-width': hedgeWidth(0.7), 'line-dasharray': [0.01, 1.4], 'line-opacity': ['*', 0.9, ['get', 'g']] },
  });
  m.addLayer({
    id: 'fences-casing',
    type: 'line',
    source: 'farm',
    filter: ['==', ['get', 'fenced'], true],
    paint: { 'line-color': '#3b2a1a', 'line-width': 4.5, 'line-opacity': 0.75 },
  });
  m.addLayer({
    id: 'fences',
    type: 'line',
    source: 'farm',
    filter: ['==', ['get', 'fenced'], true],
    paint: { 'line-color': '#e9d6b0', 'line-width': 2, 'line-dasharray': [3, 1] },
  });
  // The farmyard: a gravel yard and driveway, and the cobbled courtyard.
  m.addLayer({
    id: 'yard-gravel',
    type: 'fill',
    source: 'courtyards',
    filter: ['==', ['get', 'kind'], 'yard'],
    paint: { 'fill-pattern': 'p-gravel', 'fill-opacity': 0.95 },
  });
  // The driveway: a soft, darker verge under a gravel track with wheel ruts.
  m.addLayer({
    id: 'driveways-verge',
    type: 'line',
    source: 'driveways',
    // Square ends: a round cap would reach past the road's edge onto the tarmac.
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': '#8f845f', 'line-width': metresExpr(lat, DRIVE_WIDTH_M * 1.35, HEDGE_BOOST, 2) as any, 'line-opacity': 0.55, 'line-blur': 1 },
  });
  m.addLayer({
    id: 'driveways',
    type: 'line',
    source: 'driveways',
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-pattern': 'drive-gravel', 'line-width': metresExpr(lat, DRIVE_WIDTH_M, HEDGE_BOOST, 1.5) as any },
  });
  m.addLayer({
    id: 'courtyards',
    type: 'fill',
    source: 'courtyards',
    filter: ['==', ['get', 'kind'], 'cobbles'],
    paint: { 'fill-pattern': 'p-cobbles', 'fill-opacity': 0.95 },
  });
  m.addLayer({
    id: 'buildings-shadow',
    type: 'fill',
    source: 'farm-buildings',
    // Water points get none: a pond is a hole, and a trough is so small that a shadow offset by
    // fixed pixels comes out larger than it, and apart from it, when zoomed out.
    filter: ['!=', ['get', 'kind'], 'water'],
    paint: { 'fill-color': '#000', 'fill-opacity': 0.35, 'fill-translate': [4, 4] },
  });
  m.addLayer({
    id: 'buildings',
    type: 'symbol',
    source: 'farm-building-roofs',
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-rotate': ['get', 'rotate'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      // Roofs are detailed sprites drawn to scale: size = (metres per sprite px) / (metres per screen px).
      'icon-size': metresExpr(lat, 1 / BUILDING_PX_PER_M) as any,
    },
  });
  m.addLayer({
    id: 'ghost',
    type: 'fill',
    source: 'ghost',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: {
      'fill-color': ['case', ['get', 'ok'], '#5be37a', '#ff5a4f'],
      // Sides kept for wings are paler than what is being built.
      'fill-opacity': ['case', ['==', ['get', 'yard'], true], 0.15, ['==', ['get', 'slot'], true], 0.25, 0.55],
      'fill-outline-color': '#ffffff',
    },
  });
  m.addLayer({
    id: 'ghost-drive',
    type: 'line',
    source: 'ghost',
    filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': metresExpr(lat, DRIVE_WIDTH_M, HEDGE_BOOST, 1.5) as any, 'line-opacity': 0.75, 'line-dasharray': [2, 1] },
  });
  m.addLayer(sprites.traffic);
  // Markers keep a readable screen size at every zoom, standing upright with the tip on the spot.
  const markerLayout = {
    'icon-image': ['get', 'icon'],
    'icon-anchor': 'bottom',
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
    'icon-size': ['interpolate', ['linear'], ['zoom'], 12.5, 0.8, 16, 0.95, 19, 1.05],
  } as any;
  // Yards sit under the machines, so a tractor leaving one drives over its sign.
  m.addLayer({ id: 'yards', type: 'symbol', source: 'yards', layout: markerLayout });
  m.addLayer(sprites.entities);
  // Field signs (what a field needs) stand over the animals; a field with work ordered shows the waiting badge instead.
  m.addLayer({ id: 'signs', type: 'symbol', source: 'signs', layout: markerLayout });
  m.addLayer({ id: 'markers', type: 'symbol', source: 'markers', layout: markerLayout });
  // Fish leap over everything, so a click always finds them.
  m.addLayer(sprites.fish);

  addNightLayers(m, 'ghost', lights);
  addSeasonLayers(m, 'outside', 'fields-outline');
}
