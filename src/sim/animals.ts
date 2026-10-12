import {
  BUILDINGS,
  ECONOMY,
  GRAIN_FEED,
  GRASS,
  HONEY,
  ORGANIC,
  PASTURE_AU_PER_HA,
  PASTURE_MANURE_N_PER_T,
  ROUGHAGE,
  SILAGE_MILK_BONUS,
  SPECIES,
  WINTER_SHELTER,
  type Species,
  type SpeciesDef,
} from './data';
import { SEASON_MONTHS, inMonths, monthName, type GameDate } from './calendar';
import { addMoney, formatMoney, organicStatus, price } from './economy';
import { addNitrogen, effectiveHa, flowerHa } from './crops';
import { hiveCount } from './query';
import { farmRand } from './rng';
import { log, tuning, type GameState, type Herd } from './state';

export function herdsAt(s: GameState, kind: 'field' | 'building', id: string): Herd[] {
  return s.herds.filter((h) => h.location.kind === kind && h.location.id === id);
}

/** The animals grazing a field. Beehives stand on fields too, but never graze them. */
export function grazersOn(s: GameState, fieldId: string): Herd[] {
  return herdsAt(s, 'field', fieldId).filter((h) => h.species !== 'bees');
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
export function spaceFor(s: GameState, sp: Species, loc: Herd['location']): number {
  if (loc.kind === 'building') {
    const b = s.buildings.find((x) => x.id === loc.id);
    if (!b || BUILDINGS[b.type].type !== SPECIES[sp].housedIn) return 0;
    const used = herdsAt(s, 'building', loc.id).reduce((a, h) => a + h.count, 0);
    return Math.max(0, BUILDINGS[b.type].houses - used);
  }
  const f = s.fields[loc.id];
  if (sp === 'bees') {
    // Hives need no fence and no grass, just room to stand apart.
    if (!f) return 0;
    const hives = hiveCount(herdsAt(s, 'field', loc.id));
    return Math.max(0, Math.floor(effectiveHa(s, f) * HONEY.hivesPerHa) - hives);
  }
  if (!f || !f.fenced) return 0;
  const cap = effectiveHa(s, f) * PASTURE_AU_PER_HA * 1.5;
  const used = animalUnits(herdsAt(s, 'field', loc.id));
  return Math.max(0, Math.floor((cap - used) / SPECIES[sp].au));
}

/** Pasture stocking relative to sustainable capacity (1 = balanced). */
export function stocking(s: GameState, fieldId: string): number {
  const f = s.fields[fieldId];
  if (!f) return 0;
  return animalUnits(herdsAt(s, 'field', fieldId)) / (effectiveHa(s, f) * PASTURE_AU_PER_HA);
}

/** Tonnes of manure the farm's yards and slurry stores hold. */
export function manureCapacity(s: GameState): number {
  return s.buildings.reduce((a, b) => a + BUILDINGS[b.type].manureStore, 0);
}

/** Months when grass doesn't grow and dairy cows want a roof over their heads. */
export function isWinterGrazing(month: number): boolean {
  return inMonths(month, SEASON_MONTHS.housing);
}

/** True if a herd has shelter: it is housed, or there is a cowshed or barn on its field. */
export function sheltered(s: GameState, h: Herd): boolean {
  if (h.location.kind === 'building') return true;
  return s.buildings.some((b) => b.fieldId === h.location.id && WINTER_SHELTER.includes(b.type));
}

/** Dairy cows and goats out in winter with no shelter give less milk (and, on Challenging, lose condition). */
export function winterExposed(s: GameState, h: Herd, month: number): boolean {
  return !!SPECIES[h.species].winterShelter && isWinterGrazing(month) && !sheltered(s, h);
}

/**
 * Take feed (or bedding) from storage and buy the rest, as far as the money goes. Returns the
 * share the animals got (0..1), so stored feed is never lost for nothing, and the share of the
 * ration that was maize silage.
 */
function feed(s: GameState, kind: 'hay' | 'grain' | 'straw', tonnes: number): { fed: number; silage: number } {
  if (tonnes <= 0) return { fed: 1, silage: 0 };
  let need = tonnes;
  let silage = 0;
  const sources = kind === 'grain' ? GRAIN_FEED : kind === 'hay' ? ROUGHAGE : ([kind] as const);
  for (const c of sources) {
    const take = Math.min(need, s.storage[c]);
    s.storage[c] -= take;
    need -= take;
    if (c === 'silage') silage = take / tonnes;
  }
  if (need <= 1e-6) return { fed: 1, silage };
  const unit = price(s, kind === 'grain' ? 'barley' : kind) * ECONOMY.feedBuyFactor;
  const bought = Math.min(need, Math.max(0, s.money) / unit);
  if (bought > 0) addMoney(s, -bought * unit, kind === 'straw' ? 'Bedding' : 'Feed');
  return { fed: (tonnes - need + bought) / tonnes, silage };
}

/** How well bees can forage today (0..1): flowers on the farm against the hives that share them. */
export function forageToday(s: GameState): number {
  const hives = hiveCount(s.herds);
  if (!hives) return 0;
  // Two hives to a hectare in flower is plenty.
  return Math.min(1, (2 * flowerHa(s)) / hives);
}

/**
 * A beehive's year: foraging from May to July, honey on 15 August, sugar for the winter on
 * 1 October, and on 1 May a healthy apiary may swarm into a new colony.
 */
function bees(s: GameState, h: Herd, d: GameDate) {
  if (inMonths(d.month, SEASON_MONTHS.earlySummer)) h.forage = Math.min(1, (h.forage ?? 0) + forageToday(s) / 92);
  if (d.month === 5 && d.day === 1 && h.health > 0.8) {
    const swarms = Math.min(Math.floor(h.count * HONEY.swarm + farmRand(s)), spaceFor(s, 'bees', h.location));
    if (swarms > 0) {
      h.count += swarms;
      log(s, `Your bees swarmed: ${swarms} new colon${swarms === 1 ? 'y' : 'ies'} settled in spare hives.`, 'good');
    }
  }
  if (d.month === 8 && d.day === 15) {
    const kg = h.count * (HONEY.base + HONEY.perForage * (h.forage ?? 0)) * h.health;
    const income = kg * HONEY.price;
    addMoney(s, income, 'Honey');
    log(s, `Honey harvest: ${Math.round(kg)} kg sold for ${formatMoney(income)}.${(h.forage ?? 0) < 0.4 ? ' More flowers nearby would help the bees.' : ''}`, 'money');
    h.forage = 0;
  }
  if (d.month === 10 && d.day === 1) addMoney(s, -h.count * HONEY.winterFeed, 'Feed');
}

export function dailyAnimals(s: GameState, d: GameDate) {
  // Grazing: each pasture's grass is eaten in proportion to stocking.
  const grazed = new Set<string>();
  for (const f of Object.values(s.fields)) {
    const herds = herdsAt(s, 'field', f.id).filter((h) => SPECIES[h.species].grazes);
    if (!herds.length) continue;
    if (f.status === 'grass' && f.growth > GRASS.grazeAbove) {
      const eat = (GRASS.grazePerDay * animalUnits(herds)) / (effectiveHa(s, f) * PASTURE_AU_PER_HA);
      f.growth = Math.max(0, f.growth - eat);
      for (const h of herds) grazed.add(h.id);
    }
  }

  const t = tuning(s);
  let manureMade = 0;
  for (const h of s.herds) {
    const sp = SPECIES[h.species];
    const housed = h.location.kind === 'building';
    let fed = 1;
    let silage = 0;
    // Grazers on grass need nothing more. Out on a field, pigs root for half their ration and
    // free-range hens find a little for themselves; bees find all of theirs.
    const outdoors = h.location.kind === 'field';
    const share = grazed.has(h.id) || sp.feed === 'none' ? 0 : outdoors ? (sp.outdoorFeedShare ?? 1) : 1;
    if (share > 0 && sp.feed !== 'none') ({ fed, silage } = feed(s, sp.feed, h.count * sp.feedPerDay * share));
    if (fed > 0.999) h.health = Math.min(1, h.health + 0.01);
    else {
      h.health = Math.max(0.2, h.health - 0.04 * (1 - fed));
      if (h.health < 0.5 && farmRand(s) < 0.1) log(s, `Your ${sp.plural.toLowerCase()} are hungry — you can't afford feed.`, 'warn');
    }
    if (h.location.kind === 'field' && stocking(s, h.location.id) > 1.6) h.health = Math.max(0.3, h.health - 0.006);

    // Housed animals need straw bedding; without it they are a little less comfortable.
    if (housed) {
      const bedded = feed(s, 'straw', h.count * sp.beddingPerDay).fed;
      if (bedded < 0.999) h.health = Math.max(0.3, h.health - 0.01 * (1 - bedded));
    }
    const exposed = winterExposed(s, h, d.month);
    if (exposed) h.health = Math.max(0.3, h.health - t.winterHealthLoss);

    // Manure: collected in the stores when housed, straight onto the grass outdoors.
    const muck = h.count * sp.manurePerDay;
    if (housed) manureMade += muck;
    else {
      const f = s.fields[h.location.id];
      if (f) addNitrogen(f, (muck * PASTURE_MANURE_N_PER_T) / effectiveHa(s, f));
    }

    if (sp.produce) dailyProduce(s, h, sp, exposed, silage);
    if (h.species === 'bees') bees(s, h, d);
    if (sp.wool && d.month === sp.wool.month && d.day === 1) shear(s, h, sp);
    if (sp.weaners) weaners(s, h, sp, d);
    if (sp.births) births(s, h, sp, d);
  }

  if (manureMade > 0) {
    const cap = manureCapacity(s);
    if (s.manure + manureMade > cap && d.day === 1) {
      log(s, cap > 0 ? 'The manure store is full. Spread some on your fields, or build a cowshed or pigsty for more room.' : 'You have nowhere to keep manure. A cowshed or pigsty has a slurry store.', 'warn');
    }
    s.manure = Math.min(cap, s.manure + manureMade);
  }
}

/** A day's milk or eggs sold, less their running costs. */
function dailyProduce(s: GameState, h: Herd, sp: SpeciesDef, exposed: boolean, silage: number) {
  const p = sp.produce!;
  const organicPremium = organicStatus(s) === 'certified' ? ORGANIC.milkPremium : 1;
  if (p.milk) {
    // Milk better on maize silage than on hay alone, and less out in the cold.
    const silageBoost = 1 + SILAGE_MILK_BONUS * silage;
    const milkFactor = (exposed ? 1 - tuning(s).winterMilkLoss : 1) * organicPremium * silageBoost;
    addMoney(s, h.count * p.perDay * p.price * h.health * milkFactor, p.income);
    addMoney(s, -h.count * p.perDay * p.costPerUnit, p.costs);
  } else {
    const made = h.count * p.perDay * h.health;
    const outdoors = h.location.kind === 'field';
    addMoney(s, made * p.price * (outdoors ? (p.outdoorPremium ?? 1) : 1) * organicPremium, p.income);
    addMoney(s, -made * p.costPerUnit, p.costs);
  }
}

/** Shearing day: the year's wool is sold. */
function shear(s: GameState, h: Herd, sp: SpeciesDef) {
  const w = sp.wool!;
  addMoney(s, h.count * w.kgPerHead * w.price * h.health, 'Wool');
  log(s, `${sp.name} shorn: ${Math.round(h.count * w.kgPerHead)} kg of wool sold.`, 'money');
}

/** Suckler cows: calves at foot in spring, weaned and sold in the autumn. */
function weaners(s: GameState, h: Herd, sp: SpeciesDef, d: GameDate) {
  const w = sp.weaners!;
  if (d.month === w.month && d.day === 1) {
    h.calves = Math.floor(h.count * w.rate * h.health + farmRand(s));
    if (h.calves > 0) log(s, `${h.calves} beef calves born. They stay with their mothers until ${monthName(w.weanMonth)}.`, 'good');
  }
  if (d.month === w.weanMonth && d.day === 1 && (h.calves ?? 0) > 0) {
    const income = h.calves! * w.price * s.livestockDrift * (0.6 + 0.4 * h.health);
    addMoney(s, income, 'Livestock');
    log(s, `${h.calves} weaned calves sold for ${formatMoney(income)}.`, 'money');
    h.calves = 0;
  }
}

/** Young born today: in their season (calves, lambs, kids) or a trickle all year (piglets). */
function births(s: GameState, h: Herd, sp: SpeciesDef, d: GameDate) {
  const b = sp.births!;
  let born = 0;
  if (b.month === undefined) {
    h.birthAcc += h.count * b.rate * h.health;
    born = Math.floor(h.birthAcc);
    h.birthAcc -= born;
  } else if (d.month === b.month && d.day === 1) born = Math.floor(h.count * b.rate * h.health + farmRand(s));
  if (born <= 0) return;
  if (b.keptShare !== undefined) {
    // Most are sold young; a share stays on in the herd.
    const kept = Math.min(Math.round(born * b.keptShare), spaceFor(s, h.species, h.location));
    const sold = born - kept;
    const income = sold * b.youngPrice! * (b.marketPrice ? s.livestockDrift : 1);
    h.count += kept;
    addMoney(s, income, 'Livestock');
    log(s, `${born} ${b.young} born: ${kept} ${b.stay}, ${sold} sold for ${formatMoney(income)}.`, 'good');
    return;
  }
  born = Math.min(born, spaceFor(s, h.species, h.location));
  if (born > 0) {
    h.count += born;
    log(s, `${born} ${b.young} born!`, 'good');
  }
}
