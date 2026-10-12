// The farmstead: the farmhouse with its courtyard and the wings built around it (a four-winged
// farm, firelænget gård), and what each wing does. Where a wing stands is worked out by the geo
// layer (`ApplyContext.wingPlacement`); the sim only checks the rules and books the money.
import { BUILDINGS, FARMSTEAD, HONEY, SPECIES, WING_SIDES, type BuildingType, type WingSide } from './data';
import { addMoney, formatMoney, price, repairCost } from './economy';
import { lockedReason } from './progress';
import { log, nextId, type Building, type Farm, type GameState, type Machine, type World } from './state';
import type { GameDate } from './calendar';

/** Where a building stands: its field, centre and rotation. */
export interface Pose {
  fieldId: string;
  lon: number;
  lat: number;
  rotation: number;
}

/** The farm's farmhouse, if it has one yet. */
export function farmhouseOf(farm: Farm): Building | undefined {
  return farm.buildings.find((b) => b.type === 'farmhouse');
}

/** True if the farmstead has a wing of this type. */
export function hasWing(farm: Farm, type: BuildingType): boolean {
  return farm.buildings.some((b) => b.type === type && !!b.wing);
}

/** The farmhouse's sides kept for wings (those with room for one) that have no wing yet. */
export function freeSides(farm: Farm): WingSide[] {
  const kept = farmhouseOf(farm)?.slots;
  return WING_SIDES.filter((side) => !farm.buildings.some((b) => b.wing === side) && (!kept || kept.includes(side)));
}

/** The farmhouse's wings. */
export function wingsOf(farm: Farm): Building[] {
  return farm.buildings.filter((b) => !!b.wing);
}

/**
 * Build a wing of `type` onto the farmhouse's `side`, standing at `pose` (worked out by the geo
 * layer from the farmhouse, which has already checked that it fits). One wing of each type.
 */
export function buildWing(w: World, farm: Farm, type: BuildingType, side: WingSide, pose: Pose): string | null {
  const def = BUILDINGS[type];
  if (def.kind !== 'wing') return 'That isn’t a wing of the farmhouse.';
  const house = farmhouseOf(farm);
  if (!house) return 'Place your farmhouse first.';
  const locked = lockedReason(farm, 'building', type);
  if (locked) return locked;
  if (hasWing(farm, type)) return `You already have a ${def.name.toLowerCase()}.`;
  if (farm.buildings.some((b) => b.wing === side)) return 'There is already a wing on that side.';
  if (house.slots && !house.slots.includes(side)) return 'There is no room for a wing on that side of the farmhouse.';
  if (farm.fields[house.fieldId]?.jobId) return 'Wait for the field work to finish.';
  if (farm.money < def.price) return 'Not enough money.';
  addMoney(w, farm, -def.price, 'Buildings');
  farm.buildings.push({ id: nextId(farm, 'b'), type, ...pose, wing: side });
  log(w, farm, `Built a ${def.name.toLowerCase()} onto the farmhouse.`, 'good');
  return null;
}

/**
 * Fill in the sides kept for wings on farmhouses that don't record them (games from before they
 * were kept), from `room`: where the region says a wing would fit. A wing already built keeps its side.
 */
export function refreshFarmsteads(s: GameState, room: (farm: Farm, house: Building) => WingSide[]) {
  for (const farm of Object.values(s.farms)) {
    const house = farmhouseOf(farm);
    if (!house || house.slots) continue;
    house.slots = [...new Set([...room(farm, house), ...wingsOf(farm).map((b) => b.wing!)])].sort();
  }
}

/** What servicing a machine costs this farm: less with a workshop of its own. */
export function serviceCost(farm: Farm, m: Machine): number {
  return Math.round(repairCost(m) * (hasWing(farm, 'workshop') ? FARMSTEAD.workshopRepairShare : 1));
}

/** The 1st of the month: the farmhand's wage. */
export function payWages(w: World, farm: Farm) {
  if (hasWing(farm, 'farmhand')) addMoney(w, farm, -FARMSTEAD.farmhandWage, 'Wages');
}

/**
 * The farm shop's day, after the animals': some of today's eggs go out at the gate for more, and
 * on Saturdays a few sacks of potatoes from the store. Each is booked as the extra it earns over
 * the usual sale ('Farm shop'), the eggs having been sold already.
 */
export function farmShopDay(w: World, farm: Farm, d: GameDate) {
  if (!hasWing(farm, 'farmShop')) return;
  const egg = SPECIES.hen.produce!;
  const eggs = farm.herds.filter((h) => h.species === 'hen').reduce((a, h) => a + h.count * egg.perDay * h.health, 0);
  const sold = Math.min(FARMSTEAD.shopEggsPerDay, eggs);
  if (sold > 0) addMoney(w, farm, sold * egg.price * (FARMSTEAD.premium - 1), 'Farm shop');
  if (d.weekday === 'Sat') {
    const t = Math.min(FARMSTEAD.shopPotatoesPerWeek, farm.storage.potatoes);
    if (t > 0.01) {
      farm.storage.potatoes -= t;
      addMoney(w, farm, t * price(w, 'potatoes') * FARMSTEAD.potatoPremium, 'Farm shop');
    }
  }
}

/** Honey day: some of the honey sold at the gate brings the shop's extra on top of the sale. */
export function shopHoney(w: World, farm: Farm, kg: number) {
  if (!hasWing(farm, 'farmShop') || kg <= 0) return;
  const extra = Math.min(FARMSTEAD.shopHoneyKg, kg) * HONEY.price * (FARMSTEAD.premium - 1);
  addMoney(w, farm, extra, 'Farm shop');
  log(w, farm, `The farm shop sold some of the honey in jars, for ${formatMoney(extra)} more.`, 'money');
}
