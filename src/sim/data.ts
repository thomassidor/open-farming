// Game content definitions. Numbers are tuned for a calm "cozy-light" pace, loosely
// inspired by Danish farming (prices in DKK).

export type CropId =
  | 'winterWheat'
  | 'springBarley'
  | 'oats'
  | 'winterRye'
  | 'winterRapeseed'
  | 'fieldBeans'
  | 'potatoes'
  | 'sugarBeet'
  | 'maize'
  | 'grass'
  | 'catchCrop'
  | 'wildflowers';
export type Commodity = 'wheat' | 'barley' | 'oats' | 'rye' | 'rapeseed' | 'beans' | 'potatoes' | 'sugarBeet' | 'silage' | 'hay' | 'straw';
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
export type Species = 'cow' | 'sheep' | 'pig' | 'beef' | 'hen' | 'goat' | 'bees';
export type BuildingType = 'farmhouse' | 'barn' | 'silo' | 'machineShed' | 'cowshed' | 'pigsty' | 'henhouse';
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
  /** How hard weeds, pests and disease hit an untreated crop. */
  pestDamage: number;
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
    pestDamage: 1,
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
    pestDamage: 2,
  },
};

/** Crop families for rotation: following a crop with one of its own family costs yield. */
export type CropFamily = 'cereal' | 'oilseed' | 'pulse' | 'root' | 'ley' | 'cover';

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
  harvestWith: 'combine' | 'potatoHarvester' | 'forageHarvester' | 'mower';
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
  /** How much the yield depends on soil quality (default 0.45); hardy crops care less. */
  soilWeight?: number;
  /** Shrugs off hard frost when young. */
  hardy?: boolean;
  /** How much the yield suffers on sour soil (default 0.25). */
  limeSense?: number;
  /** Bees visiting the flowers raise the yield. */
  pollinated?: boolean;
  /** How prone the crop is to weeds, pests and disease (default 1 each). */
  pressure?: Partial<Pressure>;
  /** What its insect pests are called in the diary (default "aphids"). */
  pestName?: string;
  /** What its disease is called (default "mildew" on cereals, otherwise "leaf disease"). */
  diseaseName?: string;
  /** What a premium sample is sold as ("malting barley"; default "premium"). */
  premiumName?: string;
  /** Matches the real declared crop names (Danish, lower case) that this game crop stands for. */
  realName?: RegExp;
}

/** Families that break a cereal rotation: roots, oilseeds, pulses and grass leave the soil in good heart. */
export const BREAK_FAMILIES: ReadonlySet<CropFamily> = new Set<CropFamily>(['oilseed', 'pulse', 'ley', 'root']);

