// Player actions. Each returns an error message, or null on success. Everything but the land
// commands works on one farm, `(w, farm)`; the computer neighbours use the land commands too.
import { BUILDINGS, COMMODITIES, ECONOMY, FEED, MACHINES, ORGANIC, SPECIES, type BuildingType, type WingSide, type Commodity, type CropId, type MachineType, type Species } from './data';
import { fuelCapacity } from './fuel';
import { addMoney, animalPrice, annualLease, fenceCost, formatMoney, landPrice, maxLoan, reduceLoan, resaleValue, sellCommodity, startBudget, storageCapacity, storageUsed } from './economy';
import { makeField } from './fields';
import { serviceCost, type Pose } from './farmstead';
import { animalUnits, grazersOn, herdsAt, mergeIntoHerd, spaceFor, waterCapacity, waterRoom } from './animals';
import { CONTRACT_DUE, offerContracts, owed } from './contracts';
import { goalEvent, rollGoals } from './goals';
import { MAX_FARM_NAME, fieldPrice, hedgeBlocker, hedgeCost, hedgeRemovalCost, locationError, machinePrice, machineSlots, relocateCost, tidyFarmName } from './rules';
import { lockedReason } from './progress';
import { fieldLabel } from './query';
import { dropFieldPlans } from './planning';
import { recordProduce } from './stats';
import { log, nextId, ownerOf, type Farm, type FieldInfo, type FieldState, type GameState, type Herd, type World } from './state';

// ---------- land ----------
// Fields change hands only here: `takeField` and `dropField` keep the farm's records and the
// world's `owners` in step, so a field always has exactly one farm (see `ownershipErrors`).
// These take the whole game, as they touch the world and may name another farm.

/** Why `farm` can't take on a field another farm has, or null. */
function landError(s: GameState, farm: Farm, fieldId: string): string | null {
  const owner = ownerOf(s, fieldId);
  return owner && owner !== farm ? `This field belongs to ${owner.name}.` : null;
}

function takeField(s: GameState, farm: Farm, info: FieldInfo, tenure: FieldState['tenure']) {
  farm.fields[info.id] = makeField(info, tenure);
  s.world.owners[info.id] = farm.id;
}

function dropField(s: GameState, farm: Farm, fieldId: string) {
  delete farm.fields[fieldId];
  if (farm.queue) farm.queue = farm.queue.filter((q) => q.fieldId !== fieldId);
  dropFieldPlans(farm, fieldId);
  delete s.world.owners[fieldId];
}

/**
 * Settle a farm on its home field: the savings and the bank's start loan buy it, and what is left
 * is the money to farm with. The field must fit the budget and be free. Every farm starts like
 * this, players' and neighbours', so the race is fair.
 */
export function settleFarm(s: GameState, farm: Farm, home: FieldInfo): string | null {
  const w = s.world;
  const price = landPrice(home.ha, home.soil);
  if (price > startBudget()) return `This field costs more than your budget of ${formatMoney(startBudget())}.`;
  const taken = landError(s, farm, home.id);
  if (taken) return taken;
  takeField(s, farm, home, 'owned');
  farm.homeFieldId = home.id;
  farm.money = 0;
  addMoney(w, farm, ECONOMY.startMoney, 'Starting capital');
  farm.loan = ECONOMY.startLoan;
  farm.startLoanLeft = ECONOMY.startLoan;
  addMoney(w, farm, ECONOMY.startLoan, 'Loan');
  addMoney(w, farm, -price, 'Home field');
  return null;
}

/** Begin a player's farm on its home field, with the first contract offers and goals. */
export function startFarm(s: GameState, farm: Farm, home: FieldInfo): string | null {
  const err = settleFarm(s, farm, home);
  if (err) return err;
  const w = s.world;
  log(w, farm, 'Welcome to your new farm! Place your farmhouse on your field to get started.', 'good');
  offerContracts(w, farm, CONTRACT_DUE.spring);
  rollGoals(w, farm);
  return null;
}

