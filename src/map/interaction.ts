// Mouse interaction on the map: hovering and clicking fields, picking icons, and the
// building placement preview ("ghost"). Reads the farm; changes nothing but map styling.
import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent, MapMouseEvent } from 'maplibre-gl';
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';
import { BUILDINGS, WING_SIDES, type BuildingType, type WingSide } from '../sim/data';
import type { Building } from '../sim/state';
import { courtyardFootprint, footprint, validatePlacement, validateWing, wingFootprint, wingRoom, yardOutline } from '../geo/placement';
import { drivewayLine, layDriveway } from '../geo/farmstead';
import { dispatchFor } from '../geo/dispatch';
import type { Region } from '../geo/region';
import { hiveSpots } from '../geo/hives';
import { metresPerDeg } from '../geo/local';
import { insideRings } from '../geo/polygon';
import { mpp } from './scale';

export interface MapCallbacks {
  onFieldClick(fieldId: string | null): void;
  onFieldHover(fieldId: string | null, x: number, y: number): void;
  /**
   * A spot was chosen in placement mode; `moving` is the id of the building being moved, if any.
   * The spot has passed `validatePlacement` here, so the ghost can show it; `apply` checks it
   * again through the region's `ApplyContext` when the command arrives.
   */
  onPlace(type: BuildingType, fieldId: string, lon: number, lat: number, rotation: number, moving: string | null): void;
  onPlaceError(msg: string): void;
  /** A spot inside their field was chosen for the beehives being set down (`apply` checks it again). */
  onPlaceHives(lon: number, lat: number): void;
  /** A map icon was clicked (a leaping fish, machine, animal, waiting badge, field sign or yard sign), or null for empty ground. */
  onPick(pick: MapPick | null, at: [number, number]): void;
}

/** Beehives being set down: their field, its shape as farmed (round the farmstead) and how many hives. */
export interface HivePlacement {
  fieldId: string;
  field: Feature<Polygon>;
  count: number;
}

/** Side of a hive in the placement preview: a little larger than the sprite, and never under a few pixels when zoomed out. */
const HIVE_GHOST_M = 2;
const HIVE_GHOST_PX = 5;

/** What a clickable map icon stands for. Stored flat in feature properties, so MapLibre can carry it. */
export type MapPick =
  | { pick: 'yard'; index: number }
  | { pick: 'waiting'; jobId: string }
  | { pick: 'sign'; fieldId: string }
  | { pick: 'machine'; jobId: string; contractor: boolean; home: boolean }
  | { pick: 'herd'; herdId: string }
  | { pick: 'building'; buildingId: string }
  | { pick: 'fish'; fishId: number };

/** Which icon wins when several are under the pointer: a leaping fish (it won't wait), markers, then machines over animals, then buildings and yards underneath. */
const PICK_RANK: MapPick['pick'][] = ['fish', 'waiting', 'sign', 'machine', 'herd', 'building', 'yard'];
/** Icon layers that answer clicks, besides the machines and animals (`pickSprites`). */
const PICKABLE = ['markers', 'signs', 'yards', 'buildings'];
/** Pixels of slack around an icon, so small machines are easy to hit. */
const PICK_SLACK = 7;

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Rebuild a pick from feature properties (MapLibre hands them back as plain values). */
function toPick(p: Record<string, any>): MapPick {
  switch (p.pick) {
    case 'yard':
      return { pick: 'yard', index: Number(p.index) };
    case 'waiting':
      return { pick: 'waiting', jobId: String(p.jobId) };
    case 'sign':
      return { pick: 'sign', fieldId: String(p.fieldId) };
    case 'machine':
      return { pick: 'machine', jobId: String(p.jobId), contractor: p.contractor === true || p.contractor === 'true', home: p.home === true || p.home === 'true' };
    case 'building':
      return { pick: 'building', buildingId: String(p.buildingId) };
    case 'fish':
      return { pick: 'fish', fishId: Number(p.fishId) };
    default:
      return { pick: 'herd', herdId: String(p.herdId) };
  }
}

/** Hover, click and placement handling for one map. Call `destroy()` to remove its listeners. */
export class Interaction {
  private hovered: number | null = null;
  private placing: { type: BuildingType; rotation: number; moving: string | null } | null = null;
  /** Setting beehives down: their field, its shape as farmed (round the farmstead), and how many hives. */
  private hives: HivePlacement | null = null;
  private lastMouse: [number, number] | null = null;
  /** The last pointer event's pick (see `pickFor`). */
  private lastPick: { ev: Event; pick: ReturnType<Interaction['pickAt']> } | null = null;
  /** Only owned land can be built on, so the ghost mustn't go green on leased fields. */
  private ownedIds: string[] = [];
  private leasedIds: string[] = [];
  private buildings: Building[] = [];
  private off: (() => void)[] = [];

