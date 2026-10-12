// The books: monthly and yearly ledger, net worth samples, the statement, and the start loan.
import { describe, expect, it } from 'vitest';
import { newGame, type FieldInfo } from './state';
import { repayLoan, takeLoan, startFarm } from './commands';
import { tickHours } from './tick';
import { MONTHS_KEPT, addMoney, landPrice, maxLoan, startBudget } from './economy';
import { CATEGORY_GROUPS, WEEKS_KEPT, playerNetWorth, sampleFinance, statement, yearResult } from './finance';
import { monthIndex, toDate } from './calendar';
import { ECONOMY } from './data';
import { HOME, farm, runUntil } from './testkit';

describe('finance', () => {
  it('books money by month as well as by year, and forgets old months', () => {
    const s = farm(7);
    const m = monthIndex(s.hour);
    addMoney(s, 1000, 'Crop sales');
    expect(s.finance.months[m]['Crop sales']).toBe(1000);
    s.hour += 24 * 365 * 3;
    addMoney(s, 5, 'Wool');
    expect(s.finance.months[m]).toBeUndefined();
    expect(Object.keys(s.finance.months).length).toBeLessThanOrEqual(MONTHS_KEPT);
  });

  it('samples net worth weekly and keeps two years', () => {
    const s = farm(8);
    tickHours(s, 24 * 365 * 2.5);
    expect(s.finance.weekly.length).toBe(WEEKS_KEPT);
    sampleFinance(s);
    expect(s.finance.weekly.at(-1)!.worth).toBe(Math.round(playerNetWorth(s)));
  });

  it("groups every category and matches the year's result", () => {
    const s = farm(9);
    tickHours(s, 24 * 400);
    for (const y of Object.keys(s.ledger).map(Number)) {
      for (const cat of Object.keys(s.ledger[y])) expect(Object.hasOwn(CATEGORY_GROUPS, cat), cat).toBe(true);
      expect(statement(s, y).result).toBeCloseTo(yearResult(s, y));
    }
  });

  it('keeps the same history for the same seed', () => {
    const a = farm(11);
    const b = farm(11);
    tickHours(a, 24 * 200);
    tickHours(b, 24 * 200);
    expect(a.finance).toEqual(b.finance);
  });
});

describe('start loan', () => {
  it('buys the home field from savings and the start loan', () => {
    const s = newGame('test', 1);
    expect(startFarm(s, HOME)).toBeNull();
    const price = landPrice(HOME.ha, HOME.soil);
    expect(s.money).toBe(startBudget() - price);
    expect(s.loan).toBe(ECONOMY.startLoan);
    expect(s.startLoanLeft).toBe(ECONOMY.startLoan);
    // Buying the home field is part of the start, not a loss for the year.
    expect(yearResult(s, 1)).toBe(0);
  });

  it('only lets you start on a field within the budget', () => {
    const s = newGame('test', 1);
    const big: FieldInfo = { ...HOME, id: 'f9', ha: 40 };
    expect(landPrice(big.ha, big.soil)).toBeGreaterThan(startBudget());
    expect(startFarm(s, big)).toMatch(/budget/);
    expect(s.homeFieldId).toBeNull();
    expect(Object.keys(s.fields)).toHaveLength(0);
  });

  it('is paid back in monthly instalments, and paying early shortens it', () => {
    const s = newGame('test', 1);
    startFarm(s, HOME);
    const monthly = ECONOMY.startLoan / (ECONOMY.startLoanYears * 12);
    runUntil(s, () => toDate(s.hour).month === 3 && toDate(s.hour).year === 2, 400);
    tickHours(s, 1);
    expect(s.loan).toBeCloseTo(ECONOMY.startLoan - 12 * monthly);
    expect(s.startLoanLeft).toBeCloseTo(s.loan);
    s.money = 1e7;
    expect(repayLoan(s, s.loan - monthly / 2)).toBeNull();
    runUntil(s, () => toDate(s.hour).day === 1 && toDate(s.hour).hour === 0, 40);
    tickHours(s, 1);
    expect(s.loan).toBe(0);
    expect(s.startLoanLeft).toBe(0);
    expect(s.log.some((e) => /start loan is paid off/.test(e.msg))).toBe(true);
  });

  it('adds what is left of the start loan to the credit line', () => {
    const s = newGame('test', 1);
    startFarm(s, HOME);
    expect(maxLoan(s)).toBeGreaterThan(s.loan);
    expect(takeLoan(s, 100_000)).toBeNull();
  });
});
