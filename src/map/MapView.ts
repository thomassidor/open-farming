import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap, MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre finds its worker relative to its own module URL, which breaks under bundling.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { BUILDINGS, type BuildingType } from '../sim/data';
import { jobPhase } from '../sim/jobs';
import { landPrice } from '../sim/economy';
import type { FieldState, GameState, Herd } from '../sim/state';
import { fieldAngle, pathPoint, type FieldPath } from '../geo/fieldLanes';
import { dispatchFor, type Dispatch } from '../geo/dispatch';
import type { Polyline } from '../geo/roads';
import { buildingFootprint, footprint, randomPointIn, validatePlacement } from '../geo/placement';
import { numericId, type Region } from '../geo/region';
import { tileUrls, type ImageryProvider } from './imagery/providers';
import { Traffic } from './traffic';
import { addNightLayers, farmLights, houseLights, setDarkness, streetLamps } from './night';
import { buildingDensity } from '../geo/density';
import { BUILDING_PX_PER_M, CAR_GLOW, MAP_PIXEL_RATIO, RIVAL_COLOURS, WORK_COLOR, assetMetresPerPx, directedPattern, jobAsset, mapAssetIds, mapImage, patternDir, patternId } from '../assets';

maplibregl.setWorkerUrl(workerUrl);

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

export interface MapCallbacks {
  onFieldClick(fieldId: string | null): void;
  onFieldHover(fieldId: string | null, x: number, y: number): void;
  /** A spot was chosen in placement mode; `moving` is the id of the building being moved, if any. */
  onPlace(type: BuildingType, fieldId: string, lon: number, lat: number, rotation: number, moving: string | null): void;
  onPlaceError(msg: string): void;
  /** A map icon was clicked (a machine, animal, waiting badge or yard sign), or null for empty ground. */
  onPick(pick: MapPick | null, at: [number, number]): void;
}

/** What a clickable map icon stands for. Stored flat in feature properties, so MapLibre can carry it. */
export type MapPick =
  | { pick: 'yard'; index: number }
  | { pick: 'waiting'; jobId: string }
  | { pick: 'machine'; jobId: string; contractor: boolean; home: boolean }
  | { pick: 'herd'; herdId: string }
  | { pick: 'building'; buildingId: string };

/** Rebuild a pick from feature properties (MapLibre hands them back as plain values). */
function toPick(p: Record<string, any>): MapPick {
  switch (p.pick) {
    case 'yard':
      return { pick: 'yard', index: Number(p.index) };
    case 'waiting':
      return { pick: 'waiting', jobId: String(p.jobId) };
    case 'machine':
      return { pick: 'machine', jobId: String(p.jobId), contractor: p.contractor === true || p.contractor === 'true', home: p.home === true || p.home === 'true' };
    case 'building':
      return { pick: 'building', buildingId: String(p.buildingId) };
    default:
      return { pick: 'herd', herdId: String(p.herdId) };
  }
}

/** Icon layers that answer clicks. */
const PICKABLE = ['markers', 'yards', 'entities', 'buildings'];
/** Pixels of slack around an icon, so small machines are easy to hit. */
const PICK_SLACK = 7;

