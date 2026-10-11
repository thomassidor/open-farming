// Game content definitions. Numbers are tuned for a calm "cozy-light" pace, loosely
// inspired by Danish farming (prices in DKK).

export type CropId = 'winterWheat' | 'springBarley' | 'oats' | 'winterRapeseed' | 'potatoes' | 'grass' | 'catchCrop';
export type Commodity = 'wheat' | 'barley' | 'oats' | 'rapeseed' | 'potatoes' | 'hay' | 'straw';
export type JobKind = 'plow' | 'sow' | 'harvest' | 'mow' | 'spread';
export type MachineType =
  | 'tractorSmall'
  | 'tractorLarge'
  | 'plow'
  | 'seeder'
  | 'mower'
  | 'combine'
  | 'potatoHarvester'
  | 'spreader'
  | 'baler';
export type Species = 'cow' | 'sheep' | 'pig' | 'beef';
export type BuildingType = 'farmhouse' | 'barn' | 'silo' | 'machineShed' | 'cowshed' | 'pigsty';
export type Difficulty = 'cozy' | 'hard';

/**
 * Every penalty knob, per difficulty. "Relaxed" (cozy) rewards good planning and forgives neglect;
 * "Challenging" (hard) makes the same mistakes cost two to three times as much.
 */
export interface Tuning {
  name: string;
  description: string;
  /** Yield lost when a crop follows one of its own family. */
  rotationPenalty: number;
  /** Share of milk lost by dairy cows out on pasture in winter without a cowshed or barn on the field. */
  winterMilkLoss: number;
  /** Daily health lost by those cows; recovery from good feeding is +0.01 a day. */
  winterHealthLoss: number;
  /** Share of the contract value charged on tonnes not delivered in time. */
  contractPenalty: number;
  /** Health lost by a small winter crop on each night of hard frost. */
  frostKill: number;
  /** Health lost by a nearly ripe cereal or rapeseed crop flattened in a storm. */
  stormLodging: number;
  /** Machine condition lost per working hour. */
  wearRate: number;
  /** Chance per working hour that a worn machine (condition below 0.3) breaks down. */
  breakdownChance: number;
  /** Longest wait, in hours, for a contractor at the height of the season. */
  contractorPeakWait: number;
  /** Contractors are also booked up in the spring rush. */
  springRush: boolean;
}

export const DIFFICULTY: Record<Difficulty, Tuning> = {
  cozy: {
    name: 'Relaxed',
    description: 'Good planning is rewarded, and mistakes cost a little.',
    rotationPenalty: 0.08,
    winterMilkLoss: 0.15,
    winterHealthLoss: 0,
    contractPenalty: 0.1,
    frostKill: 0.03,
    stormLodging: 0.04,
    wearRate: 0.004,
    breakdownChance: 0.03,
    contractorPeakWait: 30,
    springRush: false,
  },
  hard: {
    name: 'Challenging',
    description: 'Rotation, weather and wear matter more. For experienced farmers.',
    rotationPenalty: 0.2,
    winterMilkLoss: 0.35,
    winterHealthLoss: 0.015,
    contractPenalty: 0.25,
    frostKill: 0.08,
    stormLodging: 0.1,
    wearRate: 0.008,
    breakdownChance: 0.08,
    contractorPeakWait: 72,
    springRush: true,
  },
};

/** Crop families for rotation: following a crop with one of its own family costs yield. */
export type CropFamily = 'cereal' | 'oilseed' | 'root' | 'ley' | 'cover';

/** Day-of-year windows, inclusive. Windows may wrap the new year. */
export interface Window {
  from: number;
  to: number;
}

