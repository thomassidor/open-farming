import { get, set, del, keys } from 'idb-keyval';
import { OLDEST_SAVE_VERSION, PLAYER, SAVE_VERSION, newGame, type GameState } from '../sim/state';

const PREFIX = 'of.save.';
export const AUTOSAVE = 'auto';

export interface SaveMeta {
  slot: string;
  savedAt: number;
  hour: number;
  money: number;
  fields: number;
  /** Where the farm is. */
  regionId?: string;
  /** The farm's name, once the player has given it one. */
  farmName?: string;
  /** The save format it was written in. */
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

/** Why a save can't be opened, as the start screen and the saves panel say it, and as `restore` throws it. */
export const CANT_OPEN = {
  olderVersion: { short: 'made by an older version', error: 'This farm was made by an older version of the game and can no longer be opened.' },
  newerGame: { short: 'made by a newer version', error: 'This save was made by a newer version of the game.' },
} as const;

/**
 * Why a save written in `version` can't be opened, or null if it can. Shared by `restore` and the
 * save lists, so a listed save is offered exactly when it will open.
 */
export function cantOpen(version: number | undefined): keyof typeof CANT_OPEN | null {
  const v = version ?? 0;
  if (v > SAVE_VERSION) return 'newerGame';
  if (v < OLDEST_SAVE_VERSION) return 'olderVersion';
  return null;
}

/** Whether a listed save can be opened here. */
export function canOpen(meta: SaveMeta): boolean {
  return !cantOpen(meta.version);
}

/**
 * Check that a stored game is one this version can open, and bring it up to date. Throws a
 * player-facing error otherwise. Every way of opening a save goes through here.
 *
 * Saves aren't migrated step by step: whatever a save lacks is filled in from a new game, so a
 * new field only needs its default where a new game is made (or to be optional). A change that
 * breaks older saves bumps `SAVE_VERSION` and `OLDEST_SAVE_VERSION` instead. See docs/decisions.md.
 */
export function restore(raw: unknown): GameState {
  const s = raw as Record<string, any>;
  if (!s || typeof s !== 'object') throw new Error('Not a valid save file.');
  const why = cantOpen(s.version);
  if (why === 'newerGame') throw new Error(CANT_OPEN.newerGame.error);
  const valid = !!s.world && typeof s.world.hour === 'number' && !!s.farms && typeof s.farms === 'object';
  if (!valid) throw new Error('Not a valid save file.');
  if (why) throw new Error(CANT_OPEN[why].error);
  const fresh = newGame(s.world.regionId, s.world.seed, s.world.difficulty);
  fillMissing(s.world, fresh.world);
  for (const farm of Object.values(s.farms) as Record<string, any>[]) fillMissing(farm, fresh.farms[PLAYER]);
  fillMissing(s, fresh);
  s.version = SAVE_VERSION;
  return s as GameState;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Add to `target` every key of `template` it lacks, at the end so the keys it has keep their order
 * (and a current save comes out unchanged), going into objects both have. Arrays, nulls and values
 * the save has are its own; maps keyed by id (fields, owners) are empty in a new game, so they pass
 * through as they are, and what an entity in them gains later has to be optional.
 */
export function fillMissing(target: Record<string, any>, template: Record<string, any>) {
  for (const [k, v] of Object.entries(template)) {
    if (!(k in target)) target[k] = structuredClone(v);
    else if (isPlainObject(target[k]) && isPlainObject(v)) fillMissing(target[k], v);
  }
}

/**
 * Store a game in a slot. Rejects if the browser won't keep it (storage full or blocked, as in
 * some private windows), so the caller can tell the player; nothing is swallowed here.
 */
export async function saveGame(slot: string, s: GameState, farmId = PLAYER): Promise<void> {
  const farm = s.farms[farmId] ?? s.farms[PLAYER];
  const file: SaveFile = {
    meta: { slot, savedAt: Date.now(), hour: s.world.hour, money: farm.money, fields: Object.keys(farm.fields).length, regionId: s.world.regionId, farmName: farm.named ? farm.name : undefined, version: s.version },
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
  a.download = `barley-and-bay-${s.world.regionId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSave(file: File): Promise<GameState> {
  return deserialize(await file.text());
}
