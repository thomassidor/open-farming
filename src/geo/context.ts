// The real-world answers `apply` needs and the sim can't work out itself: field facts, road trips
// for field work, whether a building fits, and where neighbours settle. Built once per region.
import type { ApplyContext } from '../sim/apply';
import { BUILDINGS } from '../sim/data';
import { dispatchFor } from './dispatch';
import { validatePlacement } from './placement';
import { fieldHasWater, type Region } from './region';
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
    placementError(farm, p) {
      // Water points may go on leased land too; buildings only on land the farm owns.
      const water = BUILDINGS[p.building].kind === 'water';
      const owned = Object.values(farm.fields)
        .filter((f) => water || f.tenure === 'owned')
        .map((f) => f.id);
      const others = p.moving ? farm.buildings.filter((b) => b.id !== p.moving) : farm.buildings;
      const v = validatePlacement(region, owned, others, p.building, p.lon, p.lat, p.rotation);
      if ('error' in v) return v.error;
      return v.fieldId === p.fieldId ? null : 'Build on a field you own.';
    },
    rivalSeeds: (homeFieldId, n, seed) => rivalSeeds(region, homeFieldId, n, seed),
  };
}
