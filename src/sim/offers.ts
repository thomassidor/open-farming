// Short-lived offers from events (see events.ts), read wherever prices are worked out.
import type { Commodity } from './data';
import type { Farm, Offer, World } from './state';

/** The active offer of a kind, if any. */
export function activeOffer(w: World, farm: Farm, kind: Offer['kind']): Offer | undefined {
  return (farm.offers ?? []).find((o) => o.kind === kind && o.until > w.hour);
}

/** Land price multiplier from an active offer. */
export function landDiscount(w: World, farm: Farm): number {
  return 1 - (activeOffer(w, farm, 'land')?.discount ?? 0);
}

/** Machine price multiplier from an active offer. */
export function machineDiscount(w: World, farm: Farm): number {
  return 1 - (activeOffer(w, farm, 'machines')?.discount ?? 0);
}

/** Price multiplier for selling a commodity to a visiting buyer. */
export function buyerPremium(w: World, farm: Farm, c: Commodity): number {
  const o = activeOffer(w, farm, 'buyer');
  return o && o.commodity === c ? 1 + (o.premium ?? 0) : 1;
}
