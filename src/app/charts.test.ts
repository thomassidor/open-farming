import { describe, expect, it } from 'vitest';
import { linear, polyPoints, roundedBar, short, ticks } from './charts';

describe('chart helpers', () => {
  it('maps a domain onto a range, upside down for SVG y', () => {
    const y = linear(0, 100, 130, 8);
    expect(y(0)).toBe(130);
    expect(y(100)).toBe(8);
    expect(y(50)).toBe(69);
    // An empty domain doesn't divide by zero.
    expect(linear(5, 5, 10, 20)(5)).toBe(10);
  });

  it('rounds gridlines outwards around the data', () => {
    const t = ticks(-120_000, 870_000);
    expect(t[0]).toBeLessThanOrEqual(-120_000);
    expect(t.at(-1)).toBeGreaterThanOrEqual(870_000);
    expect(t).toContain(0);
    expect(ticks(0, 0).length).toBeGreaterThan(0);
  });

  it('labels axes briefly and draws only real bars', () => {
    expect(short(1_250_000)).toBe('1.3m');
    expect(short(-850_000)).toBe('−850k');
    expect(short(42)).toBe('42');
    expect(roundedBar(0, 0, 10, 0, 'up')).toBe('');
    expect(polyPoints([[1, 2.25], [3, 4]])).toBe('1.0,2.3 3.0,4.0');
  });
});
