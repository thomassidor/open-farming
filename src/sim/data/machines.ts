// Machines, the jobs they do, and contractors.
import { CROPS, type CropId } from './crops';

export type JobKind = 'plow' | 'sow' | 'harvest' | 'mow' | 'spread' | 'spray' | 'weed';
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
  | 'forageHarvester';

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
  /** Tractors: work speed multiplier. Implements/self-propelled: hectares per hour. */
  capacity: number;
  needsTractor: boolean;
  /** A tractor: pulls the implements that need one. */
  tractor?: boolean;
  /** Visual sprite. */
  sprite: 'tractor' | 'combine';
  /** Working width in metres (only used for the look of work strips). */
  width: number;
}

export const MACHINES: Record<MachineType, MachineDef> = {
  tractorSmall: { type: 'tractorSmall', name: 'Small tractor', price: 180_000, capacity: 1, needsTractor: false, tractor: true, sprite: 'tractor', width: 0 },
  tractorLarge: { type: 'tractorLarge', name: 'Large tractor', price: 550_000, capacity: 1.7, needsTractor: false, tractor: true, sprite: 'tractor', width: 0 },
  plow: { type: 'plow', name: 'Plough', price: 35_000, capacity: 1.2, needsTractor: true, sprite: 'tractor', width: 3 },
  seeder: { type: 'seeder', name: 'Seed drill', price: 45_000, capacity: 2.4, needsTractor: true, sprite: 'tractor', width: 4 },
  mower: { type: 'mower', name: 'Mower', price: 40_000, capacity: 2.5, needsTractor: true, sprite: 'tractor', width: 3 },
  combine: { type: 'combine', name: 'Combine harvester', price: 750_000, capacity: 2, needsTractor: false, sprite: 'combine', width: 6 },
  potatoHarvester: { type: 'potatoHarvester', name: 'Root harvester', price: 220_000, capacity: 0.6, needsTractor: true, sprite: 'tractor', width: 3 },
  spreader: { type: 'spreader', name: 'Spreader', price: 40_000, capacity: 6, needsTractor: true, sprite: 'tractor', width: 12 },
  baler: { type: 'baler', name: 'Baler', price: 110_000, capacity: 2, needsTractor: true, sprite: 'tractor', width: 3 },
  sprayer: { type: 'sprayer', name: 'Field sprayer', price: 90_000, capacity: 10, needsTractor: true, sprite: 'tractor', width: 24 },
  weeder: { type: 'weeder', name: 'Row hoe', price: 45_000, capacity: 3, needsTractor: true, sprite: 'tractor', width: 6 },
  forageHarvester: { type: 'forageHarvester', name: 'Forage harvester', price: 650_000, capacity: 2.5, needsTractor: false, sprite: 'combine', width: 6 },
};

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
    case 'harvest': {
      const w = crop ? CROPS[crop].harvestWith : 'combine';
      return w === 'mower' ? 'combine' : w;
    }
  }
}

/** Contractor price per hectare. Contractors use average machines (capacity of the implement). */
export const CONTRACTOR_PER_HA: Record<JobKind, number> = {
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
 * Driving machines out to a field. The road speed is in game terms, well below a real tractor's,
 * so the trip takes long enough to watch at normal game speed.
 */
export const TRAVEL = { setupHours: 0.5, kmPerHour: 3 };
