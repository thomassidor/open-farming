// Player actions. Each returns an error message, or null on success.
import { BUILDINGS, COMMODITIES, ECONOMY, MACHINES, ORGANIC, REPAIR_SHARE, SPECIES, WEANER_PRICE, type BuildingType, type Commodity, type CropId, type MachineType, type Species } from './data';
import { addMoney, animalPrice, annualLease, fenceCost, formatMoney, landPrice, maxLoan, sellCommodity, startBudget, storageCapacity, storageUsed } from './economy';
import { initialLime, initialNitrogen, initialStatus, realCropId } from './crops';
import { herdsAt, spaceFor } from './animals';
import { rollWeather } from './weather';
import { CONTRACT_DUE, offerContracts, owed } from './contracts';
import { goalEvent, rollGoals } from './goals';
import { landDiscount, machineDiscount } from './offers';
import { lockedReason } from './progress';
import { log, nextId, rivalOwner, type FieldInfo, type FieldState, type GameState, type Herd, type Machine } from './state';
import { toDate } from './calendar';

/** A newly acquired field, starting from what really grows there. */
export function makeField(info: FieldInfo, tenure: FieldState['tenure']): FieldState {
  return {
    id: info.id,
    tenure,
    ha: info.ha,
    soil: info.soil,
    perimeterM: info.perimeterM,
    value: landPrice(info.ha, info.soil),
    fenced: false,
    ...initialStatus(info.realCrop),
    health: 1,
    sowFactor: 1,
    rotation: 1,
    nitrogen: initialNitrogen(info.soil),
    history: pastCrops(info.realCrop),
    ripeDays: 0,
    lime: initialLime(info.soil),
    weeds: 0,
    pests: 0,
    disease: 0,
    damage: 0,
    jobId: null,
  };
}

/** This year's real crop has just been harvested, so it counts for the rotation. Grass is still there. */
function pastCrops(realCrop: string): CropId[] {
  const c = realCropId(realCrop);
  return c && c !== 'grass' ? [c] : [];
}

/**
 * Begin a new farm: the savings and the bank's start loan buy the home field, and what is left is
 * the money to farm with. The field must fit the budget.
 */
export function startFarm(s: GameState, home: FieldInfo): string | null {
  const price = landPrice(home.ha, home.soil);
  if (price > startBudget()) return `This field costs more than your budget of ${formatMoney(startBudget())}.`;
  s.fields[home.id] = makeField(home, 'owned');
  s.homeFieldId = home.id;
  s.money = 0;
  addMoney(s, ECONOMY.startMoney, 'Starting capital');
  s.loan = ECONOMY.startLoan;
  s.startLoanLeft = ECONOMY.startLoan;
  addMoney(s, ECONOMY.startLoan, 'Loan');
  addMoney(s, -price, 'Home field');
  rollWeather(s, toDate(s.hour).month);
  log(s, 'Welcome to your new farm! Place your farmhouse on your field to get started.', 'good');
  offerContracts(s, CONTRACT_DUE.spring);
  rollGoals(s);
  return null;
}

/** What buying a field costs today, with any discount from a retiring neighbour. */
export function fieldPrice(s: GameState, info: FieldInfo): number {
  return Math.round(landPrice(info.ha, info.soil) * landDiscount(s));
}

/** What a new machine costs today, with any dealer's sale. */
export function machinePrice(s: GameState, type: MachineType): number {
  return Math.round(MACHINES[type].price * machineDiscount(s));
}

export function buyField(s: GameState, info: FieldInfo): string | null {
  const existing = s.fields[info.id];
  if (existing?.tenure === 'owned') return 'You already own this field.';
  const neighbour = rivalOwner(s, info.id);
  if (neighbour) return `This field belongs to ${neighbour.name}.`;
  const price = fieldPrice(s, info);
  if (s.money < price) return 'Not enough money.';
  addMoney(s, -price, 'Land');
  if (existing) existing.tenure = 'owned';
  else s.fields[info.id] = makeField(info, 'owned');
  log(s, `Bought ${info.ha.toFixed(1)} ha of land.`, 'money');
  return null;
}

export function leaseField(s: GameState, info: FieldInfo): string | null {
  if (s.fields[info.id]) return 'You already farm this field.';
  const neighbour = rivalOwner(s, info.id);
  if (neighbour) return `This field belongs to ${neighbour.name}.`;
  s.fields[info.id] = makeField(info, 'leased');
  log(s, `Leased ${info.ha.toFixed(1)} ha for ${formatMoney(annualLease(landPrice(info.ha, info.soil)))} a year.`, 'money');
  return null;
}

