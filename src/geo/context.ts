// The real-world answers `apply` needs and the sim can't work out itself: field facts, road trips
// for field work, whether a building fits, and where neighbours settle. Built once per region.
import type { ApplyContext } from '../sim/apply';
import { BUILDINGS } from '../sim/data';
import { dispatchFor } from './dispatch';
import { validatePlacement, validateWing, wingRoom, wingSpot } from './placement';
import { fieldHasWater, type Region } from './region';
import { insideRings } from './polygon';
import { rivalSeeds } from './rivals';

const cache = new WeakMap<Region, ApplyContext>();

/** The `ApplyContext` for a region (made once): commands are checked against its fields, roads and buildings. */
export function regionContext(region: Region): ApplyContext {
  let ctx = cache.get(region);
  if (!ctx) cache.set(region, (ctx = makeContext(region)));
  return ctx;
}

function makeContext(region: Region): ApplyContext {
  return {
    fieldInfo(id) {
      const info = region.info.get(id);
      return info && { ...info, water: fieldHasWater(region, id) };
    },
    planTrip: (farm, fieldId, contractor) => dispatchFor(region).plan(farm, fieldId, contractor),
    hasSea: () => !!region.sea,
    placementError(farm, p) {
      // Water points may go on leased land too; buildings only on land the farm owns.
      const water = BUILDINGS[p.building].kind === 'water';
      const owned = Object.values(farm.fields)
        .filter((f) => water || f.tenure === 'owned')
        .map((f) => f.id);
      // A moved farmhouse takes its wings along: they are checked at the new spot, not in the way.
      const house = p.building === 'farmhouse' && !!p.moving;
      const others = farm.buildings.filter((b) => b.id !== p.moving && !(house && b.wing));
      const wings = house ? farm.buildings.flatMap((b) => (b.wing ? [b.wing] : [])) : [];
      const v = validatePlacement(region, owned, others, p.building, p.lon, p.lat, p.rotation, wings);
      if ('error' in v) return v.error;
      return v.fieldId === p.fieldId ? null : 'Build on a field you own.';
    },
    wingPlacement(farm, side) {
      const house = farm.buildings.find((b) => b.type === 'farmhouse');
      if (!house) return 'Place your farmhouse first.';
      const v = validateWing(region, farm.buildings, house, side);
      return 'error' in v ? v.error : { fieldId: house.fieldId, ...v };
    },
    wingPose: (house, side) => ({ fieldId: house.fieldId, ...wingSpot(house, side) }),
    wingRoom(farm, house, moving) {
      // A moving farmhouse and its wings are not in their own way.
      const others = moving ? farm.buildings.filter((b) => b.id !== moving && !b.wing) : farm.buildings;
      return wingRoom(region, others, house);
    },
    inField(fieldId, lon, lat) {
      const f = region.feature.get(fieldId);
      return !!f && insideRings([lon, lat], f.geometry.coordinates);
    },
    rivalSeeds: (homeFieldId, n, seed) => rivalSeeds(region, homeFieldId, n, seed),
  };
}
