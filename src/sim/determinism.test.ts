// Determinism golden test: a scripted three-year game whose full state is hashed at checkpoints
// and compared against hashes committed in `determinism.golden.json`.
//
// What a failure means: the same seed and the same commands no longer give the same state, so the
// game's behaviour changed. That is expected after a deliberate balance or rules change (new
// numbers in `sim/data`, a new state field, a new event). After a refactor that should not change
// behaviour, it is a red flag: find out why before regenerating.
//
// To regenerate the expected hashes deliberately (and say so in the commit message):
//   UPDATE_GOLDEN=1 npx vitest run src/sim/determinism.test.ts
// This rewrites `determinism.golden.json` next to this file; commit it with the change.
//
// The test also checks that running the script twice in one process gives identical states, and
// that a JSON round-trip mid-game (what saving and loading does) doesn't change where it ends up.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { npcFarms, ownershipErrors, type GameState } from './state';
import type { Difficulty } from './data';
import { play as playScript, type Run } from './determinismScript';

const GOLDEN = new URL('./determinism.golden.json', import.meta.url);

/** FNV-1a (32-bit) over a string: small, stable across platforms and fast enough for a few MB. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const hashState = (s: GameState) => fnv1a(JSON.stringify(s));

const play = (d: Difficulty, opts: { roundTripAt?: number } = {}): Run<string> => playScript(d, hashState, opts);

const DIFFICULTIES: Difficulty[] = ['cozy', 'hard'];

describe('determinism', () => {
  // Each difficulty is played once and shared by the tests below (a run takes a few seconds).
  const cache: Partial<Record<Difficulty, Run<string>>> = {};
  const runs = new Proxy(cache, { get: (c, d: Difficulty) => (c[d] ??= play(d)) }) as Record<Difficulty, Run<string>>;

  it('the script really plays a farm (neighbours, contracts, several species, both work modes)', () => {
    for (const d of DIFFICULTIES) {
      const s = runs[d].state;
      expect(npcFarms(s).length).toBe(3);
      expect(ownershipErrors(s)).toEqual([]);
      expect(new Set(s.farms.p1.herds.map((h) => h.species)).size).toBeGreaterThanOrEqual(4);
      expect(Object.keys(s.farms.p1.ledger).length).toBeGreaterThanOrEqual(3);
      expect(s.farms.p1.flags.sold).toBe(true);
      expect(s.farms.p1.flags.contract).toBe(true);
      // Diesel was bought into the tanks in a cheap week.
      expect(s.farms.p1.log.some((e) => /of diesel delivered/.test(e.msg)) || Object.values(s.farms.p1.ledger).some((y) => (y.Fuel ?? 0) < -20_000)).toBe(true);
    }
  });

  it('matches the committed golden hashes', () => {
    const actual = Object.fromEntries(DIFFICULTIES.map((d) => [d, runs[d].checkpoints]));
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN, JSON.stringify(actual, null, 2) + '\n');
      return;
    }
    expect(existsSync(GOLDEN), 'determinism.golden.json is missing: run with UPDATE_GOLDEN=1').toBe(true);
    const expected = JSON.parse(readFileSync(GOLDEN, 'utf8'));
    expect(actual, 'game behaviour changed; see the header of determinism.test.ts').toEqual(expected);
  });

  it('gives identical states when the same script runs twice', () => {
    const again = play('hard');
    expect(again.checkpoints).toEqual(runs.hard.checkpoints);
    expect(JSON.stringify(again.state)).toBe(JSON.stringify(runs.hard.state));
  });

  it('ends in the same state after a save and load mid-game', () => {
    const resumed = play('cozy', { roundTripAt: 500 });
    expect(resumed.checkpoints.at(-1)).toBe(runs.cozy.checkpoints.at(-1));
  });
});
