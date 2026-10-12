// TEMPORARY (world/farm split, roadmap step 4): the determinism script's outcomes, independent of
// the state's shape. Recorded before the split and compared after it, to show that reshaping the
// state changed where things are kept but not what happens. Removed once the split is done.
//
//   UPDATE_OUTCOMES=1 npx vitest run src/sim/outcomes.test.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Difficulty } from './data';
import type { GameState } from './state';
import { tickHours } from './tick';
import { play } from './determinismScript';
import { deserialize } from '../save/persistence';

const FILE = new URL('./outcomes.golden.json', import.meta.url);

// ---- The only part that knows the state's shape ----
const world = (s: GameState) => s.world as any;
const player = (s: GameState) => s.farms.p1 as any;
const neighbours = (s: GameState) => Object.keys(s.farms).sort().map((id) => s.farms[id]).filter((f) => f.controller.kind === 'npc') as any[];
const harvested = (r: any) => r.progress.harvestedT;
// ----

const fieldView = (fields: Record<string, any>) =>
  Object.keys(fields)
    .sort()
    .map((id) => {
      const f = fields[id];
      return [id, f.tenure, f.status, f.crop, f.growth, f.health, f.nitrogen, f.lime, f.weeds, f.pests, f.disease, f.damage, f.fenced, f.history.join(',')];
    });

/** What happened, as numbers and words: no ids the farm made, no order of keys. */
function outcomes(s: GameState) {
  const w = world(s);
  const p = player(s);
  return {
    hour: w.hour,
    rng: w.rng,
    weather: w.weather,
    priceDrift: w.priceDrift,
    livestockDrift: w.livestockDrift,
    priceHistory: w.priceHistory,
    race: w.race,
    player: {
      rng: p.farmRng ?? p.rng,
      money: p.money,
      loan: p.loan,
      startLoanLeft: p.startLoanLeft,
      fields: fieldView(p.fields),
      herds: p.herds.map((h: any) => [h.species, h.count, h.health, h.location.kind, h.calves ?? 0, h.birthAcc]),
      machines: p.machines.map((m: any) => [m.type, m.condition, m.hours]),
      jobs: Object.values(p.jobs).map((j: any) => [j.fieldId, j.kind, j.progress]),
      storage: p.storage,
      quality: p.quality,
      manure: p.manure,
      contracts: p.contracts.map((c: any) => [c.commodity, c.tonnes, c.delivered, c.pricePerT, c.accepted]),
      goals: p.goals.map((g: any) => [g.kind, g.target, g.progress, g.done]),
      progress: p.progress,
      ledger: p.ledger,
      log: p.log.map((e: any) => `${e.t} ${e.kind} ${e.msg}`).sort(),
      flags: Object.keys(p.flags).sort(),
    },
    neighbours: neighbours(s).map((r) => ({ money: r.money, loan: r.loan, startLoanLeft: r.startLoanLeft, fields: fieldView(r.fields), harvested: harvested(r), rng: r.rng })),
  };
}

const FIXTURES = ['save-v13.json', 'save-v14.json', 'save-v15.json'];

function fixtureRun(name: string) {
  const s = deserialize(readFileSync(new URL(`../save/fixtures/${name}`, import.meta.url), 'utf8'));
  const out = [outcomes(s)];
  tickHours(s, 24 * 60);
  out.push(outcomes(s));
  return out;
}

describe('outcomes (temporary, for the world/farm split)', () => {
  it('match the outcomes recorded before the split', () => {
    const actual = {
      ...Object.fromEntries((['cozy', 'hard'] as Difficulty[]).map((d) => [d, JSON.parse(JSON.stringify(play(d, outcomes).checkpoints))])),
      ...Object.fromEntries(FIXTURES.map((f) => [f, JSON.parse(JSON.stringify(fixtureRun(f)))])),
    };
    if (process.env.UPDATE_OUTCOMES) {
      writeFileSync(FILE, JSON.stringify(actual) + '\n');
      return;
    }
    expect(existsSync(FILE)).toBe(true);
    const expected = JSON.parse(readFileSync(FILE, 'utf8'));
    for (const k of Object.keys(expected)) {
      for (let i = 0; i < expected[k].length; i++) expect(actual[k][i], `${k} checkpoint ${i}`).toEqual(expected[k][i]);
    }
  });
});
