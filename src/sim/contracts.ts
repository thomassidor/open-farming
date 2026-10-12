// Forward contracts: a buyer offers a fixed price for a quantity delivered by a date.
// Offers arrive in spring and autumn; a missed delivery costs a penalty on what is still owed.
import { COMMODITIES, CROPS, type Commodity } from './data';
import { DAY } from './calendar';
import { addMoney, formatMoney, organicFactor, price } from './economy';
import { farmHa } from './query';
import { farmRand } from './rng';
import { log, nextId, tuning, type Contract, type Farm, type World } from './state';

/** Days from offer to deadline: spring offers are due 1 December, autumn offers 1 May. */
export const CONTRACT_DUE = { spring: 275, autumn: 242 };
/** How long an offer stays open. */
export const OFFER_DAYS = 30;
/** Days before the deadline that the player is reminded. */
const REMIND_DAYS = 14;
/** What buyers offer contracts for, in a fixed order so the offers replay exactly. */
const CANDIDATES = (Object.keys(COMMODITIES) as Commodity[]).filter((c) => COMMODITIES[c].contracts);

/** Typical tonnes per hectare for the crop that produces a commodity. */
function typicalYield(c: Commodity): number {
  const crop = Object.values(CROPS).find((x) => x.product === c && !x.cover);
  return crop ? crop.baseYield : 5;
}

/**
 * Replace open offers with two or three new ones, sized to the farm. Spring offers are due
 * by 1 December, after harvest; autumn offers by 1 May, out of store.
 */
export function offerContracts(w: World, farm: Farm, deliverInDays: number) {
  farm.contracts = farm.contracts.filter((c) => c.accepted);
  const ha = Math.max(5, farmHa(farm));
  const pool = [...CANDIDATES];
  const n = 2 + (farmRand(farm) < 0.5 ? 1 : 0);
  for (let i = 0; i < n && pool.length; i++) {
    const commodity = pool.splice(Math.floor(farmRand(farm) * pool.length), 1)[0];
    const tonnes = Math.max(10, Math.round((ha * typicalYield(commodity) * (0.15 + 0.25 * farmRand(farm))) / 10) * 10);
    const pricePerT = Math.round(price(w, commodity) * organicFactor(w, farm, commodity) * (1.05 + 0.1 * farmRand(farm)));
    farm.contracts.push({
      id: nextId(farm, 'c'),
      commodity,
      tonnes,
      delivered: 0,
      pricePerT,
      offeredUntil: w.hour + OFFER_DAYS * DAY,
      deliverBy: w.hour + deliverInDays * DAY,
      accepted: false,
    });
  }
  log(w, farm, 'New forward contracts are on offer at the market.', 'reminder');
}

/** Tonnes still to deliver. */
export function owed(c: Contract): number {
  return Math.max(0, c.tonnes - c.delivered);
}

/** What missing the deadline would cost now. */
export function contractPenalty(w: World, c: Contract): number {
  return Math.round(owed(c) * c.pricePerT * tuning(w).contractPenalty);
}

/** Once a day: drop lapsed offers, remind about deadlines, and settle missed ones. */
export function dailyContracts(w: World, farm: Farm) {
  farm.contracts = farm.contracts.filter((c) => {
    if (!c.accepted) return w.hour <= c.offeredUntil;
    const left = c.deliverBy - w.hour;
    const name = COMMODITIES[c.commodity].name.toLowerCase();
    if (left <= 0) {
      const fine = contractPenalty(w, c);
      addMoney(w, farm, -fine, 'Contract penalties');
      log(w, farm, `The ${name} contract ran out with ${owed(c).toFixed(1)} t undelivered. Penalty: ${formatMoney(fine)}.`, 'warn');
      return false;
    }
    if (left > (REMIND_DAYS - 1) * DAY && left <= REMIND_DAYS * DAY) {
      log(w, farm, `Two weeks left to deliver ${owed(c).toFixed(0)} t of ${name} on your contract.`, 'reminder');
    }
    return true;
  });
}
