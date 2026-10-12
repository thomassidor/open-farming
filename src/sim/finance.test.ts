// The books: monthly and yearly ledger, net worth samples, the statement, and the start loan.
import { describe, expect, it } from 'vitest';
import { newGame, type FieldInfo } from './state';
import { repayLoan, takeLoan, startFarm } from './commands';
import { tickHours } from './tick';
import { MONTHS_KEPT, addMoney, landPrice, maxLoan, startBudget } from './economy';
import { CATEGORY_GROUPS, WEEKS_KEPT, farmNetWorth, sampleFinance, statement, yearResult } from './finance';
import { monthIndex, toDate } from './calendar';
import { ECONOMY } from './data';
import { HOME, farm, runUntil } from './testkit';

describe('finance', () => {
  it('books money by month as well as by year, and forgets old months', () => {
    const s = farm(7);
    const m = monthIndex(s.world.hour);
    addMoney(s.world, s.farms.p1, 1000, 'Crop sales');
    expect(s.farms.p1.finance.months[m]['Crop sales']).toBe(1000);
    s.world.hour += 24 * 365 * 3;
    addMoney(s.world, s.farms.p1, 5, 'Wool');
    expect(s.farms.p1.finance.months[m]).toBeUndefined();
    expect(Object.keys(s.farms.p1.finance.months).length).toBeLessThanOrEqual(MONTHS_KEPT);
  });

  it('samples net worth weekly and keeps two years', () => {
    const s = farm(8);
    tickHours(s, 24 * 365 * 2.5);
    expect(s.farms.p1.finance.weekly.length).toBe(WEEKS_KEPT);
    sampleFinance(s.world, s.farms.p1);
    expect(s.farms.p1.finance.weekly.at(-1)!.worth).toBe(Math.round(farmNetWorth(s.world, s.farms.p1)));
  });

  it("groups every category and matches the year's result", () => {
    const s = farm(9);
    tickHours(s, 24 * 400);
    for (const y of Object.keys(s.farms.p1.ledger).map(Number)) {
      for (const cat of Object.keys(s.farms.p1.ledger[y])) expect(Object.hasOwn(CATEGORY_GROUPS, cat), cat).toBe(true);
      expect(statement(s.farms.p1, y).result).toBeCloseTo(yearResult(s.farms.p1, y));
    }
  });

  it('keeps the same history for the same seed', () => {
    const a = farm(11);
    const b = farm(11);
    tickHours(a, 24 * 200);
    tickHours(b, 24 * 200);
    expect(a.farms.p1.finance).toEqual(b.farms.p1.finance);
  });
});

describe('start loan', () => {
  it('buys the home field from savings and the start loan', () => {
    const s = newGame('test', 1);
    expect(startFarm(s, s.farms.p1, HOME)).toBeNull();
    const price = landPrice(HOME.ha, HOME.soil);
    expect(s.farms.p1.money).toBe(startBudget() - price);
    expect(s.farms.p1.loan).toBe(ECONOMY.startLoan);
    expect(s.farms.p1.startLoanLeft).toBe(ECONOMY.startLoan);
    // Buying the home field is part of the start, not a loss for the year.
    expect(yearResult(s.farms.p1, 1)).toBe(0);
  });

  it('only lets you start on a field within the budget', () => {
    const s = newGame('test', 1);
    const big: FieldInfo = { ...HOME, id: 'f9', ha: 40 };
    expect(landPrice(big.ha, big.soil)).toBeGreaterThan(startBudget());
    expect(startFarm(s, s.farms.p1, big)).toMatch(/budget/);
    expect(s.farms.p1.homeFieldId).toBeNull();
    expect(Object.keys(s.farms.p1.fields)).toHaveLength(0);
  });

  it('is paid back in monthly instalments, and paying early shortens it', () => {
    const s = newGame('test', 1);
    startFarm(s, s.farms.p1, HOME);
    const monthly = ECONOMY.startLoan / (ECONOMY.startLoanYears * 12);
    runUntil(s, () => toDate(s.world.hour).month === 3 && toDate(s.world.hour).year === 2, 400);
    tickHours(s, 1);
    expect(s.farms.p1.loan).toBeCloseTo(ECONOMY.startLoan - 12 * monthly);
    expect(s.farms.p1.startLoanLeft).toBeCloseTo(s.farms.p1.loan);
    s.farms.p1.money = 1e7;
    expect(repayLoan(s.world, s.farms.p1, s.farms.p1.loan - monthly / 2)).toBeNull();
    runUntil(s, () => toDate(s.world.hour).day === 1 && toDate(s.world.hour).hour === 0, 40);
    tickHours(s, 1);
    expect(s.farms.p1.loan).toBe(0);
    expect(s.farms.p1.startLoanLeft).toBe(0);
    expect(s.farms.p1.log.some((e) => /start loan is paid off/.test(e.msg))).toBe(true);
  });

  it('adds what is left of the start loan to the credit line', () => {
    const s = newGame('test', 1);
    startFarm(s, s.farms.p1, HOME);
    expect(maxLoan(s.farms.p1)).toBeGreaterThan(s.farms.p1.loan);
    expect(takeLoan(s.world, s.farms.p1, 100_000)).toBeNull();
  });
});