/** metres per CSS pixel at a zoom level for this latitude (MapLibre uses 512 px tiles) */
function mpp(z: number, lat: number) {
  return (78271.52 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

interface Agent {
  pos: [number, number];
  target: [number, number];
  wait: number;
  bearing: number;
  species: Herd['species'];
  /** Herd animals: how far this one strays from the others (1 = typical). */
  roam: number;
  /** On a short excursion away from the herd; not called back until it gets there. */
  away?: boolean;
}

/** A herd's shared grazing spot; it drifts across the field and the herd follows. */
interface Herding {
  anchor: [number, number];
  target: [number, number];
  wait: number;
  /** Unit direction (metres east, north) the anchor last moved in. */
  heading: [number, number];
}

interface AgentGroup {
  agents: Agent[];
  /** Set for species that keep together (cows). */
  herding: Herding | null;
}

/** A job's road trip, from its yard or shed to the field. */
interface Trip {
  route: Polyline | null;
  /** Game hours the drive takes each way. */
  hours: number;
  icon: string;
  contractor: boolean;
  /** Game time the work was finished; the drive home starts then. */
  finishedAt: number | null;
}

/** Species that graze as a herd rather than scattering over the field. */
const HERDS: Partial<Record<Herd['species'], true>> = { cow: true, beef: true };
/** Species that never move: beehives stand in a tidy row, a few metres apart. */
const STILL: Partial<Record<Herd['species'], true>> = { bees: true };
/** Metres between hives, and hives per row. */
const HIVE_GAP = 3;
const HIVES_PER_ROW = 6;
const ANCHOR_SPEED = 0.9; // m per animation second; slower than walking so the herd keeps up
const WALK_SPEED = 3;
const PERSONAL_SPACE = 3; // m between cows

/** Most cows stick close; about a quarter are loners that graze well away from the rest. */
const rollRoam = () => (Math.random() < 0.25 ? 1.8 + Math.random() * 1.6 : 0.8 + Math.random() * 0.5);
/** Chance that a cow picking its next spot wanders off on a short excursion. */
const EXCURSION_CHANCE = 0.06;

/** Rough herd spread in metres: cows graze a few metres apart. */
const herdRadius = (n: number) => 8 + 4 * Math.sqrt(n);

const metresPerDeg = (lat: number): [number, number] => [Math.cos((lat * Math.PI) / 180) * 111_320, 110_540];

export class MapView {
  map: MLMap;
  private region: Region;
  private cb: MapCallbacks;
  private hovered: number | null = null;
  private selected: number | null = null;
  private dispatch: Dispatch;
  private agents = new Map<string, AgentGroup>();
  private placing: { type: BuildingType; rotation: number; moving: string | null } | null = null;
  private lastMouse: [number, number] | null = null;
  private ready: Promise<void>;
  private ownedIds: string[] = [];
  /** Every field the farm works, owned or leased; used to clear feature-state when one is released. */
  private farmIds: string[] = [];
  /** Fields the neighbours farm, for clearing their outline when they let one go. */
  private rivalIds: string[] = [];
  private buildingsCache: GameState['buildings'] = [];
  /** Worked line per job, grown in place so long routes aren't copied every frame. */
  private workLines = new Map<string, { path: FieldPath; count: number; coords: [number, number][] }>();
  /** Each job's road trip, kept after the job ends so the machines can drive home. */
  private trips = new Map<string, Trip>();
  /** Row direction of each field's texture, along its working lanes. */
  private rowDirs = new Map<string, number>();
  /** What the moving layers last showed while paused, so a still frame isn't re-sent. */
  private stillKey = '';
  private traffic: Traffic;
  private darkness = 0;
  private setupDone = false;

  constructor(container: HTMLElement, region: Region, provider: ImageryProvider, cb: MapCallbacks) {
    this.region = region;
    this.cb = cb;
    this.traffic = new Traffic(region.roads, region.buildings, region.bbox);
    this.dispatch = dispatchFor(region);
    const [w, s, e, n] = region.bbox;
    const pad = 0.01;
    this.map = new maplibregl.Map({
      container,
      center: region.center,
      zoom: 15,
      minZoom: 12.5,
      maxZoom: 20.5,
      maxBounds: [
        [w - pad * 3, s - pad * 2],
        [e + pad * 3, n + pad * 2],
      ],
      pitchWithRotate: false,
      dragRotate: false,
      attributionControl: { compact: true, customAttribution: region.attribution },
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#3d4a35' } }],
      },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this.ready = new Promise((resolve) =>
      this.map.on('load', () => {
        this.setup(provider);
        resolve();
      }),
    );
  }

  whenReady() {
    return this.ready;
  }

  // ---------------- setup ----------------

  private setup(provider: ImageryProvider) {
    const m = this.map;
    const lat = this.region.center[1];
    this.setImagery(provider);

    // Register every asset up front: lazily added images can leave some tiles blank.
    for (const id of mapAssetIds()) m.addImage(id, mapImage(id), { pixelRatio: MAP_PIXEL_RATIO });

    m.addSource('fields', { type: 'geojson', data: this.region.fields });
    m.addSource('roads', { type: 'geojson', data: this.region.roads });
    m.addSource('farm', { type: 'geojson', data: EMPTY });
    m.addSource('work', { type: 'geojson', data: EMPTY });
    m.addSource('farm-buildings', { type: 'geojson', data: EMPTY });
    m.addSource('farm-building-roofs', { type: 'geojson', data: EMPTY });
    m.addSource('ghost', { type: 'geojson', data: EMPTY });
    m.addSource('entities', { type: 'geojson', data: EMPTY });
    m.addSource('markers', { type: 'geojson', data: EMPTY });
    m.addSource('yards', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: this.dispatch.yards.map((p, index) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: { icon: 'mk-yard', pick: 'yard', index } })) },
    });
    m.addSource('traffic', { type: 'geojson', data: EMPTY });
    m.addSource('night-houses', { type: 'geojson', data: houseLights(this.region.buildings) });
    m.addSource('night-farm', { type: 'geojson', data: EMPTY });
    m.addSource('night-lamps', { type: 'geojson', data: streetLamps(this.region.roads, buildingDensity(this.region.buildings, this.region.bbox)) });

    const metres = (v: number) => [
      'interpolate',
      ['exponential', 2],
      ['zoom'],
      12,
      Math.max(0.5, v / mpp(12, lat)),
      22,
      v / mpp(22, lat),
    ];

    m.addLayer({
      id: 'roads',
      type: 'line',
      source: 'roads',
      filter: ['in', ['get', 'kind'], ['literal', ['major', 'minor']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#f5f1e6', 'line-opacity': 0.18, 'line-width': metres(6) as any },
    });
    m.addLayer({
      id: 'fields-hit',
      type: 'fill',
      source: 'fields',
      paint: {
        // While choosing a home, fields over the start budget are shaded.
        'fill-color': ['case', ['boolean', ['feature-state', 'over'], false], '#1d1a16', '#ffffff'],
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'over'], false],
          0.45,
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
        'line-opacity': 0.92,
        // Pixel width is computed per frame from the strip's width in metres.
        'line-width': ['get', 'px'],
      },
    });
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
        'line-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          1,
          ['boolean', ['feature-state', 'owned'], false],
          0.95,
          ['boolean', ['feature-state', 'hover'], false],
          0.85,
          ['>=', ['coalesce', ['feature-state', 'rival'], -1], 0],
          0.8,
          0.32,
        ],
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
    m.addLayer({
      id: 'buildings-shadow',
      type: 'fill',
      source: 'farm-buildings',
      paint: { 'fill-color': '#000', 'fill-opacity': 0.35, 'fill-translate': [4, 4] },
    });
    // Roofs are detailed sprites drawn to scale: size = (metres per sprite px) / (metres per screen px).
    const roofSize = (z: number) => 1 / BUILDING_PX_PER_M / mpp(z, lat);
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
        'icon-size': ['interpolate', ['exponential', 2], ['zoom'], 10, roofSize(10), 24, roofSize(24)] as any,
      },
    });
    m.addLayer({
      id: 'ghost',
      type: 'fill',
      source: 'ghost',
      paint: {
        'fill-color': ['case', ['get', 'ok'], '#5be37a', '#ff5a4f'],
        'fill-opacity': 0.55,
        'fill-outline-color': '#ffffff',
      },
    });
    const sizeExpr = (z: number, boost: number) => ['*', ['get', 'k'], boost / mpp(z, lat)];
    // Cars are boosted less than farm sprites so they read as traffic, not blobs, when zoomed out.
    const carSize = (z: number, boost: number, metresPerPx = 4.5 / 20) => (metresPerPx * boost) / mpp(z, lat);
    const carScale = (metresPerPx?: number) =>
      ['interpolate', ['exponential', 2], ['zoom'], 13, carSize(13, 8, metresPerPx), 15, carSize(15, 4, metresPerPx), 17, carSize(17, 2, metresPerPx), 19, carSize(19, 1.3, metresPerPx), 22, carSize(22, 1, metresPerPx)] as any;
    m.addLayer({
      id: 'traffic',
      type: 'symbol',
      source: 'traffic',
      minzoom: 12.5,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-rotate': ['get', 'bearing'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': carScale(),
      },
    });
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
    m.addLayer({
      id: 'entities',
      type: 'symbol',
      source: 'entities',
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-rotate': ['get', 'bearing'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'z'],
        'icon-size': [
          'interpolate',
          ['exponential', 2],
          ['zoom'],
          13,
          sizeExpr(13, 14),
          15,
          sizeExpr(15, 7),
          17,
          sizeExpr(17, 3),
          19,
          sizeExpr(19, 1.5),
          22,
          sizeExpr(22, 1),
        ] as any,
      },
    });

    m.addLayer({ id: 'markers', type: 'symbol', source: 'markers', layout: markerLayout });

    addNightLayers(m, (z) => mpp(z, lat), 'ghost', 'traffic', carScale(CAR_GLOW.metresPerPx));
    this.setupDone = true;
    this.setDarkness(this.darkness);

    // ---------- interaction ----------
    m.on('mousemove', 'fields-hit', (e) => {
      // An icon on top of the field gets the click, so it shouldn't get the field's tooltip either.
      const f = this.placing || !this.pickAt(e.point) ? e.features?.[0] : undefined;
      const id = f ? (f.id as number) : null;
      if (id !== this.hovered) {
        if (this.hovered !== null) m.setFeatureState({ source: 'fields', id: this.hovered }, { hover: false });
        if (id !== null) m.setFeatureState({ source: 'fields', id }, { hover: true });
        this.hovered = id;
      }
      this.cb.onFieldHover(f ? (f.properties as any).id : null, e.point.x, e.point.y);
    });
    const clearHover = () => {
      if (this.hovered !== null) m.setFeatureState({ source: 'fields', id: this.hovered }, { hover: false });
      this.hovered = null;
      this.cb.onFieldHover(null, 0, 0);
    };
    m.on('mouseleave', 'fields-hit', clearHover);
    // Panels float above the canvas; moving onto one doesn't fire a layer mouseleave.
    m.getCanvas().addEventListener('mouseleave', clearHover);
    m.on('click', (e) => this.handleClick(e));
    m.on('mousemove', (e) => {
      this.lastMouse = [e.lngLat.lng, e.lngLat.lat];
      if (this.placing) this.updateGhost();
      else m.getCanvas().style.cursor = this.pickAt(e.point) ? 'pointer' : '';
    });
  }

  private handleClick(e: MapMouseEvent) {
    if (this.placing) {
      const [lon, lat] = [e.lngLat.lng, e.lngLat.lat];
      const v = validatePlacement(this.region, this.ownedIds, this.othersThanMoving(), this.placing.type, lon, lat, this.placing.rotation);
      if ('error' in v) this.cb.onPlaceError(v.error);
      else this.cb.onPlace(this.placing.type, v.fieldId, lon, lat, this.placing.rotation, this.placing.moving);
      return;
    }
    const pick = this.pickAt(e.point);
    if (pick) {
      this.cb.onPick(pick.pick, pick.at);
      return;
    }
    this.cb.onPick(null, [e.lngLat.lng, e.lngLat.lat]);
    const f = this.map.queryRenderedFeatures(e.point, { layers: ['fields-hit'] })[0];
    this.cb.onFieldClick(f ? (f.properties as any).id : null);
  }

  /** The topmost clickable icon near a screen point. */
  private pickAt(pt: { x: number; y: number }): { pick: MapPick; at: [number, number] } | null {
    const box: [[number, number], [number, number]] = [
      [pt.x - PICK_SLACK, pt.y - PICK_SLACK],
      [pt.x + PICK_SLACK, pt.y + PICK_SLACK],
    ];
    const hits = this.map.queryRenderedFeatures(box, { layers: PICKABLE.filter((l) => this.map.getLayer(l)) });
    // markers first, then machines over animals, then buildings and yards underneath
    const rank = (p: string) => ['waiting', 'machine', 'herd', 'building', 'yard'].indexOf(p);
    const f = hits.filter((h) => h.properties?.pick).sort((a, b) => rank(a.properties.pick) - rank(b.properties.pick))[0];
    if (!f) return null;
    return { pick: toPick(f.properties), at: (f.geometry as Point).coordinates as [number, number] };
  }

  // ---------------- public API ----------------

  setImagery(p: ImageryProvider) {
    const m = this.map;
    if (m.getLayer('imagery')) m.removeLayer('imagery');
    if (m.getSource('imagery')) m.removeSource('imagery');
    m.addSource('imagery', {
      type: 'raster',
      tiles: tileUrls(p),
      tileSize: p.tileSize,
      maxzoom: p.maxZoom,
      attribution: p.attribution,
    });
    const first = m.getStyle().layers.find((l) => l.id !== 'bg')?.id;
    m.addLayer({ id: 'imagery', type: 'raster', source: 'imagery', paint: { 'raster-fade-duration': 150 } }, first);
  }

  /** How dark it is, 0 (day) to 1 (night). */
  setDarkness(d: number) {
    this.darkness = d;
    if (this.setupDone) setDarkness(this.map, d, ['traffic', 'entities']);
  }

  setSelected(fieldId: string | null) {
    if (this.selected !== null) this.map.setFeatureState({ source: 'fields', id: this.selected }, { selected: false });
    this.selected = fieldId ? numericId(fieldId) : null;
    if (this.selected !== null) this.map.setFeatureState({ source: 'fields', id: this.selected }, { selected: true });
  }

  /** Shade the fields that cost more than `budget` (while choosing a home), or clear it with null. */
  setBudget(budget: number | null) {
    for (const f of this.region.info.values()) {
      this.map.setFeatureState({ source: 'fields', id: numericId(f.id) }, { over: budget !== null && landPrice(f.ha, f.soil) > budget });
    }
  }

  flyToField(fieldId: string) {
    const f = this.region.feature.get(fieldId);
    if (!f) return;
    const coords = f.geometry.coordinates[0];
    const lons = coords.map((c) => c[0]), lats = coords.map((c) => c[1]);
    this.map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 120, maxZoom: 18, duration: 900 },
    );
  }

  /** Enter placement mode for a new building, or for moving building `moving`; null leaves it. */
  setPlacement(type: BuildingType | null, rotation = 0, moving: string | null = null) {
    this.placing = type ? { type, rotation, moving } : null;
    this.map.getCanvas().style.cursor = type ? 'crosshair' : '';
    this.updateGhost();
  }

  /** Default rotation for a building placed in a field: aligned with its long edge. */
  fieldRotation(fieldId: string): number {
    const p = this.pathFor(fieldId);
    return p ? (p.angle * 180) / Math.PI : 0;
  }

  /** Buildings a placement must keep clear of: a moving building may overlap where it stands now. */
  private othersThanMoving() {
    const moving = this.placing?.moving;
    return moving ? this.buildingsCache.filter((b) => b.id !== moving) : this.buildingsCache;
  }

  private updateGhost() {
    const src = this.map.getSource('ghost') as GeoJSONSource | undefined;
    if (!src) return;
    if (!this.placing || !this.lastMouse) {
      src.setData(EMPTY);
      return;
    }
    const [lon, lat] = this.lastMouse;
    const v = validatePlacement(this.region, this.ownedIds, this.othersThanMoving(), this.placing.type, lon, lat, this.placing.rotation);
    src.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: footprint(this.placing.type, lon, lat, this.placing.rotation), properties: { ok: !('error' in v) } }],
    });
  }

  private pathFor(fieldId: string): FieldPath | null {
    return this.dispatch.fieldPath(fieldId);
  }

  /** The field's texture with its crop rows turned to run along the field, like the machines do. */
  private fieldPattern(f: FieldState, geometry: Polygon): string {
    let dir = this.rowDirs.get(f.id);
    if (dir === undefined) this.rowDirs.set(f.id, (dir = patternDir(fieldAngle(geometry))));
    return directedPattern(patternId(f), dir);
  }

  /** Called whenever the farm's state changed meaningfully. */
  syncFarm(s: GameState) {
    const m = this.map;
    if (!m.getSource('farm')) return;
    const prev = new Set(this.farmIds);
    this.farmIds = Object.keys(s.fields);
    // Only owned land can be built on, so the placement ghost mustn't go green on leased fields.
    this.ownedIds = this.farmIds.filter((id) => s.fields[id].tenure === 'owned');
    this.buildingsCache = s.buildings;
    for (const id of prev) {
      if (!s.fields[id]) m.setFeatureState({ source: 'fields', id: numericId(id) }, { owned: false, tenure: null });
    }
    const feats: Feature<Polygon>[] = [];
    for (const f of Object.values(s.fields)) {
      m.setFeatureState({ source: 'fields', id: numericId(f.id) }, { owned: true, tenure: f.tenure });
      const geo = this.region.feature.get(f.id);
      if (!geo) continue;
      feats.push({ type: 'Feature', geometry: geo.geometry, properties: { id: f.id, pattern: this.fieldPattern(f, geo.geometry), fenced: f.fenced, rival: false } });
    }
    // The neighbours' fields: outlined in their colour, with their crops showing.
    const prevRival = new Set(this.rivalIds);
    this.rivalIds = [];
    for (const r of s.rivals) {
      for (const f of Object.values(r.fields)) {
        this.rivalIds.push(f.id);
        prevRival.delete(f.id);
        m.setFeatureState({ source: 'fields', id: numericId(f.id) }, { rival: r.colour });
        const geo = this.region.feature.get(f.id);
        if (geo) feats.push({ type: 'Feature', geometry: geo.geometry, properties: { id: f.id, pattern: this.fieldPattern(f, geo.geometry), fenced: false, rival: true } });
      }
    }
    for (const id of prevRival) m.setFeatureState({ source: 'fields', id: numericId(id) }, { rival: -1 });
    (m.getSource('farm') as GeoJSONSource).setData({ type: 'FeatureCollection', features: feats });
    (m.getSource('farm-buildings') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: s.buildings.map((b) => ({
        type: 'Feature',
        geometry: buildingFootprint(b),
        properties: { id: b.id, roof: BUILDINGS[b.type].roof },
      })),
    });
    (m.getSource('farm-building-roofs') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: s.buildings.map((b) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
        // footprints turn anti-clockwise; MapLibre turns icons clockwise
        properties: { icon: `bld-${b.type}`, rotate: -b.rotation, pick: 'building', buildingId: b.id },
      })),
    });
    (m.getSource('night-farm') as GeoJSONSource).setData(farmLights(s.buildings, buildingFootprint));
    if (this.placing) this.updateGhost();
  }

  /**
   * Per animation frame: machines, worked strips and wandering animals.
   * `animDt` is elapsed time scaled by game speed (0 while paused); `dt` is real elapsed seconds.
   */
  frame(s: GameState, fracHour: number, animDt: number, dt: number) {
    const m = this.map;
    const ents: Feature<Point>[] = [];
    const work: Feature<LineString>[] = [];
    const pxPerMetre = 1 / mpp(m.getZoom(), this.region.center[1]);

    // Paused and nothing changed: the moving layers already show this frame.
    if (animDt === 0) {
      const key = this.stillFrameKey(s, fracHour, m.getZoom());
      if (key === this.stillKey) return;
      this.stillKey = this.setupDone ? key : ''; // sources may not exist yet
    } else this.stillKey = '';

    for (const id of this.workLines.keys()) if (!s.jobs[id]) this.workLines.delete(id);
    const now = s.hour + fracHour;
    const markers: Feature<Point>[] = [];
    const machine = (icon: string, contractor: boolean, pos: [number, number], bearing: number, jobId: string, home = false) =>
      ents.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: pos },
        properties: { icon, bearing, k: assetMetresPerPx(icon), z: 10, pick: 'machine', jobId, contractor, home },
      });
    for (const job of Object.values(s.jobs)) {
      const p = this.pathFor(job.fieldId);
      if (!p) continue;
      const icon = jobAsset(s, job);
      const route = job.from ? this.dispatch.route(job.from, job.fieldId) : null;
      const phase = jobPhase(s, job, fracHour);
      const trip: Trip = { route, hours: job.travelTotal, icon, contractor: job.contractor, finishedAt: phase.kind === 'returning' ? now - phase.hours : null };
      this.trips.set(job.id, trip);
      if (phase.kind === 'queued') {
        const at = this.dispatch.fieldMarker(job.fieldId);
        if (at) markers.push({ type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: { icon: 'mk-waiting', pick: 'waiting', jobId: job.id } });
        continue;
      }
      if (phase.kind === 'driving') {
        if (route) {
          const r = pathPoint(route, phase.t);
          machine(icon, job.contractor, r.pos, r.bearing, job.id);
        }
        continue;
      }
      const t = phase.kind === 'working' ? phase.t : 1;
      const { index, pos, bearing } = pathPoint(p, t);
      const done = this.workLine(job.id, p, index, pos);
      if (done.length >= 2) {
        work.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: done },
          properties: { color: WORK_COLOR[job.kind], px: p.spacing * 1.05 * pxPerMetre },
        });
      }
      if (phase.kind === 'working' || !route) machine(icon, job.contractor, pos, bearing, job.id);
    }
    // Finished jobs: the machines drive home along the way they came, then disappear into the yard or shed.
    for (const [id, trip] of this.trips) {
      if (!trip.route || trip.hours <= 0) {
        if (!s.jobs[id]) this.trips.delete(id);
        continue;
      }
      if (trip.finishedAt === null) {
        if (s.jobs[id]) continue;
        trip.finishedAt = now; // finished between frames, e.g. at high speed
      }
      const home = (now - trip.finishedAt) / trip.hours;
      if (home < 0 || home >= 1) {
        if (!s.jobs[id]) this.trips.delete(id);
        continue;
      }
      const r = pathPoint(trip.route, 1 - home);
      machine(trip.icon, trip.contractor, r.pos, r.bearing + 180, id, true);
    }

    // Animals on pastures wander slowly between grazing spots.
    const live = new Set<string>();
    for (const h of s.herds) {
      if (h.location.kind !== 'field') continue;
      const geo = this.region.feature.get(h.location.id);
      if (!geo) continue;
      // keyed by location too, so a moved herd respawns in its new field
      const key = `${h.id}@${h.location.id}`;
      live.add(key);
      const n = Math.min(h.count, 60);
      let group = this.agents.get(key);
      const rnd = Math.random;
      if (!group) {
        const a = randomPointIn(geo, rnd);
        group = { agents: [], herding: HERDS[h.species] ? { anchor: a, target: a, wait: rnd() * 20, heading: [0, 1] } : null };
        this.agents.set(key, group);
      }
      const list = group.agents;
      const hd = group.herding;
      const still = STILL[h.species];
      if (still && !list.length) {
        // Hives in rows from one spot, all facing south to the sun.
        const a = randomPointIn(geo, rnd);
        const [kx, ky] = metresPerDeg(a[1]);
        for (let i = 0; i < n; i++) {
          const p: [number, number] = [a[0] + ((i % HIVES_PER_ROW) * HIVE_GAP) / kx, a[1] - (Math.floor(i / HIVES_PER_ROW) * HIVE_GAP) / ky];
          list.push({ pos: p, target: p, wait: Infinity, bearing: 0, species: h.species, roam: 1 });
        }
      }
      while (list.length < n) {
        const p = hd ? (this.nearAnchor(hd, geo, herdRadius(n) * 1.5, list) ?? randomPointIn(geo, rnd)) : randomPointIn(geo, rnd);
        const bearing = hd ? (Math.atan2(hd.heading[0], hd.heading[1]) * 180) / Math.PI + (rnd() - 0.5) * 60 : rnd() * 360;
        list.push({ pos: p, target: p, wait: rnd() * 2, bearing, species: h.species, roam: hd ? rollRoam() : 1 });
      }
      list.length = n;
      if (hd && animDt > 0) this.stepAnchor(hd, geo, animDt);
      for (const a of list) {
        if (animDt > 0 && !still) {
          if (hd) this.stepHerdMember(a, hd, geo, list, animDt);
          else this.stepAgent(a, geo, animDt);
        }
        const icon = a.species;
        ents.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: a.pos },
          properties: { icon, bearing: a.bearing, k: assetMetresPerPx(icon), z: 1, pick: 'herd', herdId: h.id },
        });
      }
    }
    for (const id of this.agents.keys()) if (!live.has(id)) this.agents.delete(id);

    // Cars speed up with the game, but gently: at full speed they would just be streaks.
    if (animDt > 0) this.traffic.step(Math.sqrt(animDt * dt), (s.hour + fracHour) % 24);
    (m.getSource('traffic') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: this.traffic.features() });
    (m.getSource('entities') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: ents });
    (m.getSource('work') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: work });
    (m.getSource('markers') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: markers });
  }

  /** The worked route of a job up to route point `index`, ending at the machine. */
  private workLine(jobId: string, path: FieldPath, index: number, pos: [number, number]): [number, number][] {
    let w = this.workLines.get(jobId);
    if (!w || w.path !== path || w.count > index) {
      w = { path, count: 0, coords: [] };
      this.workLines.set(jobId, w);
    } else w.coords.pop(); // the machine's previous position
    while (w.count < index) w.coords.push(path.coords[w.count++]);
    w.coords.push(pos);
    return w.coords;
  }

  /** Everything the moving layers depend on while the game is paused. */
  private stillFrameKey(s: GameState, fracHour: number, zoom: number): string {
    const jobs = Object.values(s.jobs).map((j) => `${j.id}:${j.progress}:${j.travelH}`).join(',') + `|${this.trips.size}`;
    const herds = s.herds.map((h) => `${h.id}@${h.location.id}:${h.count}`).join(',');
    return `${s.hour}|${fracHour}|${zoom}|${jobs}|${herds}`;
  }

  /** Move the herd's grazing spot: rest a while, then amble to a new patch nearby. */
  private stepAnchor(hd: Herding, geo: Feature<Polygon>, dt: number) {
    if (hd.wait > 0) {
      hd.wait -= dt;
      return;
    }
    const [kx, ky] = metresPerDeg(hd.anchor[1]);
    const dx = (hd.target[0] - hd.anchor[0]) * kx, dy = (hd.target[1] - hd.anchor[1]) * ky;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) {
      // next patch: 40–120 m away, preferring to keep roughly the same direction
      for (let i = 0; i < 12; i++) {
        const turn = (Math.random() - 0.5) * (i < 6 ? Math.PI : 2 * Math.PI);
        const ang = Math.atan2(hd.heading[0], hd.heading[1]) + turn;
        const r = 40 + Math.random() * 80;
        const cand: [number, number] = [hd.anchor[0] + (Math.sin(ang) * r) / kx, hd.anchor[1] + (Math.cos(ang) * r) / ky];
        if (this.walkable(hd.anchor, cand, geo)) {
          hd.target = cand;
          break;
        }
      }
      hd.wait = 15 + Math.random() * 40;
      return;
    }
    hd.heading = [dx / dist, dy / dist];
    const step = Math.min(dist, ANCHOR_SPEED * dt);
    hd.anchor = [hd.anchor[0] + (hd.heading[0] * step) / kx, hd.anchor[1] + (hd.heading[1] * step) / ky];
  }

  /** A free spot near the herd's grazing spot, a little ahead of it while the herd is on the move. */
  private nearAnchor(hd: Herding, geo: Feature<Polygon>, radius: number, herd: Agent[], self?: Agent): [number, number] | null {
    const [kx, ky] = metresPerDeg(hd.anchor[1]);
    const moving = hd.wait <= 0;
    const lead = moving ? radius * 0.6 : 0;
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * 2 * Math.PI;
      const r = radius * Math.sqrt(Math.random());
      const ex = Math.sin(ang) * r + hd.heading[0] * lead, ny = Math.cos(ang) * r + hd.heading[1] * lead;
      const cand: [number, number] = [hd.anchor[0] + ex / kx, hd.anchor[1] + ny / ky];
      if (self ? !this.walkable(self.pos, cand, geo) : !this.inside(cand, geo)) continue;
      const near = (p: [number, number]) => Math.hypot((p[0] - cand[0]) * kx, (p[1] - cand[1]) * ky) < PERSONAL_SPACE;
      const crowded = herd.some((o) => o !== self && (near(o.target) || near(o.pos)));
      if (!crowded || i === 9) return cand;
    }
    return null;
  }

  private stepHerdMember(a: Agent, hd: Herding, geo: Feature<Polygon>, herd: Agent[], dt: number) {
    const [kx, ky] = metresPerDeg(a.pos[1]);
    const radius = herdRadius(herd.length) * a.roam;
    const fromAnchor = Math.hypot((a.pos[0] - hd.anchor[0]) * kx, (a.pos[1] - hd.anchor[1]) * ky);
    const straggling = fromAnchor > radius * (a.away ? 3.2 : 1.6);
    // A cow left behind stops grazing and heads back to the others.
    if (straggling && a.wait > 0) a.wait = 0;
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    const dx = (a.target[0] - a.pos[0]) * kx, dy = (a.target[1] - a.pos[1]) * ky;
    const dist = Math.hypot(dx, dy);
    const targetAway = Math.hypot((a.target[0] - hd.anchor[0]) * kx, (a.target[1] - hd.anchor[1]) * ky) > radius * 1.3;
    if (dist < 0.3 || (straggling && targetAway)) {
      const excursion = !straggling && Math.random() < EXCURSION_CHANCE;
      // If a pond or a bay of the fence is in the way, amble somewhere reachable and try again from there.
      const t = this.nearAnchor(hd, geo, excursion ? radius * 2.5 : radius, herd, a) ?? this.reachableNear(a.pos, geo, 30);
      if (t) {
        a.target = t;
        a.away = excursion;
      }
      if (dist < 0.3) a.wait = hd.wait > 0 ? 1 + Math.random() * 5 : 0.3 + Math.random() * 1.5;
      return;
    }
    const step = Math.min(dist, (straggling ? WALK_SPEED * 1.5 : WALK_SPEED) * dt);
    a.pos = [a.pos[0] + ((dx / dist) * step) / kx, a.pos[1] + ((dy / dist) * step) / ky];
    a.bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
  }

  private stepAgent(a: Agent, geo: Feature<Polygon>, dt: number) {
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    const [kx, ky] = metresPerDeg(a.pos[1]);
    const dx = (a.target[0] - a.pos[0]) * kx, dy = (a.target[1] - a.pos[1]) * ky;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.3) {
      // pick a nearby new spot (within ~40 m) inside the field
      for (let i = 0; i < 8; i++) {
        const cand: [number, number] = [a.pos[0] + ((Math.random() - 0.5) * 80) / kx, a.pos[1] + ((Math.random() - 0.5) * 80) / ky];
        if (this.walkable(a.pos, cand, geo)) {
          a.target = cand;
          break;
        }
      }
      a.wait = 0.5 + Math.random() * 3;
      return;
    }
    const step = Math.min(dist, WALK_SPEED * dt);
    a.pos = [a.pos[0] + ((dx / dist) * step) / kx, a.pos[1] + ((dy / dist) * step) / ky];
    a.bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
  }

  private inside(p: [number, number], geo: Feature<Polygon>): boolean {
    // even-odd ray casting over the outer ring and any holes (ponds, copses inside the fence)
    let c = false;
    for (const ring of geo.geometry.coordinates) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
      }
    }
    return c;
  }

  /** A random spot within `r` metres that can be walked to in a straight line, or null. */
  private reachableNear(from: [number, number], geo: Feature<Polygon>, r: number): [number, number] | null {
    const [kx, ky] = metresPerDeg(from[1]);
    for (let i = 0; i < 8; i++) {
      const cand: [number, number] = [from[0] + ((Math.random() - 0.5) * 2 * r) / kx, from[1] + ((Math.random() - 0.5) * 2 * r) / ky];
      if (this.walkable(from, cand, geo)) return cand;
    }
    return null;
  }

  /** True if an animal can walk straight from a to b without leaving the pasture. */
  private walkable(a: [number, number], b: [number, number], geo: Feature<Polygon>): boolean {
    const [kx, ky] = metresPerDeg(a[1]);
    const steps = Math.ceil(Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky) / 1.5);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.inside([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], geo)) return false;
    }
    return true;
  }
}
