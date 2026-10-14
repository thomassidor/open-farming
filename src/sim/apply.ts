// Commands are data: every change a player can make to the game is a plain JSON `Command`, and
// `apply` is the one way it reaches the state (apart from the clock, `tickHour`). The same
// command could come from this tab's UI, a replay or, later, another player over the network,
// so `apply` checks everything itself and trusts nothing the sender worked out (see
// docs/multiplayer.md). Commands carry ids and choices only, never prices, quotes or routes.
import { BUILDINGS, COMMODITIES, CROPS, MACHINES, SPECIES, SPRAYS, SPREADS, TREE, WING_SIDES, type WingSide, type BuildingType, type Commodity, type CropId, type JobKind, type MachineType, type NodeId, type Species } from './data';
import {
  acceptContract,
  buildFence,
  buyAnimals,
  buyField,
  buyMachine,
  deliverContract,
  demolishBuilding,
  endFeedDeal,
  leaseField,
  moveBuilding,
  moveHerd,
  nameFarm,
  placeBuilding,
  placeHives,
  plantHedge,
  releaseField,
  removeHedge,
  repairMachine,
  repayLoan,
  sell,
  sellAnimals,
  sellMachine,
  setSowReminder,
  signFeedDeal,
  startFarm,
  startOrganic,
  stopOrganic,
  takeLoan,
} from './commands';
import { buildWing, wingsOf, type Pose } from './farmstead';
import { cancelQueuedJob, queueJob, startJob } from './jobs';
import { buyFuel } from './fuel';
import { learnNode } from './progress';
import { movePlan, planCrop, unplanCrop } from './planning';
import { MAX_RIVALS, addRivals, type RivalSeed } from './rivals';
import { catchFish } from './fishing';
import { nextId, type Farm, type FarmId, type FieldInfo, type GameState, type Herd, type JobOpts, type Trip, type World } from './state';

/** Where animals go: a fenced field or a building, by id. */
export type HerdLocation = Herd['location'];

/** Every player action, as data. Ids and choices only: `apply` works out prices, routes and places. */
export type Command =
  /** Begin the farm on a home field, optionally with `rivals` computer neighbours racing to `raceTarget`. */
  | { type: 'startFarm'; fieldId: string; rivals?: number; raceTarget?: number }
  | { type: 'buyField'; fieldId: string }
  | { type: 'leaseField'; fieldId: string }
  /** Sell an owned field or hand back a leased one. */
  | { type: 'releaseField'; fieldId: string }
  | { type: 'buildFence'; fieldId: string }
  /** Plant a shelterbelt round a field, or grub one out. */
  | { type: 'plantHedge'; fieldId: string }
  | { type: 'removeHedge'; fieldId: string }
  | { type: 'startJob'; fieldId: string; kind: JobKind; contractor: boolean; crop?: CropId | null; opts?: JobOpts }
  /** Queue field work for the farm's own machines; it starts once they (and the field) are free. */
  | { type: 'queueJob'; fieldId: string; kind: JobKind; crop?: CropId | null; opts?: JobOpts }
  | { type: 'cancelQueuedJob'; queueId: string }
  | { type: 'setSowReminder'; fieldId: string; crop: CropId; on: boolean }
  /** The crop plan: plan `crop` on a field, sown on day `day` (1-365) of game year `year`; move or remove a planned crop. */
  | { type: 'planCrop'; fieldId: string; crop: CropId; year: number; day: number }
  | { type: 'movePlan'; planId: string; fieldId: string; year: number; day: number }
  | { type: 'unplanCrop'; planId: string }
  | { type: 'buyMachine'; machine: MachineType }
  | { type: 'repairMachine'; machineId: string }
  | { type: 'sellMachine'; machineId: string }
  /** Put up a building centred at lon/lat on `fieldId`, turned `rotation` degrees. */
  | { type: 'placeBuilding'; building: BuildingType; fieldId: string; lon: number; lat: number; rotation: number }
  | { type: 'moveBuilding'; buildingId: string; fieldId: string; lon: number; lat: number; rotation: number }
  | { type: 'demolishBuilding'; buildingId: string }
  /** Build a wing of the farmhouse onto one side of its courtyard; the host works out where it stands. */
  | { type: 'buildWing'; wing: BuildingType; side: WingSide }
  | { type: 'buyAnimals'; species: Species; count: number; location: HerdLocation }
  | { type: 'sellAnimals'; herdId: string; count: number }
  | { type: 'moveHerd'; herdId: string; location: HerdLocation }
  /** Set a field's beehives at lon/lat on it. */
  | { type: 'placeHives'; herdId: string; lon: number; lat: number }
  /** Sell up to `tonnes` from storage. */
  | { type: 'sell'; commodity: Commodity; tonnes: number }
  | { type: 'acceptContract'; contractId: string }
  | { type: 'deliverContract'; contractId: string }
  | { type: 'startOrganic' }
  | { type: 'stopOrganic' }
  /** The feed contract: a merchant keeps the animals out in the fields topped up with feed. */
  | { type: 'signFeedDeal' }
  | { type: 'endFeedDeal' }
  | { type: 'takeLoan'; amount: number }
  | { type: 'repayLoan'; amount: number }
  /** Buy `litres` of diesel into the farm's tanks at today's price. */
  | { type: 'buyFuel'; litres: number }
  /** Spend know-how on a node of the farm book. */
  | { type: 'learnNode'; node: NodeId }
  | { type: 'catchFish' }
  /** Name the farm, once, after placing the farmhouse. */
  | { type: 'nameFarm'; name: string };

