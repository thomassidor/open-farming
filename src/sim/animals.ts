import {
  BUILDINGS,
  ECONOMY,
  FEED,
  GRAIN_FEED,
  GRASS,
  HONEY,
  ORGANIC,
  PASTURE_AU_PER_HA,
  PASTURE_MANURE_N_PER_T,
  ROUGHAGE,
  SILAGE_MILK_BONUS,
  SPECIES,
  WATER,
  WINTER_SHELTER,
  type Species,
  type SpeciesDef,
} from './data';
import { SEASON_MONTHS, inMonths, monthName, type GameDate } from './calendar';
import { addMoney, formatMoney, organicStatus, price } from './economy';
import { addNitrogen, effectiveHa, flowerHa } from './crops';
import { hiveCount } from './query';
import { shopHoney } from './farmstead';
import { farmRand } from './rng';
import { recordProduce } from './stats';
import { dailyFeedDeal, dailyWater, eatFromField, feedDaysLeft, grazable, herdRation, waterToday } from './provisions';
import { fieldLabel } from './query';
import { log, tuning, type Farm, type Herd, type World } from './state';

export function herdsAt(farm: Farm, kind: 'field' | 'building', id: string): Herd[] {
  return farm.herds.filter((h) => h.location.kind === kind && h.location.id === id);
}

/** The animals grazing a field. Beehives stand on fields too, but never graze them. */
export function grazersOn(farm: Farm, fieldId: string): Herd[] {
  return herdsAt(farm, 'field', fieldId).filter((h) => h.species !== 'bees');
}

export function animalUnits(herds: Herd[]): number {
  return herds.reduce((a, h) => a + h.count * SPECIES[h.species].au, 0);
}

/**
 * Join animals to a herd of the same species: `count` of them in `health`, with any calves at
 * foot. The herd's health becomes the average over every animal.
 */
export function mergeIntoHerd(target: Herd, count: number, health: number, calves = 0) {
  target.health = (target.health * target.count + health * count) / (target.count + count);
  target.count += count;
  if (calves) target.calves = (target.calves ?? 0) + calves;
}

/** How many more animals of this species fit at a location (soft cap for pastures). */
export function spaceFor(farm: Farm, sp: Species, loc: Herd['location']): number {
  if (loc.kind === 'building') {
    const b = farm.buildings.find((x) => x.id === loc.id);
    if (!b || BUILDINGS[b.type].type !== SPECIES[sp].housedIn) return 0;
    const used = herdsAt(farm, 'building', loc.id).reduce((a, h) => a + h.count, 0);
    return Math.max(0, BUILDINGS[b.type].houses - used);
  }
  const f = farm.fields[loc.id];
  if (sp === 'bees') {
    // Hives need no fence and no grass, just room to stand apart.
    if (!f) return 0;
    const hives = hiveCount(herdsAt(farm, 'field', loc.id));
    return Math.max(0, Math.floor(effectiveHa(farm, f) * HONEY.hivesPerHa) - hives);
  }
  if (!f || !f.fenced) return 0;
  const cap = effectiveHa(farm, f) * PASTURE_AU_PER_HA * 1.5;
  const used = animalUnits(herdsAt(farm, 'field', loc.id));
  return Math.max(0, Math.min(Math.floor((cap - used) / SPECIES[sp].au), waterRoom(farm, sp, loc.id)));
}

/** Animal units the water on a field serves: its troughs and ponds, or no limit with natural water. */
export function waterCapacity(farm: Farm, fieldId: string): number {
  if (farm.fields[fieldId]?.naturalWater) return Infinity;
  return farm.buildings.reduce((a, b) => a + (b.fieldId === fieldId ? (BUILDINGS[b.type].water ?? 0) : 0), 0);
}

/** How many more animals of this species the water on a field serves. Beehives need none. */
export function waterRoom(farm: Farm, sp: Species, fieldId: string): number {
  if (sp === 'bees') return Infinity;
  const cap = waterCapacity(farm, fieldId);
  if (cap === Infinity) return Infinity;
  return Math.max(0, Math.floor((cap - animalUnits(grazersOn(farm, fieldId))) / SPECIES[sp].au + 1e-9));
}

/** The share of their water the animals on a field get today (1 = plenty): empty troughs give none. */
export function waterShare(farm: Farm, fieldId: string): number {
  const need = animalUnits(grazersOn(farm, fieldId));
  return need > 0 ? Math.min(1, waterToday(farm, fieldId) / need) : 1;
}

/** Pasture stocking relative to sustainable capacity (1 = balanced). */
export function stocking(farm: Farm, fieldId: string): number {
  const f = farm.fields[fieldId];
  if (!f) return 0;
  return animalUnits(herdsAt(farm, 'field', fieldId)) / (effectiveHa(farm, f) * PASTURE_AU_PER_HA);
}

