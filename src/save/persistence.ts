import { get, set, del, keys } from 'idb-keyval';
import { PLAYER, SAVE_VERSION, fillCommodities, type GameState } from '../sim/state';
import { BUILDINGS, type BuildingType } from '../sim/data';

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
  /** The save format it was written in; saves from before the round maps lack it. */
  version?: number;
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

/** The first version on the round maps. Older saves name fields of the old square maps, which are gone. */
export const FIRST_ROUND_MAP_VERSION = 17;

/** Why a save can't be opened, as the start screen and the saves panel say it, and as `restore` throws it. */
export const CANT_OPEN = {
  olderMap: { short: 'made on an older map', error: 'This farm was made on an older map of the area and can no longer be opened.' },
  newerGame: { short: 'made by a newer version', error: 'This save was made by a newer version of the game.' },
} as const;

/**
 * Why a save written in `version` can't be opened, or null if it can. Shared by `restore` and the
 * save lists, so a listed save is offered exactly when it will open. Saves without a version are
 * from before the round maps.
 */
export function cantOpen(version: number | undefined): keyof typeof CANT_OPEN | null {
  const v = version ?? 1;
  if (v > SAVE_VERSION) return 'newerGame';
  if (v < FIRST_ROUND_MAP_VERSION) return 'olderMap';
  return null;
}

/**
 * Check that a stored game is one this version can open, and bring it up to date. Throws a
 * player-facing error otherwise. Every way of opening a save goes through here.
 */
export function restore(raw: unknown): GameState {
  const s = raw as Legacy;
  if (!s || typeof s !== 'object') throw new Error('Not a valid save file.');
  if (cantOpen(s.version) === 'newerGame') throw new Error(CANT_OPEN.newerGame.error);
  // Before version 16 the game was one farm's state at the top level; since, it is { world, farms }.
  const split = !!s.world && typeof s.world.hour === 'number' && !!s.farms && typeof s.farms === 'object';
  const flat = typeof s.hour === 'number' && !!s.fields;
  if (!split && !flat) throw new Error('Not a valid save file.');
  if (flat || cantOpen(s.version)) throw new Error(CANT_OPEN.olderMap.error);
  return migrate(s);
}

/** Whether a listed save can be opened here. */
export function opensOnThisMap(meta: SaveMeta): boolean {
  return !cantOpen(meta.version);
}

/** A save as it was written, of any version; migration steps work on plain values, so this is loosely typed on purpose. */
type Legacy = Record<string, any>;

/**
 * Upgrade saves in place as the format evolves. Each step only fills in what its version added,
 * from plain values (`if (s.version < 18) { …; s.version = 18; }`); anything that needs the game's
 * rules on a complete, current state goes at the end. The steps for versions 1–16 went with the
 * square maps (see git history).
 */
function migrate(s: Legacy): GameState {
  if (s.version < 18) {
    // Version 18: shelterbelts, and animals out on a field need water. Natural water is filled in from the region
    // when the game opens (`refreshFieldFacts`); farms with animals out are told about the change.
    for (const farm of Object.values(s.farms) as Legacy[]) {
      for (const f of Object.values(farm.fields) as Legacy[]) {
        f.naturalWater ??= false;
        f.hedge ??= null;
      }
      const out = (farm.herds as Legacy[]).some((h) => h.location.kind === 'field' && h.species !== 'bees');
      if (out && farm.controller?.kind === 'human') {
        farm.log.push({ t: s.world.hour, msg: 'Animals out on a field now need water there: a trough, a dug pond or a natural pond. Without it they lose condition.', kind: 'warn' });
      }
    }
    s.version = 18;
  }
  if (s.version < 19) {
    // Version 19: a queue of field work for the farm's own machines (`Farm.queue`), and beehives set
    // at a spot (`Herd.spot`). Both are optional, so older saves need nothing filled in.
    s.version = 19;
  }
  if (s.version < 20) {
    // Version 20: the crop plan (`Farm.plan`). It is optional, so older saves need nothing filled in.
    s.version = 20;
  }
  if (s.version < 21) {
    // Version 21: lying snow (`World.weather.snow`). Older games start with bare ground.
    s.world.weather.snow ??= 0;
    s.version = 21;
  }
  if (s.version < 22) {
    // Version 22: statistics for the Farm stats panel (`Farm.stats`). Older games start their record now.
    for (const farm of Object.values(s.farms) as Legacy[]) farm.stats ??= { years: {}, monthly: [] };
    s.version = 22;
  }
  if (s.version < 23) {
    // Version 23: troughs run dry (`Building.fill`, unset counts as full), feed carted out to the
    // fields (`FieldState.feed`, `Job.load`) and the feed contract (`Farm.feedDeal`). All optional.
    s.version = 23;
  }
  if (s.version < 24) {
    // Version 24: diesel kept in the farm's tanks (`Farm.fuel`) and its price (`World.fuelDrift`,
    // `World.fuelHistory`). Older games start with their tanks full, so nobody is caught short.
    s.world.fuelDrift ??= 1;
    s.world.fuelHistory ??= [];
    for (const farm of Object.values(s.farms) as Legacy[]) {
      farm.fuel ??= (farm.buildings as { type: BuildingType }[]).reduce((a, b) => a + (BUILDINGS[b.type]?.fuel ?? 0), 0);
    }
    s.version = 24;
  }
  // Commodities added in any version start empty.
  fillCommodities(s as GameState);
  return s as GameState;
}

/**
 * Store a game in a slot. Rejects if the browser won't keep it (storage full or blocked, as in
 * some private windows), so the caller can tell the player; nothing is swallowed here.
 */
export async function saveGame(slot: string, s: GameState, farmId = PLAYER): Promise<void> {
  const farm = s.farms[farmId] ?? s.farms[PLAYER];
  const file: SaveFile = {
    meta: { slot, savedAt: Date.now(), hour: s.world.hour, money: farm.money, fields: Object.keys(farm.fields).length, regionId: s.world.regionId, version: s.version },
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
  a.download = `homefield-farms-${s.world.regionId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSave(file: File): Promise<GameState> {
  return deserialize(await file.text());
}
