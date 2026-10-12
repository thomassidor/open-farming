import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { apply } from '../sim/apply';
import { landPrice, startBudget } from '../sim/economy';
import { PLAYER, newGame } from '../sim/state';
import { regionContext } from './context';
import { fieldPath, pathPoint } from './fieldLanes';
import { regionFromData } from './region';

const region = regionFromData(JSON.parse(readFileSync('public/data/regions/kirke-hyllinge.json', 'utf8')));
const ctx = regionContext(region);
/** An affordable home field and a point well inside it. */
const home = [...region.info.values()].find((f) => f.ha > 3 && landPrice(f.ha, f.soil) <= startBudget())!;
const [lon, lat] = pathPoint(fieldPath(region.feature.get(home.id)!.geometry), 0.5).pos;

function started() {
  const s = newGame(region.id, 3);
  expect(apply(s, PLAYER, { type: 'startFarm', fieldId: home.id, rivals: 2 }, ctx)).toBeNull();
  return s;
}

describe('regionContext', () => {
  it('starts a farm with neighbours from the region', () => {
    const s = started();
    expect(s.fields[home.id].ha).toBe(home.ha);
    expect(s.rivals).toHaveLength(2);
    expect(s.rivals.every((r) => !r.fields[home.id])).toBe(true);
  });

  it('checks building placement against the real field shapes', () => {
    const s = started();
    const place = (fieldId: string, x: number, y: number) => apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId, lon: x, lat: y, rotation: 0 }, ctx);
    expect(place(home.id, lon + 0.05, lat + 0.05)).toBe('Build on a field you own.');
    const other = [...region.info.keys()].find((id) => id !== home.id)!;
    expect(place(other, lon, lat)).toBe('Build on a field you own.');
    expect(s.buildings).toHaveLength(0);
    expect(place(home.id, lon, lat)).toBeNull();
    // A building may be moved onto (part of) where it stands, but nothing may be built on top of it.
    const house = s.buildings[0];
    expect(apply(s, PLAYER, { type: 'moveBuilding', buildingId: house.id, fieldId: home.id, lon, lat, rotation: 10 }, ctx)).toBeNull();
    s.money = 1e7;
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'barn', fieldId: home.id, lon, lat, rotation: 0 }, ctx)).toBe('Too close to another building.');
  });

  it('sends contractors from a yard by road', () => {
    const s = started();
    expect(apply(s, PLAYER, { type: 'startJob', fieldId: home.id, kind: 'plow', contractor: true }, ctx)).toBeNull();
    const job = Object.values(s.jobs)[0];
    expect(job.from).not.toBeNull();
    expect(job.travelTotal).toBeGreaterThan(0);
  });
});
