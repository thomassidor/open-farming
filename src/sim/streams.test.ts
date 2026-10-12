// The world's random stream (weather, market) and the farm's (breakdowns, births, events, goals,
// contracts) are separate: what the player does must never change the weather or the prices.
import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField, buyMachine } from './commands';
import { startJob } from './jobs';
import { streamSeed } from './rng';
import { PLAYER, newGame, type GameState } from './state';
import { tickHours } from './tick';
import { PASTURE, farm } from './testkit';

/** The weather and market at every midnight for `days` days; `each` looks at the farm every hour. */
function worldLog(s: GameState, days: number, each?: (s: GameState) => void): string[] {
  const out: string[] = [];
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 24; h++) {
      tickHours(s, 1);
      each?.(s);
    }
    out.push(JSON.stringify([s.weather, s.priceDrift, s.livestockDrift]));
  }
  return out;
}

/** A busy farm: cows on pasture, worn machines that break down, field work and contracts. */
function busy(seed: number): GameState {
  const s = farm(seed);
  s.difficulty = 'hard';
  s.money = 5_000_000;
  expect(buyField(s, PASTURE)).toBeNull();
  expect(buildFence(s, PASTURE.id)).toBeNull();
  expect(buyAnimals(s, 'cow', 8, { kind: 'field', id: PASTURE.id })).toBeNull();
  expect(buyAnimals(s, 'bees', 3, { kind: 'field', id: 'f1' })).toBeNull();
  expect(buyMachine(s, 'tractorSmall')).toBeNull();
  expect(buyMachine(s, 'plow')).toBeNull();
  for (const m of s.machines) m.condition = 0.02;
  expect(startJob(s, 'f1', 'plow', false)).toBeNull();
  return s;
}

describe('random streams', () => {
  it('a new game seeds the farm stream from the seed, apart from the world stream', () => {
    const s = newGame('test', 42);
    expect(s.farmRng).toBe(streamSeed(42, PLAYER));
    expect(s.farmRng).not.toBe(s.rng);
    expect(streamSeed(42, 'p2')).not.toBe(streamSeed(42, 'p1'));
    expect(streamSeed(43, 'p1')).not.toBe(streamSeed(42, 'p1'));
  });

  it('what the player does leaves the weather and the market exactly as they were', () => {
    const days = 2 * 365;
    const idle = farm(7);
    const active = busy(7);
    const unstarted = newGame('test', 7);
    const quiet = worldLog(idle, days);
    const breakdowns = new Set<object>();
    const loud = worldLog(active, days, (s) => {
      for (const e of s.log) if (e.msg.includes('broke down')) breakdowns.add(e);
    });
    expect(loud).toEqual(quiet);
    // Not even starting a farm draws on the world's stream.
    expect(worldLog(unstarted, days)).toEqual(quiet);
    // And the busy farm really did roll its own dice: a breakdown, and a different farm stream.
    expect(breakdowns.size).toBeGreaterThan(0);
    expect(active.herds.find((h) => h.species === 'cow')!.count).toBeGreaterThan(8); // calves
    expect(active.farmRng).not.toBe(idle.farmRng);
    expect(active.rng).toBe(idle.rng);
  });
});
