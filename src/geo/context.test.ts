import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { apply } from '../sim/apply';
import { landPrice, startBudget } from '../sim/economy';
import { PLAYER, newGame, npcFarms } from '../sim/state';
import { regionContext } from './context';
import { fieldPath, pathPoint } from './fieldLanes';
import { courtyardFootprint, validatePlacement, validateWing } from './placement';
import { regionFromData } from './region';
import { area as turfArea, booleanPointInPolygon, distance as turfDistanceKm, polygon as turfPolygon } from '@turf/turf';
import { dispatchFor } from './dispatch';
import { DRIVE_MIN_M, carvedField, driveway, plotParts } from './farmstead';

const turfDistance = (a: [number, number], b: [number, number]) => turfDistanceKm(a, b, { units: 'meters' });

const region = regionFromData(JSON.parse(readFileSync('public/data/regions/kirke-hyllinge.json', 'utf8')));
const ctx = regionContext(region);
/** An affordable home field, and a point inside it where a farmhouse fits. */
const midpoint = (id: string) => pathPoint(fieldPath(region.feature.get(id)!.geometry), 0.5).pos;
const home = [...region.info.values()].find(
  (f) => f.ha > 3 && landPrice(f.ha, f.soil) <= startBudget() && 'fieldId' in validatePlacement(region, [f.id], [], 'farmhouse', ...midpoint(f.id), 0),
)!;
const [lon, lat] = midpoint(home.id);

function started() {
  const s = newGame(region.id, 3);
  expect(apply(s, PLAYER, { type: 'startFarm', fieldId: home.id, rivals: 2 }, ctx)).toBeNull();
  return s;
}