export type CommandType = Command['type'];

/**
 * What `apply` needs to know about the real world, which the sim has no geometry for: the region's
 * fields, roads and building footprints. The app builds it from the region (`geo/context.ts`) and
 * passes it in, so the sim never imports `geo/`. Every method is pure: same state, same answer.
 */
export interface ApplyContext {
  /** The region's facts about a field (area, soil, perimeter), or undefined if there is no such field. */
  fieldInfo(fieldId: string): FieldInfo | undefined;
  /** Where `farm`'s machines for a new job set off from and how long they drive, or null to start at the field. */
  planTrip(farm: Readonly<Farm>, fieldId: string, contractor: boolean): Trip | null;
  /**
   * Why a building of `farm`'s can't stand here, or null: the footprint must lie inside `fieldId`, a
   * field the farm owns, and clear of roads and of its other buildings (the one `moving`, if any, excepted).
   */
  placementError(farm: Readonly<Farm>, p: { building: BuildingType; fieldId: string; lon: number; lat: number; rotation: number; moving?: string }): string | null;
  /**
   * Where a wing on `side` of the farm's farmhouse would stand, or why it can't: it must lie inside
   * the farmhouse's field, clear of roads and of the farm's other buildings.
   */
  wingPlacement(farm: Readonly<Farm>, side: WingSide): Pose | string;
  /** Where the wing on `side` stands by a farmhouse at `house`. Pure geometry, for moving the farmhouse. */
  wingPose(house: Pose, side: WingSide): Pose;
  /**
   * The sides of a farmhouse at `house` with room for a wing, which are kept for wings. `moving` is
   * the farm's farmhouse when it is being moved, so neither it nor its wings are in the way.
   */
  wingRoom(farm: Readonly<Farm>, house: Pose, moving?: string): WingSide[];
  /** Whether lon/lat lies inside the field (on its real outline). */
  inField(fieldId: string, lon: number, lat: number): boolean;
  /** Whether the region has sea, where fish jump to be caught. */
  hasSea(): boolean;
  /** Homes and nearby prospects for `n` neighbours around a player's home field, fixed by the seed. */
  rivalSeeds(homeFieldId: string, n: number, seed: number): RivalSeed[];
}