  constructor(
    private map: MLMap,
    private region: Region,
    private cb: MapCallbacks,
    /** Machines, animals and fish near a screen point: they are drawn by custom layers, which can't be queried. */
    private pickSprites: (pt: { x: number; y: number }, slack: number) => Feature<Point>[],
  ) {}

  /** Start listening; call once the layers exist. */
  attach() {
    const m = this.map;
    const onFieldMove = (e: MapLayerMouseEvent) => {
      // An icon on top of the field gets the click, so it shouldn't get the field's tooltip either.
      const f = this.placing || !this.pickFor(e) ? e.features?.[0] : undefined;
      const id = f ? (f.id as number) : null;
      if (id !== this.hovered) {
        if (this.hovered !== null) m.setFeatureState({ source: 'fields', id: this.hovered }, { hover: false });
        if (id !== null) m.setFeatureState({ source: 'fields', id }, { hover: true });
        this.hovered = id;
      }
      this.cb.onFieldHover(f ? (f.properties as any).id : null, e.point.x, e.point.y);
    };
    const clearHover = () => {
      if (this.hovered !== null) m.setFeatureState({ source: 'fields', id: this.hovered }, { hover: false });
      this.hovered = null;
      this.cb.onFieldHover(null, 0, 0);
    };
    const onClick = (e: MapMouseEvent) => this.handleClick(e);
    const onMove = (e: MapMouseEvent) => {
      this.lastMouse = [e.lngLat.lng, e.lngLat.lat];
      if (this.placing || this.hives) this.updateGhost();
      else m.getCanvas().style.cursor = this.pickFor(e) ? 'pointer' : '';
    };
    m.on('mousemove', 'fields-hit', onFieldMove);
    m.on('mouseleave', 'fields-hit', clearHover);
    // Panels float above the canvas; moving onto one doesn't fire a layer mouseleave.
    const canvas = m.getCanvas();
    canvas.addEventListener('mouseleave', clearHover);
    m.on('click', onClick);
    m.on('mousemove', onMove);
    this.off.push(
      () => m.off('mousemove', 'fields-hit', onFieldMove),
      () => m.off('mouseleave', 'fields-hit', clearHover),
      () => canvas.removeEventListener('mouseleave', clearHover),
      () => m.off('click', onClick),
      () => m.off('mousemove', onMove),
    );
  }

  /** Remove every listener `attach` added. */
  destroy() {
    for (const f of this.off) f();
    this.off = [];
  }

  /** What placement checks against: the owned and leased fields and the buildings already standing. */
  setFarm(ownedIds: string[], leasedIds: string[], buildings: Building[]) {
    this.ownedIds = ownedIds;
    this.leasedIds = leasedIds;
    this.buildings = buildings;
    if (this.placing) this.updateGhost();
  }

  /** Enter placement mode for a new building, or for moving building `moving`; null leaves it. */
  setPlacement(type: BuildingType | null, rotation = 0, moving: string | null = null) {
    this.placing = type ? { type, rotation, moving } : null;
    this.map.getCanvas().style.cursor = type ? 'crosshair' : '';
    this.updateGhost();
  }

  /** Enter the mode for setting beehives down on their field; null leaves it. */
  setHivePlacement(h: HivePlacement | null) {
    this.hives = h;
    this.map.getCanvas().style.cursor = h || this.placing ? 'crosshair' : '';
    this.updateGhost();
  }

  /** The pick under a mouse event's pointer, worked out once though both move handlers ask. */
  private pickFor(e: MapMouseEvent): ReturnType<Interaction['pickAt']> {
    if (this.lastPick?.ev !== e.originalEvent) this.lastPick = { ev: e.originalEvent, pick: this.pickAt(e.point) };
    return this.lastPick.pick;
  }

  /** The topmost clickable icon near a screen point. */
  pickAt(pt: { x: number; y: number }): { pick: MapPick; at: [number, number] } | null {
    const box: [[number, number], [number, number]] = [
      [pt.x - PICK_SLACK, pt.y - PICK_SLACK],
      [pt.x + PICK_SLACK, pt.y + PICK_SLACK],
    ];
    const hits: Feature[] = [...this.map.queryRenderedFeatures(box, { layers: PICKABLE.filter((l) => this.map.getLayer(l)) }), ...this.pickSprites(pt, PICK_SLACK)];
    const rank = (p: MapPick['pick']) => PICK_RANK.indexOf(p);
    const f = hits.filter((h) => h.properties?.pick).sort((a, b) => rank(a.properties!.pick) - rank(b.properties!.pick))[0];
    if (!f) return null;
    return { pick: toPick(f.properties!), at: [...(f.geometry as Point).coordinates] as [number, number] };
  }

