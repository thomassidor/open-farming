import type { BuildingType, WingSide, Commodity, CropId, Difficulty, GameFlag, JobKind, MachineType, NodeId, Species, SpreadSource, SprayProduct, Tuning } from './data';
import { streamSeed } from './rng';
import { COMMODITIES, DIFFICULTY } from './data';

export type { SpreadSource } from './data';

/**
 * The save format. Bump it only for a change that breaks older saves (a re-baked region, a renamed or
 * re-meant field), at most once per release (a test checks against `save/released.json`), and raise
 * `OLDEST_SAVE_VERSION` with it. New fields need no bump: a save fills in what it lacks from a new game.
 */
export const SAVE_VERSION = 1;

/** The oldest save format that still opens. */
export const OLDEST_SAVE_VERSION = 1;

/** A weekly snapshot of the farm's money. */
export interface FinanceSample {
  hour: number;
  cash: number;
  worth: number;
}

export interface FinanceHistory {
  /** One sample a week, for two years. */
  weekly: FinanceSample[];
  /** Income/expense by `monthIndex` and category, for two years. */
  months: Record<number, Record<string, number>>;
}

/** What a farm's animals made, by kind, each in its own unit (see `PRODUCE_UNITS` in `stats.ts`). */
export type ProduceKind = 'Milk' | 'Goat milk' | 'Eggs' | 'Wool' | 'Honey' | 'Young sold' | 'Animals sold';

/** A year's crops off one farm: what was harvested from how much land. */
export interface CropYear {
  /** Hectares harvested (each cut of grass counts its area again). */
  ha: number;
  tonnes: number;
  /** Tonnes times quality, for an average grade. */
  qualityT: number;
  /** Cuts of grass taken (mown crops only). */
  cuts?: number;
}

/** One calendar year of a farm's statistics. */
export interface YearStats {
  crops: Partial<Record<CropId, CropYear>>;
  /** The harvests taken off each field this year, in order. */
  fields: Record<string, { crop: CropId; tPerHa: number }[]>;
  produce: Partial<Record<ProduceKind, number>>;
}

/** A monthly snapshot of the farm's size and worth, kept for the farm's whole life. */
export interface StatSample {
  hour: number;
  worth: number;
  cash: number;
  /** Hectares farmed, owned and leased. */
  ha: number;
  /** Hectares owned. */
  owned: number;
  /** Head of each species (hives for bees). */
  animals: Partial<Record<Species, number>>;
  machines: number;
  buildings: number;
}

/** Statistics for the Farm stats panel: small, and kept for good. */
export interface FarmStats {
  /** By calendar year. */
  years: Record<number, YearStats>;
  /** One sample on the first of every month. */
  monthly: StatSample[];
}

/** Static facts about a real field, supplied by the geo layer. */
export interface FieldInfo {
  id: string;
  ha: number;
  soil: number;
  perimeterM: number;
  realCrop: string;
  /** Natural water (a pond or lake) lies on or touches the field, so animals there can drink. */
  water?: boolean;
}

export type FieldStatus = 'stubble' | 'plowed' | 'growing' | 'ripe' | 'grass';

