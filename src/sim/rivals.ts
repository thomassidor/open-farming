// Neighbouring farms run by the game: farms with an `npc` controller, racing the players to a net worth.
//
// A neighbour is a lighter farm than a player's. Its fields are ordinary `FieldState`s and grow on
// the same weather, but the work is abstract: a contractor ploughs, sows and harvests after a wait,
// the harvest is sold straight off the field at the market price, and there are no machines,
// buildings or animals. Once a month a neighbour pays its bills and may buy or lease one more field
// from the nearby ones the geo layer listed for it, through the same land commands a player uses
// (`buyField`, `leaseField`, `releaseField`), so who may farm what is decided in one place. Each
// neighbour draws from its own random stream, so a game without neighbours rolls exactly the same
// weather and prices as before.
import { CROP_PROTECTION_PER_HA, CROPS, SPREADS, type CropId } from './data';
import { inWindow, type GameDate } from './calendar';
import { addLime, addNitrogen, effectiveHa, fertilityFactor, growFieldDay, harvestField, isDrought, limeFactor, plowField, prepareSowing, rotationFactor, soilFactor, sowField, weatherHit } from './crops';
import { addMoney, areaPayment, contractorPerHa, formatMoney, landPrice, maxLoan, monthlyCharges, price, reduceLoan, startBudget } from './economy';
import { buyField, leaseField, releaseField, settleFarm } from './commands';
import { contractorWait, inputPerHa } from './work';
import { farmNetWorth } from './finance';
import { addHarvested } from './progress';
import { recordHarvest } from './stats';
import { fieldLabel, fieldsHa } from './query';
import { farmRand } from './rng';
import {
  farmIds,
  humanFarms,
  log,
  newFarm,
  news,
  npcFarms,
  ownerOf,
  tuning,
  type Farm,
  type FarmId,
  type FieldInfo,
  type FieldState,
  type GameState,
  type NpcFarm,
  type RivalWork,
  type Temper,
  type World,
} from './state';

/** Where a neighbour starts, and the fields around it they may take on later. Worked out by `geo/rivals`. */
export interface RivalSeed {
  home: FieldInfo;
  prospects: FieldInfo[];
}

export const MAX_RIVALS = 4;
export const RIVAL_NAMES = ['Østergaard', 'Bakkegården', 'Skovlyst', 'Lindholm'];
const TEMPERS: Temper[] = ['steady', 'careful', 'bold', 'steady'];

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
/** Borrowing to cover a shortfall leaves this much cash in hand. */
const SHORTFALL_CUSHION = 50_000;
/** Neighbours lime a field when its lime falls below this. */
const LIME_BELOW = 0.45;

/**
 * Bring in the neighbours, right after a player's `startFarm`. Each one starts like a player: the
 * same savings and start loan, with the home field bought from that budget (`settleFarm`), so the
 * race is fair. Neighbours are farms `r1`, `r2`, … Without seeds this does nothing.
 */
export function addRivals(s: GameState, seeds: RivalSeed[], target = DEFAULT_RACE_TARGET) {
  const w = s.world;
  for (const seed of seeds.slice(0, MAX_RIVALS)) {
    if (ownerOf(s, seed.home.id) || landPrice(seed.home.ha, seed.home.soil) > startBudget()) continue;
    const i = npcFarms(s).length;
    if (i >= MAX_RIVALS) break;
    const id = `r${i + 1}`;
    // The stream a neighbour has always had, so older games and replays roll the same.
    const rng = (w.seed ^ Math.imul(i + 1, 0x9e3779b9)) | 0;
    const farm = newFarm(w, id, RIVAL_NAMES[i], i, { kind: 'npc', temper: TEMPERS[i], prospects: seed.prospects, work: {} }, rng);
    // Neighbours have no farm book.
    farm.progress = { points: 0, earned: 0, level: 1, learned: [], milestones: {}, harvestedT: 0 };
    s.farms[id] = farm;
    settleFarm(s, farm, seed.home);
  }
  if (npcFarms(s).length) w.race ??= { target, winner: null, wonAt: null };
}

