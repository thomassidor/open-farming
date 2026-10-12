// The market, support payments, organic farming and the farm's economy.

export type Commodity = 'wheat' | 'barley' | 'oats' | 'rye' | 'rapeseed' | 'beans' | 'potatoes' | 'sugarBeet' | 'silage' | 'hay' | 'straw';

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