export interface FieldState {
  id: string;
  tenure: 'owned' | 'leased';
  ha: number;
  soil: number;
  perimeterM: number;
  /** Purchase value, used for selling and lease. */
  value: number;
  fenced: boolean;
  /** Natural water on the field, from the region (`FieldInfo.water`): animals here need no trough. */
  naturalWater: boolean;
  /** A shelterbelt round the field: how grown it is (0 just planted, 1 full grown), or null for none. */
  hedge: number | null;
  status: FieldStatus;
  crop: CropId | null;
  /** 0..1 progress to ripeness (or grass biomass for pastures). */
  growth: number;
  /** 0..1 multiplier from weather/neglect. */
  health: number;
  /** Multiplier set at sowing time (window, prior ploughing). */
  sowFactor: number;
  /** Multiplier set at sowing time from what grew here before (see `rotationFactor`). */
  rotation: number;
  /** Soil fertility (nitrogen), 0..N_MAX. Harvests take it out; clover, catch crops, manure and fertiliser put it back. */
  nitrogen: number;
  /** The last few crops that occupied the field, oldest first. */
  history: CropId[];
  /** Days the crop has been ripe and not harvested. */
  ripeDays: number;
  /** Soil lime, 0 (sour) to 1. Rain and fertiliser take it away; liming puts it back. */
  lime: number;
  /** Weeds, insect pests and fungal disease on the growing crop, each 0..1 (see `protection.ts`). */
  weeds: number;
  pests: number;
  disease: number;
  /** Share of this crop's yield lost to them so far (0..`PRESSURE.maxDamage`); spraying stops it growing, but can't win it back. */
  damage: number;
  jobId: string | null;
  /** Feed carted out for the animals here, tonnes by commodity (see `provisions.ts`). */
  feed?: Partial<Record<Commodity, number>>;
}

export interface Job {
  id: string;
  fieldId: string;
  kind: JobKind;
  crop: CropId | null;
  contractor: boolean;
  machineIds: string[];
  /** 0..1 */
  progress: number;
  /** Progress per working hour. */
  rate: number;
  sprite: 'tractor' | 'combine';
  /** Spreading: what is spread. */
  source?: SpreadSource;
  /** Spraying: which product. */
  product?: SprayProduct;
  /** Cereal harvest: bale the straw too. */
  bale?: boolean;
  /** Feed delivery: what is loaded, tonnes by commodity, taken from storage or bought when the job starts. */
  load?: Partial<Record<Commodity, number>>;
  /** The implement's working width in metres: the lane spacing of its route on the map. */
  width: number;
  /** Where the machines set off from (lon/lat), or null if they start at the field. */
  from: [number, number] | null;
  /** Hours of driving from `from` to the field. */
  travelTotal: number;
  /** Driving still to do; below `travelTotal` once the machines have set off. */
  travelH: number;
  /** The game hour the job was ordered in. Machines set off from the next hour, so a job never starts mid-hour. */
  createdHour: number;
  /** A booked-up contractor can't start before this hour. */
  startAfter?: number;
  /** A broken-down machine is being repaired until this hour. */
  brokenUntil?: number;
  /** The hour of the day work stops, if not `WORK_END`: a farmhand keeps your own machines going longer. */
  workUntil?: number;
}

/** Extra choices for some jobs: what to spread or spray, and whether to bale the straw behind the combine. */
export interface JobOpts {
  source?: SpreadSource;
  product?: SprayProduct;
  bale?: boolean;
}

/**
 * Field work waiting for the farm's own machines, or for the field to be free (sowing after the
 * ploughing). It starts by itself as soon as it can; see `startQueued` in `jobs.ts`.
 */
export interface QueuedJob {
  id: string;
  fieldId: string;
  kind: JobKind;
  crop: CropId | null;
  opts: JobOpts;
  /** The road trip, worked out when queued (the sim has no roads to work it out when the job starts). */
  trip: Trip | null;
  /** The game hour it was queued in. */
  hour: number;
}

export interface Machine {
  id: string;
  type: MachineType;
  boughtFor: number;
  jobId: string | null;
  /** Working hours so far. */
  hours: number;
  /** 1 when new; wear makes worn machines slower, and below `WEAR.breakdownBelow` they may break down. */
  condition: number;
}

export interface Herd {
  id: string;
  species: Species;
  count: number;
  health: number;
  location: { kind: 'field' | 'building'; id: string };
  /** Fractional births accumulated (pigs). */
  birthAcc: number;
  /** Beef calves at foot, born in April and sold as weaners in October. */
  calves?: number;
  /** Beehives: how well the bees have foraged this summer (0..1), for the August honey. */
  forage?: number;
  /** Beehives: where on their field the player set them (lon, lat), or unset to let them stand anywhere. */
  spot?: [number, number];
}

