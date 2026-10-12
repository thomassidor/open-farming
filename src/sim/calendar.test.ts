import { describe, expect, it } from 'vitest';
import { SEASON_MONTHS, darkness, inMonths, inWindow, sunElevation, toDate } from './calendar';
import { CROPS } from './data';

const LAT = 55.7;
/** Game hour for a date in year 1 (the game starts 1 March 00:00). */
const at = (month: number, day: number, clock: number) => {
  const start = Date.UTC(2027, 2, 1);
  return (Date.UTC(2027, month - 1, day) - start) / 3_600_000 + clock;
};

describe('sun', () => {
  it('stands high at midsummer noon and low at midwinter noon', () => {
    expect(sunElevation(at(6, 21, 13.2), LAT)).toBeCloseTo(57.7, 0);
    expect(sunElevation(at(12, 21, 12.2), LAT)).toBeCloseTo(10.9, 0);
  });

  it('keeps Danish summer evenings light and winter afternoons dark', () => {
    expect(darkness(at(6, 21, 21), LAT)).toBe(0);
    expect(darkness(at(6, 21, 23.5), LAT)).toBeGreaterThan(0.6);
    expect(darkness(at(12, 21, 15), LAT)).toBe(0);
    expect(darkness(at(12, 21, 17), LAT)).toBe(1);
    expect(darkness(at(12, 21, 12), LAT)).toBe(0);
    expect(darkness(at(3, 1, 2), LAT)).toBe(1);
  });
});

describe('sunset', () => {
  /** First quarter-hour after noon when the sun is below the horizon (refraction ≈ −0.83°). */
  const sunset = (month: number, day: number) => {
    for (let c = 13; c < 24; c += 0.05) if (sunElevation(at(month, day, c), LAT) < -0.83) return c;
    return NaN;
  };
  it('matches real sunset times near Roskilde within ~10 minutes', () => {
    expect(Math.abs(sunset(3, 1) - (17 + 47 / 60))).toBeLessThan(0.17); // 17:47
    expect(Math.abs(sunset(6, 21) - (22 + 0 / 60))).toBeLessThan(0.17); // 22:00 summer time
    expect(Math.abs(sunset(12, 21) - (15 + 41 / 60))).toBeLessThan(0.17); // 15:41
  });
});

describe('calendar', () => {
  it('starts on 1 March, year 1', () => {
    const d = toDate(6);
    expect(d).toMatchObject({ year: 1, month: 3, day: 1, hour: 6 });
  });

  it('has no leap days, so sow windows keep their dates every year', () => {
    const day = (n: number) => toDate(n * 24 + 12);
    // 1 March of year 2 is 365 days after the start; 5 May is 65 days after that
    expect(day(364)).toMatchObject({ year: 2, month: 2, day: 28 });
    expect(day(365)).toMatchObject({ year: 2, month: 3, day: 1 });
    const may5 = day(365 + 65);
    expect(may5).toMatchObject({ year: 2, month: 5, day: 5, dayOfYear: 125 });
    expect(inWindow(may5.dayOfYear, CROPS.springBarley.sowWindow)).toBe(true);
  });
});

describe('month ranges', () => {
  const months = (r: { from: number; to: number }) => Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => inMonths(m, r));

  it('wrap the new year and keep each rule its own months', () => {
    expect(months(SEASON_MONTHS.dormant)).toEqual([1, 2, 11, 12]);
    expect(months(SEASON_MONTHS.housing)).toEqual([1, 2, 3, 11, 12]);
    expect(months(SEASON_MONTHS.grassGrowth)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(months(SEASON_MONTHS.summer)).toEqual([5, 6, 7, 8]);
    expect(months(SEASON_MONTHS.earlySummer)).toEqual([5, 6, 7]);
  });
});
