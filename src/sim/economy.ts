import { AREA_PAYMENT_PER_HA, BUILDINGS, COMMODITIES, CONTRACTOR_PER_HA, CONTRACTOR_POTATO_HARVEST_PER_HA, CROPS, ECO_BONUS_PER_HA, ECONOMY, FUEL, HEDGE, MACHINES, ORGANIC, QUALITY, REPAIR_SHARE, SPECIES, WILDFLOWER_BONUS_PER_HA, implementFor, type Commodity, type CropId, type DeliveryKind, type JobKind, type LedgerCategory, type Species } from './data';
import { monthIndex, toDate } from './calendar';
import { randn } from './rng';
import { log, type Farm, type FieldState, type Machine, type World } from './state';
import { buyerPremium } from './offers';

// ---------- money & ledger ----------

/** Change a farm's money, booking it in its ledger and its Finance panel's monthly history. */
export function addMoney(w: World, farm: Farm, amount: number, category: LedgerCategory) {
  farm.money += amount;
  const year = toDate(w.hour).year;
  const y = (farm.ledger[year] ??= {});
  y[category] = (y[category] ?? 0) + amount;
  const m = monthIndex(w.hour);
  const months = farm.finance.months;
  if (!months[m]) {
    months[m] = {};
    // Prune on a new month only, so most calls stay a lookup.
    for (const k of Object.keys(months)) if (Number(k) <= m - MONTHS_KEPT) delete months[Number(k)];
  }
  months[m][category] = (months[m][category] ?? 0) + amount;
}

/** How many months of income and costs the Finance panel keeps. */
export const MONTHS_KEPT = 24;

export function canAfford(farm: Farm, amount: number) {
  return farm.money >= amount;
}

export function formatMoney(v: number): string {
  const sign = v < 0 ? '−' : '';
  return `${sign}${Math.round(Math.abs(v)).toLocaleString('da-DK')} kr`;
}

// ---------- market ----------

/** Seasonal factor: cheap right after harvest, dear in late spring. */
function seasonal(month: number): number {
  return 1 + 0.07 * Math.cos(((month - 5) / 12) * 2 * Math.PI);
}

export function price(w: World, c: Commodity): number {
  const m = toDate(w.hour).month;
  return Math.round(COMMODITIES[c].basePrice * seasonal(m) * w.priceDrift[c]);
}

/** Diesel's seasonal factor: dearest in May, when every farm is out on the fields, cheapest in November. */
export function fuelSeasonal(month: number): number {
  return 1 + FUEL.seasonal * Math.cos(((month - 5) / 12) * 2 * Math.PI);
}

/** Today's diesel price, kr per litre (to the øre). */
export function fuelPrice(w: World): number {
  return Math.round(FUEL.basePrice * fuelSeasonal(toDate(w.hour).month) * w.fuelDrift * 100) / 100;
}

export type OrganicStatus = 'none' | 'converting' | 'certified';

/** Where the farm is on the way to organic certification. */
export function organicStatus(w: World, farm: Farm): OrganicStatus {
  if (!farm.organic) return 'none';
  return w.hour - farm.organic.since < ORGANIC.conversionYears * 365 * 24 ? 'converting' : 'certified';
}

/** Organic premium on a commodity (straw is straw either way). */
export function organicFactor(w: World, farm: Farm, c: Commodity): number {
  return organicStatus(w, farm) === 'certified' && c !== 'straw' ? ORGANIC.cropPremium : 1;
}

/** What a tonne from your store fetches today: market price × its quality × any organic premium. */
export function salePrice(w: World, farm: Farm, c: Commodity): number {
  return price(w, c) * (farm.quality[c] ?? 1) * organicFactor(w, farm, c) * buyerPremium(w, farm, c);
}

/** "Premium", "Standard" or "Feed grade", for the stored quality of a commodity. */
export function gradeLabel(q: number): 'Premium' | 'Standard' | 'Feed grade' {
  return q >= QUALITY.premium ? 'Premium' : q < QUALITY.feedGrade ? 'Feed grade' : 'Standard';
}

/** Keep one price sample a week, for a year. */
export function samplePrices(w: World) {
  for (const c of Object.keys(w.priceHistory) as Commodity[]) {
    w.priceHistory[c].push(price(w, c));
    if (w.priceHistory[c].length > 52) w.priceHistory[c].shift();
  }
  w.fuelHistory.push(fuelPrice(w));
  if (w.fuelHistory.length > 52) w.fuelHistory.shift();
}

