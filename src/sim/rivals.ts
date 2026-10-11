// Neighbouring farms run by the game: the player's rivals in the race to a net worth.
//
// A neighbour is a lighter farm than the player's. Its fields are ordinary `FieldState`s and grow
// on the same weather, but the work is abstract: a contractor ploughs, sows and harvests after a
// wait, the harvest is sold straight off the field at the market price, and there are no machines,
// buildings or animals. Once a month a neighbour pays its bills and may buy or lease one more field
// from the nearby ones the geo layer listed for it. Each neighbour draws from its own random
// stream, so a game without neighbours rolls exactly the same weather and prices as before.
import { CONTRACTOR_PER_HA, CONTRACTOR_POTATO_HARVEST_PER_HA, CROP_PROTECTION_PER_HA, CROPS, ECONOMY, SPREADS, STRAW_CHOPPED_N, type CropId } from './data';
import { inWindow, type GameDate } from './calendar';
import { addLime, addNitrogen, clearHarvest, expectedYield, fertilityFactor, growFieldDay, harvestQuality, isDrought, limeFactor, plowField, prepareSowing, rotationFactor, soilFactor, sowField, weatherHit } from './crops';
import { annualLease, areaPaymentFor, creditLine, formatMoney, landPrice, price, startBudget, startLoanInstalment } from './economy';
import { contractorWait, leavesStraw } from './jobs';
import { makeField } from './commands';
import { netWorth, worthParts } from './finance';
import { rand } from './rng';
import { log, rivalOwner, tuning, type FieldInfo, type FieldState, type GameState, type Rival, type RivalWork, type Temper } from './state';

/** Where a neighbour starts, and the fields around it they may take on later. Worked out by `geo/rivals`. */
export interface RivalSeed {
  home: FieldInfo;
  prospects: FieldInfo[];
}

export const MAX_RIVALS = 4;
export const RIVAL_NAMES = ['Østergaard', 'Bakkegården', 'Skovlyst', 'Lindholm'];
const TEMPERS: Temper[] = ['steady', 'careful', 'bold', 'steady'];
export const TEMPER_LABEL: Record<Temper, string> = { careful: 'careful', steady: 'steady', bold: 'bold' };

/** Net-worth targets offered on the start screen. */
export const RACE_TARGETS = [5_000_000, 10_000_000, 20_000_000];
export const DEFAULT_RACE_TARGET = 10_000_000;

interface Style {
  /** Cash kept back when buying land. */
  reserve: number;
  /** Cash needed before leasing more land (careful farms only ever buy). */
  leaseAbove: number;
  /** Borrows to buy land, not just to cover a bad month. */
  borrows: boolean;
  /** Chance each month of looking for more land at all. */
  expandChance: number;
  /** Spreads fertiliser when the soil's nitrogen is below this. */
  fertiliseBelow: number;
  crops: CropId[];
  /** Hours from a crop ripening to the harvest being ordered, as [min, max]. */
  harvestDelay: [number, number];
}

/** Cash a farm keeps per hectare for a season's seed and contractors, on top of its reserve. */
const WORKING_CAPITAL_PER_HA = 5_000;

const ARABLE: CropId[] = ['winterWheat', 'springBarley', 'oats', 'winterRapeseed'];
const STYLE: Record<Temper, Style> = {
  careful: { reserve: 400_000, leaseAbove: 450_000, borrows: false, expandChance: 0.2, fertiliseBelow: 0.9, crops: [...ARABLE, 'winterRye'], harvestDelay: [24, 72] },
  steady: { reserve: 350_000, leaseAbove: 200_000, borrows: false, expandChance: 0.3, fertiliseBelow: 0.8, crops: [...ARABLE, 'fieldBeans'], harvestDelay: [12, 48] },
  bold: { reserve: 150_000, leaseAbove: 60_000, borrows: true, expandChance: 0.45, fertiliseBelow: 0.6, crops: [...ARABLE, 'potatoes', 'sugarBeet'], harvestDelay: [0, 24] },
};
/** Neighbours lime a field when its lime falls below this. */
const LIME_BELOW = 0.45;

/**
 * Bring in the neighbours, right after `startFarm`. Each one starts like the player: the same
 * savings and start loan, with the home field bought from that budget, so the race is fair.
 * Without seeds this does nothing.
 */
