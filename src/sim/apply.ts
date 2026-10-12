// Commands are data: every change a player can make to the game is a plain JSON `Command`, and
// `apply` is the one way it reaches the state (apart from the clock, `tickHour`). The same
// command could come from this tab's UI, a replay or, later, another player over the network,
// so `apply` checks everything itself and trusts nothing the sender worked out (see
// docs/multiplayer.md). Commands carry ids and choices only, never prices, quotes or routes.
import { BUILDINGS, COMMODITIES, CROPS, MACHINES, SPECIES, SPRAYS, SPREADS, TREE, type BuildingType, type Commodity, type CropId, type JobKind, type MachineType, type NodeId, type Species } from './data';
import {
  acceptContract,
  buildFence,
  buyAnimals,
  buyField,
  buyMachine,
  deliverContract,
  demolishBuilding,
  leaseField,
  moveBuilding,
  moveHerd,
  placeBuilding,
  releaseField,
  repairMachine,
  repayLoan,
  sell,
  sellAnimals,
  sellMachine,
  setSowReminder,
  startFarm,
  startOrganic,
  stopOrganic,
  takeLoan,
} from './commands';
import { startJob } from './jobs';
import { learnNode } from './progress';
import { MAX_RIVALS, addRivals, type RivalSeed } from './rivals';
import type { JobOpts } from './work';
import { PLAYER, type FarmId, type FieldInfo, type GameState, type Herd, type Trip } from './state';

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
  | { type: 'startJob'; fieldId: string; kind: JobKind; contractor: boolean; crop?: CropId | null; opts?: JobOpts }
  | { type: 'setSowReminder'; fieldId: string; crop: CropId; on: boolean }
  | { type: 'buyMachine'; machine: MachineType }
  | { type: 'repairMachine'; machineId: string }
  | { type: 'sellMachine'; machineId: string }
  /** Put up a building centred at lon/lat on `fieldId`, turned `rotation` degrees. */
  | { type: 'placeBuilding'; building: BuildingType; fieldId: string; lon: number; lat: number; rotation: number }
  | { type: 'moveBuilding'; buildingId: string; fieldId: string; lon: number; lat: number; rotation: number }
  | { type: 'demolishBuilding'; buildingId: string }
  | { type: 'buyAnimals'; species: Species; count: number; location: HerdLocation }
  | { type: 'sellAnimals'; herdId: string; count: number }
  | { type: 'moveHerd'; herdId: string; location: HerdLocation }
  /** Sell up to `tonnes` from storage. */
  | { type: 'sell'; commodity: Commodity; tonnes: number }
  | { type: 'acceptContract'; contractId: string }
  | { type: 'deliverContract'; contractId: string }
  | { type: 'startOrganic' }
  | { type: 'stopOrganic' }
  | { type: 'takeLoan'; amount: number }
  | { type: 'repayLoan'; amount: number }
  /** Spend know-how on a node of the farm book. */
  | { type: 'learnNode'; node: NodeId };

export type CommandType = Command['type'];

/**
 * What `apply` needs to know about the real world, which the sim has no geometry for: the region's
 * fields, roads and building footprints. The app builds it from the region (`geo/context.ts`) and
 * passes it in, so the sim never imports `geo/`. Every method is pure: same state, same answer.
 */
export interface ApplyContext {
  /** The region's facts about a field (area, soil, perimeter), or undefined if there is no such field. */
  fieldInfo(fieldId: string): FieldInfo | undefined;
  /** Where the machines for a new job set off from and how long they drive, or null to start at the field. */
  planTrip(s: Readonly<GameState>, fieldId: string, contractor: boolean): Trip | null;
  /**
   * Why a building can't stand here, or null: the footprint must lie inside `fieldId`, a field the
   * farm owns, and clear of roads and of the other buildings (the one `moving`, if any, excepted).
   */
  placementError(s: Readonly<GameState>, p: { building: BuildingType; fieldId: string; lon: number; lat: number; rotation: number; moving?: string }): string | null;
  /** Homes and nearby prospects for `n` neighbours around the player's home field, fixed by the seed. */
  rivalSeeds(homeFieldId: string, n: number, seed: number): RivalSeed[];
}

const BAD = 'That action isn’t possible.';