/** Sell an owned field or hand back a leased one. */
export function releaseField(s: GameState, fieldId: string): string | null {
  const f = s.fields[fieldId];
  if (!f) return 'Not your field.';
  if (fieldId === s.homeFieldId) return 'You cannot sell your home field.';
  if (f.jobId) return 'Wait for the current work to finish.';
  if (s.buildings.some((b) => b.fieldId === fieldId)) return 'Remove the buildings first.';
  if (herdsAt(s, 'field', fieldId).length) return 'Move the animals first.';
  if (f.tenure === 'owned') {
    addMoney(s, f.value * ECONOMY.sellFieldFactor, 'Land');
    log(s, `Sold ${f.ha.toFixed(1)} ha of land.`, 'money');
  } else log(s, `Lease ended on ${f.ha.toFixed(1)} ha.`);
  delete s.fields[fieldId];
  return null;
}

export function buildFence(s: GameState, fieldId: string): string | null {
  const f = s.fields[fieldId];
  if (!f) return 'Not your field.';
  if (f.fenced) return 'Already fenced.';
  const cost = fenceCost(f.perimeterM);
  if (s.money < cost) return 'Not enough money.';
  addMoney(s, -cost, 'Fencing');
  f.fenced = true;
  log(s, `Put up ${Math.round(f.perimeterM)} m of fence.`);
  s.flags.fenced = true;
  return null;
}

export function machineSlots(s: GameState) {
  return s.buildings.reduce((a, b) => a + BUILDINGS[b.type].machineSlots, 0);
}

export function buyMachine(s: GameState, type: MachineType): string | null {
  const def = MACHINES[type];
  const price = machinePrice(s, type);
  const locked = lockedReason(s, 'machine', type);
  if (locked) return locked;
  if (s.machines.length >= machineSlots(s)) return 'No room — build a machine shed.';
  if (s.money < price) return 'Not enough money.';
  addMoney(s, -price, 'Machinery');
  s.machines.push({ id: nextId(s, 'm'), type, boughtFor: price, jobId: null, hours: 0, condition: 1 });
  log(s, `Bought a ${def.name.toLowerCase()}.`, 'money');
  return null;
}

/** What a dealer pays for a used machine: less the more worn it is. */
export function resaleValue(m: Machine): number {
  return Math.round(m.boughtFor * ECONOMY.machineResale * (0.5 + 0.5 * m.condition));
}

/** What a full service costs. */
export function repairCost(m: Machine): number {
  return Math.round(MACHINES[m.type].price * (1 - m.condition) * REPAIR_SHARE);
}

/** Service a machine back to full condition. */
export function repairMachine(s: GameState, id: string): string | null {
  const m = s.machines.find((x) => x.id === id);
  if (!m) return 'No such machine.';
  if (m.jobId) return 'The machine is working.';
  if (m.condition > 0.995) return 'It is in perfect condition.';
  const cost = repairCost(m);
  if (s.money < cost) return 'Not enough money.';
  addMoney(s, -cost, 'Repairs');
  m.condition = 1;
  log(s, `Your ${MACHINES[m.type].name.toLowerCase()} has been serviced.`);
  return null;
}

export function sellMachine(s: GameState, id: string): string | null {
  const i = s.machines.findIndex((m) => m.id === id);
  if (i < 0) return 'No such machine.';
  if (s.machines[i].jobId) return 'The machine is working.';
  const m = s.machines.splice(i, 1)[0];
  addMoney(s, resaleValue(m), 'Machinery');
  log(s, `Sold a ${MACHINES[m.type].name.toLowerCase()}.`, 'money');
  return null;
}

export function placeBuilding(
  s: GameState,
  type: BuildingType,
  fieldId: string,
  lon: number,
  lat: number,
  rotation: number,
): string | null {
  const f = s.fields[fieldId];
  if (!f || f.tenure !== 'owned') return 'You can only build on land you own.';
  if (f.jobId) return 'Wait for the field work to finish.';
  const def = BUILDINGS[type];
  const locked = lockedReason(s, 'building', type);
  if (locked) return locked;
  if (type === 'farmhouse' && s.buildings.some((b) => b.type === 'farmhouse')) return 'You already have a farmhouse.';
  if (type !== 'farmhouse' && !s.buildings.some((b) => b.type === 'farmhouse')) return 'Place your farmhouse first.';
  if (s.money < def.price) return 'Not enough money.';
  addMoney(s, -def.price, 'Buildings');
  s.buildings.push({ id: nextId(s, 'b'), type, fieldId, lon, lat, rotation });
  log(s, `Built a ${def.name.toLowerCase()}.`, 'good');
  return null;
}