export interface Building {
  id: string;
  type: BuildingType;
  fieldId: string;
  /** Centre lon/lat and rotation (degrees, anti-clockwise from east-west alignment). */
  lon: number;
  lat: number;
  rotation: number;
  /** A wing of the farmhouse: the side of the courtyard it stands on. It moves with the farmhouse. */
  wing?: WingSide;
  /** A trough: how full it is (0..1); unset counts as full. */
  fill?: number;
  /** The farmhouse: the sides of its courtyard kept for wings, those with room for one where it stands. */
  slots?: WingSide[];
}

export type Weather = 'sun' | 'cloud' | 'rain' | 'storm' | 'snow' | 'frost';

export interface LogEntry {
  t: number;
  msg: string;
  kind: 'info' | 'good' | 'warn' | 'money' | 'reminder' | 'celebrate';
  /** The field the entry is about, so the UI can offer to open it. */
  fieldId?: string;
  /** For 'celebrate' entries: a new farm level, a node learned in the farm book, or a milestone. */
  celebrate?: { kind: 'level' | 'node' | 'milestone'; id: string };
}

/** The farm's progression (see `progress.ts`). */
export interface Progress {
  /** Know-how to spend in the farm book. */
  points: number;
  /** Know-how earned over the whole game; sets the farm level. */
  earned: number;
  level: number;
  /** Farm book nodes learned, by id. */
  learned: NodeId[];
  /** Milestones reached, by id. */
  milestones: Record<string, true>;
  /** Tonnes harvested over the whole game. */
  harvestedT: number;
}

/** A buyer's fixed price for a quantity delivered by a date. */
export interface Contract {
  id: string;
  commodity: Commodity;
  tonnes: number;
  delivered: number;
  pricePerT: number;
  /** Game hour the offer lapses if not accepted. */
  offeredUntil: number;
  /** Game hour by which everything must be delivered. */
  deliverBy: number;
  accepted: boolean;
}

/** One of the year's goals. */
export interface Goal {
  id: string;
  kind: 'harvest' | 'breakCrop' | 'catchCrop' | 'fertility' | 'contract' | 'profit' | 'herd' | 'land';
  text: string;
  target: number;
  progress: number;
  reward: number;
  done: boolean;
}

/** A short-lived offer from an event: cheaper land or machines, or a buyer paying over market. */
export interface Offer {
  id: string;
  kind: 'land' | 'machines' | 'buyer';
  /** Game hour the offer ends. */
  until: number;
  discount?: number;
  commodity?: Commodity;
  premium?: number;
}

/** "Tell me when it's time to sow this crop on this field." */
export interface Reminder {
  fieldId: string;
  crop: CropId;
}

/** A crop planned for a field in the crop plan: sown on day `day` (1-365) of game year `year`. See `planning.ts`. */
export interface PlannedCrop {
  id: string;
  fieldId: string;
  crop: CropId;
  year: number;
  day: number;
  /** Notices already sent for it, so each is sent once: plough ahead, sow now, the window missed. */
  told?: PlanNotice[];
}

export type PlanNotice = 'plough' | 'sow' | 'missed';

/** How a neighbour runs their farm: how much cash they keep back, and how readily they borrow and expand. */
export type Temper = 'careful' | 'steady' | 'bold';

/** Field work a neighbour has ordered, finishing at `doneHour`. Sowing is paid when ordered, a harvest when it comes in. */
export interface RivalWork {
  kind: 'sow' | 'harvest';
  crop: CropId | null;
  doneHour: number;
}

/** Which farm: `'p1'`, `'p2'` … for players, `'r1'` … for computer neighbours. */
export type FarmId = string;
/** The farm a single-player game is played as, and the default for this browser's `me`. */
export const PLAYER: FarmId = 'p1';

