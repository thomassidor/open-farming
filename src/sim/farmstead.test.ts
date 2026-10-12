// The farmstead: wings built onto the farmhouse's courtyard, and what each one does.
import { describe, expect, it } from 'vitest';
import { apply } from './apply';
import { buildFence, buyAnimals, buyMachine, moveBuilding, placeBuilding } from './commands';
import { builtArea, effectiveHa } from './crops';
import { BUILDINGS, COURTYARD, FARMSTEAD, SPECIES, WEAR, WING_SIZE, YARD, yardArea } from './data';
import { refreshFarmsteads, serviceCost } from './farmstead';
import { startJob } from './jobs';
import { repairCost } from './economy';
import { tickHours } from './tick';
import { WORK_END } from './calendar';
import { jobWorking } from './work';
import { PLAYER, newGame } from './state';
import { unlockAll } from './progress';
import { HOME, farm, fresh, runUntil, testContext, waterField } from './testkit';

const CTX = testContext([HOME]);
const wing = (s: ReturnType<typeof farm>, w: 'hayloft' | 'workshop' | 'farmShop' | 'farmhand', side: 'left' | 'right' | 'back') =>
  apply(s, PLAYER, { type: 'buildWing', wing: w, side }, CTX);

describe('farmstead', () => {
  it("counts the farmstead's whole yard as built land", () => {
    const s = farm();
    const [w, h] = BUILDINGS.farmhouse.size;
    // With no sides kept, the yard is the house and courtyard with a margin of gravel round them.
    const box = (w + 2 * YARD.margin) * (h + COURTYARD.h + 2 * YARD.margin) - (4 - Math.PI) * YARD.margin ** 2;
    expect(builtArea(s.farms.p1, 'f1')).toBeCloseTo(box, 6);
    expect(effectiveHa(s.farms.p1, s.farms.p1.fields.f1)).toBeCloseTo(HOME.ha - box / 1e4, 6);
    expect(yardArea(['back', 'left', 'right'])).toBeGreaterThan(box);
  });

  it('keeps the sides with room for wings out of the field, and builds only there', () => {
    const s = newGame('test', 3);
    unlockAll(s.farms.p1);
    expect(apply(s, PLAYER, { type: 'startFarm', fieldId: HOME.id }, CTX)).toBeNull();
    s.farms.p1.money = 1e7;
    const narrow = { ...CTX, wingRoom: () => ['back' as const] };
    expect(apply(s, PLAYER, { type: 'placeBuilding', building: 'farmhouse', fieldId: 'f1', lon: 9.92, lat: 55.255, rotation: 0 }, narrow)).toBeNull();
    const house = s.farms.p1.buildings[0];
    expect(house.slots).toEqual(['back']);
    const [w, h] = BUILDINGS.farmhouse.size;
    const plot = yardArea(['back']);
    expect(plot).toBeGreaterThan(w * h + COURTYARD.w * COURTYARD.h + WING_SIZE[0] * WING_SIZE[1]);
    expect(builtArea(s.farms.p1, 'f1')).toBe(plot);
    expect(wing(s, 'hayloft', 'left')).toMatch(/no room/);
    expect(wing(s, 'hayloft', 'back')).toBeNull();
    expect(builtArea(s.farms.p1, 'f1')).toBe(plot); // the wing stands where the land was already kept
    // A game from before sides were kept learns them when it opens.
    delete house.slots;
    refreshFarmsteads(s, () => ['left']);
    expect(house.slots).toEqual(['back', 'left']);
  });

  it('builds one wing of each kind on each free side, once learned', () => {
    const f = fresh();
    expect(wing(f, 'workshop', 'left')).toMatch(/farm book/);
    expect(wing(f, 'hayloft', 'left')).toBeNull();
    const s = farm();
    expect(wing(s, 'hayloft', 'left')).toBeNull();
    expect(wing(s, 'hayloft', 'right')).toMatch(/already have/);
    expect(wing(s, 'workshop', 'left')).toMatch(/already a wing/);
    expect(wing(s, 'workshop', 'right')).toBeNull();
    expect(wing(s, 'farmShop', 'back')).toBeNull();
    expect(wing(s, 'farmhand', 'back')).toMatch(/already a wing/);
    expect(s.farms.p1.buildings.filter((b) => b.wing).map((b) => b.wing)).toEqual(['left', 'right', 'back']);
    // Wings aren't placed like buildings, nor moved on their own.
    expect(placeBuilding(s.world, s.farms.p1, 'farmhand', 'f1', 9.92, 55.255, 0)).toMatch(/onto the farmhouse/);
    const loft = s.farms.p1.buildings.find((b) => b.type === 'hayloft')!;
    expect(moveBuilding(s.world, s.farms.p1, loft.id, 'f1', 9.921, 55.255, 0)).toMatch(/move with the farmhouse/);
  });

  it('moves the wings with the farmhouse', () => {
    const s = farm();
    expect(wing(s, 'hayloft', 'back')).toBeNull();
    const house = s.farms.p1.buildings.find((b) => b.type === 'farmhouse')!;
    expect(apply(s, PLAYER, { type: 'moveBuilding', buildingId: house.id, fieldId: 'f1', lon: 9.93, lat: 55.265, rotation: 30 }, CTX)).toBeNull();
    const loft = s.farms.p1.buildings.find((b) => b.type === 'hayloft')!;
    expect([loft.lon, loft.lat, loft.rotation]).toEqual([9.93, 55.265, 30]); // the test context puts wings where the house is
  });

  it('a workshop makes servicing cheaper and mends breakdowns at home', () => {
    const s = farm();
    s.world.difficulty = 'hard';
    s.farms.p1.money = 1e7;
    expect(buyMachine(s.world, s.farms.p1, 'tractorSmall')).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    for (const m of s.farms.p1.machines) m.condition = 0.05;
    const plough = s.farms.p1.machines.find((m) => m.type === 'plow')!;
    expect(serviceCost(s.farms.p1, plough)).toBe(repairCost(plough));
    expect(wing(s, 'workshop', 'left')).toBeNull();
    expect(serviceCost(s.farms.p1, plough)).toBe(Math.round(repairCost(plough) * FARMSTEAD.workshopRepairShare));
    const repairs = () => s.farms.p1.ledger[1]?.Repairs ?? 0;
    const before = repairs();
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toBeNull();
    const job = Object.values(s.farms.p1.jobs)[0];
    runUntil(s, () => job.brokenUntil !== undefined || !s.farms.p1.jobs[job.id], 60);
    expect(job.brokenUntil).toBeDefined();
    expect(job.brokenUntil! - s.world.hour).toBeLessThanOrEqual(Math.ceil((WEAR.repairHours + WEAR.repairHoursExtra) * FARMSTEAD.workshopBreakdownShare));
    expect(repairs()).toBe(before); // no mechanic called out
  });

  it('a farmhand keeps your own machines working into the evening, for a wage', () => {
    const s = farm();
    s.farms.p1.money = 1e7;
    expect(buyMachine(s.world, s.farms.p1, 'tractorSmall')).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(wing(s, 'farmhand', 'left')).toBeNull();
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toBeNull();
    const own = Object.values(s.farms.p1.jobs)[0];
    expect(own.workUntil).toBe(WORK_END + FARMSTEAD.extraHours);
    const evening = s.world.hour - (s.world.hour % 24) + WORK_END + 1;
    s.world.weather = { ...s.world.weather, kind: 'sun', soilMoisture: 0.3 };
    expect(jobWorking(s.world, own, evening)).toBe(true);
    expect(jobWorking(s.world, own, evening + 2)).toBe(false);
    tickHours(s, 24 * 31);
    expect(s.farms.p1.ledger[1].Wages).toBe(-FARMSTEAD.farmhandWage);
  });

  it('a farm shop sells eggs, honey and potatoes at the gate for more', () => {
    const s = farm();
    s.farms.p1.money = 1e7;
    expect(buildFence(s.world, s.farms.p1, 'f1')).toBeNull();
    waterField(s, 'f1');
    s.farms.p1.fields.f1.status = 'grass';
    expect(buyAnimals(s.world, s.farms.p1, 'hen', 500, { kind: 'field', id: 'f1' })).toBeNull();
    s.farms.p1.storage.potatoes = 5;
    expect(wing(s, 'farmShop', 'back')).toBeNull();
    tickHours(s, 24 * 14);
    const shop = s.farms.p1.ledger[1]['Farm shop'];
    const eggs = 14 * FARMSTEAD.shopEggsPerDay * SPECIES.hen.produce!.price * (FARMSTEAD.premium - 1);
    expect(shop).toBeGreaterThan(eggs * 0.9);
    expect(s.farms.p1.storage.potatoes).toBeCloseTo(5 - 2 * FARMSTEAD.shopPotatoesPerWeek, 6);
  });
});
