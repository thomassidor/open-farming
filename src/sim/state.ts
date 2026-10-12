import type { BuildingType, Commodity, CropId, Difficulty, GameFlag, JobKind, MachineType, NodeId, Species, SpreadSource, SprayProduct, Tuning } from './data';
import { streamSeed } from './rng';
import { COMMODITIES, DIFFICULTY } from './data';

export type { SpreadSource } from './data';

export const SAVE_VERSION = 15;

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

/** Static facts about a real field, supplied by the geo layer. */
export interface FieldInfo {
  id: string;
  ha: number;
  soil: number;
  perimeterM: number;
  realCrop: string;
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
  /** Visual width of the worked strip, metres. */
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
}

export interface Building {
  id: string;
  type: BuildingType;
  fieldId: string;
  /** Centre lon/lat and rotation (degrees, clockwise from east-west alignment). */
  lon: number;
  lat: number;
  rotation: number;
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

/** How a neighbour runs their farm: how much cash they keep back, and how readily they borrow and expand. */
export type Temper = 'careful' | 'steady' | 'bold';

/** Field work a neighbour has ordered, finishing at `doneHour`. Sowing is paid when ordered, a harvest when it comes in. */
export interface RivalWork {
  kind: 'sow' | 'harvest';
  crop: CropId | null;
  doneHour: number;
}

/**
 * Which farm a command is for. Today there is one player farm, `PLAYER`; once the state is split
 * into world and farms (docs/multiplayer.md), every farm gets an id like this.
 */
export type FarmId = string;
/** The player's farm. */
export const PLAYER: FarmId = 'p1';

/** Where a job's machines set off from (lon, lat) and how many game hours they drive to the field. */
export interface Trip {
  from: [number, number];
  hours: number;
}

/** A neighbouring farm run by the game (see `rivals.ts`). */
export interface Rival {
  id: string;
  /** The farm's name, e.g. "Østergaard". */
  name: string;
  /** Index into the map's neighbour palette. */
  colour: number;
  temper: Temper;
  /** This farm's own random stream, so neighbours never disturb the weather and market rolls. */
  rng: number;
  homeFieldId: string;
  money: number;
  loan: number;
  /** What is still owed on the start loan, which is paid back in monthly instalments. */
  startLoanLeft: number;
  fields: Record<string, FieldState>;
  /** Nearby fields this farm may buy or lease, nearest first. Chosen by the geo layer at farm start. */
  prospects: FieldInfo[];
  work: Record<string, RivalWork>;
  /** Tonnes harvested so far, for the leaderboard. */
  harvestedT: number;
}

/** The race to a net worth. `winner` is 'player' or a rival id. */
export interface Race {
  target: number;
  winner: string | null;
  wonAt: number | null;
}

export interface GameState {
  version: number;
  regionId: string;
  difficulty: Difficulty;
  seed: number;
  /** The world's random stream: weather and market only (see `rng.ts`). */
  rng: number;
  /** The player farm's random stream: everything that happens to the farm (added in save version 15). */
  farmRng: number;
  /** Hours since the start date. */
  hour: number;
  money: number;
  /** Everything owed to the bank, the start loan included. */
  loan: number;
  /** What is still owed on the start loan, which is paid back in monthly instalments. */
  startLoanLeft: number;
  homeFieldId: string | null;
  fields: Record<string, FieldState>;
  jobs: Record<string, Job>;
  machines: Machine[];
  herds: Herd[];
  buildings: Building[];
  storage: Record<Commodity, number>;
  /** Tonnes of manure in the yard and slurry stores (kept apart from crop storage). */
  manure: number;
  /** Average quality of what is in storage, per commodity (1 = standard). */
  quality: Record<Commodity, number>;
  /** Weekly price samples, newest last, for the market trend lines. */
  priceHistory: Record<Commodity, number[]>;
  contracts: Contract[];
  /** When organic conversion started, or null for a conventional farm. */
  organic: { since: number } | null;
  /** This farm year's goals. */
  goals: Goal[];
  /** Offers from events that are still open. */
  offers: Offer[];
  /** Price multiplier random walk per commodity. */
  priceDrift: Record<Commodity, number>;
  livestockDrift: number;
  weather: { kind: Weather; temp: number; dryDays: number; /** 0 (dust dry) to 1 (waterlogged). */ soilMoisture: number };
  /** Income/expense by year and category. */
  ledger: Record<number, Record<string, number>>;
  /** History for the Finance panel. */
  finance: FinanceHistory;
  log: LogEntry[];
  nextId: number;
  /** One-shot flags for onboarding hints and milestones. */
  flags: Partial<Record<GameFlag, boolean>>;
  /** Sowing reminders waiting for their crop's sowing window to open. */
  reminders: Reminder[];
  /** Neighbouring farms run by the game. Empty in a game without neighbours. */
  rivals: Rival[];
  /** The race to a net-worth target, or null without neighbours. */
  race: Race | null;
  progress: Progress;
}

/**
 * A new, empty game in a region. The seed decides the weather, the market and everything else
 * random, so the caller picks it (the UI uses the clock); the sim itself never reads the time.
 */
export function newGame(regionId: string, seed: number, difficulty: Difficulty = 'cozy'): GameState {
  const s: GameState = {
    version: SAVE_VERSION,
    regionId,
    difficulty,
    seed,
    rng: seed,
    farmRng: streamSeed(seed, PLAYER),
    hour: 6,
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
    manure: 0,
    quality: {} as Record<Commodity, number>,
    priceHistory: {} as Record<Commodity, number[]>,
    contracts: [],
    organic: null,
    goals: [],
    offers: [],
    priceDrift: {} as Record<Commodity, number>,
    livestockDrift: 1,
    // A mild March day; the weather is rolled every midnight from the world's stream. (Starting a
    // farm used to roll it, which let a farm's action draw on the world's stream.)
    weather: { kind: 'cloud', temp: 6, dryDays: 0, soilMoisture: 0.5 },
    ledger: {},
    finance: { weekly: [], months: {} },
    log: [],
    nextId: 1,
    flags: {},
    reminders: [],
    rivals: [],
    race: null,
    progress: { points: 2, earned: 2, level: 1, learned: [], milestones: {}, harvestedT: 0 },
  };
  fillCommodities(s);
  return s;
}

/**
 * Give every commodity in `COMMODITIES` its store, quality, price history and price drift, in
 * the order they are listed. New games start with all of them; older saves get the ones added since.
 */
export function fillCommodities(s: GameState) {
  for (const c of Object.keys(COMMODITIES) as Commodity[]) {
    s.storage[c] ??= 0;
    s.quality[c] ??= 1;
    s.priceHistory[c] ??= [];
    s.priceDrift[c] ??= 1;
  }
}

/** The penalty knobs for this game's difficulty. */
export function tuning(s: GameState): Tuning {
  return DIFFICULTY[s.difficulty] ?? DIFFICULTY.cozy;
}

export function nextId(s: GameState, prefix: string): string {
  return `${prefix}${s.nextId++}`;
}

export function log(s: GameState, msg: string, kind: LogEntry['kind'] = 'info', fieldId?: string, celebrate?: LogEntry['celebrate']) {
  const e: LogEntry = { t: s.hour, msg, kind };
  if (fieldId) e.fieldId = fieldId;
  if (celebrate) e.celebrate = celebrate;
  s.log.push(e);
  if (s.log.length > 120) s.log.splice(0, s.log.length - 120);
}

/** The neighbour farming this field, if any. */
export function rivalOwner(s: GameState, fieldId: string): Rival | undefined {
  return s.rivals.find((r) => r.fields[fieldId]);
}