/** Weeds, insect pests and fungal disease on a growing crop, each 0..1. */
export interface Pressure {
  weeds: number;
  pests: number;
  disease: number;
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
    premiumName: 'bread wheat',
    realName: /hvede/,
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
    premiumName: 'malting barley',
    realName: /byg/,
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
    realName: /havre/,
  },
  winterRye: {
    id: 'winterRye',
    name: 'Winter rye',
    product: 'rye',
    sowWindow: { from: d(9, 1), to: d(10, 31) },
    growDays: 210,
    baseYield: 6.5,
    seedCostPerHa: 700,
    harvestWith: 'combine',
    family: 'cereal',
    nUse: 0.25,
    colors: ['#78ad5a', '#5f9550', '#c9b072'],
    soilWeight: 0.2,
    hardy: true,
    limeSense: 0.1,
    pressure: { weeds: 0.7, disease: 0.6 },
    realName: /(^|vinter|hybrid|vår)rug/, // not "landbrug" or "frugt"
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
    pollinated: true,
    pressure: { pests: 1.5 },
    pestName: 'pollen beetles',
    realName: /raps/,
  },
  fieldBeans: {
    id: 'fieldBeans',
    name: 'Field beans',
    product: 'beans',
    sowWindow: { from: d(3, 1), to: d(4, 20) },
    growDays: 140,
    baseYield: 4.5,
    seedCostPerHa: 1000,
    harvestWith: 'combine',
    family: 'pulse',
    nUse: 0.05,
    nFix: 0.0018,
    colors: ['#5f9a4e', '#3e7d3c', '#4a3d2c'],
    bloom: '#efeadf',
    limeSense: 0.5,
    pollinated: true,
    pressure: { weeds: 1.3, pests: 1.2 },
    diseaseName: 'chocolate spot',
    realName: /bønne|ært/,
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
    pressure: { disease: 1.8 },
    diseaseName: 'blight',
    realName: /kartof/,
  },
  sugarBeet: {
    id: 'sugarBeet',
    name: 'Sugar beet',
    product: 'sugarBeet',
    sowWindow: { from: d(3, 15), to: d(4, 30) },
    growDays: 190,
    baseYield: 60,
    seedCostPerHa: 2600,
    harvestWith: 'potatoHarvester',
    family: 'root',
    nUse: 0.35,
    colors: ['#6aa64e', '#3f8a3a', '#5f7d3c'],
    limeSense: 0.5,
    pressure: { weeds: 1.6 },
    pestName: 'beet flies',
    realName: /roe/,
  },
  maize: {
    id: 'maize',
    name: 'Silage maize',
    product: 'silage',
    sowWindow: { from: d(4, 20), to: d(5, 25) },
    growDays: 150,
    baseYield: 14,
    seedCostPerHa: 1800,
    harvestWith: 'forageHarvester',
    family: 'cereal',
    nUse: 0.35,
    colors: ['#7dba52', '#3f8a35', '#b7a55a'],
    pressure: { weeds: 1.4, pests: 0.6 },
    realName: /majs/,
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
    realName: /græs|kløver/,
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
  wildflowers: {
    id: 'wildflowers',
    name: 'Wildflower meadow',
    product: 'hay', // never harvested
    sowWindow: { from: d(4, 1), to: d(6, 15) },
    growDays: 60,
    baseYield: 0,
    seedCostPerHa: 900,
    harvestWith: 'mower',
    family: 'cover',
    nUse: 0,
    cover: true,
    colors: ['#93c46e', '#6aa452', '#6aa452'],
    bloom: '#d9566b',
  },
};

/** Nitrogen a fully grown catch crop gives back when ploughed in. */
export const CATCH_CROP_N = 0.25;
/** Soil fertility runs from 0 (worn out) to this; above 1 there is no further gain. */
export const N_MAX = 1.3;
/** Yearly nitrogen released by the soil itself, so neglect never ends at zero. */
export const N_MINERALISE = 0.03;
/** Spreading is only possible until the crop is this far grown. */
export const SPREAD_UNTIL_GROWTH = 0.5;

export type SpreadSource = 'fertiliser' | 'pellets' | 'manure' | 'lime';

export interface SpreadDef {
  id: SpreadSource;
  name: string;
  /** Bought per hectare (manure is your own, so 0). */
  perHa: number;
  /** Nitrogen added. */
  n: number;
  /** Lime added (negative: it sours the soil). */
  lime: number;
  /** Allowed on an organic farm. */
  organic: boolean;
}

/** What the spreader can put on a field. */
export const SPREADS: Record<SpreadSource, SpreadDef> = {
  fertiliser: { id: 'fertiliser', name: 'Fertiliser', perHa: 700, n: 0.35, lime: -0.03, organic: false },
  pellets: { id: 'pellets', name: 'Poultry pellets', perHa: 1050, n: 0.25, lime: 0, organic: true },
  manure: { id: 'manure', name: 'Manure', perHa: 0, n: 0.3, lime: 0, organic: true },
  lime: { id: 'lime', name: 'Lime', perHa: 600, n: 0, lime: 0.35, organic: true },
};
/** Bought mineral fertiliser: price per hectare and nitrogen added. */
export const FERTILISER_PER_HA = SPREADS.fertiliser.perHa;
export const FERTILISER_N = SPREADS.fertiliser.n;

/** Soil lime runs 0 (sour) to 1; below `good` sensitive crops start to suffer. It slowly leaches away. */
export const LIME = { good: 0.7, lossPerYear: 0.04 };

export type SprayProduct = 'herbicide' | 'insecticide' | 'fungicide' | 'biocontrol';

export interface SprayDef {
  id: SprayProduct;
  name: string;
  perHa: number;
  /** Which pressure it treats, and what share of it is left afterwards. */
  treats: keyof Pressure;
  leaves: number;
  /** Allowed until the crop is this far grown. */
  untilGrowth: number;
  organic: boolean;
}

