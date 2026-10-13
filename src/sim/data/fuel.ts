// Diesel for the farm's own machines: its price, and how much each kind of work burns.
import type { DeliveryKind, JobKind } from './machines';

export const FUEL = {
  /** Farm diesel, kr per litre, before the season and the market's drift. */
  basePrice: 11,
  /** The seasonal swing: dearest in May, when every farm is out on the fields, cheapest in November. */
  seasonal: 0.08,
  /** Daily step of the price's random walk; a little livelier than the crop markets, so timing matters. */
  volatility: 0.02,
  /** Fuel bought on the spot when the tank runs short costs this much over today's price. */
  shortfallFactor: 1.15,
  /** Litres a water or feed delivery uses. */
  tripLitres: 14,
  /** Extra litres a hectare for the baler behind the combine. */
  baleLitres: 8,
};

/**
 * Litres a hectare each kind of field work burns, roughly in real proportion: ploughing is the
 * heaviest, spraying the lightest. A cereal year (plough, sow, spread, spray, harvest) comes to
 * about 500 kr a hectare at the base price.
 */
export const FUEL_PER_HA: Record<Exclude<JobKind, DeliveryKind>, number> = {
  plow: 15,
  sow: 6,
  harvest: 15,
  mow: 8,
  spread: 4,
  spray: 3,
  weed: 5,
};
/** Lifting roots burns more than combining. */
export const ROOT_HARVEST_LITRES = 25;
