import { get, set, del, keys } from 'idb-keyval';
import { PLAYER, SAVE_VERSION, fillCommodities, type GameState } from '../sim/state';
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
  const s = raw as GameState;
  if (!s || typeof s !== 'object' || typeof s.hour !== 'number' || !s.fields) throw new Error('Not a valid save file.');
  if (s.version > SAVE_VERSION) throw new Error('This save was made by a newer version of the game.');
  return migrate(s);
}

/**
 * Upgrade old saves in place as the format evolves. Each step only fills in what its version
 * added, from plain values; anything that needs the game's rules on a complete, current state
 * runs once at the end (see `backfill`).
 */
function migrate(s: GameState): GameState {
  // The very first saves carried no version number, nor a region: they are all Kirke Hyllinge.
  s.version ??= 1;
  s.regionId ??= 'kirke-hyllinge';
  s.flags ??= {};
  s.ledger ??= {};
  const before = s.version;
  if (s.version < 2) {
    // v2: jobs drive out to the field. Jobs already under way count as arrived.
    for (const j of Object.values(s.jobs)) Object.assign(j, { from: null, travelTotal: 0, travelH: 0, createdHour: -1 });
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
    for (const f of Object.values(s.fields)) Object.assign(f, { nitrogen: 0.6 + 0.3 * f.soil, history: [], rotation: 1 });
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
    s.quality = {} as GameState['quality'];
    s.priceHistory = {} as GameState['priceHistory'];
    for (const c of Object.keys(s.storage) as (keyof GameState['storage'])[]) {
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
    const fields = [...Object.values(s.fields), ...s.rivals.flatMap((r) => Object.values(r.fields))];
    for (const f of fields) Object.assign(f, { lime: 0.55 + 0.4 * f.soil, weeds: 0, pests: 0, disease: 0, damage: 0 });
    s.version = 14;
  }
  if (s.version < 15) {
    // v15: the farm has a random stream of its own, apart from the world's weather and market.
    // It starts where a new game's would, from the seed, so a loaded save plays on deterministically.
    s.farmRng = streamSeed(s.seed ?? s.rng, PLAYER);
    s.version = 15;
  }
  backfill(s, before);
  return s;
}

/** What needs the current rules on the fully upgraded save, `from` the version it was made with. */
function backfill(s: GameState, from: number) {
  // Commodities added in any version start empty.
  fillCommodities(s);
  if (from < 13) {
    // Farms from before the farm book keep everything they could already do, and the milestones
    // they have already reached are counted quietly, without a burst of celebrations on loading.
    unlockAll(s);
    checkMilestones(s, true);
  }
}

/**
 * Store a game in a slot. Rejects if the browser won't keep it (storage full or blocked, as in
 * some private windows), so the caller can tell the player; nothing is swallowed here.
 */
export async function saveGame(slot: string, s: GameState): Promise<void> {
  const file: SaveFile = {
    meta: { slot, savedAt: Date.now(), hour: s.hour, money: s.money, fields: Object.keys(s.fields).length, regionId: s.regionId },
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
  a.download = `open-farming-${s.regionId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSave(file: File): Promise<GameState> {
  return deserialize(await file.text());
}