export const SPRAYS: Record<SprayProduct, SprayDef> = {
  herbicide: { id: 'herbicide', name: 'Herbicide', perHa: 200, treats: 'weeds', leaves: 0.1, untilGrowth: 0.5, organic: false },
  insecticide: { id: 'insecticide', name: 'Insecticide', perHa: 180, treats: 'pests', leaves: 0, untilGrowth: 0.9, organic: false },
  fungicide: { id: 'fungicide', name: 'Fungicide', perHa: 300, treats: 'disease', leaves: 0, untilGrowth: 0.9, organic: false },
  biocontrol: { id: 'biocontrol', name: 'Ladybirds', perHa: 350, treats: 'pests', leaves: 0.35, untilGrowth: 0.9, organic: true },
};
/** Hoeing between the rows: organic weed control, while the crop is still small. */
export const HOEING = { leaves: 0.35, untilGrowth: 0.35 };
/** What a neighbour pays per hectare to keep their crops clean (they always spray). */
export const CROP_PROTECTION_PER_HA = 450;

export interface CommodityDef {
  id: Commodity;
  name: string;
  /** DKK per tonne. */
  basePrice: number;
  /** Delivered straight to the factory at harvest, never stored (sugar beet). */
  direct?: boolean;
  /** Buyers offer forward contracts for it. */
  contracts?: boolean;
}

export const COMMODITIES: Record<Commodity, CommodityDef> = {
  wheat: { id: 'wheat', name: 'Wheat', basePrice: 1500, contracts: true },
  barley: { id: 'barley', name: 'Barley', basePrice: 1350, contracts: true },
  oats: { id: 'oats', name: 'Oats', basePrice: 1300, contracts: true },
  rye: { id: 'rye', name: 'Rye', basePrice: 1250, contracts: true },
  rapeseed: { id: 'rapeseed', name: 'Rapeseed', basePrice: 3200, contracts: true },
  beans: { id: 'beans', name: 'Field beans', basePrice: 1900, contracts: true },
  potatoes: { id: 'potatoes', name: 'Potatoes', basePrice: 850, contracts: true },
  sugarBeet: { id: 'sugarBeet', name: 'Sugar beet', basePrice: 320, direct: true },
  silage: { id: 'silage', name: 'Maize silage', basePrice: 550 },
  hay: { id: 'hay', name: 'Hay & silage', basePrice: 700, contracts: true },
  straw: { id: 'straw', name: 'Straw', basePrice: 450 },
};

/** EU basic area payment (grundbetaling), paid on 1 December per hectare farmed. */
export const AREA_PAYMENT_PER_HA = 1_500;
/** Eco-scheme bonus for land under grass or a catch crop on that day. */
export const ECO_BONUS_PER_HA = 400;
/** Biodiversity payment for a wildflower meadow, instead of the eco bonus. */
export const WILDFLOWER_BONUS_PER_HA = 2_500;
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

export const GRAIN_FEED: Commodity[] = ['barley', 'wheat', 'oats', 'rye', 'beans'];
/** Hay eaters take silage first; cows and goats milk this much better on an all-silage ration. */
export const ROUGHAGE: Commodity[] = ['silage', 'hay'];
export const SILAGE_MILK_BONUS = 0.08;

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
  potatoHarvester: { type: 'potatoHarvester', name: 'Root harvester', price: 320_000, capacity: 0.6, needsTractor: true, sprite: 'tractor', width: 3 },
  spreader: { type: 'spreader', name: 'Spreader', price: 60_000, capacity: 6, needsTractor: true, sprite: 'tractor', width: 12 },
  baler: { type: 'baler', name: 'Baler', price: 180_000, capacity: 2, needsTractor: true, sprite: 'tractor', width: 3 },
  sprayer: { type: 'sprayer', name: 'Field sprayer', price: 140_000, capacity: 10, needsTractor: true, sprite: 'tractor', width: 24 },
  weeder: { type: 'weeder', name: 'Row hoe', price: 70_000, capacity: 3, needsTractor: true, sprite: 'tractor', width: 6 },
  forageHarvester: { type: 'forageHarvester', name: 'Forage harvester', price: 1_100_000, capacity: 2.5, needsTractor: false, sprite: 'combine', width: 6 },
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
  mow: 450,
  spread: 350,
  spray: 150,
  weed: 250,
};
export const CONTRACTOR_POTATO_HARVEST_PER_HA = 3000;
/** Own machines: fuel and wear per hectare. */
export const OWN_COST_PER_HA = 160;
/**
 * Driving machines out to a field. The road speed is in game terms, well below a real tractor's,
 * so the trip takes long enough to watch at normal game speed.
 */