/** Name a player's farm, once, after its farmhouse stands. The name can't be one another farm in the game has. */
export function nameFarm(s: GameState, farm: Farm, raw: string): string | null {
  if (farm.named) return 'Your farm already has its name.';
  if (!farm.buildings.some((b) => b.type === 'farmhouse')) return 'Place your farmhouse first.';
  const name = tidyFarmName(raw);
  if (!name) return 'Give your farm a name.';
  if ([...name].length > MAX_FARM_NAME) return `Keep the name to ${MAX_FARM_NAME} letters or fewer.`;
  const taken = Object.values(s.farms).some((f) => f.id !== farm.id && f.name.toLocaleLowerCase('da') === name.toLocaleLowerCase('da'));
  if (taken) return `There is already a farm called ${name} nearby.`;
  farm.name = name;
  farm.named = true;
  log(s.world, farm, `The sign is up: welcome to ${name}.`, 'good');
  return null;
}

export function buyField(s: GameState, farm: Farm, info: FieldInfo): string | null {
  const w = s.world;
  const existing = farm.fields[info.id];
  if (existing?.tenure === 'owned') return 'You already own this field.';
  const taken = landError(s, farm, info.id);
  if (taken) return taken;
  const price = fieldPrice(w, farm, info);
  if (farm.money < price) return 'Not enough money.';
  addMoney(w, farm, -price, 'Land');
  if (existing) existing.tenure = 'owned';
  else takeField(s, farm, info, 'owned');
  log(w, farm, `Bought ${info.ha.toFixed(1)} ha of land.`, 'money');
  return null;
}

export function leaseField(s: GameState, farm: Farm, info: FieldInfo): string | null {
  if (farm.fields[info.id]) return 'You already farm this field.';
  const taken = landError(s, farm, info.id);
  if (taken) return taken;
  takeField(s, farm, info, 'leased');
  log(s.world, farm, `Leased ${info.ha.toFixed(1)} ha for ${formatMoney(annualLease(landPrice(info.ha, info.soil)))} a year.`, 'money');
  return null;
}

/** Sell an owned field or hand back a leased one. */
export function releaseField(s: GameState, farm: Farm, fieldId: string): string | null {
  const w = s.world;
  const f = farm.fields[fieldId];
  if (!f) return 'Not your field.';
  if (fieldId === farm.homeFieldId) return 'You cannot sell your home field.';
  if (f.jobId) return 'Wait for the current work to finish.';
  if (farm.buildings.some((b) => b.fieldId === fieldId)) return 'Remove the troughs and buildings first.';
  if (herdsAt(farm, 'field', fieldId).length) return 'Move the animals first.';
  if (f.tenure === 'owned') {
    addMoney(w, farm, f.value * ECONOMY.sellFieldFactor, 'Land');
    log(w, farm, `Sold ${f.ha.toFixed(1)} ha of land.`, 'money');
  } else log(w, farm, `Lease ended on ${f.ha.toFixed(1)} ha.`);
  dropField(s, farm, fieldId);
  return null;
}

// ---------- the farm ----------

export function buildFence(w: World, farm: Farm, fieldId: string): string | null {
  const f = farm.fields[fieldId];
  if (!f) return 'Not your field.';
  if (f.fenced) return 'Already fenced.';
  const cost = fenceCost(f.perimeterM);
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Fencing');
  f.fenced = true;
  log(w, farm, `Put up ${Math.round(f.perimeterM)} m of fence.`);
  farm.flags.fenced = true;
  return null;
}

/** Plant a shelterbelt round a field. It grows over a few years (`HEDGE`). */
export function plantHedge(w: World, farm: Farm, fieldId: string): string | null {
  const f = farm.fields[fieldId];
  if (!f) return 'Not your field.';
  const blocked = hedgeBlocker(w, farm, f);
  if (blocked) return blocked;
  const cost = hedgeCost(f);
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Hedges');
  f.hedge = 0;
  log(w, farm, `Planted ${Math.round(f.perimeterM)} m of shelterbelt. It will take a few years to grow.`, 'good', fieldId);
  return null;
}