export interface CropDef {
  id: CropId;
  name: string;
  /** What harvesting yields. */
  product: Commodity;
  sowWindow: Window;
  /** Effective growing days to ripeness (winter days count only a little). */
  growDays: number;
  /** Tonnes per hectare under ideal conditions. */
  baseYield: number;
  seedCostPerHa: number;
  /** Which harvest job and machine this crop needs. */
  harvestWith: 'combine' | 'potatoHarvester' | 'mower';
  family: CropFamily;
  /** Soil nitrogen (fertility) the harvest takes out of the field. */
  nUse: number;
  /** Nitrogen added per growing day (clover fixes it from the air). */
  nFix?: number;
  perennial?: boolean;
  /** Never harvested: grows until ploughed in, feeding the soil (catch crops). */
  cover?: boolean;
  /** Colours used for the field texture: [young, mature, ripe]. */
  colors: [string, string, string];
  /** Optional flowering colour shown mid-growth (rapeseed!). */
  bloom?: string;
}

const d = (month: number, day: number) => {
  // day-of-year for a non-leap year, month 1-12
  const starts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  return starts[month - 1] + day;
};

export const CROPS: Record<CropId, CropDef> = {
  winterWheat: {
    id: 'winterWheat',
    name: 'Winter wheat',
    product: 'wheat',
    sowWindow: { from: d(9, 1), to: d(10, 31) },
    growDays: 200,
    baseYield: 8,
    seedCostPerHa: 900,
    harvestWith: 'combine',
    family: 'cereal',
    nUse: 0.4,
    colors: ['#7fb24a', '#5f9a35', '#d9b65a'],
  },
  springBarley: {
    id: 'springBarley',
    name: 'Spring barley',
    product: 'barley',
    sowWindow: { from: d(3, 1), to: d(5, 5) },
    growDays: 125,
    baseYield: 6,
    seedCostPerHa: 750,
    harvestWith: 'combine',
    family: 'cereal',
    nUse: 0.3,
    colors: ['#8cc05a', '#6fa743', '#e3c977'],
  },
  oats: {
    id: 'oats',
    name: 'Oats',
    product: 'oats',
    sowWindow: { from: d(3, 1), to: d(5, 5) },
    growDays: 130,
    baseYield: 5.5,
    seedCostPerHa: 650,
    harvestWith: 'combine',
    family: 'cereal',
    nUse: 0.25,
    colors: ['#93c27a', '#73a85a', '#d8c58e'],
  },
  winterRapeseed: {
    id: 'winterRapeseed',
    name: 'Winter rapeseed',
    product: 'rapeseed',
    sowWindow: { from: d(8, 10), to: d(9, 15) },
    growDays: 205,
    baseYield: 4,
    seedCostPerHa: 1100,
    harvestWith: 'combine',
    family: 'oilseed',
    nUse: 0.35,
    colors: ['#5d9a4a', '#4f8a3d', '#8a7a45'],
    bloom: '#f2d62c',
  },
  potatoes: {
    id: 'potatoes',
    name: 'Potatoes',
    product: 'potatoes',
    sowWindow: { from: d(4, 1), to: d(5, 20) },
    growDays: 140,
    baseYield: 35,
    seedCostPerHa: 9000,
    harvestWith: 'potatoHarvester',
    family: 'root',
    nUse: 0.4,
    colors: ['#6f9a4c', '#3f7a35', '#7a6a45'],
  },
  grass: {
    id: 'grass',
    name: 'Grass & clover',
    product: 'hay',
    sowWindow: { from: d(3, 15), to: d(9, 1) },
    growDays: 50,
    baseYield: 3.5, // per cut
    seedCostPerHa: 600,
    harvestWith: 'mower',
    family: 'ley',
    nUse: 0.12,
    nFix: 0.002,
    perennial: true,
    colors: ['#7bb15a', '#4e9a3e', '#4e9a3e'],
  },
  catchCrop: {
    id: 'catchCrop',
    name: 'Catch crop',
    product: 'hay', // never harvested
    sowWindow: { from: d(8, 1), to: d(9, 15) },
    growDays: 70,
    baseYield: 0,
    seedCostPerHa: 300,
    harvestWith: 'mower',
    family: 'cover',
    nUse: 0,
    cover: true,
    colors: ['#8ec26a', '#5e9e45', '#5e9e45'],
  },
};