const BAD = 'That action isn’t possible.';

const has = (table: object, key: unknown): boolean => typeof key === 'string' && Object.hasOwn(table, key);
const isId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 64;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isInt = (x: unknown): x is number => Number.isInteger(x);
const JOB_KINDS: Record<JobKind, true> = { plow: true, sow: true, harvest: true, mow: true, spread: true, spray: true, weed: true, water: true, feed: true };

function isLocation(loc: unknown): loc is HerdLocation {
  const l = loc as HerdLocation | null;
  return !!l && typeof l === 'object' && (l.kind === 'field' || l.kind === 'building') && isId(l.id);
}

function isJobOpts(o: unknown): o is JobOpts {
  if (o === undefined) return true;
  if (!o || typeof o !== 'object') return false;
  const { source, product, bale } = o as JobOpts;
  return (source === undefined || has(SPREADS, source)) && (product === undefined || has(SPRAYS, product)) && (bale === undefined || typeof bale === 'boolean');
}

/** Whether a command is well formed: known enums, ids that are strings, finite numbers. Says nothing about whether it's allowed. */
function wellFormed(c: Command): boolean {
  switch (c.type) {
    case 'startFarm':
      return isId(c.fieldId) && (c.rivals === undefined || (Number.isInteger(c.rivals) && c.rivals >= 0 && c.rivals <= MAX_RIVALS)) && (c.raceTarget === undefined || (isNum(c.raceTarget) && c.raceTarget > 0));
    case 'buyField':
    case 'leaseField':
    case 'releaseField':
    case 'buildFence':
    case 'plantHedge':
    case 'removeHedge':
      return isId(c.fieldId);
    case 'startJob':
      return isId(c.fieldId) && has(JOB_KINDS, c.kind) && typeof c.contractor === 'boolean' && (c.crop == null || has(CROPS, c.crop)) && isJobOpts(c.opts);
    case 'queueJob':
      return isId(c.fieldId) && has(JOB_KINDS, c.kind) && (c.crop == null || has(CROPS, c.crop)) && isJobOpts(c.opts);
    case 'cancelQueuedJob':
      return isId(c.queueId);
    case 'setSowReminder':
      return isId(c.fieldId) && has(CROPS, c.crop) && typeof c.on === 'boolean';
    case 'planCrop':
      return isId(c.fieldId) && has(CROPS, c.crop) && isInt(c.year) && isInt(c.day);
    case 'movePlan':
      return isId(c.planId) && isId(c.fieldId) && isInt(c.year) && isInt(c.day);
    case 'unplanCrop':
      return isId(c.planId);
    case 'buyMachine':
      return has(MACHINES, c.machine);
    case 'repairMachine':
    case 'sellMachine':
      return isId(c.machineId);
    case 'placeBuilding':
      return has(BUILDINGS, c.building) && isId(c.fieldId) && isNum(c.lon) && isNum(c.lat) && isNum(c.rotation);
    case 'moveBuilding':
      return isId(c.buildingId) && isId(c.fieldId) && isNum(c.lon) && isNum(c.lat) && isNum(c.rotation);
    case 'demolishBuilding':
      return isId(c.buildingId);
    case 'buildWing':
      return has(BUILDINGS, c.wing) && BUILDINGS[c.wing].kind === 'wing' && WING_SIDES.includes(c.side);
    case 'buyAnimals':
      return has(SPECIES, c.species) && isNum(c.count) && isLocation(c.location);
    case 'sellAnimals':
      return isId(c.herdId) && isNum(c.count);
    case 'moveHerd':
      return isId(c.herdId) && isLocation(c.location);
    case 'placeHives':
      return isId(c.herdId) && isNum(c.lon) && isNum(c.lat);
    case 'sell':
      return has(COMMODITIES, c.commodity) && isNum(c.tonnes);
    case 'acceptContract':
    case 'deliverContract':
      return isId(c.contractId);
    case 'startOrganic':
    case 'stopOrganic':
    case 'signFeedDeal':
    case 'endFeedDeal':
      return true;
    case 'takeLoan':
    case 'repayLoan':
      return isNum(c.amount);
    case 'buyFuel':
      return isNum(c.litres);
    case 'learnNode':
      return has(TREE, c.node);
    case 'catchFish':
      return true;
    case 'nameFarm':
      return typeof c.name === 'string' && c.name.length <= 200;
    default:
      return false;
  }
}