/** Grub out a field's shelterbelt. */
export function removeHedge(w: World, farm: Farm, fieldId: string): string | null {
  const f = farm.fields[fieldId];
  if (!f) return 'Not your field.';
  if (f.hedge === null) return 'There is no shelterbelt here.';
  const cost = hedgeRemovalCost(f);
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Hedges');
  f.hedge = null;
  log(w, farm, 'Grubbed out the shelterbelt.', 'info', fieldId);
  return null;
}

export function buyMachine(w: World, farm: Farm, type: MachineType): string | null {
  const def = MACHINES[type];
  const price = machinePrice(w, farm, type);
  const locked = lockedReason(farm, 'machine', type);
  if (locked) return locked;
  if (farm.machines.length >= machineSlots(farm)) return 'No room — build a machine shed.';
  if (farm.money < price) return 'Not enough money.';
  addMoney(w, farm, -price, 'Machinery');
  farm.machines.push({ id: nextId(farm, 'm'), type, boughtFor: price, jobId: null, hours: 0, condition: 1 });
  log(w, farm, `Bought a ${def.name.toLowerCase()}.`, 'money');
  return null;
}

/** Service a machine back to full condition. */
export function repairMachine(w: World, farm: Farm, id: string): string | null {
  const m = farm.machines.find((x) => x.id === id);
  if (!m) return 'No such machine.';
  if (m.jobId) return 'The machine is working.';
  if (m.condition > 0.995) return 'It is in perfect condition.';
  const cost = serviceCost(farm, m);
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Repairs');
  m.condition = 1;
  log(w, farm, `Your ${MACHINES[m.type].name.toLowerCase()} has been serviced.`);
  return null;
}

export function sellMachine(w: World, farm: Farm, id: string): string | null {
  const i = farm.machines.findIndex((m) => m.id === id);
  if (i < 0) return 'No such machine.';
  if (farm.machines[i].jobId) return 'The machine is working.';
  const m = farm.machines.splice(i, 1)[0];
  addMoney(w, farm, resaleValue(m), 'Machinery');
  log(w, farm, `Sold a ${MACHINES[m.type].name.toLowerCase()}.`, 'money');
  return null;
}

export function placeBuilding(
  w: World,
  farm: Farm,
  type: BuildingType,
  fieldId: string,
  lon: number,
  lat: number,
  rotation: number,
  slots?: WingSide[],
): string | null {
  const f = farm.fields[fieldId];
  const def = BUILDINGS[type];
  if (def.kind === 'wing') return 'Wings are built onto the farmhouse.';
  if (!f || (f.tenure !== 'owned' && def.kind !== 'water')) return 'You can only build on land you own.';
  if (f.jobId) return 'Wait for the field work to finish.';
  const locked = lockedReason(farm, 'building', type);
  if (locked) return locked;
  if (def.retired) return `A ${def.name.toLowerCase()} can't be built any more.`;
  if (def.supplies && farm.buildings.some((b) => b.fieldId === fieldId && b.type === type)) return 'There is already a well on this field.';
  if (type === 'farmhouse' && farm.buildings.some((b) => b.type === 'farmhouse')) return 'You already have a farmhouse.';
  if (type !== 'farmhouse' && !farm.buildings.some((b) => b.type === 'farmhouse')) return 'Place your farmhouse first.';
  if (farm.money < def.price) return 'Not enough money.';
  addMoney(w, farm, -def.price, 'Buildings');
  // A new trough is filled from the yard tap when it's put up.
  farm.buildings.push({ id: nextId(farm, 'b'), type, fieldId, lon, lat, rotation, ...(type === 'farmhouse' && slots ? { slots } : {}), ...(def.lasts ? { fill: 1 } : {}) });
  log(w, farm, def.kind === 'water' ? `${WATER_BUILT[type] ?? 'Put up a water trough'} for the animals.` : `Built a ${def.name.toLowerCase()}.`, 'good', def.kind === 'water' ? fieldId : undefined);
  // The farmhouse comes with its yard tank full, so the first ploughing needn't buy diesel on the spot.
  if (type === 'farmhouse') {
    farm.fuel = Math.max(farm.fuel, def.fuel ?? 0);
    log(w, farm, `The yard tank holds ${farm.fuel.toLocaleString('da-DK')} L of diesel for your machines.`);
  }
  return null;
}