/** Tonnes of manure the farm's yards and slurry stores hold. */
export function manureCapacity(farm: Farm): number {
  return farm.buildings.reduce((a, b) => a + BUILDINGS[b.type].manureStore, 0);
}

/** Months when grass doesn't grow and dairy cows want a roof over their heads. */
export function isWinterGrazing(month: number): boolean {
  return inMonths(month, SEASON_MONTHS.housing);
}

/** True if a herd has shelter: it is housed, or there is a cowshed or barn on its field. */
export function sheltered(farm: Farm, h: Herd): boolean {
  if (h.location.kind === 'building') return true;
  return farm.buildings.some((b) => b.fieldId === h.location.id && WINTER_SHELTER.includes(b.type));
}

/** Dairy cows and goats out in winter with no shelter give less milk (and, on Challenging, lose condition). */
export function winterExposed(farm: Farm, h: Herd, month: number): boolean {
  return !!SPECIES[h.species].winterShelter && isWinterGrazing(month) && !sheltered(farm, h);
}

/**
 * Take feed (or bedding) from storage for housed animals and buy the rest, as far as the money
 * goes. Returns the share the animals got (0..1), so stored feed is never lost for nothing, and
 * the share of the ration that was maize silage. Animals out on a field eat what was carted out
 * to them instead (`provisions.ts`).
 */
function feed(w: World, farm: Farm, kind: 'hay' | 'grain' | 'straw', tonnes: number): { fed: number; silage: number } {
  if (tonnes <= 0) return { fed: 1, silage: 0 };
  let need = tonnes;
  let silage = 0;
  const sources = kind === 'grain' ? GRAIN_FEED : kind === 'hay' ? ROUGHAGE : ([kind] as const);
  for (const c of sources) {
    const take = Math.min(need, farm.storage[c]);
    farm.storage[c] -= take;
    need -= take;
    if (c === 'silage') silage = take / tonnes;
  }
  if (need <= 1e-6) return { fed: 1, silage };
  const unit = price(w, kind === 'grain' ? 'barley' : kind) * ECONOMY.feedBuyFactor;
  const bought = Math.min(need, Math.max(0, farm.money) / unit);
  if (bought > 0) addMoney(w, farm, -bought * unit, kind === 'straw' ? 'Bedding' : 'Feed');
  return { fed: (tonnes - need + bought) / tonnes, silage };
}

/** How well bees can forage today (0..1): flowers on the farm against the hives that share them. */
export function forageToday(farm: Farm): number {
  const hives = hiveCount(farm.herds);
  if (!hives) return 0;
  // Two hives to a hectare in flower is plenty.
  return Math.min(1, (2 * flowerHa(farm)) / hives);
}

/**
 * A beehive's year: foraging from May to July, honey on 15 August, sugar for the winter on
 * 1 October, and on 1 May a healthy apiary may swarm into a new colony.
 */
function bees(w: World, farm: Farm, h: Herd, d: GameDate) {
  if (inMonths(d.month, SEASON_MONTHS.earlySummer)) h.forage = Math.min(1, (h.forage ?? 0) + forageToday(farm) / 92);
  if (d.month === 5 && d.day === 1 && h.health > 0.8) {
    const swarms = Math.min(Math.floor(h.count * HONEY.swarm + farmRand(farm)), spaceFor(farm, 'bees', h.location));
    if (swarms > 0) {
      h.count += swarms;
      log(w, farm, `Your bees swarmed: ${swarms} new colon${swarms === 1 ? 'y' : 'ies'} settled in spare hives.`, 'good');
    }
  }
  if (d.month === 8 && d.day === 15) {
    const kg = h.count * (HONEY.base + HONEY.perForage * (h.forage ?? 0)) * h.health;
    const income = kg * HONEY.price;
    addMoney(w, farm, income, 'Honey');
    recordProduce(w, farm, 'Honey', kg);
    shopHoney(w, farm, kg);
    log(w, farm, `Honey harvest: ${Math.round(kg)} kg sold for ${formatMoney(income)}.${(h.forage ?? 0) < 0.4 ? ' More flowers nearby would help the bees.' : ''}`, 'money');
    h.forage = 0;
  }
  if (d.month === 10 && d.day === 1) addMoney(w, farm, -h.count * HONEY.winterFeed, 'Feed');
}