/** Nitrogen a fully grown catch crop gives back when ploughed in. */
export const CATCH_CROP_N = 0.25;
/** Soil fertility runs from 0 (worn out) to this; above 1 there is no further gain. */
export const N_MAX = 1.3;
/** Yearly nitrogen released by the soil itself, so neglect never ends at zero. */
export const N_MINERALISE = 0.03;
/** Bought mineral fertiliser: price per hectare and nitrogen added. */
export const FERTILISER_PER_HA = 700;
export const FERTILISER_N = 0.35;
/** Spreading is only possible until the crop is this far grown. */
export const SPREAD_UNTIL_GROWTH = 0.5;

export interface CommodityDef {
  id: Commodity;
  name: string;
  /** DKK per tonne. */
  basePrice: number;
}

export const COMMODITIES: Record<Commodity, CommodityDef> = {
  wheat: { id: 'wheat', name: 'Wheat', basePrice: 1500 },
  barley: { id: 'barley', name: 'Barley', basePrice: 1350 },
  oats: { id: 'oats', name: 'Oats', basePrice: 1300 },
  rapeseed: { id: 'rapeseed', name: 'Rapeseed', basePrice: 3200 },
  potatoes: { id: 'potatoes', name: 'Potatoes', basePrice: 850 },
  hay: { id: 'hay', name: 'Hay & silage', basePrice: 700 },
  straw: { id: 'straw', name: 'Straw', basePrice: 450 },
};

/** EU basic area payment (grundbetaling), paid on 1 December per hectare farmed. */
export const AREA_PAYMENT_PER_HA = 1_500;
/** Eco-scheme bonus for land under grass or a catch crop on that day. */
export const ECO_BONUS_PER_HA = 400;
/** Organic farming: years of conversion, then price premiums. No mineral fertiliser from the start. */
export const ORGANIC = { conversionYears: 2, cropPremium: 1.35, milkPremium: 1.2 };
/** Quality above this is sold as premium (malting barley, bread wheat); below `feedGrade` as feed. */
export const QUALITY = { premium: 1.05, feedGrade: 0.92, min: 0.8, max: 1.15 };

/** Ploughing, sowing and spreading stop when the soil is wetter than this; harvesting and mowing above `harvest`. */
export const WET_SOIL = { work: 0.85, harvest: 0.9 };
/** Grain harvested from wet ground must be dried: cost per tonne and quality lost. */
export const DAMP_SOIL = 0.6;
export const DRYING_PER_T = 70;
export const DAMP_QUALITY_LOSS = 0.05;
/** A repair costs this share of the machine's price for each unit of condition restored. */
export const REPAIR_SHARE = 0.2;

/** Baled straw per hectare of cereal; unbaled straw is chopped and adds a little nitrogen instead. */
export const STRAW_PER_HA = 3;
export const STRAW_CHOPPED_N = 0.03;
/** What a contractor adds per hectare for baling the straw behind the combine. */
export const BALE_CONTRACTOR_PER_HA = 250;

/** Manure spread per hectare, and the nitrogen that gives. */
export const MANURE_PER_HA = 25;
export const MANURE_N = 0.3;
/** Nitrogen per tonne of manure dropped straight on a pasture (some is lost). */
export const PASTURE_MANURE_N_PER_T = 0.008;

export const GRAIN_FEED: Commodity[] = ['barley', 'wheat', 'oats'];

export interface MachineDef {
  type: MachineType;
  name: string;
  price: number;
  /** Tractors: work speed multiplier. Implements/self-propelled: hectares per hour. */
  capacity: number;
  needsTractor: boolean;
  /** Visual sprite. */
  sprite: 'tractor' | 'combine';
  /** Working width in metres (only used for the look of work strips). */
  width: number;
}