export const TRAVEL = { setupHours: 0.5, kmPerHour: 3 };

/** Milk or eggs, sold every day. */
export interface DailyProduce {
  /** Litres or eggs per animal per day, at full health. */
  perDay: number;
  /** Price per litre or egg. */
  price: number;
  /** Concentrate feed, vet, packing and the like, per litre or egg. */
  costPerUnit: number;
  /** Ledger categories for the sales and the running costs. */
  income: string;
  costs: string;
  /**
   * Milk: poor health and winter weather cut what is sold, but the running costs stay those of a
   * full yield. Out in winter without shelter it drops by the difficulty's `winterMilkLoss`, and
   * maize silage lifts it (`SILAGE_MILK_BONUS`). Without this (eggs), unwell animals simply make
   * fewer, and each still costs the same.
   */
  milk?: boolean;
  /** Price multiplier when the animals are kept out on a field (free-range eggs). */
  outdoorPremium?: number;
}

/** Young born on the farm. */
export interface Births {
  /** Born on the 1st of this month. Without a month they come in a trickle all year (piglets). */
  month?: number;
  /** Young per adult at full health: in the season, or per day all year. */
  rate: number;
  /** What the young are called in the diary. */
  young: string;
  /** Share of the young that stay in the herd; the rest are sold. Without it, all stay as room allows. */
  keptShare?: number;
  /** Price of a young one sold, and whether it follows the livestock market. */
  youngPrice?: number;
  marketPrice?: boolean;
  /** What the diary says of the ones that stay ("heifers join the herd"). */
  stay?: string;
}

/** Suckler cows: calves at foot from `month`, weaned and sold on the 1st of `weanMonth`. */
export interface Weaners {
  month: number;
  rate: number;
  weanMonth: number;
  price: number;
}

/** Sheep: shorn on the 1st of `month`. */
export interface Wool {
  month: number;
  kgPerHead: number;
  price: number;
}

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
  /** 'none' for bees, which find their own. */
  feed: 'hay' | 'grain' | 'none';
  /** Grazes the grass down; pigs root, hens peck and bees fly, so they are fed instead. */
  grazes?: boolean;
  /** Share of the ration fed when out on a field (default 1): pigs root for half, free-range hens find a little. */
  outdoorFeedShare?: number;
  /** Where they can be housed; null if they can't (beehives stand out in the fields). */
  housedIn: BuildingType | null;
  /** Wants a roof in winter: housed, or a `WINTER_SHELTER` building on its field. */
  winterShelter?: boolean;
  /** Tonnes of manure per animal per day: stored when housed, fertilises the pasture outdoors. */
  manurePerDay: number;
  /** Tonnes of straw bedding per animal per day when housed. */
  beddingPerDay: number;
  produce?: DailyProduce;
  wool?: Wool;
  births?: Births;
  weaners?: Weaners;
}

