// Water and feed for animals out on a field. Troughs run dry and are refilled with a water tank,
// unless a well on the field keeps them full; feed is carted out to the field and eaten from there,
// or kept topped up by a feed merchant under the feed contract. Housed animals are fed from the
// farmyard stores instead (`animals.ts`).
import { BUILDINGS, ECONOMY, FEED, GRAIN_FEED, GRASS, ROUGHAGE, SPECIES, WATER, type Commodity } from './data';
import { addMoney, price } from './economy';
import { fieldLabel } from './query';
import { log, type Building, type Farm, type FieldState, type Herd, type World } from './state';

/** Animals out on a field that eat and drink there: everything but beehives. */
function outdoorHerds(farm: Farm, fieldId: string): Herd[] {
  return farm.herds.filter((h) => h.location.kind === 'field' && h.location.id === fieldId && h.species !== 'bees');
}

function units(herds: Herd[]): number {
  return herds.reduce((a, h) => a + h.count * SPECIES[h.species].au, 0);
}

// ---------- water ----------

/** A trough: a water point that runs dry (a dug pond or a well doesn't). */
export function isTrough(b: Building): boolean {
  return BUILDINGS[b.type].lasts !== undefined;
}

/** How full a trough is (0..1); one put up before troughs ran dry counts as full. */
export function fillOf(b: Building): number {
  return b.fill ?? 1;
}

export function troughsOn(farm: Farm, fieldId: string): Building[] {
  return farm.buildings.filter((b) => b.fieldId === fieldId && isTrough(b));
}

/** True if a well on the field keeps its troughs full. */
export function hasWell(farm: Farm, fieldId: string): boolean {
  return farm.buildings.some((b) => b.fieldId === fieldId && BUILDINGS[b.type].supplies);
}

/** Animal units drinking from a field's troughs: those that natural water and ponds don't serve. */
export function troughDraw(farm: Farm, f: FieldState): number {
  if (f.naturalWater) return 0;
  const ponds = farm.buildings.reduce((a, b) => a + (b.fieldId === f.id && !isTrough(b) ? (BUILDINGS[b.type].water ?? 0) : 0), 0);
  return Math.max(0, units(outdoorHerds(farm, f.id)) - ponds);
}

/** Animal units the water on a field serves today: natural water, ponds, and troughs that still hold some. */
export function waterToday(farm: Farm, fieldId: string): number {
  if (farm.fields[fieldId]?.naturalWater) return Infinity;
  return farm.buildings.reduce((a, b) => a + (b.fieldId === fieldId && (!isTrough(b) || fillOf(b) > 0) ? (BUILDINGS[b.type].water ?? 0) : 0), 0);
}

/** Animal-unit days of water in these troughs. */
function troughStock(troughs: Building[]): number {
  return troughs.reduce((a, b) => a + fillOf(b) * (BUILDINGS[b.type].water ?? 0) * BUILDINGS[b.type].lasts!, 0);
}

/** How full a field's troughs are together (0..1), or null if it has none. */
export function troughLevel(farm: Farm, fieldId: string): number | null {
  const troughs = troughsOn(farm, fieldId);
  if (!troughs.length) return null;
  const full = troughs.reduce((a, b) => a + (BUILDINGS[b.type].water ?? 0) * BUILDINGS[b.type].lasts!, 0);
  return full > 0 ? troughStock(troughs) / full : 1;
}

/** Days until a field's troughs run dry at today's drinking; Infinity if they never will. */
export function waterDaysLeft(farm: Farm, f: FieldState): number {
  if (f.naturalWater || hasWell(farm, f.id)) return Infinity;
  const troughs = troughsOn(farm, f.id);
  const draw = troughDraw(farm, f);
  if (!troughs.length || draw <= 0) return Infinity;
  return troughStock(troughs) / draw;
}

/** Fill every trough on a field. */
export function refillTroughs(farm: Farm, fieldId: string) {
  for (const b of troughsOn(farm, fieldId)) b.fill = 1;
}

