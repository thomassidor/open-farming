// Several farms in one world: two players sending commands side by side, each on its own farm,
// sharing the clock, the weather and the market, and never the same field.
import { describe, expect, it } from 'vitest';
import { apply, type Command } from './apply';
import { landPrice, price } from './economy';
import { unlockAll } from './progress';
import { PLAYER, addPlayerFarm, newGame, npcFarms, ownerOf, ownershipErrors, type FarmId, type FieldInfo, type GameState } from './state';
import { tickHours } from './tick';
import { HOME, PASTURE, race, testContext } from './testkit';

const OTHER_HOME: FieldInfo = { id: 'f3', ha: 8, soil: 0.7, perimeterM: 1200, realCrop: 'Vinterhvede' };
const SPARE: FieldInfo = { id: 'f4', ha: 6, soil: 0.55, perimeterM: 1000, realCrop: 'Vårbyg' };
const CTX = testContext([HOME, PASTURE, OTHER_HOME, SPARE]);

/** A game with two players, p1 on HOME and p2 on OTHER_HOME, each with a farmhouse. */
function twoPlayers(seed = 5): GameState {
  const s = newGame('test', seed);
  addPlayerFarm(s, 'p2');
  for (const farm of Object.values(s.farms)) unlockAll(farm);
  const ok = (farmId: FarmId, cmd: Command) => expect(apply(s, farmId, cmd, CTX), `${farmId} ${cmd.type}`).toBeNull();
  ok(PLAYER, { type: 'startFarm', fieldId: HOME.id });
  ok('p2', { type: 'startFarm', fieldId: OTHER_HOME.id });
  // Most of the start budget goes on the home field; these tests are about farming side by side.
  for (const farm of Object.values(s.farms)) farm.money = 3_000_000;
  ok(PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: HOME.id, lon: 9.92, lat: 55.255, rotation: 0 });
  ok('p2', { type: 'placeBuilding', building: 'farmhouse', fieldId: OTHER_HOME.id, lon: 9.94, lat: 55.265, rotation: 0 });
  return s;
}

/** p1 keeps busy: land, a loan, machines, animals and field work. */
function busyDay(s: GameState) {
  const send = (cmd: Command) => expect(apply(s, PLAYER, cmd, CTX), cmd.type).toBeNull();
  send({ type: 'takeLoan', amount: 300_000 });
  send({ type: 'buyField', fieldId: PASTURE.id });
  send({ type: 'buildFence', fieldId: PASTURE.id });
  send({ type: 'placeBuilding', building: 'trough', fieldId: PASTURE.id, lon: 9.922, lat: 55.257, rotation: 0 });
  send({ type: 'buyAnimals', species: 'sheep', count: 10, location: { kind: 'field', id: PASTURE.id } });
  send({ type: 'placeBuilding', building: 'machineShed', fieldId: HOME.id, lon: 9.921, lat: 55.255, rotation: 0 });
  send({ type: 'buyMachine', machine: 'tractorSmall' });
  send({ type: 'buyMachine', machine: 'plow' });
  send({ type: 'startJob', fieldId: HOME.id, kind: 'plow', contractor: false });
}