const WATER_BUILT: Partial<Record<BuildingType, string>> = { pond: 'Dug a pond', well: 'Drilled a well' };
const WATER_REMOVED: Partial<Record<BuildingType, string>> = { pond: 'Filled in the pond', well: 'Capped the well' };

export function demolishBuilding(w: World, farm: Farm, id: string): string | null {
  const b = farm.buildings.find((x) => x.id === id);
  if (!b) return 'No such building.';
  if (b.type === 'farmhouse') return 'You cannot demolish your farmhouse.';
  if (herdsAt(farm, 'building', id).length) return 'Move the animals out first.';
  const def = BUILDINGS[b.type];
  if (def.water && waterCapacity(farm, b.fieldId) - def.water < animalUnits(grazersOn(farm, b.fieldId)) - 1e-9) return 'The animals on this field need it: move some of them first.';
  if (farm.machines.length > machineSlots(farm) - def.machineSlots) return 'Sell some machines first — they would have nowhere to go.';
  if (storageUsed(farm) > storageCapacity(farm) - def.storage + 1e-6) return 'Sell some produce first — it would have nowhere to go.';
  if (def.fuel && farm.fuel > fuelCapacity(farm) - def.fuel + 1e-6) return `Use some diesel first: the other tanks hold only ${(fuelCapacity(farm) - def.fuel).toLocaleString('da-DK')} L.`;
  farm.buildings = farm.buildings.filter((x) => x.id !== id);
  addMoney(w, farm, BUILDINGS[b.type].price * ECONOMY.demolishRefund, 'Buildings');
  log(w, farm, def.kind === 'water' ? `${WATER_REMOVED[b.type] ?? 'Took away a water trough'}.` : `Demolished a ${def.name.toLowerCase()}.`);
  return null;
}

/** Turn a reminder to sow `crop` on a field on or off. It fires when the crop's sowing window opens. */
export function setSowReminder(farm: Farm, fieldId: string, crop: CropId, on: boolean): string | null {
  if (!farm.fields[fieldId]) return 'You do not farm this field.';
  farm.reminders = farm.reminders.filter((r) => r.fieldId !== fieldId);
  if (on) farm.reminders.push({ fieldId, crop });
  return null;
}

/**
 * Move a building to a new spot. Animals and machines inside move with it, and the farmhouse's
 * wings with the farmhouse, to `wings` (where the geo layer says they stand by the moved house).
 */
export function moveBuilding(
  w: World,
  farm: Farm,
  id: string,
  fieldId: string,
  lon: number,
  lat: number,
  rotation: number,
  wings: Partial<Record<WingSide, Pose>> = {},
  slots?: WingSide[],
): string | null {
  const b = farm.buildings.find((x) => x.id === id);
  if (!b) return 'No such building.';
  const def = BUILDINGS[b.type];
  if (def.movable === false) return `A ${def.name.toLowerCase()} can't be moved.`;
  if (b.wing) return 'Wings move with the farmhouse.';
  const moved = b.type === 'farmhouse' ? farm.buildings.filter((x) => x.wing) : [];
  if (moved.some((x) => !wings[x.wing!])) return 'The wings would have nowhere to go.';
  const f = farm.fields[fieldId];
  if (!f || (f.tenure !== 'owned' && def.kind !== 'water')) return 'You can only build on land you own.';
  if (f.jobId) return 'Wait for the field work to finish.';
  const cost = relocateCost(b.type);
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Buildings');
  Object.assign(b, { fieldId, lon, lat, rotation });
  for (const x of moved) Object.assign(x, wings[x.wing!]);
  // A moved farmhouse keeps the sides that have room where it now stands, and always its wings' sides.
  if (b.type === 'farmhouse' && slots) b.slots = [...new Set([...slots, ...moved.map((x) => x.wing!)])].sort();
  log(w, farm, `Moved the ${BUILDINGS[b.type].name.toLowerCase()}.`);
  return null;
}