describe('regionContext', () => {
  it('starts a farm with neighbours from the region', () => {
    const s = started();
    expect(s.farms.p1.fields[home.id].ha).toBe(home.ha);
    expect(npcFarms(s)).toHaveLength(2);
    expect(npcFarms(s).every((r) => !r.fields[home.id])).toBe(true);
  });

  it('checks building placement against the real field shapes', () => {
    const s = started();
    const place = (fieldId: string, x: number, y: number) => apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId, lon: x, lat: y, rotation: 0 }, ctx);
    expect(place(home.id, lon + 0.05, lat + 0.05)).toBe('Build on a field you own.');
    const other = [...region.info.keys()].find((id) => id !== home.id)!;
    expect(place(other, lon, lat)).toBe('Build on a field you own.');
    expect(s.farms.p1.buildings).toHaveLength(0);
    expect(place(home.id, lon, lat)).toBeNull();
    // A building may be moved onto (part of) where it stands, but nothing may be built on top of it.
    const house = s.farms.p1.buildings[0];
    expect(apply(s, PLAYER, { type: 'moveBuilding', buildingId: house.id, fieldId: home.id, lon, lat, rotation: 10 }, ctx)).toBeNull();
    s.farms.p1.money = 1e7;
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'barn', fieldId: home.id, lon, lat, rotation: 0 }, ctx)).toBe('Too close to another building.');
  });

  it('finds natural water on a field, and lets troughs onto leased land', () => {
    expect(ctx.fieldInfo('f38')!.water).toBe(true);
    expect(ctx.fieldInfo(home.id)!.water).toBe(false);
    const s = started();
    s.farms.p1.money = 1e7;
    const leased = [...region.info.values()].find((f) => f.id !== home.id && !s.world.owners[f.id] && f.ha > 2 && !ctx.fieldInfo(f.id)!.water)!;
    expect(apply(s, PLAYER, { type: 'leaseField', fieldId: leased.id }, ctx)).toBeNull();
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: home.id, lon, lat, rotation: 0 }, ctx)).toBeNull();
    const [x, y] = midpoint(leased.id);
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'barn', fieldId: leased.id, lon: x, lat: y, rotation: 0 }, ctx)).toBe('Build on a field you own.');
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'trough', fieldId: leased.id, lon: x, lat: y, rotation: 0 }, ctx)).toBeNull();
  });

  it('builds wings onto the farmhouse around its courtyard, and moves them with it', () => {
    const s = started();
    s.farms.p1.money = 1e7;
    // A field big enough for the whole farmstead, and a spot where it fits.
    const spots = [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => pathPoint(fieldPath(region.feature.get(home.id)!.geometry), t).pos);
    const rotation = (fieldPath(region.feature.get(home.id)!.geometry).angle * 180) / Math.PI;
    const fits = (x: number, y: number) => {
      const house = { id: 'h', type: 'farmhouse' as const, fieldId: home.id, lon: x, lat: y, rotation };
      return !ctx.placementError(s.farms.p1, { building: 'farmhouse', fieldId: home.id, lon: x, lat: y, rotation }) && !('error' in validateWing(region, [house], house, 'back'));
    };
    const spot = spots.find(([x, y]) => fits(x, y))!;
    expect(spot).toBeDefined();
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: home.id, lon: spot[0], lat: spot[1], rotation }, ctx)).toBeNull();
    const house = s.farms.p1.buildings[0];
    // Nothing may be built in the courtyard.
    const yard = ctx.wingPose(house, 'back');
    const mid: [number, number] = [(house.lon + yard.lon) / 2, (house.lat + yard.lat) / 2];
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'silo', fieldId: home.id, lon: mid[0], lat: mid[1], rotation: 0 }, ctx)).toBe('Too close to another building.');
    const built = (['left', 'right', 'back'] as const).filter((side) => !apply(s, PLAYER, { type: 'buildWing', wing: side === 'back' ? 'hayloft' : side === 'left' ? 'workshop' : 'farmShop', side }, ctx));
    if (s.farms.p1.progress.learned.length === 0) expect(built).toEqual(['back']); // only the hayloft is learned
    const loft = s.farms.p1.buildings.find((b) => b.type === 'hayloft')!;
    expect(loft.wing).toBe('back');
    // The wing stands 33 m out from the house, across the courtyard.
    expect(turfDistance([house.lon, house.lat], [loft.lon, loft.lat])).toBeCloseTo(33, 0);
    // Moving the farmhouse a little carries the hayloft along.
    const moved = { lon: house.lon + 0.00005, lat: house.lat };
    expect(apply(s, PLAYER, { type: 'moveBuilding', buildingId: house.id, fieldId: home.id, ...moved, rotation }, ctx)).toBeNull();
    expect(loft.lon).toBeCloseTo(ctx.wingPose({ fieldId: home.id, ...moved, rotation }, 'back').lon, 9);
    // A farmhouse at the field's very edge has no room for itself or its courtyard.
    const edge = region.feature.get(home.id)!.geometry.coordinates[0][0];
    expect(validatePlacement(region, [home.id], [], 'farmhouse', edge[0], edge[1], 0)).toHaveProperty('error');
  });

  it('carves the farmstead out of the field and lays a driveway to the road', () => {
    const s = started();
    s.farms.p1.money = 1e7;
    const geo = region.feature.get(home.id)!;
    const path = fieldPath(geo.geometry);
    const rotation = (path.angle * 180) / Math.PI;
    // The spot furthest along the lanes where the farmhouse fits, so it is well away from the road.
    const spot = [0.5, 0.6, 0.4, 0.7, 0.3].map((t) => pathPoint(path, t).pos).find(([x, y]) => !ctx.placementError(s.farms.p1, { building: 'farmhouse', fieldId: home.id, lon: x, lat: y, rotation }))!;
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: home.id, lon: spot[0], lat: spot[1], rotation }, ctx)).toBeNull();
    const house = s.farms.p1.buildings[0];
    expect(house.slots!.length).toBeGreaterThan(0);
    // Nothing else may be built where a wing is kept.
    const slot = ctx.wingPose(house, house.slots![0]);
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'silo', fieldId: home.id, lon: slot.lon, lat: slot.lat, rotation }, ctx)).toBe('Too close to another building.');
    // The field as farmed has the plot (and any driveway) taken out, and no work lane runs through the courtyard.
    const net = dispatchFor(region).net;
    const carved = carvedField(region, net, home.id, s.farms.p1)!;
    const plot = plotParts(house).reduce((a, p) => a + turfArea(p), 0);
    expect(turfArea(geo) - turfArea(carved.shape)).toBeGreaterThan(plot * 0.95);
    const yard = turfPolygon(courtyardFootprint(house).coordinates);
    expect(dispatchFor(region).fieldPath(home.id, s.farms.p1)!.coords.some((c) => booleanPointInPolygon(c, yard))).toBe(false);
    // A driveway runs from the plot's edge to a road, and machines leaving the farmhouse take it.
    const drive = driveway(net, house);
    if (drive) {
      expect(net.closestPoint(drive[1]).dist).toBeLessThan(0.5);
      expect(net.dist(drive[0], drive[1])).toBeGreaterThan(DRIVE_MIN_M);
      const r = dispatchFor(region).route([house.lon, house.lat], home.id, s.farms.p1)!;
      expect(r.coords[1]).toEqual(drive[0]);
      expect(r.coords[2]).toEqual(drive[1]);
    } else expect(net.closestPoint([house.lon, house.lat]).dist).toBeLessThan(80);
  });

  it('sends contractors from a yard by road', () => {
    const s = started();
    expect(apply(s, PLAYER, { type: 'startJob', fieldId: home.id, kind: 'plow', contractor: true }, ctx)).toBeNull();
    const job = Object.values(s.farms.p1.jobs)[0];
    expect(job.from).not.toBeNull();
    expect(job.travelTotal).toBeGreaterThan(0);
  });
});