export function dailyAnimals(w: World, farm: Farm, d: GameDate) {
  // The day's water comes out of the troughs, and the feed merchant tops up the fields first.
  dailyWater(w, farm);
  dailyFeedDeal(w, farm, d.day === 1);
  const feedBefore = new Map<string, number>();
  for (const f of Object.values(farm.fields)) if (grazersOn(farm, f.id).length) feedBefore.set(f.id, feedDaysLeft(farm, f));

  // Grazing: each pasture's grass is eaten in proportion to stocking.
  const grazed = new Set<string>();
  for (const f of Object.values(farm.fields)) {
    const herds = herdsAt(farm, 'field', f.id).filter((h) => SPECIES[h.species].grazes);
    if (!herds.length) continue;
    if (grazable(f)) {
      const eat = (GRASS.grazePerDay * animalUnits(herds)) / (effectiveHa(farm, f) * PASTURE_AU_PER_HA);
      f.growth = Math.max(0, f.growth - eat);
      for (const h of herds) grazed.add(h.id);
    }
  }

  const t = tuning(w);
  let manureMade = 0;
  const thirsty = new Set<string>();
  for (const h of farm.herds) {
    const sp = SPECIES[h.species];
    const housed = h.location.kind === 'building';
    let fed = 1;
    let silage = 0;
    // Grazers on grass need nothing more. Out on a field, the rest eat what was carted out to them
    // (pigs root for half their ration, free-range hens find a little); bees find all of theirs.
    const outdoors = h.location.kind === 'field';
    const field = outdoors ? farm.fields[h.location.id] : undefined;
    if (sp.feed !== 'none') {
      if (field) {
        if (!grazed.has(h.id)) ({ fed, silage } = eatFromField(field, sp.feed, herdRation(h, field, true)));
      } else if (!outdoors) ({ fed, silage } = feed(w, farm, sp.feed, h.count * sp.feedPerDay));
    }
    if (fed > 0.999) h.health = Math.min(1, h.health + 0.01);
    else {
      h.health = Math.max(0.2, h.health - 0.04 * (1 - fed));
      if (h.health < 0.5 && farmRand(farm) < 0.1) {
        if (field) log(w, farm, `The ${sp.plural.toLowerCase()} on field ${fieldLabel(field.id)} are hungry. Bring feed out to them.`, 'warn', field.id);
        else log(w, farm, `Your ${sp.plural.toLowerCase()} are hungry — you can't afford feed.`, 'warn');
      }
    }
    if (h.location.kind === 'field' && stocking(farm, h.location.id) > 1.6) h.health = Math.max(0.3, h.health - 0.006);
    // Out on a field they need water; short of it, they go downhill fast.
    if (outdoors && h.species !== 'bees') {
      const water = waterShare(farm, h.location.id);
      if (water < 0.999) {
        h.health = Math.max(WATER.healthFloor, h.health - WATER.healthLoss * (1 - water));
        thirsty.add(h.location.id);
      }
    }

    // Housed animals need straw bedding; without it they are a little less comfortable.
    if (housed) {
      const bedded = feed(w, farm, 'straw', h.count * sp.beddingPerDay).fed;
      if (bedded < 0.999) h.health = Math.max(0.3, h.health - 0.01 * (1 - bedded));
    }
    const exposed = winterExposed(farm, h, d.month);
    if (exposed) h.health = Math.max(0.3, h.health - t.winterHealthLoss);

    // Manure: collected in the stores when housed, straight onto the grass outdoors.
    const muck = h.count * sp.manurePerDay;
    if (housed) manureMade += muck;
    else {
      const f = farm.fields[h.location.id];
      if (f) addNitrogen(f, (muck * PASTURE_MANURE_N_PER_T) / effectiveHa(farm, f));
    }

    if (sp.produce) dailyProduce(w, farm, h, sp, exposed, silage);
    if (h.species === 'bees') bees(w, farm, h, d);
    if (sp.wool && d.month === sp.wool.month && d.day === 1) shear(w, farm, h, sp);
    if (sp.weaners) weaners(w, farm, h, sp, d);
    if (sp.births) births(w, farm, h, sp, d);
  }

  // Once a week, not every day, and without a random draw, so the farm's stream is untouched.
  if (thirsty.size && d.weekday === 'Mon') {
    for (const id of [...thirsty].sort()) log(w, farm, 'The animals on this field are short of water. Refill the troughs, put up another, or move some of them.', 'warn', id);
  }
  // A few days' warning before a field's feed runs out.
  for (const [id, before] of feedBefore) {
    const f = farm.fields[id];
    if (f && before > FEED.warnDays && feedDaysLeft(farm, f) <= FEED.warnDays) {
      log(w, farm, `The feed on field ${fieldLabel(id)} will run out in a few days. Bring more out with the trailer.`, 'warn', id);
    }
  }

  if (manureMade > 0) {
    const cap = manureCapacity(farm);
    if (farm.manure + manureMade > cap && d.day === 1) {
      log(w, farm, cap > 0 ? 'The manure store is full. Spread some on your fields, or build a cowshed or pigsty for more room.' : 'You have nowhere to keep manure. A cowshed or pigsty has a slurry store.', 'warn');
    }
    farm.manure = Math.min(cap, farm.manure + manureMade);
  }
}