export const MACHINES: Record<MachineType, MachineDef> = {
  tractorSmall: { type: 'tractorSmall', name: 'Small tractor', price: 420_000, capacity: 1, needsTractor: false, sprite: 'tractor', width: 0 },
  tractorLarge: { type: 'tractorLarge', name: 'Large tractor', price: 950_000, capacity: 1.7, needsTractor: false, sprite: 'tractor', width: 0 },
  plow: { type: 'plow', name: 'Plough', price: 75_000, capacity: 1.2, needsTractor: true, sprite: 'tractor', width: 3 },
  seeder: { type: 'seeder', name: 'Seed drill', price: 95_000, capacity: 2.4, needsTractor: true, sprite: 'tractor', width: 4 },
  mower: { type: 'mower', name: 'Mower', price: 55_000, capacity: 2.5, needsTractor: true, sprite: 'tractor', width: 3 },
  combine: { type: 'combine', name: 'Combine harvester', price: 1_250_000, capacity: 2, needsTractor: false, sprite: 'combine', width: 6 },
  potatoHarvester: { type: 'potatoHarvester', name: 'Potato harvester', price: 320_000, capacity: 0.6, needsTractor: true, sprite: 'tractor', width: 3 },
  spreader: { type: 'spreader', name: 'Spreader', price: 60_000, capacity: 6, needsTractor: true, sprite: 'tractor', width: 12 },
  baler: { type: 'baler', name: 'Baler', price: 180_000, capacity: 2, needsTractor: true, sprite: 'tractor', width: 3 },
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
    case 'harvest':
      return crop ? CROPS[crop].harvestWith === 'potatoHarvester' ? 'potatoHarvester' : 'combine' : 'combine';
  }
}

/** Contractor price per hectare. Contractors use average machines (capacity of the implement). */
export const CONTRACTOR_PER_HA: Record<JobKind, number> = {
  plow: 750,
  sow: 500,
  harvest: 1200,
  mow: 450,
  spread: 350,
};
export const CONTRACTOR_POTATO_HARVEST_PER_HA = 3000;
/** Own machines: fuel and wear per hectare. */
export const OWN_COST_PER_HA = 160;
/**
 * Driving machines out to a field. The road speed is in game terms, well below a real tractor's,
 * so the trip takes long enough to watch at normal game speed.
 */
export const TRAVEL = { setupHours: 0.5, kmPerHour: 3 };

export interface SpeciesDef {
  id: Species;
  name: string;
  plural: string;
  buyPrice: number;
  sellPrice: number;
  /** Animal units: how much grass it eats relative to a cow. */
  au: number;
  /** Tonnes of hay (or grain for pigs) per day when not grazing. */
  feedPerDay: number;
  feed: 'hay' | 'grain';
  housedIn: BuildingType;
  /** Tonnes of manure per animal per day: stored when housed, fertilises the pasture outdoors. */
  manurePerDay: number;
  /** Tonnes of straw bedding per animal per day when housed. */
  beddingPerDay: number;
}

export const SPECIES: Record<Species, SpeciesDef> = {
  cow: { id: 'cow', name: 'Dairy cow', plural: 'Dairy cows', buyPrice: 14_000, sellPrice: 11_000, au: 1, feedPerDay: 0.014, feed: 'hay', housedIn: 'cowshed', manurePerDay: 0.05, beddingPerDay: 0.004 },
  sheep: { id: 'sheep', name: 'Sheep', plural: 'Sheep', buyPrice: 1_600, sellPrice: 1_250, au: 0.18, feedPerDay: 0.0025, feed: 'hay', housedIn: 'barn', manurePerDay: 0.005, beddingPerDay: 0.0006 },
  pig: { id: 'pig', name: 'Free-range pig', plural: 'Free-range pigs', buyPrice: 1_900, sellPrice: 1_600, au: 0.25, feedPerDay: 0.0028, feed: 'grain', housedIn: 'pigsty', manurePerDay: 0.01, beddingPerDay: 0.0005 },
  beef: { id: 'beef', name: 'Beef cow', plural: 'Beef cattle', buyPrice: 9_000, sellPrice: 7_500, au: 1, feedPerDay: 0.012, feed: 'hay', housedIn: 'cowshed', manurePerDay: 0.04, beddingPerDay: 0.004 },
};

