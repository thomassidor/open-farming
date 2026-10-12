// Crops: what can be grown, when, and how it yields.
import type { Commodity } from './market';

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

/** Grass and clover: biomass (`growth`) thresholds for mowing and grazing, and what ploughing it in gives. */
export const GRASS = {
  /** Grass is long enough to mow from this growth. */
  mowFrom: 0.35,
  /** Growth left standing after a cut. */
  afterMowing: 0.08,
  /** Animals only graze it down while it is longer than this. */
  grazeAbove: 0.08,
  /** Growth eaten per day by a fully stocked pasture (`PASTURE_AU_PER_HA`). */
  grazePerDay: 0.02,
  /** Nitrogen given back when grass is ploughed in. */
  plowedInN: 0.1,
};

/** Growth (exclusive) at which a crop with a `bloom` colour is in flower: shared by the diary and the field textures. */
export const BLOOM = { from: 0.45, to: 0.65 };

/** A ripe crop left standing: after `spoilAfterDays` it loses health daily, down to `spoiltHealth`. */
export const RIPE = { spoilAfterDays: 21, spoilPerDay: 0.012, spoiltHealth: 0.35 };

/** Yield multipliers set at sowing: out of the crop's sowing window, and drilled without ploughing. */
export const SOWING = { outOfSeason: 0.55, unploughed: 0.85 };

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
    baseYield: 7.5,
    seedCostPerHa: 900,
    harvestWith: 'combine',
    family: 'cereal',
    nUse: 0.4,
    soilWeight: 0.6, // wheat wants good soil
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
    baseYield: 6.3,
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
    baseYield: 6,
    seedCostPerHa: 650,
    harvestWith: 'combine',
    family: 'cereal',
    nUse: 0.25,
    // The spring crop for poor, sour soil, and less prone to disease than barley.
    soilWeight: 0.3,
    limeSense: 0.1,
    pressure: { disease: 0.7 },
    colors: ['#93c27a', '#73a85a', '#d8c58e'],
    realName: /havre/,
  },
  winterRye: {
    id: 'winterRye',
    name: 'Winter rye',
    product: 'rye',
    sowWindow: { from: d(9, 1), to: d(10, 31) },
    growDays: 210,
    baseYield: 6.8,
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
    baseYield: 32,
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
    baseYield: 2.5, // per cut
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