/**
 * A day's drinking from the troughs on every field, shared so they all run dry together; a well
 * fills them again. The diary warns a few days before they run dry.
 */
export function dailyWater(w: World, farm: Farm) {
  for (const f of Object.values(farm.fields)) {
    const troughs = troughsOn(farm, f.id);
    if (!troughs.length) continue;
    if (hasWell(farm, f.id)) {
      refillTroughs(farm, f.id);
      continue;
    }
    const draw = troughDraw(farm, f);
    const stock = troughStock(troughs);
    if (draw <= 0 || stock <= 0) continue;
    const left = stock - draw > 1e-9 ? stock - draw : 0;
    for (const b of troughs) b.fill = (fillOf(b) * left) / stock;
    if (stock / draw > WATER.warnDays && left / draw <= WATER.warnDays) {
      log(w, farm, `The troughs on field ${fieldLabel(f.id)} will run dry in a few days. Refill them with the water tank.`, 'warn', f.id);
    }
  }
}

// ---------- feed ----------

/** What animals eat: roughage (hay, silage first) or grain. */
export type FeedKind = 'hay' | 'grain';
export const FEED_SOURCES: Record<FeedKind, readonly Commodity[]> = { hay: ROUGHAGE, grain: GRAIN_FEED };
/** What is bought when the stores have none: hay, or barley for the grain eaters. */
export const FEED_BOUGHT: Record<FeedKind, Commodity> = { hay: 'hay', grain: 'barley' };
const KINDS: FeedKind[] = ['hay', 'grain'];

/** The grass on a field is long enough to graze. */
export function grazable(f: FieldState): boolean {
  return f.status === 'grass' && f.growth > GRASS.grazeAbove;
}

/**
 * Tonnes a day a herd out on a field eats from the feed carted out to it: pigs root for half
 * theirs and hens find a little; grazers need none while there is grass, unless `full` asks for
 * their whole ration (what to stock up with before the grass runs out).
 */
export function herdRation(h: Herd, f: FieldState, full = false): number {
  const sp = SPECIES[h.species];
  if (sp.feed === 'none' || (sp.grazes && !full && grazable(f))) return 0;
  return h.count * sp.feedPerDay * (sp.outdoorFeedShare ?? 1);
}

/** Tonnes a day the animals on a field eat from its feed, by kind. */
export function fieldRation(farm: Farm, f: FieldState, full = false): Record<FeedKind, number> {
  const need: Record<FeedKind, number> = { hay: 0, grain: 0 };
  for (const h of outdoorHerds(farm, f.id)) {
    const sp = SPECIES[h.species];
    if (sp.feed !== 'none') need[sp.feed] += herdRation(h, f, full);
  }
  return need;
}

/** Tonnes of one kind of feed on a field. */
export function feedStock(f: FieldState, kind: FeedKind): number {
  return FEED_SOURCES[kind].reduce((a, c) => a + (f.feed?.[c] ?? 0), 0);
}

/** Days until a field's feed runs out at what the animals eat today; Infinity if they eat none. */
export function feedDaysLeft(farm: Farm, f: FieldState): number {
  const need = fieldRation(farm, f);
  let days = Infinity;
  for (const k of KINDS) if (need[k] > 1e-9) days = Math.min(days, feedStock(f, k) / need[k]);
  return days;
}

/** What a delivery brings: `FEED.deliverDays` of the animals' full ration, less what is already there. */
export function feedWanted(farm: Farm, f: FieldState): Record<FeedKind, number> {
  const need = fieldRation(farm, f, true);
  const want: Record<FeedKind, number> = { hay: 0, grain: 0 };
  for (const k of KINDS) want[k] = Math.max(0, need[k] * FEED.deliverDays - feedStock(f, k));
  return want;
}

export interface FeedPlan {
  /** Tonnes taken from the farm's stores, by commodity. */
  stored: Partial<Record<Commodity, number>>;
  /** Tonnes bought, by commodity, and what they cost. */
  bought: Partial<Record<Commodity, number>>;
  cost: number;
  tonnes: number;
}

