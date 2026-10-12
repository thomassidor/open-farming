import { get, set, del, keys } from 'idb-keyval';
import { PLAYER, PLAYER_COLOURS_FROM, SAVE_VERSION, fillCommodities, humanFarms, type Farm, type GameState, type World } from '../sim/state';
import { streamSeed } from '../sim/rng';
import { checkMilestones, unlockAll } from '../sim/progress';

const PREFIX = 'of.save.';
export const AUTOSAVE = 'auto';

export interface SaveMeta {
  slot: string;
  savedAt: number;
  hour: number;
  money: number;
  fields: number;
  /** Where the farm is. Saves from before regions could be chosen lack it: they are all Kirke Hyllinge. */
  regionId?: string;
}

interface SaveFile {
  meta: SaveMeta;
  state: GameState;
}

export function serialize(s: GameState): string {
  return JSON.stringify(s);
}

/** Read a save file's text: throws a player-facing error if it isn't a game this version can open. */
export function deserialize(json: string): GameState {
  return restore(JSON.parse(json));
}

/**
 * Check that a stored game is one this version can open, and bring it up to date. Throws a
 * player-facing error otherwise. Every way of opening a save goes through here.
 */
export function restore(raw: unknown): GameState {
  const s = raw as Legacy;
  if (!s || typeof s !== 'object') throw new Error('Not a valid save file.');
  if (s.version > SAVE_VERSION) throw new Error('This save was made by a newer version of the game.');
  // Before version 16 the game was one farm's state at the top level; since, it is { world, farms }.
  const split = !!s.world && typeof s.world.hour === 'number' && !!s.farms && typeof s.farms === 'object';
  const flat = typeof s.hour === 'number' && !!s.fields;
  if (!split && !flat) throw new Error('Not a valid save file.');
  return migrate(s);
}

/**
 * A save as it was written, of any version: before version 16 one farm's state at the top level
 * (with the neighbours in `rivals`), since then `{ version, world, farms }`. Migration steps work
 * on plain values, so this is loosely typed on purpose.
 */
type Legacy = Record<string, any>;

/**
 * Upgrade old saves in place as the format evolves. Each step only fills in what its version
 * added, from plain values; anything that needs the game's rules on a complete, current state
 * runs once at the end (see `backfill`).
 */
function migrate(s: Legacy): GameState {
  // The very first saves carried no version number, nor a region: they are all Kirke Hyllinge.
  s.version ??= 1;
  const before = s.version;
  if (s.version < 16) {
    s.regionId ??= 'kirke-hyllinge';
    s.flags ??= {};
    s.ledger ??= {};
  }
  if (s.version < 2) {
    // v2: jobs drive out to the field. Jobs already under way count as arrived.
    for (const j of Object.values(s.jobs) as Legacy[]) Object.assign(j, { from: null, travelTotal: 0, travelH: 0, createdHour: -1 });
    s.version = 2;
  }
  if (s.version < 3) {
    // v3: sowing reminders
    s.reminders = [];
    s.version = 3;
  }
  if (s.version < 4) {
    // v4: difficulty; older farms keep the relaxed rules they were made with
    s.difficulty = 'cozy';
    s.version = 4;
  }
  if (s.version < 5) {
    // v5: soil fertility and crop rotation. The past is unknown, so no rotation effect yet.
    for (const f of Object.values(s.fields) as Legacy[]) Object.assign(f, { nitrogen: 0.6 + 0.3 * f.soil, history: [], rotation: 1 });
    s.version = 5;
  }
  if (s.version < 6) {
    // v6: manure and straw
    s.manure = 0;
    s.storage.straw ??= 0;
    s.priceDrift.straw ??= 1;
    s.version = 6;
  }
  if (s.version < 7) {
    // v7: grain quality, price history, contracts and organic farming
    s.quality = {};
    s.priceHistory = {};
    for (const c of Object.keys(s.storage)) {
      s.quality[c] = 1;
      s.priceHistory[c] = [];
    }
    s.contracts = [];
    s.organic = null;
    s.version = 7;
  }
  if (s.version < 8) {
    // v8: soil moisture and machine wear
    s.weather.soilMoisture = 0.5;
    for (const m of s.machines) Object.assign(m, { hours: 0, condition: 1 });
    s.version = 8;
  }
  if (s.version < 9) {
    // v9: yearly goals and event offers. Goals start next 1 March.
    s.goals = [];
    s.offers = [];
    s.version = 9;
  }
  if (s.version < 10) {
    // v10: neighbouring farms. Older games were played alone.
    s.rivals = [];
    s.race = null;
    s.version = 10;
  }
  if (s.version < 11) {
    // v11: finance history. The past is unknown, so the charts start from here.
    s.finance = { weekly: [], months: {} };
    s.version = 11;
  }
  if (s.version < 12) {
    // v12: a start loan paid back in instalments. Older farms got their home field free and owe nothing on it.
    s.startLoanLeft = 0;
    for (const r of s.rivals) r.startLoanLeft = 0;
    s.version = 12;
  }
  if (s.version < 13) {
    // v13: the farm book. Older farms start with an empty one, filled in by `backfill`.
    s.progress = { points: 0, earned: 0, level: 1, learned: [], milestones: {}, harvestedT: 0 };
    s.version = 13;
  }
  if (s.version < 14) {
    // v14: new crops and animals, soil lime, and weeds, pests and disease. Crops already in
    // the ground start clean; the new commodities (rye, beans, sugar beet, silage) start empty
    // in `backfill`. Starting lime as `crops.initialLime`: better soils are better limed.
    const fields: Legacy[] = [...Object.values(s.fields), ...s.rivals.flatMap((r: Legacy) => Object.values(r.fields))];
    for (const f of fields) Object.assign(f, { lime: 0.55 + 0.4 * f.soil, weeds: 0, pests: 0, disease: 0, damage: 0 });
    s.version = 14;
  }
  if (s.version < 15) {
    // v15: the farm has a random stream of its own, apart from the world's weather and market.
    // It starts where a new game's would, from the seed, so a loaded save plays on deterministically.
    s.farmRng = streamSeed(s.seed ?? s.rng, PLAYER);
    s.version = 15;
  }
  if (s.version < 16) {
    // v16: the world and the farms. The player's farm becomes farm 'p1' and each neighbour a farm
    // with a computer controller, keeping its id, stream and fields; who farms what is recorded
    // in the world. The ids the player's farm made before stay as they were ('j7'), and new ones
    // carry the farm's id ('p1-j8'), so they never clash.
    s = splitFarms(s);
  }
  backfill(s as GameState, before);
  return s as GameState;
}

