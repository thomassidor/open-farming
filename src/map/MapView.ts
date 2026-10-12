import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre finds its worker relative to its own module URL, which breaks under bundling.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Feature, FeatureCollection, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import { BUILDINGS, type BuildingType, type WingSide } from '../sim/data';
import { landPrice } from '../sim/economy';
import type { Farm, FarmId, FieldState, GameState } from '../sim/state';
import { fieldAngle } from '../geo/fieldLanes';
import { dispatchFor, type Dispatch } from '../geo/dispatch';
import { buildingFootprint, courtyardFootprint, insetOutline } from '../geo/placement';
import { carvedField, driveway, yardShape } from '../geo/farmstead';
import { numericId, type Region } from '../geo/region';
import { buildingDensity } from '../geo/density';
import { MAP_PIXEL_RATIO, directedPattern, mapAssetIds, mapImage, patternDir, patternId } from '../assets';
import { tileUrls, type ImageryProvider } from './imagery/providers';
import { Traffic } from './traffic';
import { OUTSIDE_DIM, outsideMask } from './outside';
import { farmLights, houseLights, setDarkness, streetLamps } from './night';
import { SUMMER_DAY, resetSeason, seasonLook, setSeason, type SeasonLook } from './season';
import { Herds, MAX_SPRITES } from './animals';
import { Machines } from './machines';
import { Interaction, type MapCallbacks } from './interaction';
import { SPRITE_LAYERS, addLayers } from './layers';

/** Metres inside the field's edge that a shelterbelt is drawn. */
const HEDGE_INSET_M = 2;

export type { MapCallbacks, MapPick } from './interaction';

maplibregl.setWorkerUrl(workerUrl);

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * The MapLibre map: sets up sources and layers, keeps the farm's GeoJSON in step with the game,
 * and each frame pushes machines, animals and traffic to their sources. It reads the game state
 * and never changes it; the moving parts live in `Machines`, `Herds` and `Traffic`.
 */
export class MapView {
  map: MLMap;
  private region: Region;
  private selected: number | null = null;
  private dispatch: Dispatch;
  private ready: Promise<void>;
  /** Every field the farm works, owned or leased; used to clear feature-state when one is released. */
  private farmIds: string[] = [];
  /** Fields the neighbours farm, for clearing their outline when they let one go. */
  private rivalIds: string[] = [];
  /** Row direction of each field's texture, along its working lanes. */
  private rowDirs = new Map<string, number>();
  /** The farm whose animals are drawn, so they graze its fields as carved round its farmstead. */
  private herdFarm: Farm | undefined;
  /** Each hedged field's outline drawn just inside its edge, made once (it is a polygon buffer). */
  private hedgeLines = new Map<string, MultiLineString | null>();
  /** What the moving layers last showed while paused, so a still frame isn't re-sent. */
  private stillKey = '';
  /** The traffic version last sent to its source. */
  private trafficSent = -1;
  private traffic: Traffic;
  private herds: Herds;
  private machines: Machines;
  private interaction: Interaction;
  private darkness = 0;
  private season = seasonLook(SUMMER_DAY);
  private setupDone = false;