/**
 * Apply one player command to the game for farm `farmId`, any player's farm (`'p1'`, `'p2'`, …;
 * the computer neighbours aren't sent commands). Returns null when it was done, or a player-facing
 * reason when it was refused; a refused command changes nothing. Checks everything itself (shape,
 * ownership, money, placement geometry), because the sender may be anyone. A command changes only
 * its own farm, and the world through the land commands (who farms which field).
 */
export function apply(s: GameState, farmId: FarmId, cmd: Command, ctx: ApplyContext): string | null {
  const farm = Object.hasOwn(s.farms, farmId) ? s.farms[farmId] : undefined;
  if (!farm || farm.controller.kind !== 'human') return 'No such farm.';
  if (!cmd || typeof cmd !== 'object' || !wellFormed(cmd)) return BAD;
  if (cmd.type !== 'startFarm' && !farm.homeFieldId) return 'Choose your home field first.';
  const w: World = s.world;
  switch (cmd.type) {
    case 'startFarm': {
      if (farm.homeFieldId) return 'Your farm has already begun.';
      const home = ctx.fieldInfo(cmd.fieldId);
      if (!home) return 'No such field.';
      const err = startFarm(s, farm, home);
      if (!err && cmd.rivals) addRivals(s, ctx.rivalSeeds(home.id, cmd.rivals, w.seed), cmd.raceTarget);
      return err;
    }
    case 'buyField':
    case 'leaseField': {
      const info = ctx.fieldInfo(cmd.fieldId);
      if (!info) return 'No such field.';
      return cmd.type === 'buyField' ? buyField(s, farm, info) : leaseField(s, farm, info);
    }
    case 'releaseField':
      return releaseField(s, farm, cmd.fieldId);
    case 'buildFence':
      return buildFence(w, farm, cmd.fieldId);
    case 'plantHedge':
      return plantHedge(w, farm, cmd.fieldId);
    case 'removeHedge':
      return removeHedge(w, farm, cmd.fieldId);
    case 'startJob': {
      if (!farm.fields[cmd.fieldId]) return 'You do not own this field.';
      const trip = ctx.planTrip(farm, cmd.fieldId, cmd.contractor);
      return startJob(w, farm, cmd.fieldId, cmd.kind, cmd.contractor, cmd.crop ?? null, trip, cmd.opts ?? {});
    }
    case 'queueJob': {
      if (!farm.fields[cmd.fieldId]) return 'You do not own this field.';
      // The trip is worked out now: the sim has no roads to work it out when the job starts.
      const trip = ctx.planTrip(farm, cmd.fieldId, false);
      return queueJob(w, farm, cmd.fieldId, cmd.kind, cmd.crop ?? null, trip, cmd.opts ?? {});
    }
    case 'cancelQueuedJob':
      return cancelQueuedJob(w, farm, cmd.queueId);
    case 'setSowReminder':
      return setSowReminder(farm, cmd.fieldId, cmd.crop, cmd.on);
    case 'planCrop': {
      const { fieldId, crop, year, day } = cmd;
      // The id is only taken when the plan goes in, so a refusal leaves the farm's id counter alone.
      const id = `${farm.id}-pl${farm.nextId}`;
      const err = planCrop(w, farm, { fieldId, crop, year, day }, id);
      if (!err) nextId(farm, 'pl');
      return err;
    }
    case 'movePlan':
      return movePlan(w, farm, cmd.planId, { fieldId: cmd.fieldId, year: cmd.year, day: cmd.day });
    case 'unplanCrop':
      return unplanCrop(farm, cmd.planId);
    case 'buyMachine':
      return buyMachine(w, farm, cmd.machine);
    case 'repairMachine':
      return repairMachine(w, farm, cmd.machineId);
    case 'sellMachine':
      return sellMachine(w, farm, cmd.machineId);
    case 'placeBuilding': {
      const { building, fieldId, lon, lat, rotation } = cmd;
      const err = ctx.placementError(farm, { building, fieldId, lon, lat, rotation });
      if (err) return err;
      // A farmhouse keeps the sides of its courtyard that have room for wings.
      const slots = building === 'farmhouse' ? ctx.wingRoom(farm, { fieldId, lon, lat, rotation }) : undefined;
      return placeBuilding(w, farm, building, fieldId, lon, lat, rotation, slots);
    }
    case 'moveBuilding': {
      const { buildingId, fieldId, lon, lat, rotation } = cmd;
      const b = farm.buildings.find((x) => x.id === buildingId);
      if (!b) return 'No such building.';
      const err = ctx.placementError(farm, { building: b.type, fieldId, lon, lat, rotation, moving: b.id });
      if (err) return err;
      const house = { fieldId, lon, lat, rotation };
      const wings = b.type === 'farmhouse' ? Object.fromEntries(wingsOf(farm).map((x) => [x.wing!, ctx.wingPose(house, x.wing!)])) : {};
      const slots = b.type === 'farmhouse' ? ctx.wingRoom(farm, house, b.id) : undefined;
      return moveBuilding(w, farm, buildingId, fieldId, lon, lat, rotation, wings, slots);
    }
    case 'buildWing': {
      const pose = ctx.wingPlacement(farm, cmd.side);
      return typeof pose === 'string' ? pose : buildWing(w, farm, cmd.wing, cmd.side, pose);
    }
    case 'demolishBuilding':
      return demolishBuilding(w, farm, cmd.buildingId);
    case 'buyAnimals':
      return buyAnimals(w, farm, cmd.species, cmd.count, { kind: cmd.location.kind, id: cmd.location.id });
    case 'sellAnimals':
      return sellAnimals(w, farm, cmd.herdId, cmd.count);
    case 'moveHerd':
      return moveHerd(w, farm, cmd.herdId, { kind: cmd.location.kind, id: cmd.location.id });
    case 'placeHives': {
      const h = farm.herds.find((x) => x.id === cmd.herdId);
      if (h?.location.kind === 'field' && !ctx.inField(h.location.id, cmd.lon, cmd.lat)) return 'Set the hives down inside their field.';
      return placeHives(w, farm, cmd.herdId, cmd.lon, cmd.lat);
    }
    case 'sell':
      return sell(w, farm, cmd.commodity, cmd.tonnes);
    case 'acceptContract':
      return acceptContract(w, farm, cmd.contractId);
    case 'deliverContract':
      return deliverContract(w, farm, cmd.contractId);
    case 'startOrganic':
      return startOrganic(w, farm);
    case 'stopOrganic':
      return stopOrganic(w, farm);
    case 'signFeedDeal':
      return signFeedDeal(w, farm);
    case 'endFeedDeal':
      return endFeedDeal(w, farm);
    case 'takeLoan':
      return takeLoan(w, farm, cmd.amount);
    case 'repayLoan':
      return repayLoan(w, farm, cmd.amount);
    case 'buyFuel':
      return buyFuel(w, farm, cmd.litres);
    case 'learnNode':
      return learnNode(w, farm, cmd.node);
    case 'catchFish':
      return catchFish(w, farm, ctx.hasSea());
    case 'nameFarm':
      return nameFarm(s, farm, cmd.name);
    default: {
      const never: never = cmd;
      return never;
    }
  }
}