/** Version 15 and before → version 16: one farm at the top level becomes `{ world, farms }`. */
function splitFarms(s: Legacy): Legacy {
  const world: World = {
    hour: s.hour,
    regionId: s.regionId,
    difficulty: s.difficulty,
    seed: s.seed,
    rng: s.rng,
    weather: s.weather,
    priceDrift: s.priceDrift,
    livestockDrift: s.livestockDrift,
    priceHistory: s.priceHistory,
    owners: {},
    race: s.race ? { ...s.race, winner: s.race.winner === 'player' ? PLAYER : s.race.winner } : null,
  };
  const player: Farm = {
    id: PLAYER,
    name: 'Farm 1',
    colour: PLAYER_COLOURS_FROM,
    controller: { kind: 'human' },
    rng: s.farmRng,
    nextId: s.nextId,
    money: s.money,
    loan: s.loan,
    startLoanLeft: s.startLoanLeft,
    homeFieldId: s.homeFieldId,
    fields: s.fields,
    jobs: s.jobs,
    machines: s.machines,
    herds: s.herds,
    buildings: s.buildings,
    storage: s.storage,
    manure: s.manure,
    quality: s.quality,
    contracts: s.contracts,
    organic: s.organic,
    goals: s.goals,
    offers: s.offers,
    ledger: s.ledger,
    finance: s.finance,
    log: s.log,
    flags: s.flags,
    reminders: s.reminders,
    progress: s.progress,
  };
  const farms: Record<string, Farm> = { [PLAYER]: player };
  for (const r of s.rivals as Legacy[]) {
    farms[r.id] = {
      id: r.id,
      name: r.name,
      colour: r.colour,
      controller: { kind: 'npc', temper: r.temper, prospects: r.prospects, work: r.work },
      rng: r.rng,
      nextId: 1,
      money: r.money,
      loan: r.loan,
      startLoanLeft: r.startLoanLeft,
      homeFieldId: r.homeFieldId,
      fields: r.fields,
      jobs: {},
      machines: [],
      herds: [],
      buildings: [],
      storage: {} as Farm['storage'],
      manure: 0,
      quality: {} as Farm['quality'],
      contracts: [],
      organic: null,
      goals: [],
      offers: [],
      ledger: {},
      finance: { weekly: [], months: {} },
      log: [],
      flags: {},
      reminders: [],
      progress: { points: 0, earned: 0, level: 1, learned: [], milestones: {}, harvestedT: r.harvestedT ?? 0 },
    };
  }
  for (const farm of Object.values(farms)) for (const id of Object.keys(farm.fields)) world.owners[id] = farm.id;
  return { version: 16, world, farms };
}

/** What needs the current rules on the fully upgraded save, `from` the version it was made with. */
function backfill(s: GameState, from: number) {
  // Commodities added in any version start empty.
  fillCommodities(s);
  if (from < 13) {
    // Farms from before the farm book keep everything they could already do, and the milestones
    // they have already reached are counted quietly, without a burst of celebrations on loading.
    for (const farm of humanFarms(s)) {
      unlockAll(farm);
      checkMilestones(s.world, farm, true);
    }
  }
}

/**
 * Store a game in a slot. Rejects if the browser won't keep it (storage full or blocked, as in
 * some private windows), so the caller can tell the player; nothing is swallowed here.
 */
export async function saveGame(slot: string, s: GameState, farmId = PLAYER): Promise<void> {
  const farm = s.farms[farmId] ?? s.farms[PLAYER];
  const file: SaveFile = {
    meta: { slot, savedAt: Date.now(), hour: s.world.hour, money: farm.money, fields: Object.keys(farm.fields).length, regionId: s.world.regionId },
    state: JSON.parse(serialize(s)),
  };
  await set(PREFIX + slot, file);
}

/** The game in a slot, upgraded to the current version; null if there is none or it can't be opened. */
export async function loadGame(slot: string): Promise<GameState | null> {
  try {
    const file = (await get(PREFIX + slot)) as SaveFile | undefined;
    return file ? restore(file.state) : null;
  } catch {
    return null;
  }
}

export async function deleteSave(slot: string) {
  await del(PREFIX + slot);
}

export async function listSaves(): Promise<SaveMeta[]> {
  try {
    const all = (await keys()).filter((k) => typeof k === 'string' && k.startsWith(PREFIX)) as string[];
    const files = await Promise.all(all.map((k) => get(k) as Promise<SaveFile | undefined>));
    return files.filter((f): f is SaveFile => !!f).map((f) => f.meta).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function exportSave(s: GameState) {
  const blob = new Blob([serialize(s)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `open-farming-${s.world.regionId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSave(file: File): Promise<GameState> {
  return deserialize(await file.text());
}