/** Players' farms take colours after the neighbours' in the map's farm palette (neighbours use 0–3). */
export const PLAYER_COLOURS_FROM = 4;

/** Where a job's machines set off from (lon, lat) and how many game hours they drive to the field. */
export interface Trip {
  from: [number, number];
  hours: number;
}

/** Who runs a farm: a person sending commands, or the game (see `rivals.ts`). */
export type Controller =
  | { kind: 'human' }
  | {
      kind: 'npc';
      temper: Temper;
      /** Nearby fields this farm may buy or lease, nearest first. Chosen by the geo layer at farm start. */
      prospects: FieldInfo[];
      /** Field work ordered, by field id. */
      work: Record<string, RivalWork>;
    };

/** A computer-run neighbour's controller. */
export type NpcController = Extract<Controller, { kind: 'npc' }>;

/** The race to a net worth. `winner` is the id of the farm that got there first. */
export interface Race {
  target: number;
  winner: FarmId | null;
  wonAt: number | null;
}

/**
 * What every farm shares: the clock, the region, the weather, the market, who farms which field,
 * and the race. Only `tickHour` changes it, apart from field owners, which change hands through
 * the land commands (`commands.ts`).
 */
export interface World {
  /** Hours since the start date. */
  hour: number;
  regionId: string;
  difficulty: Difficulty;
  seed: number;
  /** The world's random stream: weather and market only (see `rng.ts`). */
  rng: number;
  weather: { kind: Weather; temp: number; dryDays: number; /** 0 (dust dry) to 1 (waterlogged). */ soilMoisture: number;
    /** Lying snow, 0 (none) to 1 (a thick cover); builds on snow days and thaws above freezing. */
    snow: number;
  };
  /** Price multiplier random walk per commodity. */
  priceDrift: Record<Commodity, number>;
  livestockDrift: number;
  /** Weekly price samples, newest last, for the market trend lines. */
  priceHistory: Record<Commodity, number[]>;
  /** Diesel's price multiplier random walk (see `fuelPrice`). Diesel is bought, never stored as a crop, so it isn't a `Commodity`. */
  fuelDrift: number;
  /** Weekly diesel price samples, newest last. */
  fuelHistory: number[];
  /** The farm that owns or leases each field. A field has at most one; see `ownershipErrors`. */
  owners: Record<string, FarmId>;
  /** The race to a net-worth target, or null in a game without neighbours. */
  race: Race | null;
}

/** One farm: a player's or a computer neighbour's. Everything it owns, owes and remembers. */
export interface Farm {
  id: FarmId;
  /** The farm's name, e.g. "Østergaard". A player names theirs once, after placing the farmhouse (`nameFarm`). */
  name: string;
  /** Whether the player has named the farm; a name is given once and kept. Optional. */
  named?: boolean;
  /** Index into the map's farm palette, for farms drawn in colour (neighbours and other players). */
  colour: number;
  controller: Controller;
  /** This farm's own random stream (see `rng.ts`), so its luck never changes the weather or another farm's. */
  rng: number;
  /** Counter for the ids of what the farm creates (`nextId`). */
  nextId: number;
  money: number;
  /** Everything owed to the bank, the start loan included. */
  loan: number;
  /** What is still owed on the start loan, which is paid back in monthly instalments. */
  startLoanLeft: number;
  homeFieldId: string | null;
  fields: Record<string, FieldState>;
  jobs: Record<string, Job>;
  /** Field work waiting for the farm's own machines, oldest first. Optional. */
  queue?: QueuedJob[];
  machines: Machine[];
  herds: Herd[];
  buildings: Building[];
  storage: Record<Commodity, number>;
  /** Litres of diesel in the farm's tanks (see `fuel.ts`). */
  fuel: number;
  /** Tonnes of manure in the yard and slurry stores (kept apart from crop storage). */
  manure: number;
  /** Average quality of what is in storage, per commodity (1 = standard). */
  quality: Record<Commodity, number>;
  contracts: Contract[];
  /** When organic conversion started, or null for a conventional farm. */
  organic: { since: number } | null;
  /** This farm year's goals. */
  goals: Goal[];
  /** Offers from events that are still open. */
  offers: Offer[];
  /** Income/expense by year and category. */
  ledger: Record<number, Record<string, number>>;
  /** History for the Finance panel. */
  finance: FinanceHistory;
  /** Yields, produce and size over the years, for the Farm stats panel. */
  stats: FarmStats;
  log: LogEntry[];
  /** One-shot flags for onboarding hints and milestones. */
  flags: Partial<Record<GameFlag, boolean>>;
  /** Sowing reminders waiting for their crop's sowing window to open. */
  reminders: Reminder[];
  /** The crop plan: crops planned for the farm’s fields, earliest first per field. Optional. */
  plan?: PlannedCrop[];
  progress: Progress;
  /** The feed contract, since the hour it was signed, or unset without one. */
  feedDeal?: { since: number };
  /** Fish landed on game day `day` (`fishing.ts`); unset until the first catch. Optional. */
  fishing?: { day: number; caught: number };
}