describe('two players in one world', () => {
  it('each command changes only the farm it was sent for', () => {
    const s = twoPlayers();
    const p2 = JSON.stringify(s.farms.p2);
    const { owners, ...world } = s.world;
    busyDay(s);
    expect(s.farms.p1.machines).toHaveLength(2);
    expect(JSON.stringify(s.farms.p2)).toBe(p2);
    // The world changed only in who farms the pasture.
    const { owners: after, ...worldAfter } = s.world;
    expect(worldAfter).toEqual(world);
    expect(after).toEqual({ ...owners, [PASTURE.id]: PLAYER });
  });

  it("one player's farming never changes another's money, luck or fields, nor the weather", () => {
    const quiet = twoPlayers(9);
    const busy = twoPlayers(9);
    busyDay(busy);
    for (let day = 0; day < 300; day++) {
      if (day % 30 === 0) apply(busy, PLAYER, { type: 'sell', commodity: 'wheat', tonnes: 5 }, CTX);
      tickHours(quiet, 24);
      tickHours(busy, 24);
    }
    expect(busy.farms.p1.money).not.toBe(quiet.farms.p1.money);
    expect(busy.farms.p1.rng).not.toBe(quiet.farms.p1.rng);
    expect(busy.farms.p2).toEqual(quiet.farms.p2);
    const { owners: _a, ...busyWorld } = busy.world;
    const { owners: _b, ...quietWorld } = quiet.world;
    expect(busyWorld).toEqual(quietWorld);
  });

  it('never lets two farms have the same field', () => {
    const s = twoPlayers();
    s.farms.p2.money = 1e8;
    expect(apply(s, 'p2', { type: 'buyField', fieldId: HOME.id }, CTX)).toBe('This field belongs to Farm 1.');
    expect(apply(s, 'p2', { type: 'leaseField', fieldId: HOME.id }, CTX)).toBe('This field belongs to Farm 1.');
    expect(apply(s, PLAYER, { type: 'leaseField', fieldId: SPARE.id }, CTX)).toBeNull();
    expect(apply(s, 'p2', { type: 'buyField', fieldId: SPARE.id }, CTX)).toBe('This field belongs to Farm 1.');
    expect(apply(s, 'p2', { type: 'startJob', fieldId: SPARE.id, kind: 'plow', contractor: true }, CTX)).toBe('You do not own this field.');
    expect(ownershipErrors(s)).toEqual([]);
    // Once p1 hands it back, it's anyone's.
    expect(apply(s, PLAYER, { type: 'releaseField', fieldId: SPARE.id }, CTX)).toBeNull();
    expect(ownerOf(s, SPARE.id)).toBeUndefined();
    expect(apply(s, 'p2', { type: 'buyField', fieldId: SPARE.id }, CTX)).toBeNull();
    expect(ownerOf(s, SPARE.id)).toBe(s.farms.p2);
    expect(ownershipErrors(s)).toEqual([]);
  });

  it("shares the world's clock and market: the same wheat fetches the same price on both farms", () => {
    const s = twoPlayers();
    tickHours(s, 24 * 40);
    for (const farm of Object.values(s.farms)) farm.storage.wheat = 10;
    const wheat = price(s.world, 'wheat');
    const sold = (id: FarmId) => {
      const before = s.farms[id].money;
      expect(apply(s, id, { type: 'sell', commodity: 'wheat', tonnes: 10 }, CTX)).toBeNull();
      return s.farms[id].money - before;
    };
    expect(sold(PLAYER)).toBe(sold('p2'));
    // Selling doesn't move the shared price (an open question for multiplayer: see docs/multiplayer.md).
    expect(price(s.world, 'wheat')).toBe(wheat);
    // Both farms were sampled for the Finance charts on the same days.
    expect(s.farms.p1.finance.weekly.map((x) => x.hour)).toEqual(s.farms.p2.finance.weekly.map((x) => x.hour));
  });

  it('gives what each farm makes ids of its own, and starts each farm from the same budget', () => {
    const s = twoPlayers();
    busyDay(s);
    expect(apply(s, 'p2', { type: 'buyMachine', machine: 'plow' }, CTX)).toBeNull();
    expect(s.farms.p2.machines).toHaveLength(1);
    expect(s.farms.p1.machines.map((m) => m.id).every((id) => id.startsWith('p1-'))).toBe(true);
    for (const farm of Object.values(s.farms)) {
      const ids = [...farm.machines.map((m) => m.id), ...farm.buildings.map((b) => b.id), ...farm.herds.map((h) => h.id), ...Object.keys(farm.jobs), ...farm.contracts.map((c) => c.id), ...farm.goals.map((g) => g.id)];
      expect(ids.length).toBeGreaterThan(3);
      for (const id of ids) expect(id.startsWith(`${farm.id}-`), id).toBe(true);
    }
    const spent = (id: FarmId, home: FieldInfo) => s.farms[id].ledger[1]['Home field'] + landPrice(home.ha, home.soil);
    expect(spent('p1', HOME)).toBe(0);
    expect(spent('p2', OTHER_HOME)).toBe(0);
  });

  it('takes commands only for a player farm that exists', () => {
    const s = race(3, 2);
    const before = JSON.stringify(s);
    expect(apply(s, 'p3', { type: 'takeLoan', amount: 1000 }, CTX)).toBe('No such farm.');
    expect(apply(s, 'r1', { type: 'takeLoan', amount: 1000 }, CTX)).toBe('No such farm.');
    expect(apply(s, 'toString', { type: 'takeLoan', amount: 1000 }, CTX)).toBe('No such farm.');
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('who farms what', () => {
  it('stays in step with the farms as neighbours buy, lease and give up land', () => {
    for (const seed of [41, 42]) {
      const s = race(seed, 4);
      for (let year = 0; year < 4; year++) {
        tickHours(s, 24 * 365);
        expect(ownershipErrors(s), `seed ${seed}, year ${year + 1}`).toEqual([]);
      }
      // The neighbours really did take on land, through the same rules.
      expect(npcFarms(s).some((r) => Object.keys(r.fields).length > 2)).toBe(true);
    }
  });

  it('spots a field in two farms, or an owner record that is wrong', () => {
    const s = race(3, 1);
    expect(ownershipErrors(s)).toEqual([]);
    const r1 = s.farms.r1;
    r1.fields[HOME.id] = s.farms.p1.fields[HOME.id];
    expect(ownershipErrors(s).join(' ')).toMatch(/f1 is farmed by both p1 and r1/);
    delete r1.fields[HOME.id];
    delete s.world.owners[HOME.id];
    expect(ownershipErrors(s)).toEqual(['f1 is in p1\'s fields but owned by nobody.']);
    s.world.owners[HOME.id] = PLAYER;
    s.world.owners.f999 = 'r1';
    expect(ownershipErrors(s)).toEqual(['f999 is owned by r1 but not in its fields.']);
  });
});