// ---------- daily: the fields ----------

/** Once per day at midnight: a neighbour's crops grow, and it orders or finishes field work. */
export function dailyNeighbour(w: World, farm: NpcFarm, d: GameDate) {
  const drought = isDrought(w, d);
  for (const f of Object.values(farm.fields)) {
    weatherHit(w, f);
    growFieldDay(w, f, d, drought);
    tendField(w, farm, f, d.dayOfYear);
  }
}

function tendField(w: World, farm: NpcFarm, f: FieldState, doy: number) {
  const { work, temper } = farm.controller;
  const job = work[f.id];
  if (job) {
    if (w.hour >= job.doneHour) finishWork(w, farm, f, job);
    return;
  }
  if (f.status === 'ripe') {
    const [lo, hi] = STYLE[temper].harvestDelay;
    work[f.id] = { kind: 'harvest', crop: f.crop, doneHour: w.hour + contractorWait(w, 'harvest', doy) + lo + Math.floor(farmRand(farm) * (hi - lo)) };
  } else if (f.status === 'stubble' || f.status === 'plowed' || f.status === 'grass') maybeSow(w, farm, f, doy);
}

/** Days from `doy` until the window opens (0 while it is open). */
function daysUntil(doy: number, win: { from: number; to: number }): number {
  return inWindow(doy, win) ? 0 : (win.from - doy + 365) % 365;
}

/** Days left in an open window, counting today. */
function daysLeft(doy: number, win: { from: number; to: number }): number {
  return ((win.to - doy + 365) % 365) + 1;
}

/** What a hectare of this crop should earn here after seed and harvesting, if sown in its window. */
function cropMargin(w: World, f: FieldState, crop: CropId): number {
  const c = CROPS[crop];
  const tonnes =
    c.baseYield * soilFactor(f.soil, c.soilWeight) * fertilityFactor(f.nitrogen) * limeFactor(f, crop) * rotationFactor(f.history, crop, tuning(w).rotationPenalty);
  return tonnes * price(w, c.product) - c.seedCostPerHa - contractorPerHa('harvest', crop);
}

/** A neighbour only plans for a crop whose window opens within this many days: no field stands bare for a season. */
const PLAN_AHEAD_DAYS = 30;

/**
 * The crop a neighbour means to grow next: the best margin among crops that can go in soon,
 * discounted for the days the field would wait. A little jitter keeps neighbours from all
 * farming alike.
 */
export function chooseCrop(w: World, farm: NpcFarm, f: FieldState, doy: number): CropId | null {
  let best: CropId | null = null;
  let bestScore = 0;
  for (const crop of STYLE[farm.controller.temper].crops) {
    const wait = daysUntil(doy, CROPS[crop].sowWindow);
    if (wait > PLAN_AHEAD_DAYS) continue;
    const score = cropMargin(w, f, crop) * (1 - wait / 365) * (0.95 + 0.1 * farmRand(farm));
    if (score > bestScore) {
      best = crop;
      bestScore = score;
    }
  }
  return best;
}

