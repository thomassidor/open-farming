import { describe, expect, it } from 'vitest';
import { apply, type ApplyContext, type Command } from './apply';
import { PLAYER, newGame, npcFarms, type GameState } from './state';
import { unlockAll } from './progress';
import { HOME, PASTURE, debtFree, testContext } from './testkit';

const CTX = testContext([HOME, PASTURE]);

/** A started farm with its farmhouse, through commands only. */
function started(ctx: ApplyContext = CTX): GameState {
  const s = newGame('test', 7);
  unlockAll(s.farms.p1);
  expect(apply(s, PLAYER, { type: 'startFarm', fieldId: HOME.id }, ctx)).toBeNull();
  debtFree(s);
  expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: HOME.id, lon: 9.92, lat: 55.255, rotation: 0 }, ctx)).toBeNull();
  return s;
}

describe('apply', () => {
  it('refuses a farm that is not in the game (more players: farms.test.ts)', () => {
    const s = started();
    const before = JSON.stringify(s);
    expect(apply(s, 'p2', { type: 'takeLoan', amount: 1000 }, CTX)).toBe('No such farm.');
    expect(JSON.stringify(s)).toBe(before);
  });

  it('refuses malformed commands without changing anything', () => {
    const s = started();
    const before = JSON.stringify(s);
    const bad = [
      { type: 'takeLoan', amount: Number.NaN },
      { type: 'sell', commodity: 'gold', tonnes: 1 },
      { type: 'startJob', fieldId: 'f1', kind: 'dig', contractor: true },
      { type: 'startJob', fieldId: 'f1', kind: 'sow', contractor: true, crop: 'tulips' },
      { type: 'buyAnimals', species: 'cow', count: 1, location: { kind: 'shed', id: 'b1' } },
      { type: 'learnNode', node: 'toString' },
      { type: 'launchRocket' },
      null,
    ] as unknown as Command[];
    for (const cmd of bad) expect(apply(s, PLAYER, cmd, CTX)).toBeTypeOf('string');
    expect(JSON.stringify(s)).toBe(before);
  });

  it('starts the farm once, on a field the region has', () => {
    const s = newGame('test', 7);
    expect(apply(s, PLAYER, { type: 'buyField', fieldId: PASTURE.id }, CTX)).toBe('Choose your home field first.');
    expect(apply(s, PLAYER, { type: 'startFarm', fieldId: 'f999' }, CTX)).toBe('No such field.');
    expect(apply(s, PLAYER, { type: 'startFarm', fieldId: HOME.id, rivals: 2 }, CTX)).toBeNull();
    expect(s.farms.p1.homeFieldId).toBe(HOME.id);
    expect(npcFarms(s)).toHaveLength(2);
    expect(apply(s, PLAYER, { type: 'startFarm', fieldId: PASTURE.id }, CTX)).toBe('Your farm has already begun.');
  });

  it('names the farm once, after the farmhouse, and never as another farm', () => {
    const s = newGame('test', 7);
    expect(apply(s, PLAYER, { type: 'startFarm', fieldId: HOME.id, rivals: 1 }, CTX)).toBeNull();
    expect(apply(s, PLAYER, { type: 'nameFarm', name: 'Toftegården' }, CTX)).toBe('Place your farmhouse first.');
    debtFree(s);
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: HOME.id, lon: 9.92, lat: 55.255, rotation: 0 }, CTX)).toBeNull();
    expect(apply(s, PLAYER, { type: 'nameFarm', name: ' \n ' }, CTX)).toBe('Give your farm a name.');
    expect(apply(s, PLAYER, { type: 'nameFarm', name: 'x'.repeat(31) }, CTX)).toMatch(/30 letters/);
    expect(apply(s, PLAYER, { type: 'nameFarm', name: npcFarms(s)[0].name.toUpperCase() }, CTX)).toMatch(/already a farm called/);
    expect(apply(s, PLAYER, { type: 'nameFarm', name: '  Tofte\tgården  ' }, CTX)).toBeNull();
    expect(s.farms.p1.name).toBe('Tofte gården');
    expect(apply(s, PLAYER, { type: 'nameFarm', name: 'Something else' }, CTX)).toBe('Your farm already has its name.');
    expect(s.farms.p1.name).toBe('Tofte gården');
  });

  it('checks placement itself through the context', () => {
    const fussy: ApplyContext = { ...CTX, placementError: (_s, p) => (p.lon > 12 ? 'You cannot build on a road.' : null) };
    const s = started(fussy);
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'barn', fieldId: HOME.id, lon: 12.5, lat: 55.255, rotation: 0 }, fussy)).toBe('You cannot build on a road.');
    expect(s.farms.p1.buildings).toHaveLength(1);
    const house = s.farms.p1.buildings[0];
    expect(apply(s, PLAYER, { type: 'moveBuilding', buildingId: house.id, fieldId: HOME.id, lon: 12.5, lat: 55.255, rotation: 0 }, fussy)).toBe('You cannot build on a road.');
    expect(house.lon).toBe(9.92);
  });

  it('works out the trip for field work itself', () => {
    const asked: [string, boolean][] = [];
    const roads: ApplyContext = {
      ...CTX,
      planTrip: (_s, fieldId, contractor) => {
        asked.push([fieldId, contractor]);
        return { from: [9.94, 55.265], hours: 1.5 };
      },
    };
    const s = started(roads);
    expect(apply(s, PLAYER, { type: 'startJob', fieldId: HOME.id, kind: 'plow', contractor: true }, roads)).toBeNull();
    const job = Object.values(s.farms.p1.jobs)[0];
    expect(asked).toEqual([[HOME.id, true]]);
    expect(job.from).toEqual([9.94, 55.265]);
    expect(job.travelTotal).toBe(1.5);
  });

  it('takes commands that went through JSON, as they will over a network', () => {
    const s = started();
    const cmd = JSON.parse(JSON.stringify({ type: 'buyField', fieldId: PASTURE.id })) as Command;
    expect(apply(s, PLAYER, cmd, CTX)).toBeNull();
    expect(s.farms.p1.fields[PASTURE.id].tenure).toBe('owned');
  });

  it('sets beehives down only inside their field, and forgets the spot when they move', () => {
    const s = started();
    expect(apply(s, PLAYER, { type: 'buyAnimals', species: 'bees', count: 4, location: { kind: 'field', id: 'f1' } }, CTX)).toBeNull();
    const h = s.farms.p1.herds[0];
    const outside: ApplyContext = { ...CTX, inField: () => false };
    expect(apply(s, PLAYER, { type: 'placeHives', herdId: h.id, lon: 9.94, lat: 55.255 }, outside)).toMatch(/inside/);
    expect(h.spot).toBeUndefined();
    expect(apply(s, PLAYER, { type: 'placeHives', herdId: h.id, lon: 9.94, lat: 55.255 }, CTX)).toBeNull();
    expect(s.farms.p1.herds[0].spot).toEqual([9.94, 55.255]);
    expect(apply(s, PLAYER, { type: 'buyField', fieldId: 'f2' }, CTX)).toBeNull();
    expect(apply(s, PLAYER, { type: 'moveHerd', herdId: h.id, location: { kind: 'field', id: 'f2' } }, CTX)).toBeNull();
    expect(s.farms.p1.herds[0].spot).toBeUndefined();
  });
});