/** The EU area payment due on 1 December: per hectare farmed, plus the eco bonus for green cover and shelterbelts. */
export function areaPayment(farm: Farm): number {
  return areaPaymentFor(Object.values(farm.fields));
}

/** The area payment for any set of fields. */
export function areaPaymentFor(fields: FieldState[]): number {
  let total = 0;
  for (const f of fields) {
    const green = f.status === 'grass' || (f.status === 'growing' && !!f.crop && !!CROPS[f.crop].cover);
    const meadow = f.status === 'growing' && f.crop === 'wildflowers';
    total += f.ha * (AREA_PAYMENT_PER_HA + (meadow ? WILDFLOWER_BONUS_PER_HA : green ? ECO_BONUS_PER_HA : 0));
    if (f.hedge !== null && f.hedge !== undefined) total += f.perimeterM * HEDGE.paymentPerMetre;
  }
  return Math.round(total);
}

export function payAreaSupport(w: World, farm: Farm) {
  const amount = areaPayment(farm);
  if (amount <= 0) return;
  addMoney(w, farm, amount, 'Subsidies');
  log(w, farm, `The EU area payment arrived: ${formatMoney(amount)}.`, 'money');
}

export function animalPrice(w: World, sp: Species, side: 'buy' | 'sell'): number {
  const base = side === 'buy' ? SPECIES[sp].buyPrice : SPECIES[sp].sellPrice;
  return Math.round(base * w.livestockDrift);
}

export const DRIFT_MIN = 0.8;
export const DRIFT_MAX = 1.25;

/** Daily gentle random walk, pulled back towards 1. */
export function updateMarket(w: World) {
  const step = (v: number, size = 0.012) => {
    const next = v + randn(w) * size + (1 - v) * 0.02;
    return Math.min(DRIFT_MAX, Math.max(DRIFT_MIN, next));
  };
  for (const c of Object.keys(w.priceDrift) as Commodity[]) w.priceDrift[c] = step(w.priceDrift[c]);
  w.livestockDrift = step(w.livestockDrift);
  w.fuelDrift = step(w.fuelDrift, FUEL.volatility);
}

// ---------- storage ----------

export function storageCapacity(farm: Farm): number {
  return farm.buildings.reduce((sum, b) => sum + BUILDINGS[b.type].storage, 0);
}

export function storageUsed(farm: Farm): number {
  return Object.values(farm.storage).reduce((a, b) => a + b, 0);
}

/** Deliver a harvest straight to the factory at today's price (sugar beet). Returns the income. */
export function sellDirect(w: World, farm: Farm, c: Commodity, tonnes: number, quality = 1): number {
  const income = tonnes * price(w, c) * quality * organicFactor(w, farm, c);
  addMoney(w, farm, income, 'Crop sales');
  return income;
}

/**
 * Stores what fits, mixing its quality into what is already there; the rest is sold straight off
 * the field at a discount. Returns tonnes stored.
 */
export function store(w: World, farm: Farm, c: Commodity, tonnes: number, quality = 1): number {
  const free = Math.max(0, storageCapacity(farm) - storageUsed(farm));
  const kept = Math.min(free, tonnes);
  const had = farm.storage[c];
  if (had + kept > 1e-9) farm.quality[c] = ((farm.quality[c] ?? 1) * had + quality * kept) / (had + kept);
  farm.storage[c] += kept;
  const overflow = tonnes - kept;
  if (overflow > 0.01) {
    const income = overflow * price(w, c) * quality * organicFactor(w, farm, c) * ECONOMY.overflowSellFactor;
    addMoney(w, farm, income, 'Crop sales');
  }
  return kept;
}

export function sellCommodity(w: World, farm: Farm, c: Commodity, tonnes: number) {
  const t = Math.min(tonnes, farm.storage[c]);
  if (t <= 0) return 0;
  const income = t * salePrice(w, farm, c);
  farm.storage[c] -= t;
  addMoney(w, farm, income, 'Crop sales');
  return income;
}

// ---------- machines ----------

/** What a dealer pays for a used machine: less the more worn it is. */
export function resaleValue(m: Machine): number {
  return Math.round(m.boughtFor * ECONOMY.machineResale * (0.5 + 0.5 * m.condition));
}

/** What a full service costs. */
export function repairCost(m: Machine): number {
  return Math.round(MACHINES[m.type].price * (1 - m.condition) * REPAIR_SHARE);
}

// ---------- contractors ----------