function maybeSow(w: World, farm: NpcFarm, f: FieldState, doy: number) {
  const crop = chooseCrop(w, farm, f, doy);
  if (!crop) return;
  const win = CROPS[crop].sowWindow;
  if (!inWindow(doy, win)) return; // waiting for a better crop's window
  // Sowing is spread over the window, not all on its first day, but never left too late.
  if (daysLeft(doy, win) > 7 && farmRand(farm) > 0.12) return;
  const style = STYLE[farm.controller.temper];
  const fertilise = f.nitrogen < style.fertiliseBelow;
  const lime = f.lime < LIME_BELOW;
  // Neighbours always spray, so their crops stay clean; it is part of the cost of sowing.
  const spread = (source: 'fertiliser' | 'lime') => contractorPerHa('spread') + inputPerHa('spread', null, { source });
  // The whole job is bought from a contractor, seed and spray included: one bill.
  addMoney(
    w,
    farm,
    -f.ha *
      (contractorPerHa('plow') + contractorPerHa('sow') + inputPerHa('sow', crop, {}) + CROP_PROTECTION_PER_HA +
        (fertilise ? spread('fertiliser') : 0) +
        (lime ? spread('lime') : 0)),
    'Contractors',
  );
  plowField(f);
  if (fertilise) {
    addNitrogen(f, SPREADS.fertiliser.n);
    addLime(f, SPREADS.fertiliser.lime);
  }
  if (lime) addLime(f, SPREADS.lime.lime);
  prepareSowing(w, f, crop, doy);
  farm.controller.work[f.id] = { kind: 'sow', crop, doneHour: w.hour + contractorWait(w, 'sow', doy) + 24 + Math.floor(farmRand(farm) * 48) };
}

function finishWork(w: World, farm: NpcFarm, f: FieldState, job: RivalWork) {
  delete farm.controller.work[f.id];
  if (job.kind === 'sow') {
    sowField(f, job.crop!);
    return;
  }
  if (f.status !== 'ripe' || !f.crop) return;
  const ha = f.ha;
  // Sold straight off the field, less the contractor's bill; the straw is chopped back in.
  const h = harvestField(farm, f);
  recordHarvest(w, farm, f.id, effectiveHa(farm, f), h);
  addMoney(w, farm, h.tonnes * price(w, CROPS[h.crop].product) * h.quality - contractorPerHa('harvest', h.crop) * ha, 'Crop sales');
  addHarvested(farm, h.tonnes);
}

// ---------- monthly: bills and land ----------

/** On the first of each month: a neighbour pays its bills, settles its debts and may take on more land. */
export function monthlyNeighbour(s: GameState, farm: NpcFarm, d: GameDate) {
  const w = s.world;
  const { lease, interest, instalment } = monthlyCharges(farm.fields, farm.loan, farm.startLoanLeft);
  // Rent and interest go out as one payment (kept as one sum, so the arithmetic is as it always was).
  addMoney(w, farm, -(lease + interest), 'Interest');
  addMoney(w, farm, -instalment, 'Loan');
  reduceLoan(farm, instalment);
  if (d.month === 12) addMoney(w, farm, areaPayment(farm), 'Subsidies');
  settleDebts(s, farm);
  expand(s, farm);
}

/** Borrow up to the credit line a player would get. */
function borrow(w: World, farm: NpcFarm, amount: number) {
  const b = Math.max(0, Math.min(amount, maxLoan(farm) - farm.loan));
  farm.loan += b;
  addMoney(w, farm, b, 'Loan');
}

/** Cover a shortfall with the bank, then by giving up land; pay the loan back when flush. */
function settleDebts(s: GameState, farm: NpcFarm) {
  const w = s.world;
  const reserve = STYLE[farm.controller.temper].reserve;
  if (farm.money < 0) borrow(w, farm, SHORTFALL_CUSHION - farm.money);
  if (farm.money < 0) shed(s, farm);
  else if (farm.loan > 0 && farm.money > 2 * reserve) {
    const pay = Math.min(farm.loan, farm.money - 1.5 * reserve);
    reduceLoan(farm, pay);
    addMoney(w, farm, -pay, 'Loan');
  }
}

/** Hand back the newest lease, or else sell the newest field bought. The land is free again. */
function shed(s: GameState, farm: NpcFarm) {
  const ids = Object.keys(farm.fields).filter((id) => id !== farm.homeFieldId);
  const id = [...ids].reverse().find((x) => farm.fields[x].tenure === 'leased') ?? ids.at(-1);
  if (!id) return;
  const f = farm.fields[id];
  delete farm.controller.work[id];
  if (releaseField(s, farm, id)) return;
  if (f.tenure === 'owned') news(s, `${farm.name} is selling field ${fieldLabel(id)} (${f.ha.toFixed(1)} ha). It's up for sale.`, 'info', id);
  else news(s, `${farm.name} gave up the lease on field ${fieldLabel(id)} (${f.ha.toFixed(1)} ha). It's free to farm.`, 'info', id);
}