/** Beef cows calve in April and the calves are weaned and sold in October. */
export const BEEF_CALVING_RATE = 0.9;
export const WEANER_PRICE = 5_500;

export const MILK_PER_COW_PER_DAY = 22; // litres, averaged over the year including dry periods
export const MILK_PRICE = 3.1; // DKK per litre
/** Concentrate feed, vet, milking and breeding per litre produced. Paid even when yields drop. */
export const DAIRY_COST_PER_LITRE = 2.3;
/** Most calves are sold young; this share of the herd stays on as heifers each spring. */
export const CALVES_KEPT = 0.3;
export const CALF_PRICE = 1_500;
export const WOOL_PER_SHEEP = 4; // kg / year
export const WOOL_PRICE = 18; // DKK / kg

/** Pasture carrying capacity in animal units per hectare. */
export const PASTURE_AU_PER_HA = 2;

export interface BuildingDef {
  type: BuildingType;
  name: string;
  price: number;
  /** Footprint in metres. */
  size: [number, number];
  /** Storage tonnes added. */
  storage: number;
  /** Animals housed (for the species housed here). */
  houses: number;
  /** Machines that fit under roof. */
  machineSlots: number;
  /** Tonnes of manure the yard or slurry store holds. */
  manureStore: number;
  roof: string;
  description: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  farmhouse: { type: 'farmhouse', name: 'Farmhouse', price: 0, size: [22, 12], storage: 120, houses: 0, machineSlots: 3, manureStore: 50, roof: '#b5503c', description: 'Your home. Small yard storage and room for 3 machines.' },
  barn: { type: 'barn', name: 'Barn', price: 280_000, size: [34, 20], storage: 450, houses: 120, machineSlots: 0, manureStore: 150, roof: '#8a3b2e', description: '+450 t storage. Can winter-house up to 120 sheep.' },
  silo: { type: 'silo', name: 'Grain silo', price: 210_000, size: [14, 14], storage: 900, houses: 0, machineSlots: 0, manureStore: 0, roof: '#c9ccd1', description: '+900 t storage.' },
  machineShed: { type: 'machineShed', name: 'Machine shed', price: 160_000, size: [30, 16], storage: 0, houses: 0, machineSlots: 6, manureStore: 0, roof: '#6d7a85', description: 'Room for 6 more machines.' },
  cowshed: { type: 'cowshed', name: 'Cowshed', price: 650_000, size: [48, 26], storage: 60, houses: 80, machineSlots: 0, manureStore: 800, roof: '#9e9a8f', description: 'Houses 80 cattle all year round. Its slurry store holds 800 t of manure.' },
  pigsty: { type: 'pigsty', name: 'Pigsty', price: 480_000, size: [42, 18], storage: 0, houses: 250, machineSlots: 0, manureStore: 600, roof: '#a8a294', description: 'Houses 250 pigs. Its slurry store holds 600 t of manure.' },
};

export const ECONOMY = {
  /** The farmer's own savings at the start. */
  startMoney: 900_000,
  /** The bank's start loan. With the savings it makes the budget for the home field. */
  startLoan: 1_000_000,
  /** The start loan is paid back in equal monthly instalments over this many years. */
  startLoanYears: 30,
  landPricePerHa: 115_000,
  /** Annual lease as a fraction of the purchase price. */
  leaseRate: 0.035,
  fencePerMetre: 45,
  sellFieldFactor: 0.92,
  loanInterest: 0.045,
  maxLoanBase: 400_000,
  maxLoanLandFactor: 0.6,
  overflowSellFactor: 0.8,
  feedBuyFactor: 1.3,
  machineResale: 0.6,
  /** Share of the build price a building counts for in net worth (the neighbours' race). */
  buildingWorth: 0.5,
  /** Share of the build price refunded when demolishing. */
  demolishRefund: 0.3,
  /** Moving a building costs this share of its build price, and never less than `relocateMin`. */
  relocateShare: 0.25,
  relocateMin: 30_000,
};
