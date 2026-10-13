// Animals: species, what they eat, and what they produce.
import type { BuildingType } from './buildings';
import type { LedgerCategory } from './ledger';
import type { Commodity } from './market';

export type Species = 'cow' | 'sheep' | 'pig' | 'beef' | 'hen' | 'goat' | 'bees';

/** Nitrogen per tonne of manure dropped straight on a pasture (some is lost). */
export const PASTURE_MANURE_N_PER_T = 0.008;

/** What grain eaters are fed, in the order stores are drawn on. */
export const GRAIN_FEED: Commodity[] = ['barley', 'wheat', 'oats', 'rye', 'beans'];
/** Hay eaters take silage first; cows and goats milk this much better on an all-silage ration. */
export const ROUGHAGE: Commodity[] = ['silage', 'hay'];
export const SILAGE_MILK_BONUS = 0.08;

/** Milk or eggs, sold every day. */
export interface DailyProduce {
  /** Litres or eggs per animal per day, at full health. */
  perDay: number;
  /** Price per litre or egg. */
  price: number;
  /** Concentrate feed, vet, packing and the like, per litre or egg. */
  costPerUnit: number;
  /** Ledger categories for the sales and the running costs. */
  income: LedgerCategory;
  costs: LedgerCategory;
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
    id: 'sheep', name: 'Sheep', plural: 'Sheep', buyPrice: 1_600, sellPrice: 1_000, au: 0.18, feedPerDay: 0.0025, feed: 'hay', grazes: true,
    housedIn: 'barn', manurePerDay: 0.005, beddingPerDay: 0.0006,
    wool: { month: 6, kgPerHead: 4, price: 18 },
    // Lambs in April; most go for slaughter, some stay as ewe lambs.
    births: { month: 4, rate: 1.5, young: 'lambs', keptShare: 0.2, youngPrice: 650, marketPrice: true, stay: 'stay in the flock' },
  },
  pig: {
    id: 'pig', name: 'Free-range pig', plural: 'Free-range pigs', buyPrice: 1_900, sellPrice: 1_600, au: 0.25, feedPerDay: 0.0028, feed: 'grain', outdoorFeedShare: 0.5,
    housedIn: 'pigsty', manurePerDay: 0.01, beddingPerDay: 0.0005,
    // Piglets all year; most are sold as weaners, a few kept on.
    births: { rate: 0.012, young: 'piglets', keptShare: 0.1, youngPrice: 700, marketPrice: true, stay: 'stay in the herd' },
  },
  beef: {
    id: 'beef', name: 'Beef cow', plural: 'Beef cattle', buyPrice: 9_000, sellPrice: 7_500, au: 1, feedPerDay: 0.012, feed: 'hay', grazes: true,
    housedIn: 'cowshed', manurePerDay: 0.04, beddingPerDay: 0.004,
    weaners: { month: 4, rate: 0.9, weanMonth: 10, price: 5_500 },
  },
  hen: {
    id: 'hen', name: 'Laying hen', plural: 'Laying hens', buyPrice: 60, sellPrice: 25, au: 0.02, feedPerDay: 0.00012, feed: 'grain', outdoorFeedShare: 0.9,
    housedIn: 'henhouse', manurePerDay: 0.0002, beddingPerDay: 0.00002,
    // Eggs a day, price per egg, and packing, vet and replacement costs per egg; free-range eggs fetch more.
    produce: { perDay: 0.8, price: 1.15, costPerUnit: 0.65, income: 'Eggs', costs: 'Egg costs', outdoorPremium: 1.15 },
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

/** Pasture carrying capacity in animal units per hectare. */
export const PASTURE_AU_PER_HA = 2;

/**
 * Water for animals out on a field (beehives excepted): a trough, a dug pond (`BUILDINGS[].water`)
 * or natural water on the field. Troughs run dry (`BUILDINGS.trough.lasts`) unless refilled or fed
 * by a well. Without enough, health falls by up to `healthLoss` a day, down to `healthFloor`; the
 * diary says so once a week, and warns `warnDays` before the troughs run dry.
 */
export const WATER = { healthLoss: 0.05, healthFloor: 0.2, warnDays: 3 };

/**
 * Feed carted out to animals on a field: a delivery brings `deliverDays` of their full ration, and
 * the diary warns `warnDays` before it runs out. With the feed contract, the merchant tops a field
 * up when under `dealTopUpDays` are left, for `dealPerT` a tonne on top of the feed, and
 * `dealMonthly` on the 1st of each month.
 */
export const FEED = { deliverDays: 21, warnDays: 3, dealTopUpDays: 7, dealPerT: 250, dealMonthly: 1_500 };