  private handleClick(e: MapMouseEvent) {
    if (this.hives) {
      const [lon, lat] = [e.lngLat.lng, e.lngLat.lat];
      if (this.inHiveField(lon, lat)) this.cb.onPlaceHives(lon, lat);
      else this.cb.onPlaceError('Set the hives down inside their field.');
      return;
    }
    if (this.placing) {
      const [lon, lat] = [e.lngLat.lng, e.lngLat.lat];
      const v = this.validate(lon, lat);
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

  /** Show where a wing on `side` of the farmhouse would stand, green or red; null clears it. */
  previewWing(side: WingSide | null) {
    const src = this.map.getSource('ghost') as GeoJSONSource | undefined;
    const house = this.buildings.find((b) => b.type === 'farmhouse');
    if (!src || this.placing) return;
    if (!side || !house) {
      src.setData(EMPTY);
      return;
    }
    const ok = !('error' in validateWing(this.region, this.buildings, house, side));
    src.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: wingFootprint(house, side), properties: { ok } }] });
  }

  /** The wings a moving farmhouse takes along. */
  private movingWings(): WingSide[] {
    const p = this.placing;
    if (!p?.moving || p.type !== 'farmhouse') return [];
    return this.buildings.flatMap((b) => (b.wing ? [b.wing] : []));
  }

  /** Check the current placement at a spot. A moving building may overlap where it stands now, and a moving farmhouse its wings. */
  private validate(lon: number, lat: number) {
    const p = this.placing!;
    const wings = this.movingWings();
    const others = this.buildings.filter((b) => b.id !== p.moving && !(wings.length && b.wing));
    // Troughs and ponds may go on leased land too; buildings only on land the farm owns.
    const fields = BUILDINGS[p.type].kind === 'water' ? [...this.ownedIds, ...this.leasedIds] : this.ownedIds;
    return validatePlacement(this.region, fields, others, p.type, lon, lat, p.rotation, wings);
  }

  /** Whether a spot lies inside the field the hives are being set down on (its real outline, as `apply` checks). */
  private inHiveField(lon: number, lat: number): boolean {
    const f = this.hives && this.region.feature.get(this.hives.fieldId);
    return !!f && insideRings([lon, lat], f.geometry.coordinates);
  }

  /** The hives as they would stand round the pointer: green squares, or one red one off their field. */
  private hiveGhost(lon: number, lat: number): Feature[] {
    const h = this.hives!;
    const ok = this.inHiveField(lon, lat);
    const spots = ok ? hiveSpots(h.field, [lon, lat], h.count) : [[lon, lat] as [number, number]];
    const [kx, ky] = metresPerDeg(lat);
    const r = Math.max(HIVE_GHOST_M, HIVE_GHOST_PX * mpp(this.map.getZoom(), lat)) / 2;
    return spots.map(([x, y]) => ({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [[[x - r / kx, y - r / ky], [x + r / kx, y - r / ky], [x + r / kx, y + r / ky], [x - r / kx, y + r / ky], [x - r / kx, y - r / ky]]],
      },
      properties: { ok },
    }));
  }

  private updateGhost() {
    const src = this.map.getSource('ghost') as GeoJSONSource | undefined;
    if (!src) return;
    if (this.hives && this.lastMouse) {
      src.setData({ type: 'FeatureCollection', features: this.hiveGhost(...this.lastMouse) });
      return;
    }
    if (!this.placing || !this.lastMouse) {
      src.setData(EMPTY);
      return;
    }
    const [lon, lat] = this.lastMouse;
    const v = this.validate(lon, lat);
    const ok = !('error' in v);
    const p = this.placing;
    const spot = { lon, lat, rotation: p.rotation };
    const shapes: Feature[] = [{ type: 'Feature', geometry: footprint(p.type, lon, lat, p.rotation), properties: { ok } }];
    if (p.type === 'farmhouse') {
      // A farmhouse shows its courtyard, the wings it brings along when moved, and each side kept
      // for a wing (green where one would fit), so the player sees the whole farmstead before placing it.
      const wings = this.movingWings();
      shapes.push({ type: 'Feature', geometry: courtyardFootprint(spot), properties: { ok } });
      for (const side of wings) shapes.push({ type: 'Feature', geometry: wingFootprint(spot, side), properties: { ok } });
      const others = this.buildings.filter((b) => b.id !== p.moving && !(wings.length && b.wing));
      const room = ok ? wingRoom(this.region, others, { fieldId: v.fieldId, ...spot }) : [];
      for (const side of WING_SIDES.filter((x) => !wings.includes(x))) {
        shapes.push({ type: 'Feature', geometry: wingFootprint(spot, side), properties: { ok: room.includes(side), slot: true } });
      }
      // The yard round it all, faintly, under the rest.
      shapes.unshift({ type: 'Feature', geometry: yardOutline({ ...spot, slots: [...room, ...wings] }), properties: { ok, yard: true } });
      const net = dispatchFor(this.region).net;
      const drive = ok ? layDriveway(net, { ...spot, slots: [...room, ...wings] }) : null;
      if (drive) shapes.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: drivewayLine(net, drive) }, properties: { ok: true } });
    }
    src.setData({ type: 'FeatureCollection', features: shapes });
  }
}
