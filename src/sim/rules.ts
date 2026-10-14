// Read-only rules for player actions: what something costs today and whether it may be done.
// Commands check these before changing anything, and the UI shows the same answers.
import { BUILDINGS, ECONOMY, HEDGE, MACHINES, SPECIES, type BuildingType, type MachineType, type Species } from './data';
import { waterCapacity } from './animals';
import { landPrice } from './economy';
import { SEASON_MONTHS, inMonths, toDate } from './calendar';
import { lockedReason } from './progress';
import { landDiscount, machineDiscount } from './offers';
import type { Farm, FieldInfo, FieldState, Herd, World } from './state';

/** What buying a field costs today, with any discount from a retiring neighbour. */
export function fieldPrice(w: World, farm: Farm, info: FieldInfo): number {
  return Math.round(landPrice(info.ha, info.soil) * landDiscount(w, farm));
}

/** What a new machine costs today, with any dealer's sale. */
export function machinePrice(w: World, farm: Farm, type: MachineType): number {
  return Math.round(MACHINES[type].price * machineDiscount(w, farm));
}

/** Machines the farm's buildings have room for. */
export function machineSlots(farm: Farm) {
  return farm.buildings.reduce((a, b) => a + BUILDINGS[b.type].machineSlots, 0);
}

/** What moving a building costs. The farmhouse is free to build but not to move; a trough is just carried. */
export function relocateCost(type: BuildingType): number {
  const share = Math.round(BUILDINGS[type].price * ECONOMY.relocateShare);
  return BUILDINGS[type].kind === 'water' ? share : Math.max(ECONOMY.relocateMin, share);
}

/** Why animals of this species can't go to `loc`, or null. */
export function locationError(farm: Farm, sp: Species, loc: Herd['location']): string | null {
  if (loc.kind === 'field') {
    const f = farm.fields[loc.id];
    if (!f) return 'Not your field.';
    if (sp === 'bees') return null; // hives stand anywhere, among crops too
    if (!f.fenced) return 'The field needs a fence first.';
    if (!waterCapacity(farm, loc.id)) return 'The animals need water there first: put up a trough or dig a pond.';
    if (f.status === 'growing' || f.status === 'ripe') return 'The animals would eat your crop!';
    if (f.jobId) return 'Field work is in progress.';
    return null;
  }
  const b = farm.buildings.find((x) => x.id === loc.id);
  if (!b) return 'No such building.';
  if (BUILDINGS[b.type].type !== SPECIES[sp].housedIn) return `${SPECIES[sp].plural} can't live in a ${BUILDINGS[b.type].name.toLowerCase()}.`;
  return null;
}

/** What planting a shelterbelt round a field costs. */
export function hedgeCost(f: FieldState): number {
  return Math.round(f.perimeterM * HEDGE.perMetre);
}

/** What grubbing a shelterbelt out costs. */
export function hedgeRemovalCost(f: FieldState): number {
  return Math.round(f.perimeterM * HEDGE.removePerMetre);
}

/** Why a shelterbelt can't be planted round this field now, or null. */
export function hedgeBlocker(w: World, farm: Farm, f: FieldState): string | null {
  if (f.tenure !== 'owned') return 'Plant hedges on land you own.';
  if (f.hedge !== null) return 'There is a shelterbelt here already.';
  const locked = lockedReason(farm, 'perk', 'hedges');
  if (locked) return locked;
  if (!inMonths(toDate(w.hour).month, SEASON_MONTHS.hedgePlanting)) return 'Hedges are planted from November to March, while the plants are dormant.';
  return null;
}

/** The longest farm name a player may give. */
export const MAX_FARM_NAME = 30;

/** A farm name as typed, tidied: no control characters, single spaces, no spaces at the ends. */
export function tidyFarmName(name: string): string {
  return name.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
}
