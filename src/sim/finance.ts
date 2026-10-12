// The farm's books, read for the Finance panel: ledger categories grouped into a statement,
// what the farm is worth, and a weekly snapshot for the charts.
import { BUILDINGS, ECONOMY, type Commodity } from './data';
import { animalPrice, landValue, price, resaleValue } from './economy';
import type { GameState } from './state';

export type FinanceKind = 'income' | 'cost' | 'investment' | 'financing';

/** Where each ledger category belongs in the statement. */
export const CATEGORY_GROUPS: Record<string, { kind: FinanceKind; group: string }> = {
  'Crop sales': { kind: 'income', group: 'Crops' },
  Contracts: { kind: 'income', group: 'Crops' },
  Milk: { kind: 'income', group: 'Animals' },
  Wool: { kind: 'income', group: 'Animals' },
  'Goat milk': { kind: 'income', group: 'Animals' },
  Eggs: { kind: 'income', group: 'Animals' },
  Honey: { kind: 'income', group: 'Animals' },
  Livestock: { kind: 'income', group: 'Animals' },
  Subsidies: { kind: 'income', group: 'Support' },
  Grants: { kind: 'income', group: 'Support' },
  'Farm visits': { kind: 'income', group: 'Other' },
  Fuel: { kind: 'cost', group: 'Field work' },
  'Seed & fuel': { kind: 'cost', group: 'Field work' },
  Fertiliser: { kind: 'cost', group: 'Field work' },
  Lime: { kind: 'cost', group: 'Field work' },
  'Crop protection': { kind: 'cost', group: 'Field work' },
  Contractors: { kind: 'cost', group: 'Field work' },
  Drying: { kind: 'cost', group: 'Field work' },
  Feed: { kind: 'cost', group: 'Animal care' },
  Bedding: { kind: 'cost', group: 'Animal care' },
  'Dairy costs': { kind: 'cost', group: 'Animal care' },
  'Goat dairy costs': { kind: 'cost', group: 'Animal care' },
  'Egg costs': { kind: 'cost', group: 'Animal care' },
  Vet: { kind: 'cost', group: 'Animal care' },
  Repairs: { kind: 'cost', group: 'Upkeep' },
  Fencing: { kind: 'cost', group: 'Upkeep' },
  Lease: { kind: 'cost', group: 'Rent & interest' },
  Interest: { kind: 'cost', group: 'Rent & interest' },
  'Contract penalties': { kind: 'cost', group: 'Penalties' },
  Land: { kind: 'investment', group: 'Land' },
  Machinery: { kind: 'investment', group: 'Machinery' },
  Buildings: { kind: 'investment', group: 'Buildings' },
  Loan: { kind: 'financing', group: 'Loan' },
  'Starting capital': { kind: 'financing', group: 'Starting capital' },
  // The home field is bought with the savings and start loan, so it belongs with them, not the year's result.
  'Home field': { kind: 'financing', group: 'Starting capital' },
};

/** A category's place, falling back to income or cost by sign for anything not listed. */
export function categoryGroup(category: string, amount: number): { kind: FinanceKind; group: string } {
  return CATEGORY_GROUPS[category] ?? { kind: amount >= 0 ? 'income' : 'cost', group: 'Other' };
}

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

/** Last year's result, as the Finance panel shows it (without loans, starting capital and the home field). */
export function yearResult(s: GameState, year: number): number {
  return Object.entries(s.ledger[year] ?? {})
    .filter(([k]) => k !== 'Loan' && k !== 'Starting capital' && k !== 'Home field')
    .reduce((a, [, v]) => a + v, 0);
}

/** A year's statement from the ledger. */
export function statement(s: GameState, year: number): Statement {
  return statementOf(s.ledger[year] ?? {});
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

/** What the player's farm is made of, valued as the race counts it. */
export function worthParts(s: GameState): WorthParts {
  let stores = 0;
  for (const c of Object.keys(s.storage) as Commodity[]) stores += s.storage[c] * price(s, c) * (s.quality[c] ?? 1);
  return {
    cash: s.money,
    land: landValue(s),
    buildings: s.buildings.reduce((a, b) => a + BUILDINGS[b.type].price * ECONOMY.buildingWorth, 0),
    machines: s.machines.reduce((a, m) => a + resaleValue(m), 0),
    animals: s.herds.reduce((a, h) => a + h.count * animalPrice(s, h.species, 'sell'), 0),
    stores,
    loan: s.loan,
  };
}

/** Everything the farm is worth, less the loan. */
export function netWorth(p: WorthParts): number {
  return p.cash + p.land + p.buildings + p.machines + p.animals + p.stores - p.loan;
}

/** Everything the player's farm is worth: cash and land, stores, machines, animals and buildings, less the loan. */
export function playerNetWorth(s: GameState): number {
  return netWorth(worthParts(s));
}

/** How many weekly samples to keep: two years. */
export const WEEKS_KEPT = 104;

/** Note cash and net worth for the Finance charts; called once a week. */
export function sampleFinance(s: GameState) {
  const w = s.finance.weekly;
  w.push({ hour: s.hour, cash: Math.round(s.money), worth: Math.round(netWorth(worthParts(s))) });
  if (w.length > WEEKS_KEPT) w.splice(0, w.length - WEEKS_KEPT);
}