export function buyAnimals(w: World, farm: Farm, sp: Species, count: number, loc: Herd['location']): string | null {
  count = Math.floor(count);
  if (!(count > 0)) return null;
  const locked = lockedReason(farm, 'species', sp);
  if (locked) return locked;
  const err = locationError(farm, sp, loc);
  if (err) return err;
  if (loc.kind === 'field' && waterRoom(farm, sp, loc.id) < count) return 'Not enough water for that many — add another trough.';
  if (spaceFor(farm, sp, loc) < count) return 'Not enough room for that many.';
  const cost = animalPrice(w, sp, 'buy') * count;
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Livestock');
  const existing = farm.herds.find((h) => h.species === sp && h.location.kind === loc.kind && h.location.id === loc.id);
  if (existing) mergeIntoHerd(existing, count, 1);
  else farm.herds.push({ id: nextId(farm, 'h'), species: sp, count, health: 1, location: loc, birthAcc: 0 });
  log(w, farm, `Bought ${count} ${count === 1 ? SPECIES[sp].name.toLowerCase() : SPECIES[sp].plural.toLowerCase()}.`, 'money');
  farm.flags.animals = true;
  return null;
}

export function sellAnimals(w: World, farm: Farm, herdId: string, count: number): string | null {
  const h = farm.herds.find((x) => x.id === herdId);
  if (!h) return 'No such herd.';
  const n = Math.min(Math.floor(count), h.count);
  if (!(n > 0)) return null;
  addMoney(w, farm, animalPrice(w, h.species, 'sell') * n * (0.6 + 0.4 * h.health), 'Livestock');
  recordProduce(w, farm, 'Animals sold', n);
  h.count -= n;
  if (h.count <= 0) {
    // Calves go with their mothers, sold young at a lower price.
    if (h.calves) addMoney(w, farm, h.calves * SPECIES[h.species].weaners!.price * 0.6 * w.livestockDrift, 'Livestock');
    farm.herds = farm.herds.filter((x) => x !== h);
  }
  log(w, farm, `Sold ${n} ${n === 1 ? SPECIES[h.species].name.toLowerCase() : SPECIES[h.species].plural.toLowerCase()}.`, 'money');
  return null;
}

export function moveHerd(w: World, farm: Farm, herdId: string, loc: Herd['location']): string | null {
  const h = farm.herds.find((x) => x.id === herdId);
  if (!h) return 'No such herd.';
  const err = locationError(farm, h.species, loc);
  if (err) return err;
  if (loc.kind === 'field' && waterRoom(farm, h.species, loc.id) < h.count) return 'Not enough water there for them all — add another trough.';
  if (spaceFor(farm, h.species, loc) < h.count) return 'Not enough room there.';
  const target = farm.herds.find((x) => x !== h && x.species === h.species && x.location.kind === loc.kind && x.location.id === loc.id);
  if (target) {
    mergeIntoHerd(target, h.count, h.health, h.calves);
    farm.herds = farm.herds.filter((x) => x !== h);
  } else {
    h.location = loc;
    delete h.spot; // its spot was on the old field
  }
  log(w, farm, `Moved ${SPECIES[h.species].plural.toLowerCase()}.`);
  return null;
}

/** Set beehives at a spot on their field. `apply` has checked the spot lies inside the field. */
export function placeHives(w: World, farm: Farm, herdId: string, lon: number, lat: number): string | null {
  const h = farm.herds.find((x) => x.id === herdId);
  if (!h) return 'No such hives.';
  if (h.species !== 'bees' || h.location.kind !== 'field') return 'Only beehives out on a field can be set down.';
  h.spot = [lon, lat];
  log(w, farm, `Moved the ${h.count === 1 ? 'beehive' : 'beehives'} on field ${fieldLabel(h.location.id)}.`, 'info', h.location.id);
  return null;
}

export function sell(w: World, farm: Farm, c: Commodity, tonnes: number): string | null {
  const income = sellCommodity(w, farm, c, tonnes);
  if (income <= 0) return 'Nothing to sell.';
  log(w, farm, `Sold ${tonnes.toFixed(1)} t for ${formatMoney(income)}.`, 'money');
  farm.flags.sold = true;
  return null;
}