const has = (table: object, key: unknown): boolean => typeof key === 'string' && Object.hasOwn(table, key);
const isId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 64;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const JOB_KINDS: Record<JobKind, true> = { plow: true, sow: true, harvest: true, mow: true, spread: true, spray: true, weed: true };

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
      return isId(c.fieldId);
    case 'startJob':
      return isId(c.fieldId) && has(JOB_KINDS, c.kind) && typeof c.contractor === 'boolean' && (c.crop == null || has(CROPS, c.crop)) && isJobOpts(c.opts);
    case 'setSowReminder':
      return isId(c.fieldId) && has(CROPS, c.crop) && typeof c.on === 'boolean';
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
    case 'buyAnimals':
      return has(SPECIES, c.species) && isNum(c.count) && isLocation(c.location);
    case 'sellAnimals':
      return isId(c.herdId) && isNum(c.count);
    case 'moveHerd':
      return isId(c.herdId) && isLocation(c.location);
    case 'sell':
      return has(COMMODITIES, c.commodity) && isNum(c.tonnes);
    case 'acceptContract':
    case 'deliverContract':
      return isId(c.contractId);
    case 'startOrganic':
    case 'stopOrganic':
      return true;
    case 'takeLoan':
    case 'repayLoan':
      return isNum(c.amount);
    case 'learnNode':
      return has(TREE, c.node);
    default:
      return false;
  }
}

/**
 * Apply one player command to the game for farm `farmId`. Returns null when it was done, or a
 * player-facing reason when it was refused; a refused command changes nothing. Checks everything
 * itself (shape, ownership, money, placement geometry), because the sender may be anyone.
 */
export function apply(s: GameState, farmId: FarmId, cmd: Command, ctx: ApplyContext): string | null {
  if (farmId !== PLAYER) return 'No such farm.';
  if (!cmd || typeof cmd !== 'object' || !wellFormed(cmd)) return BAD;
  if (cmd.type !== 'startFarm' && !s.homeFieldId) return 'Choose your home field first.';
  switch (cmd.type) {
    case 'startFarm': {
      if (s.homeFieldId) return 'Your farm has already begun.';
      const home = ctx.fieldInfo(cmd.fieldId);
      if (!home) return 'No such field.';
      const err = startFarm(s, home);
      if (!err && cmd.rivals) addRivals(s, ctx.rivalSeeds(home.id, cmd.rivals, s.seed), cmd.raceTarget);
      return err;
    }
    case 'buyField':
    case 'leaseField': {
      const info = ctx.fieldInfo(cmd.fieldId);
      if (!info) return 'No such field.';
      return cmd.type === 'buyField' ? buyField(s, info) : leaseField(s, info);
    }
    case 'releaseField':
      return releaseField(s, cmd.fieldId);
    case 'buildFence':
      return buildFence(s, cmd.fieldId);
    case 'startJob': {
      if (!s.fields[cmd.fieldId]) return 'You do not own this field.';
      const trip = ctx.planTrip(s, cmd.fieldId, cmd.contractor);
      return startJob(s, cmd.fieldId, cmd.kind, cmd.contractor, cmd.crop ?? null, trip, cmd.opts ?? {});
    }
    case 'setSowReminder':
      return setSowReminder(s, cmd.fieldId, cmd.crop, cmd.on);
    case 'buyMachine':
      return buyMachine(s, cmd.machine);
    case 'repairMachine':
      return repairMachine(s, cmd.machineId);
    case 'sellMachine':
      return sellMachine(s, cmd.machineId);
    case 'placeBuilding': {
      const { building, fieldId, lon, lat, rotation } = cmd;
      return ctx.placementError(s, { building, fieldId, lon, lat, rotation }) ?? placeBuilding(s, building, fieldId, lon, lat, rotation);
    }
    case 'moveBuilding': {
      const { buildingId, fieldId, lon, lat, rotation } = cmd;
      const b = s.buildings.find((x) => x.id === buildingId);
      if (!b) return 'No such building.';
      return ctx.placementError(s, { building: b.type, fieldId, lon, lat, rotation, moving: b.id }) ?? moveBuilding(s, buildingId, fieldId, lon, lat, rotation);
    }
    case 'demolishBuilding':
      return demolishBuilding(s, cmd.buildingId);
    case 'buyAnimals':
      return buyAnimals(s, cmd.species, cmd.count, { kind: cmd.location.kind, id: cmd.location.id });
    case 'sellAnimals':
      return sellAnimals(s, cmd.herdId, cmd.count);
    case 'moveHerd':
      return moveHerd(s, cmd.herdId, { kind: cmd.location.kind, id: cmd.location.id });
    case 'sell':
      return sell(s, cmd.commodity, cmd.tonnes);
    case 'acceptContract':
      return acceptContract(s, cmd.contractId);
    case 'deliverContract':
      return deliverContract(s, cmd.contractId);
    case 'startOrganic':
      return startOrganic(s);
    case 'stopOrganic':
      return stopOrganic(s);
    case 'takeLoan':
      return takeLoan(s, cmd.amount);
    case 'repayLoan':
      return repayLoan(s, cmd.amount);
    case 'learnNode':
      return learnNode(s, cmd.node);
    default: {
      const never: never = cmd;
      return never;
    }
  }
}