  constructor(container: HTMLElement, region: Region, provider: ImageryProvider, cb: MapCallbacks) {
    this.region = region;
    this.traffic = new Traffic(region.roads, region.buildings);
    this.dispatch = dispatchFor(region);
    // Animals graze the field as it is farmed: the largest piece left round the farmstead.
    this.herds = new Herds((id) => carvedField(region, this.dispatch.net, id, this.herdFarm)?.main);
    this.machines = new Machines(this.dispatch);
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
    this.interaction = new Interaction(this.map, region, cb);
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

  /** Remove listeners, drop the visual state and tear down the MapLibre map. */
  destroy() {
    this.interaction.destroy();
    this.herds.clear();
    this.machines.clear();
    this.rowDirs.clear();
    this.hedgeLines.clear();
    this.setupDone = false;
    this.stillKey = '';
    this.map.remove();
  }

  // ---------------- setup ----------------

  private setup(provider: ImageryProvider) {
    const m = this.map;
    this.setImagery(provider);

    // Register every asset up front: lazily added images can leave some tiles blank.
    for (const id of mapAssetIds()) m.addImage(id, mapImage(id), { pixelRatio: MAP_PIXEL_RATIO });

    m.addSource('fields', { type: 'geojson', data: this.region.fields });
    m.addSource('roads', { type: 'geojson', data: this.region.roads });
    m.addSource('woods', { type: 'geojson', data: this.region.woods });
    m.addSource('water', { type: 'geojson', data: this.region.water });
    m.addSource('outside', { type: 'geojson', data: outsideMask(this.region) });
    m.addSource('farm', { type: 'geojson', data: EMPTY });
    m.addSource('work', { type: 'geojson', data: EMPTY });
    m.addSource('farm-buildings', { type: 'geojson', data: EMPTY });
    m.addSource('courtyards', { type: 'geojson', data: EMPTY });
    m.addSource('driveways', { type: 'geojson', data: EMPTY });
    m.addSource('hedges', { type: 'geojson', data: EMPTY });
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
    m.addSource('night-lamps', { type: 'geojson', data: streetLamps(this.region.roads, buildingDensity(this.region.buildings)) });

    addLayers(m, this.region.center[1]);
    this.setupDone = true;
    this.setDarkness(this.darkness);
    this.setSeason(this.season);
    this.interaction.attach();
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
    // The new layer starts ungraded: send the season's look again.
    resetSeason(m);
    if (this.setupDone) setSeason(m, this.season);
  }

  /** How the land looks at this time of year (see `seasonLook`). */
  setSeason(look: SeasonLook) {
    this.season = look;
    if (this.setupDone) setSeason(this.map, look);
  }

  /** How dark it is, 0 (day) to 1 (night). */
  setDarkness(d: number) {
    this.darkness = d;
    if (this.setupDone) setDarkness(this.map, d, SPRITE_LAYERS);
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

  /** Dim the land beyond the round map more while choosing a home field, where none of it can be picked. */
  setPicking(on: boolean) {
    if (this.map.getLayer('outside')) this.map.setPaintProperty('outside', 'fill-opacity', on ? OUTSIDE_DIM.picking : OUTSIDE_DIM.play);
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
    this.interaction.setPlacement(type, rotation, moving);
  }

  /** Enter the mode for setting down herd `herdId`'s beehives (this browser's farm); null leaves it. */
  setHivePlacement(herd: { herdId: string; fieldId: string; count: number } | null) {
    const field = herd && carvedField(this.region, this.dispatch.net, herd.fieldId, this.herdFarm)?.main;
    this.interaction.setHivePlacement(herd && field ? { fieldId: herd.fieldId, field, count: Math.min(herd.count, MAX_SPRITES) } : null);
  }

  /** Show where a wing on `side` of the farmhouse would go (from the Build panel); null clears it. */
  previewWing(side: WingSide | null) {
    this.interaction.previewWing(side);
  }

  /** Default rotation for a building placed in a field: aligned with its long edge. */
  fieldRotation(fieldId: string): number {
    const p = this.dispatch.fieldPath(fieldId);
    return p ? (p.angle * 180) / Math.PI : 0;
  }

  /** The field's texture with its crop rows turned to run along the field, like the machines do. */
  private fieldPattern(f: FieldState, geometry: Polygon): string {
    let dir = this.rowDirs.get(f.id);
    if (dir === undefined) this.rowDirs.set(f.id, (dir = patternDir(fieldAngle(geometry))));
    return directedPattern(patternId(f), dir);
  }

  /**
   * Called whenever the farms' state changed meaningfully. Farm `me` (this browser's) is drawn in
   * full and can be picked; every other farm, neighbour or player, is outlined in its colour with
   * its crops and buildings showing.
   */
  syncFarm(s: GameState, me: FarmId) {
    const m = this.map;
    if (!m.getSource('farm')) return;
    const mine = s.farms[me];
    if (!mine) return;
    const prev = new Set(this.farmIds);
    this.farmIds = Object.keys(mine.fields);
    for (const id of prev) {
      if (!mine.fields[id]) m.setFeatureState({ source: 'fields', id: numericId(id) }, { owned: false, tenure: null });
    }
    // Crops, grazing and fences stop at the farmstead: each farm's fields are drawn with its yard and driveway carved out.
    const shape = (farm: Farm, id: string) => carvedField(this.region, this.dispatch.net, id, farm)?.shape.geometry;
    const feats: Feature<Polygon | MultiPolygon>[] = [];
    for (const f of Object.values(mine.fields)) {
      m.setFeatureState({ source: 'fields', id: numericId(f.id) }, { owned: true, tenure: f.tenure });
      const geo = this.region.feature.get(f.id);
      const carved = shape(mine, f.id);
      if (!geo || !carved) continue;
      feats.push({ type: 'Feature', geometry: carved, properties: { id: f.id, pattern: this.fieldPattern(f, geo.geometry), fenced: f.fenced, rival: false } });
    }
    // Everyone else's fields: outlined in their colour, with their crops showing.
    const others = Object.keys(s.farms)
      .sort()
      .filter((id) => id !== me)
      .map((id) => s.farms[id]);
    const prevRival = new Set(this.rivalIds);
    this.rivalIds = [];
    for (const r of others) {
      for (const f of Object.values(r.fields)) {
        this.rivalIds.push(f.id);
        prevRival.delete(f.id);
        m.setFeatureState({ source: 'fields', id: numericId(f.id) }, { rival: r.colour });
        const geo = this.region.feature.get(f.id);
        const carved = shape(r, f.id);
        if (geo && carved) feats.push({ type: 'Feature', geometry: carved, properties: { id: f.id, pattern: this.fieldPattern(f, geo.geometry), fenced: false, rival: true } });
      }
    }
    for (const id of prevRival) m.setFeatureState({ source: 'fields', id: numericId(id) }, { rival: -1 });
    // Shelterbelts, on any farm's fields, drawn a couple of metres inside the edge and thickening as they grow.
    const hedges: Feature<MultiLineString>[] = [];
    for (const farm of Object.values(s.farms)) {
      for (const f of Object.values(farm.fields)) {
        if (f.hedge === null || f.hedge === undefined) continue;
        if (!this.hedgeLines.has(f.id)) {
          const geo = this.region.feature.get(f.id);
          this.hedgeLines.set(f.id, geo ? insetOutline(geo, HEDGE_INSET_M) : null);
        }
        const line = this.hedgeLines.get(f.id);
        if (line) hedges.push({ type: 'Feature', geometry: line, properties: { g: Math.round(f.hedge * 10) / 10 } });
      }
    }
    (m.getSource('hedges') as GeoJSONSource).setData({ type: 'FeatureCollection', features: hedges });
    (m.getSource('farm') as GeoJSONSource).setData({ type: 'FeatureCollection', features: feats });
    // Buildings: this farm's can be picked; other players' are just shown.
    const buildings = [...mine.buildings.map((b) => ({ b, pick: true })), ...others.flatMap((r) => r.buildings.map((b) => ({ b, pick: false })))];
    (m.getSource('farm-buildings') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: buildings.map(({ b }) => ({
        type: 'Feature',
        geometry: buildingFootprint(b),
        properties: { id: b.id, roof: BUILDINGS[b.type].roof, kind: BUILDINGS[b.type].kind, type: b.type },
      })),
    });
    // Every farmhouse stands in a gravel yard (which takes in the sides kept for wings), with a cobbled courtyard in front and a driveway out to the road.
    const houses = buildings.filter(({ b }) => b.type === 'farmhouse').map(({ b }) => b);
    (m.getSource('courtyards') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: houses.flatMap((h) => [
        ...(yardShape(this.region, h) ? [{ ...yardShape(this.region, h)!, properties: { kind: 'yard' } }] : []),
        { type: 'Feature' as const, geometry: courtyardFootprint(h), properties: { kind: 'cobbles' } },
      ]),
    });
    (m.getSource('driveways') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: houses.flatMap((h) => {
        const d = driveway(this.dispatch.net, h);
        return d ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: d }, properties: {} }] : [];
      }),
    });
    (m.getSource('farm-building-roofs') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: buildings.map(({ b, pick }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
        // footprints turn anti-clockwise; MapLibre turns icons clockwise
        properties: pick ? { icon: `bld-${b.type}`, rotate: -b.rotation, pick: 'building', buildingId: b.id } : { icon: `bld-${b.type}`, rotate: -b.rotation },
      })),
    });
    // Troughs and ponds have no lights.
    const lit = buildings.map(({ b }) => b).filter((b) => BUILDINGS[b.type].kind !== 'water');
    (m.getSource('night-farm') as GeoJSONSource).setData(farmLights(lit, buildingFootprint));
    // Only owned land can be built on (troughs and ponds aside), so the ghost mustn't go green on leased fields.
    this.interaction.setFarm(
      this.farmIds.filter((id) => mine.fields[id].tenure === 'owned'),
      this.farmIds.filter((id) => mine.fields[id].tenure === 'leased'),
      mine.buildings,
    );
  }

  /**
   * Per animation frame: machines, worked strips and wandering animals.
   * `animDt` is elapsed time scaled by game speed (0 while paused); `dt` is real elapsed seconds.
   */
  frame(s: GameState, me: FarmId, fracHour: number, animDt: number, dt: number) {
    if (!this.setupDone) return; // the sources don't exist yet
    const farm = s.farms[me];
    if (!farm) return;
    // Paused and nothing changed: the moving layers already show this frame.
    if (animDt === 0) {
      const key = this.stillFrameKey(s, farm, fracHour);
      if (key === this.stillKey) return;
      this.stillKey = key;
    } else this.stillKey = '';

    // Machines and animals: this browser's farm (other players' aren't drawn yet).
    const mach = this.machines.step(s.world, farm, fracHour);
    const water = (fieldId: string) =>
      farm.buildings.filter((b) => b.fieldId === fieldId && BUILDINGS[b.type].kind === 'water').map((b): [number, number] => [b.lon, b.lat]);
    this.herdFarm = farm;
    const animals = this.herds.step(farm.herds, animDt, water);
    // Cars speed up with the game, but gently: at full speed they would just be streaks.
    if (animDt > 0) this.traffic.step(Math.sqrt(animDt * dt), (s.world.hour + fracHour) % 24);
    if (this.trafficSent !== this.traffic.version) {
      this.trafficSent = this.traffic.version;
      this.setData('traffic', this.traffic.features());
    }
    this.setData('entities', mach.entities.concat(animals));
    if (mach.work) this.setData('work', mach.work);
    if (mach.markers) this.setData('markers', mach.markers);
  }

  private setData(source: string, features: Feature[]) {
    (this.map.getSource(source) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
  }

  /** Everything the moving layers depend on while the game is paused (sizes follow the zoom by themselves). */
  private stillFrameKey(s: GameState, farm: Farm, fracHour: number): string {
    // Hives set down somewhere new move even while paused.
    const herds = farm.herds.map((h) => `${h.id}@${h.location.id}:${h.count}:${h.spot ?? ''}`).join(',');
    return `${s.world.hour}|${fracHour}|${this.machines.stillKey(farm)}|${herds}`;
  }
}