/** The whole game, as saved: the shared world and every farm in it, by id. Plain JSON. */
export interface GameState {
  version: number;
  world: World;
  farms: Record<FarmId, Farm>;
}

/** An empty farm with nothing yet: no fields, no money. Its stream is seeded from the game's seed and its id. */
export function newFarm(w: World, id: FarmId, name: string, colour: number, controller: Controller, rng = streamSeed(w.seed, id)): Farm {
  const farm: Farm = {
    id,
    name,
    colour,
    controller,
    rng,
    nextId: 1,
    money: 0,
    loan: 0,
    startLoanLeft: 0,
    homeFieldId: null,
    fields: {},
    jobs: {},
    machines: [],
    herds: [],
    buildings: [],
    storage: {} as Record<Commodity, number>,
    fuel: 0,
    manure: 0,
    quality: {} as Record<Commodity, number>,
    contracts: [],
    organic: null,
    goals: [],
    offers: [],
    ledger: {},
    finance: { weekly: [], months: {} },
    stats: { years: {}, monthly: [] },
    log: [],
    flags: {},
    reminders: [],
    progress: { points: 2, earned: 2, level: 1, learned: [], milestones: {}, harvestedT: 0 },
  };
  fillFarmCommodities(farm);
  return farm;
}

/**
 * A new, empty game in a region, with one player farm (`PLAYER`). The seed decides the weather,
 * the market and everything else random, so the caller picks it (the UI uses the clock); the
 * sim itself never reads the time.
 */
export function newGame(regionId: string, seed: number, difficulty: Difficulty = 'cozy'): GameState {
  const world: World = {
    hour: 6,
    regionId,
    difficulty,
    seed,
    rng: seed,
    // A mild March day; the weather is rolled every midnight from the world's stream. (Starting a
    // farm used to roll it, which let a farm's action draw on the world's stream.)
    weather: { kind: 'cloud', temp: 6, dryDays: 0, soilMoisture: 0.5, snow: 0 },
    priceDrift: {} as Record<Commodity, number>,
    livestockDrift: 1,
    priceHistory: {} as Record<Commodity, number[]>,
    fuelDrift: 1,
    fuelHistory: [],
    owners: {},
    race: null,
  };
  fillWorldCommodities(world);
  return { version: SAVE_VERSION, world, farms: { [PLAYER]: newFarm(world, PLAYER, 'Farm 1', PLAYER_COLOURS_FROM, { kind: 'human' }) } };
}