/** How many of the nearest free fields a neighbour weighs up when looking for land. */
const LOOK_AT = 5;

/**
 * Now and then, one step: buy the nearest free field it can afford, or lease the nearest, or
 * else buy out a lease. A farm keeps working capital for the land it already has, so it grows
 * in fits and starts.
 */
function expand(s: GameState, farm: NpcFarm) {
  const w = s.world;
  const { temper, prospects } = farm.controller;
  const st = STYLE[temper];
  if (farmRand(farm) >= st.expandChance) return;
  const farmHa = fieldsHa(farm.fields);
  const near = prospects.filter((p) => !ownerOf(s, p.id)).slice(0, LOOK_AT);
  const credit = st.borrows ? maxLoan(farm) - farm.loan : 0;
  const keep = (info: FieldInfo) => st.reserve + WORKING_CAPITAL_PER_HA * (farmHa + info.ha);
  const buy = near.find((p) => farm.money + credit - landPrice(p.ha, p.soil) >= keep(p));
  if (buy) {
    const cost = landPrice(buy.ha, buy.soil);
    if (farm.money - cost < keep(buy)) borrow(w, farm, cost + keep(buy) - farm.money);
    if (!buyField(s, farm, buy)) news(s, `${farm.name} bought field ${fieldLabel(buy.id)} (${buy.ha.toFixed(1)} ha).`, 'info', buy.id);
    return;
  }
  const lease = near[0];
  if (lease && farm.money >= st.leaseAbove + WORKING_CAPITAL_PER_HA * (farmHa + lease.ha)) {
    if (!leaseField(s, farm, lease)) news(s, `${farm.name} leased field ${fieldLabel(lease.id)} (${lease.ha.toFixed(1)} ha).`, 'info', lease.id);
    return;
  }
  const leased = Object.values(farm.fields).find((f) => f.tenure === 'leased');
  if (leased && farm.money - leased.value >= st.reserve + WORKING_CAPITAL_PER_HA * farmHa) {
    buyField(s, farm, prospects.find((p) => p.id === leased.id) ?? { id: leased.id, ha: leased.ha, soil: leased.soil, perimeterM: leased.perimeterM, realCrop: '' });
  }
}

// ---------- the race ----------

export interface Standing {
  id: FarmId;
  name: string;
  worth: number;
  ha: number;
  farm: Farm;
}

/** Every farm in the race (every farm that has begun), richest first. */
export function standings(s: GameState): Standing[] {
  const rows = farmIds(s)
    .map((id) => s.farms[id])
    .filter((farm) => farm.homeFieldId)
    .map((farm) => ({ id: farm.id, name: farm.name, worth: farmNetWorth(s.world, farm), ha: fieldsHa(farm.fields), farm }));
  return rows.sort((a, b) => b.worth - a.worth);
}

/** The first farm past the target wins. The game carries on either way. */
export function checkRace(s: GameState) {
  const w = s.world;
  const race = w.race;
  if (!race || race.winner) return;
  const top = standings(s)[0];
  if (!top || top.worth < race.target) return;
  race.winner = top.id;
  race.wonAt = w.hour;
  const target = formatMoney(race.target);
  for (const farm of humanFarms(s)) {
    if (top.id === farm.id) log(w, farm, `Your farm is worth ${target}, the first in the parish to get there. Well farmed!`, 'reminder');
    else log(w, farm, `${top.name} is the first farm worth ${target}. The race is theirs, but there's still plenty of farming to do.`, 'reminder');
  }
}

export { TEMPER_LABEL } from './labels';