export const SPECIES: Record<Species, SpeciesDef> = {
  cow: {
    id: 'cow', name: 'Dairy cow', plural: 'Dairy cows', buyPrice: 14_000, sellPrice: 11_000, au: 1, feedPerDay: 0.014, feed: 'hay', grazes: true,
    housedIn: 'cowshed', winterShelter: true, manurePerDay: 0.05, beddingPerDay: 0.004,
    // Litres averaged over the year including dry periods; costs are paid even when yields drop.
    produce: { perDay: 22, price: 3.1, costPerUnit: 2.3, income: 'Milk', costs: 'Dairy costs', milk: true },
    // Most calves are sold young; some stay on as heifers each spring.
    births: { month: 4, rate: 0.85, young: 'calves', keptShare: 0.3, youngPrice: 1_500, stay: 'heifers join the herd' },
  },
  sheep: {
    id: 'sheep', name: 'Sheep', plural: 'Sheep', buyPrice: 1_600, sellPrice: 1_250, au: 0.18, feedPerDay: 0.0025, feed: 'hay', grazes: true,
    housedIn: 'barn', manurePerDay: 0.005, beddingPerDay: 0.0006,
    wool: { month: 6, kgPerHead: 4, price: 18 },
    births: { month: 4, rate: 1.5, young: 'lambs' },
  },
  pig: {
    id: 'pig', name: 'Free-range pig', plural: 'Free-range pigs', buyPrice: 1_900, sellPrice: 1_600, au: 0.25, feedPerDay: 0.0028, feed: 'grain', outdoorFeedShare: 0.5,
    housedIn: 'pigsty', manurePerDay: 0.01, beddingPerDay: 0.0005,
    births: { rate: 0.012, young: 'piglets' },
  },
  beef: {
    id: 'beef', name: 'Beef cow', plural: 'Beef cattle', buyPrice: 9_000, sellPrice: 7_500, au: 1, feedPerDay: 0.012, feed: 'hay', grazes: true,
    housedIn: 'cowshed', manurePerDay: 0.04, beddingPerDay: 0.004,
    weaners: { month: 4, rate: 0.9, weanMonth: 10, price: 5_500 },
  },
  hen: {
    id: 'hen', name: 'Laying hen', plural: 'Laying hens', buyPrice: 60, sellPrice: 25, au: 0.012, feedPerDay: 0.00012, feed: 'grain', outdoorFeedShare: 0.7,
    housedIn: 'henhouse', manurePerDay: 0.0002, beddingPerDay: 0.00002,
    // Eggs a day, price per egg, and packing, vet and replacement costs per egg; free-range eggs fetch more.
    produce: { perDay: 0.8, price: 1.2, costPerUnit: 0.65, income: 'Eggs', costs: 'Egg costs', outdoorPremium: 1.25 },
  },
  goat: {
    id: 'goat', name: 'Dairy goat', plural: 'Dairy goats', buyPrice: 2_200, sellPrice: 1_500, au: 0.17, feedPerDay: 0.0024, feed: 'hay', grazes: true,
    housedIn: 'barn', winterShelter: true, manurePerDay: 0.005, beddingPerDay: 0.0006,
    produce: { perDay: 2.4, price: 5.8, costPerUnit: 4.7, income: 'Goat milk', costs: 'Goat dairy costs', milk: true },
    // Kids born in April, mostly sold.
    births: { month: 4, rate: 1.6, young: 'kids', keptShare: 0.25, youngPrice: 400, marketPrice: true, stay: 'stay in the herd' },
  },
  bees: { id: 'bees', name: 'Beehive', plural: 'Beehives', buyPrice: 2_500, sellPrice: 1_200, au: 0, feedPerDay: 0, feed: 'none', housedIn: null, manurePerDay: 0, beddingPerDay: 0 },
};

/** Buildings that shelter animals on the same field in winter. */
export const WINTER_SHELTER: BuildingType[] = ['cowshed', 'barn'];

/**
 * Beehives: honey (kg) on 15 August from `base + forage × perForage`, the winter sugar each hive
 * needs on 1 October, how many hives a hectare carries, the most pollination adds to a crop,
 * and the share of healthy hives that swarm into a new colony on 1 May.
 */
export const HONEY = { base: 8, perForage: 25, price: 60, winterFeed: 150, hivesPerHa: 3, pollination: 0.1, swarm: 0.1 };

// Older names for the produce figures above, still read by the Animals panel.
/** @deprecated Use `SPECIES.cow.produce`. */
export const MILK_PER_COW_PER_DAY = SPECIES.cow.produce!.perDay;
/** @deprecated Use `SPECIES.cow.produce`. */
export const MILK_PRICE = SPECIES.cow.produce!.price;
/** @deprecated Use `SPECIES.cow.produce`. */
export const DAIRY_COST_PER_LITRE = SPECIES.cow.produce!.costPerUnit;
/** @deprecated Use `SPECIES.hen.produce`. */
export const EGGS = { price: SPECIES.hen.produce!.price };
/** @deprecated Use `SPECIES.goat.produce`. */
export const GOAT_MILK = { perDay: SPECIES.goat.produce!.perDay, price: SPECIES.goat.produce!.price };
/** @deprecated Use `SPECIES.beef.weaners`. */
export const WEANER_PRICE = SPECIES.beef.weaners!.price;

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
  henhouse: { type: 'henhouse', name: 'Henhouse', price: 380_000, size: [40, 14], storage: 0, houses: 1200, machineSlots: 0, manureStore: 120, roof: '#7d8b6a', description: 'Houses 1,200 laying hens. Their rich manure goes in the store.' },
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