/** Where a delivery's feed comes from: the farm's stores first (silage before hay), the rest bought. Changes nothing. */
export function planFeed(w: World, farm: Farm, want: Record<FeedKind, number>): FeedPlan {
  const plan: FeedPlan = { stored: {}, bought: {}, cost: 0, tonnes: 0 };
  for (const k of KINDS) {
    let need = want[k];
    if (need <= 1e-6) continue;
    plan.tonnes += need;
    for (const c of FEED_SOURCES[k]) {
      const take = Math.min(need, farm.storage[c]);
      if (take > 0) plan.stored[c] = take;
      need -= take;
    }
    if (need > 1e-6) {
      const c = FEED_BOUGHT[k];
      plan.bought[c] = (plan.bought[c] ?? 0) + need;
      plan.cost += need * price(w, c) * ECONOMY.feedBuyFactor;
    }
  }
  plan.cost = Math.round(plan.cost);
  return plan;
}

/** Take a delivery's feed out of storage and pay for what is bought. Returns the load, by commodity. */
export function loadFeed(w: World, farm: Farm, plan: FeedPlan): Partial<Record<Commodity, number>> {
  const load: Partial<Record<Commodity, number>> = {};
  for (const [c, t] of Object.entries(plan.stored) as [Commodity, number][]) {
    farm.storage[c] = Math.max(0, farm.storage[c] - t);
    load[c] = (load[c] ?? 0) + t;
  }
  for (const [c, t] of Object.entries(plan.bought) as [Commodity, number][]) load[c] = (load[c] ?? 0) + t;
  if (plan.cost > 0) addMoney(w, farm, -plan.cost, 'Feed');
  return load;
}

/** Stack a delivery on the field. */
export function unloadFeed(f: FieldState, load: Partial<Record<Commodity, number>>) {
  f.feed ??= {};
  for (const [c, t] of Object.entries(load) as [Commodity, number][]) f.feed[c] = (f.feed[c] ?? 0) + t;
}

/**
 * Animals eat `tonnes` of one kind from the feed on their field, silage before hay. Returns the
 * share of the ration they got (0..1) and the share that was silage, as `feed` in `animals.ts`.
 */
export function eatFromField(f: FieldState, kind: FeedKind, tonnes: number): { fed: number; silage: number } {
  if (tonnes <= 0) return { fed: 1, silage: 0 };
  let need = tonnes;
  let silage = 0;
  for (const c of FEED_SOURCES[kind]) {
    const have = f.feed?.[c] ?? 0;
    const take = Math.min(need, have);
    if (take <= 0) continue;
    f.feed![c] = have - take > 1e-9 ? have - take : 0;
    if (!f.feed![c]) delete f.feed![c];
    need -= take;
    if (c === 'silage') silage = take / tonnes;
  }
  return { fed: need <= 1e-6 ? 1 : (tonnes - need) / tonnes, silage };
}

/** Tonnes of feed in a load. */
export function loadTonnes(load: Partial<Record<Commodity, number>>): number {
  return Object.values(load).reduce((a, t) => a + (t ?? 0), 0);
}

/**
 * The feed contract's day: the merchant's monthly fee on the 1st, and every field whose feed is
 * running low topped up to `FEED.deliverDays`, from the farm's stores first and bought for the rest.
 */
export function dailyFeedDeal(w: World, farm: Farm, firstOfMonth: boolean) {
  if (!farm.feedDeal) return;
  if (firstOfMonth) addMoney(w, farm, -FEED.dealMonthly, 'Contractors');
  for (const f of Object.values(farm.fields)) {
    if (feedDaysLeft(farm, f) >= FEED.dealTopUpDays) continue;
    const plan = planFeed(w, farm, feedWanted(farm, f));
    if (plan.tonnes < 0.01) continue;
    unloadFeed(f, loadFeed(w, farm, plan));
    addMoney(w, farm, -plan.tonnes * FEED.dealPerT, 'Contractors');
    log(w, farm, `The feed merchant brought ${plan.tonnes.toFixed(1)} t of feed out to field ${fieldLabel(f.id)}.`, 'info', f.id);
  }
}