export function demolishBuilding(s: GameState, id: string): string | null {
  const b = s.buildings.find((x) => x.id === id);
  if (!b) return 'No such building.';
  if (b.type === 'farmhouse') return 'You cannot demolish your farmhouse.';
  if (herdsAt(s, 'building', id).length) return 'Move the animals out first.';
  const def = BUILDINGS[b.type];
  if (s.machines.length > machineSlots(s) - def.machineSlots) return 'Sell some machines first — they would have nowhere to go.';
  if (storageUsed(s) > storageCapacity(s) - def.storage + 1e-6) return 'Sell some produce first — it would have nowhere to go.';
  s.buildings = s.buildings.filter((x) => x.id !== id);
  addMoney(s, BUILDINGS[b.type].price * ECONOMY.demolishRefund, 'Buildings');
  log(s, `Demolished a ${BUILDINGS[b.type].name.toLowerCase()}.`);
  return null;
}

/** Turn a reminder to sow `crop` on a field on or off. It fires when the crop's sowing window opens. */
export function setSowReminder(s: GameState, fieldId: string, crop: CropId, on: boolean): string | null {
  if (!s.fields[fieldId]) return 'You do not farm this field.';
  s.reminders = s.reminders.filter((r) => r.fieldId !== fieldId);
  if (on) s.reminders.push({ fieldId, crop });
  return null;
}

/** What moving a building costs. The farmhouse is free to build but not to move. */
export function relocateCost(type: BuildingType): number {
  return Math.max(ECONOMY.relocateMin, Math.round(BUILDINGS[type].price * ECONOMY.relocateShare));
}

/** Move a building to a new spot. Animals and machines inside move with it. */
export function moveBuilding(s: GameState, id: string, fieldId: string, lon: number, lat: number, rotation: number): string | null {
  const b = s.buildings.find((x) => x.id === id);
  if (!b) return 'No such building.';
  const f = s.fields[fieldId];
  if (!f || f.tenure !== 'owned') return 'You can only build on land you own.';
  if (f.jobId) return 'Wait for the field work to finish.';
  const cost = relocateCost(b.type);
  if (s.money < cost) return 'Not enough money.';
  addMoney(s, -cost, 'Buildings');
  Object.assign(b, { fieldId, lon, lat, rotation });
  log(s, `Moved the ${BUILDINGS[b.type].name.toLowerCase()}.`);
  return null;
}

export function locationError(s: GameState, sp: Species, loc: Herd['location']): string | null {
  if (loc.kind === 'field') {
    const f = s.fields[loc.id];
    if (!f) return 'Not your field.';
    if (sp === 'bees') return null; // hives stand anywhere, among crops too
    if (!f.fenced) return 'The field needs a fence first.';
    if (f.status === 'growing' || f.status === 'ripe') return 'The animals would eat your crop!';
    if (f.jobId) return 'Field work is in progress.';
    return null;
  }
  const b = s.buildings.find((x) => x.id === loc.id);
  if (!b) return 'No such building.';
  if (BUILDINGS[b.type].type !== SPECIES[sp].housedIn) return `${SPECIES[sp].plural} can't live in a ${BUILDINGS[b.type].name.toLowerCase()}.`;
  return null;
}

export function buyAnimals(s: GameState, sp: Species, count: number, loc: Herd['location']): string | null {
  count = Math.floor(count);
  if (!(count > 0)) return null;
  const locked = lockedReason(s, 'species', sp);
  if (locked) return locked;
  const err = locationError(s, sp, loc);
  if (err) return err;
  if (spaceFor(s, sp, loc) < count) return 'Not enough room for that many.';
  const cost = animalPrice(s, sp, 'buy') * count;
  if (s.money < cost) return 'Not enough money.';
  addMoney(s, -cost, 'Livestock');
  const existing = s.herds.find((h) => h.species === sp && h.location.kind === loc.kind && h.location.id === loc.id);
  if (existing) {
    existing.health = (existing.health * existing.count + count) / (existing.count + count);
    existing.count += count;
  } else s.herds.push({ id: nextId(s, 'h'), species: sp, count, health: 1, location: loc, birthAcc: 0 });
  log(s, `Bought ${count} ${count === 1 ? SPECIES[sp].name.toLowerCase() : SPECIES[sp].plural.toLowerCase()}.`, 'money');
  s.flags.animals = true;
  return null;
}

export function sellAnimals(s: GameState, herdId: string, count: number): string | null {
  const h = s.herds.find((x) => x.id === herdId);
  if (!h) return 'No such herd.';
  const n = Math.min(Math.floor(count), h.count);
  if (!(n > 0)) return null;
  addMoney(s, animalPrice(s, h.species, 'sell') * n * (0.6 + 0.4 * h.health), 'Livestock');
  h.count -= n;
  if (h.count <= 0) {
    // Calves go with their mothers, sold young at a lower price.
    if (h.calves) addMoney(s, h.calves * WEANER_PRICE * 0.6 * s.livestockDrift, 'Livestock');
    s.herds = s.herds.filter((x) => x !== h);
  }
  log(s, `Sold ${n} ${n === 1 ? SPECIES[h.species].name.toLowerCase() : SPECIES[h.species].plural.toLowerCase()}.`, 'money');
  return null;
}