export function addRivals(s: GameState, seeds: RivalSeed[], target = DEFAULT_RACE_TARGET) {
  for (const seed of seeds.slice(0, MAX_RIVALS)) {
    if (s.fields[seed.home.id] || rivalOwner(s, seed.home.id)) continue;
    const price = landPrice(seed.home.ha, seed.home.soil);
    if (price > startBudget()) continue;
    const i = s.rivals.length;
    s.rivals.push({
      id: `r${i + 1}`,
      name: RIVAL_NAMES[i],
      colour: i,
      temper: TEMPERS[i],
      rng: (s.seed ^ Math.imul(i + 1, 0x9e3779b9)) | 0,
      homeFieldId: seed.home.id,
      money: startBudget() - price,
      loan: ECONOMY.startLoan,
      startLoanLeft: ECONOMY.startLoan,
      fields: { [seed.home.id]: makeField(seed.home, 'owned') },
      prospects: seed.prospects,
      work: {},
      harvestedT: 0,
    });
  }
  if (s.rivals.length) s.race = { target, winner: null, wonAt: null };
}

// ---------- daily: the fields ----------

/** Once per day at midnight, after the player's crops. */
export function dailyRivals(s: GameState, d: GameDate) {
  if (!s.rivals.length) return;
  const drought = isDrought(s, d);
  for (const r of s.rivals) {
    for (const f of Object.values(r.fields)) {
      weatherHit(s, f);
      growFieldDay(s, f, d, drought);
      tendField(s, r, f, d.dayOfYear);
    }
  }
  checkRace(s);
}

function tendField(s: GameState, r: Rival, f: FieldState, doy: number) {
  const w = r.work[f.id];
  if (w) {
    if (s.hour >= w.doneHour) finishWork(s, r, f, w);
    return;
  }
  if (f.status === 'ripe') {
    const [lo, hi] = STYLE[r.temper].harvestDelay;
    r.work[f.id] = { kind: 'harvest', crop: f.crop, doneHour: s.hour + contractorWait(s, 'harvest', doy) + lo + Math.floor(rand(r) * (hi - lo)) };
  } else if (f.status === 'stubble' || f.status === 'plowed' || f.status === 'grass') maybeSow(s, r, f, doy);
}

/** Days from `doy` until the window opens (0 while it is open). */
function daysUntil(doy: number, w: { from: number; to: number }): number {
  return inWindow(doy, w) ? 0 : (w.from - doy + 365) % 365;
}

/** Days left in an open window, counting today. */
function daysLeft(doy: number, w: { from: number; to: number }): number {
  return ((w.to - doy + 365) % 365) + 1;
}

/** What a hectare of this crop should earn here after seed and harvesting, if sown in its window. */
function cropMargin(s: GameState, f: FieldState, crop: CropId): number {
  const c = CROPS[crop];
  const tonnes =
    c.baseYield * soilFactor(f.soil, c.soilWeight) * fertilityFactor(f.nitrogen) * limeFactor(f, crop) * rotationFactor(f.history, crop, tuning(s).rotationPenalty);
  return tonnes * price(s, c.product) - c.seedCostPerHa - harvestCostPerHa(crop);
}

/** A neighbour only plans for a crop whose window opens within this many days: no field stands bare for a season. */
const PLAN_AHEAD_DAYS = 30;

/**
 * The crop a neighbour means to grow next: the best margin among crops that can go in soon,
 * discounted for the days the field would wait. A little jitter keeps neighbours from all
 * farming alike.
 */
export function chooseCrop(s: GameState, r: Rival, f: FieldState, doy: number): CropId | null {
  let best: CropId | null = null;
  let bestScore = 0;
  for (const crop of STYLE[r.temper].crops) {
    const wait = daysUntil(doy, CROPS[crop].sowWindow);
    if (wait > PLAN_AHEAD_DAYS) continue;
    const score = cropMargin(s, f, crop) * (1 - wait / 365) * (0.95 + 0.1 * rand(r));
    if (score > bestScore) {
      best = crop;
      bestScore = score;
    }
  }
  return best;
}