/** A day's milk or eggs sold, less their running costs. */
function dailyProduce(w: World, farm: Farm, h: Herd, sp: SpeciesDef, exposed: boolean, silage: number) {
  const p = sp.produce!;
  const organicPremium = organicStatus(w, farm) === 'certified' ? ORGANIC.milkPremium : 1;
  if (p.milk) {
    // Milk better on maize silage than on hay alone, and less out in the cold.
    const silageBoost = 1 + SILAGE_MILK_BONUS * silage;
    const milkFactor = (exposed ? 1 - tuning(w).winterMilkLoss : 1) * organicPremium * silageBoost;
    addMoney(w, farm, h.count * p.perDay * p.price * h.health * milkFactor, p.income);
    // The organic premium is paid on the price, not in extra milk.
    recordProduce(w, farm, p.income === 'Goat milk' ? 'Goat milk' : 'Milk', (h.count * p.perDay * h.health * milkFactor) / organicPremium);
    addMoney(w, farm, -h.count * p.perDay * p.costPerUnit, p.costs);
  } else {
    const made = h.count * p.perDay * h.health;
    const outdoors = h.location.kind === 'field';
    addMoney(w, farm, made * p.price * (outdoors ? (p.outdoorPremium ?? 1) : 1) * organicPremium, p.income);
    recordProduce(w, farm, 'Eggs', made);
    addMoney(w, farm, -made * p.costPerUnit, p.costs);
  }
}

/** Shearing day: the year's wool is sold. */
function shear(w: World, farm: Farm, h: Herd, sp: SpeciesDef) {
  const wool = sp.wool!;
  addMoney(w, farm, h.count * wool.kgPerHead * wool.price * h.health, 'Wool');
  recordProduce(w, farm, 'Wool', h.count * wool.kgPerHead);
  log(w, farm, `${sp.name} shorn: ${Math.round(h.count * wool.kgPerHead)} kg of wool sold.`, 'money');
}

/** Suckler cows: calves at foot in spring, weaned and sold in the autumn. */
function weaners(w: World, farm: Farm, h: Herd, sp: SpeciesDef, d: GameDate) {
  const wn = sp.weaners!;
  if (d.month === wn.month && d.day === 1) {
    h.calves = Math.floor(h.count * wn.rate * h.health + farmRand(farm));
    if (h.calves > 0) log(w, farm, `${h.calves} beef calves born. They stay with their mothers until ${monthName(wn.weanMonth)}.`, 'good');
  }
  if (d.month === wn.weanMonth && d.day === 1 && (h.calves ?? 0) > 0) {
    const income = h.calves! * wn.price * w.livestockDrift * (0.6 + 0.4 * h.health);
    addMoney(w, farm, income, 'Livestock');
    recordProduce(w, farm, 'Young sold', h.calves!);
    log(w, farm, `${h.calves} weaned calves sold for ${formatMoney(income)}.`, 'money');
    h.calves = 0;
  }
}

/** Young born today: in their season (calves, lambs, kids) or a trickle all year (piglets). */
function births(w: World, farm: Farm, h: Herd, sp: SpeciesDef, d: GameDate) {
  const b = sp.births!;
  let born = 0;
  if (b.month === undefined) {
    h.birthAcc += h.count * b.rate * h.health;
    born = Math.floor(h.birthAcc);
    h.birthAcc -= born;
  } else if (d.month === b.month && d.day === 1) born = Math.floor(h.count * b.rate * h.health + farmRand(farm));
  if (born <= 0) return;
  if (b.keptShare !== undefined) {
    // Most are sold young; a share stays on in the herd.
    const kept = Math.min(Math.round(born * b.keptShare), spaceFor(farm, h.species, h.location));
    const sold = born - kept;
    const income = sold * b.youngPrice! * (b.marketPrice ? w.livestockDrift : 1);
    h.count += kept;
    addMoney(w, farm, income, 'Livestock');
    recordProduce(w, farm, 'Young sold', sold);
    // A trickle of births (piglets) would fill the diary daily; their sales show in Finance.
    if (b.month !== undefined || kept > 0) log(w, farm, `${born} ${b.young} born: ${kept} ${b.stay}, ${sold} sold for ${formatMoney(income)}.`, 'good');
    return;
  }
  born = Math.min(born, spaceFor(farm, h.species, h.location));
  if (born > 0) {
    h.count += born;
    log(w, farm, `${born} ${b.young} born!`, 'good');
  }
}
