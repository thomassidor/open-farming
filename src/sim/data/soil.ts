// The soil and what goes on it: nitrogen, lime, fertiliser, manure, sprays, straw, and when
// the ground is too wet to work.
import type { Pressure } from './crops';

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

/** Ploughing, sowing and spreading stop when the soil is wetter than this; harvesting and mowing above `harvest`. */
export const WET_SOIL = { work: 0.85, harvest: 0.9 };
/** Grain harvested from wet ground must be dried: cost per tonne and quality lost. */
export const DAMP_SOIL = 0.6;
export const DRYING_PER_T = 70;
export const DAMP_QUALITY_LOSS = 0.05;

/** Baled straw per hectare of cereal; unbaled straw is chopped and adds a little nitrogen instead. */
export const STRAW_PER_HA = 3;
export const STRAW_CHOPPED_N = 0.03;
/** What a contractor adds per hectare for baling the straw behind the combine. */
export const BALE_CONTRACTOR_PER_HA = 250;

/** Manure spread per hectare, and the nitrogen that gives. */
export const MANURE_PER_HA = 25;
export const MANURE_N = 0.3;