function maybeSow(s: GameState, r: Rival, f: FieldState, doy: number) {
  const crop = chooseCrop(s, r, f, doy);
  if (!crop) return;
  const w = CROPS[crop].sowWindow;
  if (!inWindow(doy, w)) return; // waiting for a better crop's window
  // Sowing is spread over the window, not all on its first day, but never left too late.
  if (daysLeft(doy, w) > 7 && rand(r) > 0.12) return;
  const fertilise = f.nitrogen < STYLE[r.temper].fertiliseBelow;
  const lime = f.lime < LIME_BELOW;
  // Neighbours always spray, so their crops stay clean; it is part of the cost of sowing.
  const spread = (p: number) => CONTRACTOR_PER_HA.spread + p;
  r.money -=
    f.ha *
    (CONTRACTOR_PER_HA.plow + CONTRACTOR_PER_HA.sow + CROPS[crop].seedCostPerHa + CROP_PROTECTION_PER_HA +
      (fertilise ? spread(SPREADS.fertiliser.perHa) : 0) +
      (lime ? spread(SPREADS.lime.perHa) : 0));
  plowField(f);
  if (fertilise) {
    addNitrogen(f, SPREADS.fertiliser.n);
    addLime(f, SPREADS.fertiliser.lime);
  }
  if (lime) addLime(f, SPREADS.lime.lime);
  prepareSowing(s, f, crop, doy);
  r.work[f.id] = { kind: 'sow', crop, doneHour: s.hour + contractorWait(s, 'sow', doy) + 24 + Math.floor(rand(r) * 48) };
}

function harvestCostPerHa(crop: CropId): number {
  return CROPS[crop].harvestWith === 'potatoHarvester' ? CONTRACTOR_POTATO_HARVEST_PER_HA : CONTRACTOR_PER_HA.harvest;
}

function finishWork(s: GameState, r: Rival, f: FieldState, w: RivalWork) {
  delete r.work[f.id];
  if (w.kind === 'sow') {
    sowField(f, w.crop!);
    return;
  }
  if (f.status !== 'ripe' || !f.crop) return;
  const c = CROPS[f.crop];
  const t = expectedYield(s, f);
  r.money += t * price(s, c.product) * harvestQuality(f) - harvestCostPerHa(c.id) * f.ha;
  r.harvestedT += t;
  addNitrogen(f, -c.nUse);
  if (leavesStraw(c.id)) addNitrogen(f, STRAW_CHOPPED_N);
  clearHarvest(f, c.id);
}

// ---------- monthly: bills and land ----------

/** On the first of each month, after the player's bills. */
export function monthlyRivals(s: GameState, d: GameDate) {
  for (const r of s.rivals) {
    const fields = Object.values(r.fields);
    const lease = fields.filter((f) => f.tenure === 'leased').reduce((a, f) => a + annualLease(f.value) / 12, 0);
    r.money -= lease + (r.loan * ECONOMY.loanInterest) / 12;
    const due = startLoanInstalment(r.startLoanLeft, r.loan);
    r.money -= due;
    r.loan -= due;
    r.startLoanLeft -= due;
    if (d.month === 12) r.money += areaPaymentFor(fields);
    settleDebts(s, r);
    expand(s, r);
  }
}

function ownedValue(r: Rival): number {
  return Object.values(r.fields).reduce((a, f) => a + (f.tenure === 'owned' ? f.value : 0), 0);
}

/** The same credit line the player gets: a base plus a share of the land owned. */
export function rivalMaxLoan(r: Rival): number {
  return creditLine(r.startLoanLeft, ownedValue(r));
}

function borrow(r: Rival, amount: number) {
  const b = Math.max(0, Math.min(amount, rivalMaxLoan(r) - r.loan));
  r.loan += b;
  r.money += b;
}

/** Cover a shortfall with the bank, then by giving up land; pay the loan back when flush. */
function settleDebts(s: GameState, r: Rival) {
  const reserve = STYLE[r.temper].reserve;
  if (r.money < 0) borrow(r, 50_000 - r.money);
  if (r.money < 0) shed(s, r);
  else if (r.loan > 0 && r.money > 2 * reserve) {
    const pay = Math.min(r.loan, r.money - 1.5 * reserve);
    r.loan -= pay;
    r.money -= pay;
    r.startLoanLeft = Math.max(0, r.startLoanLeft - pay);
  }
}

/** Hand back the newest lease, or else sell the newest field bought. The land is free again. */
function shed(s: GameState, r: Rival) {
  const ids = Object.keys(r.fields).filter((id) => id !== r.homeFieldId);
  const id = [...ids].reverse().find((x) => r.fields[x].tenure === 'leased') ?? ids.at(-1);
  if (!id) return;
  const f = r.fields[id];
  delete r.fields[id];
  delete r.work[id];
  if (f.tenure === 'owned') {
    r.money += f.value * ECONOMY.sellFieldFactor;
    log(s, `${r.name} is selling field ${fieldNo(id)} (${f.ha.toFixed(1)} ha). It's up for sale.`, 'info', id);
  } else log(s, `${r.name} gave up the lease on field ${fieldNo(id)} (${f.ha.toFixed(1)} ha). It's free to farm.`, 'info', id);
}

