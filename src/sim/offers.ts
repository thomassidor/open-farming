// Short-lived offers from events (see events.ts), read wherever prices are worked out.
import type { Commodity } from './data';
import type { GameState, Offer } from './state';

/** The active offer of a kind, if any. */
export function activeOffer(s: GameState, kind: Offer['kind']): Offer | undefined {
  return (s.offers ?? []).find((o) => o.kind === kind && o.until > s.hour);
}

/** Land price multiplier from an active offer. */
export function landDiscount(s: GameState): number {
  return 1 - (activeOffer(s, 'land')?.discount ?? 0);
}

/** Machine price multiplier from an active offer. */
export function machineDiscount(s: GameState): number {
  return 1 - (activeOffer(s, 'machines')?.discount ?? 0);
}

/** Price multiplier for selling a commodity to a visiting buyer. */
export function buyerPremium(s: GameState, c: Commodity): number {
  const o = activeOffer(s, 'buyer');
  return o && o.commodity === c ? 1 + (o.premium ?? 0) : 1;
}