/** What a contractor charges per hectare for a job; lifting roots costs more than combining. */
export function contractorPerHa(kind: Exclude<JobKind, DeliveryKind>, crop?: CropId | null): number {
  const machine = implementFor(kind, kind === 'harvest' ? crop ?? undefined : undefined);
  return machine === 'potatoHarvester' ? CONTRACTOR_POTATO_HARVEST_PER_HA : CONTRACTOR_PER_HA[kind];
}

// ---------- land ----------

export function landPrice(ha: number, soil: number): number {
  return Math.round((ha * ECONOMY.landPricePerHa * (0.7 + 0.6 * soil)) / 1000) * 1000;
}

export function annualLease(value: number): number {
  return Math.round(value * ECONOMY.leaseRate);
}

export function fenceCost(perimeterM: number): number {
  return Math.round(perimeterM * ECONOMY.fencePerMetre);
}

/** What a farm's own land is worth (leased land isn't counted). */
export function landValue(farm: Farm): number {
  return ownedLandValue(farm.fields);
}

/** What the owned fields among these are worth (leased land isn't yours to count). */
export function ownedLandValue(fields: Record<string, FieldState>): number {
  return Object.values(fields)
    .filter((f) => f.tenure === 'owned')
    .reduce((a, f) => a + f.value, 0);
}

/** The credit line: whatever is left of the start loan, plus a base and a share of the land owned. */
export function maxLoan(farm: Farm): number {
  return creditLine(farm.startLoanLeft, landValue(farm));
}

export function creditLine(startLoanLeft: number, ownedLand: number): number {
  return Math.round((startLoanLeft + ECONOMY.maxLoanBase + ownedLand * ECONOMY.maxLoanLandFactor) / 10_000) * 10_000;
}

/** Savings plus the start loan: the most a home field may cost. */
export function startBudget(): number {
  return ECONOMY.startMoney + ECONOMY.startLoan;
}

/** This month's instalment on the start loan. */
export function startLoanInstalment(startLoanLeft: number, loan: number): number {
  return Math.min(startLoanLeft, loan, ECONOMY.startLoan / (ECONOMY.startLoanYears * 12));
}

/** A month's charges on a farm: lease on its leased fields, loan interest, and the start-loan instalment. */
export interface MonthlyCharges {
  lease: number;
  interest: number;
  instalment: number;
}

/** What a farm owes this month. Players and neighbours pay by the same rules. */
export function monthlyCharges(fields: Record<string, FieldState>, loan: number, startLoanLeft: number): MonthlyCharges {
  const lease = Object.values(fields)
    .filter((f) => f.tenure === 'leased')
    .reduce((a, f) => a + annualLease(f.value) / 12, 0);
  return { lease, interest: (loan * ECONOMY.loanInterest) / 12, instalment: startLoanInstalment(startLoanLeft, loan) };
}

/** What the Finance panel shows under "Loan & bills": the monthly charges, the year's lease, and when the start loan ends. */
export interface Bills extends MonthlyCharges {
  /** Lease on all leased fields for a whole year. */
  leaseYear: number;
  /** Whole monthly instalments left on the start loan, at the full rate. */
  startLoanMonths: number;
}

/** The farm's running bills, from the same charges `monthlyBills` takes on the 1st of the month. */
export function bills(farm: Farm): Bills {
  const charges = monthlyCharges(farm.fields, farm.loan, farm.startLoanLeft);
  const perMonth = ECONOMY.startLoan / (ECONOMY.startLoanYears * 12);
  return { ...charges, leaseYear: charges.lease * 12, startLoanMonths: Math.max(0, Math.ceil(farm.startLoanLeft / perMonth - 1e-6)) };
}

/** Pay `amount` off a loan. Paying early goes off the start loan first, so its instalments end sooner. */
export function reduceLoan(debtor: { loan: number; startLoanLeft: number }, amount: number) {
  debtor.loan -= amount;
  debtor.startLoanLeft = Math.max(0, debtor.startLoanLeft - amount);
}

/** Monthly bills: lease and loan interest. */
export function monthlyBills(w: World, farm: Farm) {
  const { lease, interest, instalment: due } = monthlyCharges(farm.fields, farm.loan, farm.startLoanLeft);
  if (lease > 0) addMoney(w, farm, -lease, 'Lease');
  if (interest > 0) addMoney(w, farm, -interest, 'Interest');
  if (due > 0) {
    reduceLoan(farm, due);
    addMoney(w, farm, -due, 'Loan');
    if (farm.startLoanLeft < 1) {
      farm.startLoanLeft = 0;
      log(w, farm, 'Your start loan is paid off.', 'good');
    }
  }
}