function isFree(s: GameState, id: string): boolean {
  return !s.fields[id] && !rivalOwner(s, id);
}

/** How many of the nearest free fields a neighbour weighs up when looking for land. */
const LOOK_AT = 5;

/**
 * Now and then, one step: buy the nearest free field it can afford, or lease the nearest, or
 * else buy out a lease. A farm keeps working capital for the land it already has, so it grows
 * in fits and starts.
 */
function expand(s: GameState, r: Rival) {
  const st = STYLE[r.temper];
  if (rand(r) >= st.expandChance) return;
  const farmHa = Object.values(r.fields).reduce((a, f) => a + f.ha, 0);
  const near = r.prospects.filter((p) => isFree(s, p.id)).slice(0, LOOK_AT);
  const credit = st.borrows ? rivalMaxLoan(r) - r.loan : 0;
  const keep = (info: FieldInfo) => st.reserve + WORKING_CAPITAL_PER_HA * (farmHa + info.ha);
  const buy = near.find((p) => r.money + credit - landPrice(p.ha, p.soil) >= keep(p));
  if (buy) {
    const cost = landPrice(buy.ha, buy.soil);
    if (r.money - cost < keep(buy)) borrow(r, cost + keep(buy) - r.money);
    r.money -= cost;
    r.fields[buy.id] = makeField(buy, 'owned');
    log(s, `${r.name} bought field ${fieldNo(buy.id)} (${buy.ha.toFixed(1)} ha).`, 'info', buy.id);
    return;
  }
  const lease = near[0];
  if (lease && r.money >= st.leaseAbove + WORKING_CAPITAL_PER_HA * (farmHa + lease.ha)) {
    r.fields[lease.id] = makeField(lease, 'leased');
    log(s, `${r.name} leased field ${fieldNo(lease.id)} (${lease.ha.toFixed(1)} ha).`, 'info', lease.id);
    return;
  }
  const leased = Object.values(r.fields).find((f) => f.tenure === 'leased');
  if (leased && r.money - leased.value >= st.reserve + WORKING_CAPITAL_PER_HA * farmHa) {
    r.money -= leased.value;
    leased.tenure = 'owned';
  }
}

function fieldNo(id: string): string {
  return id.replace(/^f/, '#');
}

// ---------- the race ----------

/** Everything the player's farm is worth: cash and land, stores, machines, animals and buildings, less the loan. */
export function playerNetWorth(s: GameState): number {
  return netWorth(worthParts(s));
}

/** A neighbour's worth: cash and owned land, less the loan. */
export function rivalNetWorth(r: Rival): number {
  return r.money - r.loan + ownedValue(r);
}

export interface Standing {
  /** 'player' or a rival id. */
  id: string;
  name: string;
  worth: number;
  ha: number;
  rival: Rival | null;
}

/** Every farm in the race, richest first. */
export function standings(s: GameState): Standing[] {
  const ha = (fields: Record<string, FieldState>) => Object.values(fields).reduce((a, f) => a + f.ha, 0);
  const rows: Standing[] = [
    { id: 'player', name: 'Your farm', worth: playerNetWorth(s), ha: ha(s.fields), rival: null },
    ...s.rivals.map((r) => ({ id: r.id, name: r.name, worth: rivalNetWorth(r), ha: ha(r.fields), rival: r })),
  ];
  return rows.sort((a, b) => b.worth - a.worth);
}

/** The first farm past the target wins. The game carries on either way. */
export function checkRace(s: GameState) {
  const race = s.race;
  if (!race || race.winner) return;
  const top = standings(s)[0];
  if (top.worth < race.target) return;
  race.winner = top.id;
  race.wonAt = s.hour;
  const target = formatMoney(race.target);
  if (top.id === 'player') log(s, `Your farm is worth ${target}, the first in the parish to get there. Well farmed!`, 'reminder');
  else log(s, `${top.name} is the first farm worth ${target}. The race is theirs, but there's still plenty of farming to do.`, 'reminder');
}
