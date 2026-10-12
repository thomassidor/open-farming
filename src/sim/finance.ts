// The farm's books, read for the Finance panel: ledger categories grouped into a statement,
// what the farm is worth, and a weekly snapshot for the charts.
import { BUILDINGS, CATEGORY_GROUPS, ECONOMY, type Commodity, type FinanceKind } from './data';
import { animalPrice, landValue, price, resaleValue } from './economy';
import type { Farm, World } from './state';

// The table of ledger categories lives in data/ledger.ts.
export { CATEGORY_GROUPS } from './data';
export type { FinanceKind, LedgerCategory } from './data';

/** A category's place, falling back to income or cost by sign for anything not listed. */
export function categoryGroup(category: string, amount: number): { kind: FinanceKind; group: string } {
  return GROUP_OF[category] ?? { kind: amount >= 0 ? 'income' : 'cost', group: 'Other' };
}

/** The table by any name, as saves may hold categories from older versions. */
const GROUP_OF: Partial<Record<string, { kind: FinanceKind; group: string }>> = CATEGORY_GROUPS;

export interface StatementGroup {
  group: string;
  total: number;
  /** Category totals, largest first. */
  items: [category: string, amount: number][];
}

export interface Statement {
  income: StatementGroup[];
  costs: StatementGroup[];
  investment: StatementGroup[];
  totalIncome: number;
  totalCosts: number;
  /** Income less running costs. */
  operating: number;
  /** Net spent on land, machines and buildings (negative when buying). */
  invested: number;
  /** Operating plus investment: the same figure as `yearResult`. */
  result: number;
}

/** Group a set of category totals (a year or a month) into a statement. */
export function statementOf(entries: Record<string, number>): Statement {
  const by: Record<FinanceKind, Map<string, StatementGroup>> = { income: new Map(), cost: new Map(), investment: new Map(), financing: new Map() };
  for (const [cat, v] of Object.entries(entries)) {
    const { kind, group } = categoryGroup(cat, v);
    const g = by[kind].get(group) ?? { group, total: 0, items: [] };
    g.total += v;
    g.items.push([cat, v]);
    by[kind].set(group, g);
  }
  const list = (k: FinanceKind) => {
    const groups = [...by[k].values()];
    for (const g of groups) g.items.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    return groups.sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  };
  const sum = (gs: StatementGroup[]) => gs.reduce((a, g) => a + g.total, 0);
  const income = list('income');
  const costs = list('cost');
  const investment = list('investment');
  const totalIncome = sum(income);
  const totalCosts = sum(costs);
  const invested = sum(investment);
  return { income, costs, investment, totalIncome, totalCosts, operating: totalIncome + totalCosts, invested, result: totalIncome + totalCosts + invested };
}

/** Last year's result, as the Finance panel shows it: everything but financing (loans, starting capital and the home field). */
export function yearResult(farm: Farm, year: number): number {
  return Object.entries(farm.ledger[year] ?? {})
    .filter(([k, v]) => categoryGroup(k, v).kind !== 'financing')
    .reduce((a, [, v]) => a + v, 0);
}

/** A year's statement from the ledger. */
export function statement(farm: Farm, year: number): Statement {
  return statementOf(farm.ledger[year] ?? {});
}

export interface WorthParts {
  cash: number;
  land: number;
  buildings: number;
  machines: number;
  animals: number;
  stores: number;
  /** What is owed, as a positive number. */
  loan: number;
}

/** What a farm is made of, valued as the race counts it. */
export function worthParts(w: World, farm: Farm): WorthParts {
  let stores = 0;
  for (const c of Object.keys(farm.storage) as Commodity[]) stores += farm.storage[c] * price(w, c) * (farm.quality[c] ?? 1);
  return {
    cash: farm.money,
    land: landValue(farm),
    buildings: farm.buildings.reduce((a, b) => a + BUILDINGS[b.type].price * ECONOMY.buildingWorth, 0),
    machines: farm.machines.reduce((a, m) => a + resaleValue(m), 0),
    animals: farm.herds.reduce((a, h) => a + h.count * animalPrice(w, h.species, 'sell'), 0),
    stores,
    loan: farm.loan,
  };
}

/** Everything the farm is worth, less the loan. */
export function netWorth(p: WorthParts): number {
  return p.cash + p.land + p.buildings + p.machines + p.animals + p.stores - p.loan;
}

/** Everything a farm is worth: cash and land, stores, machines, animals and buildings, less the loan. The race counts this. */
export function farmNetWorth(w: World, farm: Farm): number {
  return netWorth(worthParts(w, farm));
}

/** How many weekly samples to keep: two years. */
export const WEEKS_KEPT = 104;

/** Note cash and net worth for the Finance charts; called once a week. */
export function sampleFinance(w: World, farm: Farm) {
  const weekly = farm.finance.weekly;
  weekly.push({ hour: w.hour, cash: Math.round(farm.money), worth: Math.round(netWorth(worthParts(w, farm))) });
  if (weekly.length > WEEKS_KEPT) weekly.splice(0, weekly.length - WEEKS_KEPT);
}
