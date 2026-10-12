import { get, set, del, keys } from 'idb-keyval';
import { PLAYER, SAVE_VERSION, fillCommodities, type GameState } from '../sim/state';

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
const OLDER_MAP = 'This farm was made on an older map of the area and can no longer be opened.';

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
  if (flat || (s.version ?? 1) < FIRST_ROUND_MAP_VERSION) throw new Error(OLDER_MAP);
  return migrate(s);
}

/** Whether a listed save can be opened: saves from before the round maps can't. */
export function opensOnThisMap(meta: SaveMeta): boolean {
  return (meta.version ?? 0) >= FIRST_ROUND_MAP_VERSION;
}

/** A save as it was written, of any version; migration steps work on plain values, so this is loosely typed on purpose. */
type Legacy = Record<string, any>;

/**
 * Upgrade saves in place as the format evolves. Each step only fills in what its version added,
 * from plain values (`if (s.version < 18) { …; s.version = 18; }`); anything that needs the game's
 * rules on a complete, current state runs once at the end (see `backfill`). The steps for
 * versions 1–16 went with the square maps (see git history).
 */
function migrate(s: Legacy): GameState {
  backfill(s as GameState);
  return s as GameState;
}

/** What needs the current rules on the fully upgraded save. */
function backfill(s: GameState) {
  // Commodities added in any version start empty.
  fillCommodities(s);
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
  a.download = `open-farming-${s.world.regionId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSave(file: File): Promise<GameState> {
  return deserialize(await file.text());
}
