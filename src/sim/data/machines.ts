// Machines, the jobs they do, and contractors.
import { CROPS, type CropId } from './crops';

export type JobKind = 'plow' | 'sow' | 'harvest' | 'mow' | 'spread' | 'spray' | 'weed' | 'water' | 'feed';

/** Jobs that carry something out to the animals on a field rather than working its area. */
export type DeliveryKind = 'water' | 'feed';
export function isDelivery(kind: JobKind): kind is DeliveryKind {
  return kind === 'water' || kind === 'feed';
}
export type MachineType =
  | 'tractorSmall'
  | 'tractorLarge'
  | 'plow'
  | 'seeder'
  | 'mower'
  | 'combine'
  | 'potatoHarvester'
  | 'spreader'
  | 'baler'
  | 'sprayer'
  | 'weeder'
  | 'forageHarvester'
  | 'waterTank'
  | 'trailer';

/** A repair costs this share of the machine's price for each unit of condition restored. */
export const REPAIR_SHARE = 0.2;

/** How machines wear: slower as they wear, and liable to break down when worn out. */
export const WEAR = {
  /** Below this condition a working machine may break down (hourly chance: the difficulty's `breakdownChance`). */
  breakdownBelow: 0.3,
  /** A breakdown stops the job for this many hours, plus up to `repairHoursExtra` more. */
  repairHours: 6,
  repairHoursExtra: 18,
  /** The mechanic's call-out, as a share of the machine's price. */
  callOut: 0.02,
  /** Work speed is `min(1, slowest + perCondition × condition)`: full down to condition 0.5, 60% when worn out. */
  slowest: 0.6,
  perCondition: 0.8,
};

export interface MachineDef {
  type: MachineType;
  name: string;
  price: number;
  needsTractor: boolean;
  /** A tractor: pulls the implements that need one. */
  tractor?: boolean;
  /** Tractors: the share of an implement's top working speed they pull it at. */
  pull?: number;
  /** Implements and self-propelled machines: top working speed on the field, km/h in game time. */
  workKmh?: number;
  /** Visual sprite. */
  sprite: 'tractor' | 'combine';
  /** Working width in metres: with the working speed it sets the hectares an hour, and on the map the lane spacing. 0 for carts. */
  width: number;
  /** What a cart (width 0) is for, for the shop. */
  note?: string;
}

// Working speeds are game speeds, well below a real machine's, and below the road speed
// (`TRAVEL.kmPerHour`), so field work is calm to watch; the widths are close to real ones.
export const MACHINES: Record<MachineType, MachineDef> = {
  tractorSmall: { type: 'tractorSmall', name: 'Small tractor', price: 180_000, pull: 0.75, needsTractor: false, tractor: true, sprite: 'tractor', width: 0 },
  tractorLarge: { type: 'tractorLarge', name: 'Large tractor', price: 550_000, pull: 1, needsTractor: false, tractor: true, sprite: 'tractor', width: 0 },
  plow: { type: 'plow', name: 'Plough', price: 35_000, workKmh: 3, needsTractor: true, sprite: 'tractor', width: 4 },
  seeder: { type: 'seeder', name: 'Seed drill', price: 45_000, workKmh: 4, needsTractor: true, sprite: 'tractor', width: 6 },
  mower: { type: 'mower', name: 'Mower', price: 40_000, workKmh: 4, needsTractor: true, sprite: 'tractor', width: 6 },
  combine: { type: 'combine', name: 'Combine harvester', price: 750_000, workKmh: 3, needsTractor: false, sprite: 'combine', width: 6 },
  potatoHarvester: { type: 'potatoHarvester', name: 'Root harvester', price: 220_000, workKmh: 2, needsTractor: true, sprite: 'tractor', width: 3 },
  spreader: { type: 'spreader', name: 'Spreader', price: 40_000, workKmh: 4, needsTractor: true, sprite: 'tractor', width: 18 },
  baler: { type: 'baler', name: 'Baler', price: 110_000, workKmh: 4, needsTractor: true, sprite: 'tractor', width: 6 },
  sprayer: { type: 'sprayer', name: 'Field sprayer', price: 90_000, workKmh: 4, needsTractor: true, sprite: 'tractor', width: 24 },
  weeder: { type: 'weeder', name: 'Row hoe', price: 45_000, workKmh: 4, needsTractor: true, sprite: 'tractor', width: 6 },
  forageHarvester: { type: 'forageHarvester', name: 'Forage harvester', price: 650_000, workKmh: 4, needsTractor: false, sprite: 'combine', width: 6 },
  waterTank: { type: 'waterTank', name: 'Water tank', price: 30_000, needsTractor: true, sprite: 'tractor', width: 0, note: 'Refills the troughs out in the fields' },
  trailer: { type: 'trailer', name: 'Farm trailer', price: 35_000, needsTractor: true, sprite: 'tractor', width: 0, note: 'Carts hay, silage and grain out to the animals' },
};

/** Hectares an hour a machine works at a share `pull` of its top speed (a tractor's `pull`; 1 for self-propelled machines). */
export function haPerHour(m: MachineDef, pull = 1): number {
  return (m.width * (m.workKmh ?? 0) * pull) / 10;
}

/** Implement needed per job. Harvest depends on the crop. */
export function implementFor(kind: JobKind, crop?: CropId): MachineType {
  switch (kind) {
    case 'plow':
      return 'plow';
    case 'sow':
      return 'seeder';
    case 'mow':
      return 'mower';
    case 'spread':
      return 'spreader';
    case 'spray':
      return 'sprayer';
    case 'weed':
      return 'weeder';
    case 'water':
      return 'waterTank';
    case 'feed':
      return 'trailer';
    case 'harvest': {
      const w = crop ? CROPS[crop].harvestWith : 'combine';
      return w === 'mower' ? 'combine' : w;
    }
  }
}

/** Contractor price per hectare. Contractors pull at full speed. Deliveries are priced per trip (`DELIVERY`). */
export const CONTRACTOR_PER_HA: Record<Exclude<JobKind, DeliveryKind>, number> = {
  plow: 750,
  sow: 500,
  harvest: 1200,
  mow: 700, // mowing and baling
  spread: 350,
  spray: 150,
  weed: 250,
};
export const CONTRACTOR_POTATO_HARVEST_PER_HA = 3000;
/** Own machines: fuel per hectare (wear is paid in repairs). */
export const OWN_COST_PER_HA = 100;
/**
 * Driving machines out to a field: hitching up, then the road. The road speed is in game terms,
 * well below a real tractor's so the trip can be watched, but above every working speed.
 */
export const TRAVEL = { setupHours: 0.5, kmPerHour: 8 };

/**
 * Water and feed carted out to a field: hours on the field (filling the troughs, or unloading),
 * plus `perUnit` hours a trough or a tonne, and a contractor's charge a trip.
 */
export const DELIVERY: Record<DeliveryKind, { hours: number; perUnit: number; contractor: number }> = {
  water: { hours: 0.5, perUnit: 0.2, contractor: 800 },
  feed: { hours: 0.5, perUnit: 0.25, contractor: 1_000 },
};
/** Own machines: fuel for a delivery trip. */
export const OWN_COST_PER_TRIP = 150;