export function moveHerd(s: GameState, herdId: string, loc: Herd['location']): string | null {
  const h = s.herds.find((x) => x.id === herdId);
  if (!h) return 'No such herd.';
  const err = locationError(s, h.species, loc);
  if (err) return err;
  if (spaceFor(s, h.species, loc) < h.count) return 'Not enough room there.';
  const target = s.herds.find((x) => x !== h && x.species === h.species && x.location.kind === loc.kind && x.location.id === loc.id);
  if (target) {
    target.health = (target.health * target.count + h.health * h.count) / (target.count + h.count);
    target.count += h.count;
    if (h.calves) target.calves = (target.calves ?? 0) + h.calves;
    s.herds = s.herds.filter((x) => x !== h);
  } else h.location = loc;
  log(s, `Moved ${SPECIES[h.species].plural.toLowerCase()}.`);
  return null;
}

export function sell(s: GameState, c: Commodity, tonnes: number): string | null {
  const income = sellCommodity(s, c, tonnes);
  if (income <= 0) return 'Nothing to sell.';
  log(s, `Sold ${tonnes.toFixed(1)} t for ${formatMoney(income)}.`, 'money');
  s.flags.sold = true;
  return null;
}

/** Sign a contract on offer. */
export function acceptContract(s: GameState, id: string): string | null {
  const c = s.contracts.find((x) => x.id === id);
  if (!c) return 'That offer is no longer open.';
  if (c.accepted) return 'You have already signed this contract.';
  const locked = lockedReason(s, 'perk', 'contracts');
  if (locked) return locked;
  c.accepted = true;
  log(s, `Signed a contract for ${c.tonnes} t of ${COMMODITIES[c.commodity].name.toLowerCase()} at ${formatMoney(c.pricePerT)}/t.`, 'money');
  s.flags.contract = true;
  return null;
}

/** Deliver what you can from storage towards a signed contract. */
export function deliverContract(s: GameState, id: string): string | null {
  const c = s.contracts.find((x) => x.id === id && x.accepted);
  if (!c) return 'No such contract.';
  const t = Math.min(owed(c), s.storage[c.commodity]);
  if (t <= 0.05) return 'Nothing in store to deliver.';
  s.storage[c.commodity] -= t;
  c.delivered += t;
  addMoney(s, t * c.pricePerT, 'Contracts');
  const name = COMMODITIES[c.commodity].name.toLowerCase();
  if (owed(c) <= 0.05) {
    s.contracts = s.contracts.filter((x) => x !== c);
    log(s, `The ${name} contract is fulfilled. Well done!`, 'good');
    s.flags.contractDone = true;
    goalEvent(s, { kind: 'contract' });
  } else log(s, `Delivered ${t.toFixed(1)} t of ${name}; ${owed(c).toFixed(1)} t still to go.`, 'money');
  return null;
}

/** Begin converting the farm to organic: no mineral fertiliser from now on, premiums after conversion. */
export function startOrganic(s: GameState): string | null {
  if (s.organic) return 'The farm is already organic.';
  const locked = lockedReason(s, 'perk', 'organic');
  if (locked) return locked;
  s.organic = { since: s.hour };
  log(s, `Organic conversion has begun. After ${ORGANIC.conversionYears} years your crops and milk sell at organic prices.`, 'good');
  return null;
}

/** Go back to conventional farming. Conversion starts again from scratch if you return. */
export function stopOrganic(s: GameState): string | null {
  if (!s.organic) return 'The farm is not organic.';
  s.organic = null;
  log(s, 'The farm is conventional again.');
  return null;
}

export function takeLoan(s: GameState, amount: number): string | null {
  if (amount <= 0) return null;
  if (s.loan + amount > maxLoan(s)) return 'The bank will not lend you that much.';
  s.loan += amount;
  addMoney(s, amount, 'Loan');
  log(s, `Borrowed ${formatMoney(amount)}.`, 'money');
  return null;
}

export function repayLoan(s: GameState, amount: number): string | null {
  const a = Math.min(amount, s.loan);
  if (a <= 0) return null;
  if (s.money < a) return 'Not enough money.';
  s.loan -= a;
  // Paying early goes off the start loan first, so its instalments end sooner.
  s.startLoanLeft = Math.max(0, s.startLoanLeft - a);
  addMoney(s, -a, 'Loan');
  log(s, `Repaid ${formatMoney(a)} of your loan.`, 'money');
  return null;
}
