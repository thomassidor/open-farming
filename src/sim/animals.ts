import {
  BEEF_CALVING_RATE,
  ORGANIC,
  BUILDINGS,
  CALF_PRICE,
  CALVES_KEPT,
  DAIRY_COST_PER_LITRE,
  ECONOMY,
  GRAIN_FEED,
  MILK_PER_COW_PER_DAY,
  MILK_PRICE,
  PASTURE_AU_PER_HA,
  PASTURE_MANURE_N_PER_T,
  SPECIES,
  WEANER_PRICE,
  WOOL_PER_SHEEP,
  WOOL_PRICE,
  type Species,
} from './data';
import type { GameDate } from './calendar';
import { addMoney, formatMoney, organicStatus, price } from './economy';
import { addNitrogen, effectiveHa } from './crops';
import { rand } from './rng';
import { log, tuning, type GameState, type Herd } from './state';

export function herdsAt(s: GameState, kind: 'field' | 'building', id: string): Herd[] {
  return s.herds.filter((h) => h.location.kind === kind && h.location.id === id);
}

export function animalUnits(herds: Herd[]): number {
  return herds.reduce((a, h) => a + h.count * SPECIES[h.species].au, 0);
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
  return month >= 11 || month <= 3;
}

/** True if a herd has shelter: it is housed, or there is a cowshed or barn on its field. */
export function sheltered(s: GameState, h: Herd): boolean {
  if (h.location.kind === 'building') return true;
  return s.buildings.some((b) => b.fieldId === h.location.id && (b.type === 'cowshed' || b.type === 'barn'));
}

/** Dairy cows out in winter with no shelter give less milk (and, on Challenging, lose condition). */
export function winterExposed(s: GameState, h: Herd, month: number): boolean {
  return h.species === 'cow' && isWinterGrazing(month) && !sheltered(s, h);
}

/**
 * Take feed (or bedding) from storage and buy the rest, as far as the money goes.
 * Returns the share the animals got (0..1), so stored feed is never lost for nothing.
 */
function feed(s: GameState, kind: 'hay' | 'grain' | 'straw', tonnes: number): number {
  if (tonnes <= 0) return 1;
  let need = tonnes;
  const sources = kind === 'grain' ? GRAIN_FEED : ([kind] as const);
  for (const c of sources) {
    const take = Math.min(need, s.storage[c]);
    s.storage[c] -= take;
    need -= take;
  }
  if (need <= 1e-6) return 1;
  const unit = price(s, kind === 'grain' ? 'barley' : kind) * ECONOMY.feedBuyFactor;
  const bought = Math.min(need, Math.max(0, s.money) / unit);
  if (bought > 0) addMoney(s, -bought * unit, kind === 'straw' ? 'Bedding' : 'Feed');
  return (tonnes - need + bought) / tonnes;
}

export function dailyAnimals(s: GameState, d: GameDate) {
  // Grazing: each pasture's grass is eaten in proportion to stocking.
  const grazed = new Set<string>();
  for (const f of Object.values(s.fields)) {
    const herds = herdsAt(s, 'field', f.id).filter((h) => h.species !== 'pig');
    if (!herds.length) continue;
    if (f.status === 'grass' && f.growth > 0.08) {
      const eat = (0.02 * animalUnits(herds)) / (effectiveHa(s, f) * PASTURE_AU_PER_HA);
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
    // Pigs never graze fully: half rations outdoors, full rations indoors.
    const share = grazed.has(h.id) ? 0 : h.species === 'pig' && h.location.kind === 'field' ? 0.5 : 1;
    if (share > 0) fed = feed(s, sp.feed, h.count * sp.feedPerDay * share);
    if (fed > 0.999) h.health = Math.min(1, h.health + 0.01);
    else {
      h.health = Math.max(0.2, h.health - 0.04 * (1 - fed));
      if (h.health < 0.5 && rand(s) < 0.1) log(s, `Your ${sp.plural.toLowerCase()} are hungry — you can't afford feed.`, 'warn');
    }
    if (h.location.kind === 'field' && stocking(s, h.location.id) > 1.6) h.health = Math.max(0.3, h.health - 0.006);

    // Housed animals need straw bedding; without it they are a little less comfortable.
    if (housed) {
      const bedded = feed(s, 'straw', h.count * sp.beddingPerDay);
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

    // Production
    if (h.species === 'cow') {
      const milkFactor = (exposed ? 1 - t.winterMilkLoss : 1) * (organicStatus(s) === 'certified' ? ORGANIC.milkPremium : 1);
      addMoney(s, h.count * MILK_PER_COW_PER_DAY * MILK_PRICE * h.health * milkFactor, 'Milk');
      addMoney(s, -h.count * MILK_PER_COW_PER_DAY * DAIRY_COST_PER_LITRE, 'Dairy costs');
    }
    if (h.species === 'sheep' && d.month === 6 && d.day === 1) {
      const income = h.count * WOOL_PER_SHEEP * WOOL_PRICE * h.health;
      addMoney(s, income, 'Wool');
      log(s, `Sheep shorn: ${Math.round(h.count * WOOL_PER_SHEEP)} kg of wool sold.`, 'money');
    }

    // Beef: calves at foot from April, weaned and sold in October.
    if (h.species === 'beef') {
      if (d.month === 4 && d.day === 1) {
        h.calves = Math.floor(h.count * BEEF_CALVING_RATE * h.health + rand(s));
        if (h.calves > 0) log(s, `${h.calves} beef calves born. They stay with their mothers until October.`, 'good');
      }
      if (d.month === 10 && d.day === 1 && (h.calves ?? 0) > 0) {
        const income = h.calves! * WEANER_PRICE * s.livestockDrift * (0.6 + 0.4 * h.health);
        addMoney(s, income, 'Livestock');
        log(s, `${h.calves} weaned calves sold for ${formatMoney(income)}.`, 'money');
        h.calves = 0;
      }
    }

    // Births: calves and lambs in April, piglets all year.
    let born = 0;
    if (d.month === 4 && d.day === 1 && (h.species === 'cow' || h.species === 'sheep')) {
      const rate = h.species === 'cow' ? 0.85 : 1.5;
      born = Math.floor(h.count * rate * h.health + rand(s));
    } else if (h.species === 'pig') {
      h.birthAcc += h.count * 0.012 * h.health;
      born = Math.floor(h.birthAcc);
      h.birthAcc -= born;
    }
    if (born > 0 && h.species === 'cow') {
      const kept = Math.min(Math.round(born * CALVES_KEPT), spaceFor(s, 'cow', h.location));
      const sold = born - kept;
      h.count += kept;
      addMoney(s, sold * CALF_PRICE, 'Livestock');
      log(s, `${born} calves born: ${kept} heifers join the herd, ${sold} sold for ${formatMoney(sold * CALF_PRICE)}.`, 'good');
      born = 0;
    }
    if (born > 0) {
      born = Math.min(born, spaceFor(s, h.species, h.location));
      if (born > 0) {
        h.count += born;
        log(s, `${born} ${h.species === 'sheep' ? 'lambs' : 'piglets'} born!`, 'good');
      }
    }
  }

  if (manureMade > 0) {
    const cap = manureCapacity(s);
    if (s.manure + manureMade > cap && d.day === 1) {
      log(s, cap > 0 ? 'The manure store is full. Spread some on your fields, or build a cowshed or pigsty for more room.' : 'You have nowhere to keep manure. A cowshed or pigsty has a slurry store.', 'warn');
    }
    s.manure = Math.min(cap, s.manure + manureMade);
  }
}