/** Sign a contract on offer. */
export function acceptContract(w: World, farm: Farm, id: string): string | null {
  const c = farm.contracts.find((x) => x.id === id);
  if (!c) return 'That offer is no longer open.';
  if (c.accepted) return 'You have already signed this contract.';
  const locked = lockedReason(farm, 'perk', 'contracts');
  if (locked) return locked;
  c.accepted = true;
  log(w, farm, `Signed a contract for ${c.tonnes} t of ${COMMODITIES[c.commodity].name.toLowerCase()} at ${formatMoney(c.pricePerT)}/t.`, 'money');
  farm.flags.contract = true;
  return null;
}

/** Deliver what you can from storage towards a signed contract. */
export function deliverContract(w: World, farm: Farm, id: string): string | null {
  const c = farm.contracts.find((x) => x.id === id && x.accepted);
  if (!c) return 'No such contract.';
  const t = Math.min(owed(c), farm.storage[c.commodity]);
  if (t <= 0.05) return 'Nothing in store to deliver.';
  farm.storage[c.commodity] -= t;
  c.delivered += t;
  // The price is for a standard sample: premium grain earns more, feed grade less, as at the market.
  addMoney(w, farm, t * c.pricePerT * (farm.quality[c.commodity] ?? 1), 'Contracts');
  const name = COMMODITIES[c.commodity].name.toLowerCase();
  if (owed(c) <= 0.05) {
    farm.contracts = farm.contracts.filter((x) => x !== c);
    log(w, farm, `The ${name} contract is fulfilled. Well done!`, 'good');
    farm.flags.contractDone = true;
    goalEvent(w, farm, { kind: 'contract' });
  } else log(w, farm, `Delivered ${t.toFixed(1)} t of ${name}; ${owed(c).toFixed(1)} t still to go.`, 'money');
  return null;
}

/** Begin converting the farm to organic: no mineral fertiliser from now on, premiums after conversion. */
export function startOrganic(w: World, farm: Farm): string | null {
  if (farm.organic) return 'The farm is already organic.';
  const locked = lockedReason(farm, 'perk', 'organic');
  if (locked) return locked;
  farm.organic = { since: w.hour };
  log(w, farm, `Organic conversion has begun. After ${ORGANIC.conversionYears} years your crops and milk sell at organic prices.`, 'good');
  return null;
}

/** Go back to conventional farming. Conversion starts again from scratch if you return. */
export function stopOrganic(w: World, farm: Farm): string | null {
  if (!farm.organic) return 'The farm is not organic.';
  farm.organic = null;
  log(w, farm, 'The farm is conventional again.');
  return null;
}

/** Sign the feed contract: from now on a merchant keeps every field's feed topped up, for a monthly fee. */
export function signFeedDeal(w: World, farm: Farm): string | null {
  if (farm.feedDeal) return 'You already have a feed contract.';
  const locked = lockedReason(farm, 'perk', 'feedContract');
  if (locked) return locked;
  if (farm.money < FEED.dealMonthly) return 'Not enough money.';
  farm.feedDeal = { since: w.hour };
  log(w, farm, `Signed a feed contract: the merchant keeps the animals in your fields fed, for ${formatMoney(FEED.dealMonthly)} a month and the feed.`, 'good');
  return null;
}

export function endFeedDeal(w: World, farm: Farm): string | null {
  if (!farm.feedDeal) return 'You have no feed contract.';
  delete farm.feedDeal;
  log(w, farm, 'Ended the feed contract. Bring feed out to the animals yourself from now on.');
  return null;
}

export function takeLoan(w: World, farm: Farm, amount: number): string | null {
  if (amount <= 0) return null;
  if (farm.loan + amount > maxLoan(farm)) return 'The bank will not lend you that much.';
  farm.loan += amount;
  addMoney(w, farm, amount, 'Loan');
  log(w, farm, `Borrowed ${formatMoney(amount)}.`, 'money');
  return null;
}

export function repayLoan(w: World, farm: Farm, amount: number): string | null {
  const a = Math.min(amount, farm.loan);
  if (a <= 0) return null;
  if (farm.money < a) return 'Not enough money.';
  reduceLoan(farm, a);
  addMoney(w, farm, -a, 'Loan');
  log(w, farm, `Repaid ${formatMoney(a)} of your loan.`, 'money');
  return null;
}