/** Add another player's farm to a game (`'p2'`, …), before or after it has begun. */
export function addPlayerFarm(s: GameState, id: FarmId, name = `Farm ${id.replace(/^p/, '')}`): Farm {
  if (s.farms[id]) throw new Error(`There is already a farm ${id}.`);
  const humans = Object.values(s.farms).filter((f) => f.controller.kind === 'human').length;
  return (s.farms[id] = newFarm(s.world, id, name, PLAYER_COLOURS_FROM + humans, { kind: 'human' }));
}

function fillWorldCommodities(w: World) {
  for (const c of Object.keys(COMMODITIES) as Commodity[]) {
    w.priceHistory[c] ??= [];
    w.priceDrift[c] ??= 1;
  }
}

function fillFarmCommodities(farm: Farm) {
  for (const c of Object.keys(COMMODITIES) as Commodity[]) {
    farm.storage[c] ??= 0;
    farm.quality[c] ??= 1;
  }
}

/** The penalty knobs for this game's difficulty. */
export function tuning(w: World): Tuning {
  return DIFFICULTY[w.difficulty] ?? DIFFICULTY.cozy;
}

/** A new id for something the farm creates: `p1-j7`, unique across farms without coordination. */
export function nextId(farm: Farm, kind: string): string {
  return `${farm.id}-${kind}${farm.nextId++}`;
}

/** Write to a farm's diary (it keeps the last 120 entries). */
export function log(w: World, farm: Farm, msg: string, kind: LogEntry['kind'] = 'info', fieldId?: string, celebrate?: LogEntry['celebrate']) {
  const e: LogEntry = { t: w.hour, msg, kind };
  if (fieldId) e.fieldId = fieldId;
  if (celebrate) e.celebrate = celebrate;
  farm.log.push(e);
  if (farm.log.length > 120) farm.log.splice(0, farm.log.length - 120);
}

/** News for every player: the same entry in each human farm's diary. */
export function news(s: GameState, msg: string, kind: LogEntry['kind'] = 'info', fieldId?: string) {
  for (const farm of humanFarms(s)) log(s.world, farm, msg, kind, fieldId);
}

/** Every farm id, sorted: the stable order the clock runs the farms in. */
export function farmIds(s: GameState): FarmId[] {
  return Object.keys(s.farms).sort();
}

/** The farms run by people, in id order. */
export function humanFarms(s: GameState): Farm[] {
  return farmIds(s)
    .map((id) => s.farms[id])
    .filter((f) => f.controller.kind === 'human');
}

/** A farm the game runs. */
export type NpcFarm = Farm & { controller: NpcController };

/** The farms run by the game, in id order. */
export function npcFarms(s: GameState): NpcFarm[] {
  return farmIds(s)
    .map((id) => s.farms[id])
    .filter(isNpc);
}

/** True for a farm the game runs. */
export function isNpc(farm: Farm): farm is NpcFarm {
  return farm.controller.kind === 'npc';
}

/** The farm that owns or leases a field, if any. */
export function ownerOf(s: GameState, fieldId: string): Farm | undefined {
  const id = s.world.owners[fieldId];
  return id === undefined ? undefined : s.farms[id];
}

/**
 * What is wrong with the record of who farms what, if anything: `world.owners` must list exactly
 * the fields in the farms' records, each under the farm that has it, and no field may be in two farms.
 */
export function ownershipErrors(s: GameState): string[] {
  const errors: string[] = [];
  const seen: Record<string, FarmId> = {};
  for (const id of farmIds(s)) {
    for (const fieldId of Object.keys(s.farms[id].fields)) {
      if (seen[fieldId]) errors.push(`${fieldId} is farmed by both ${seen[fieldId]} and ${id}.`);
      seen[fieldId] = id;
      if (s.world.owners[fieldId] !== id) errors.push(`${fieldId} is in ${id}'s fields but owned by ${s.world.owners[fieldId] ?? 'nobody'}.`);
    }
  }
  for (const [fieldId, id] of Object.entries(s.world.owners)) if (seen[fieldId] !== id) errors.push(`${fieldId} is owned by ${id} but not in its fields.`);
  return errors;
}
