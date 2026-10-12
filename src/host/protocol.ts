// The host protocol: the messages between a game host (`HostCore`, wherever it runs) and a client
// (the UI of a tab). Every message is plain JSON, so the same protocol works in the page, across a
// Web Worker boundary and, later, over the network. The host sends the game state as one full
// snapshot when a game opens (or a client asks to resync), then as patches: the parts of the state
// that changed since the previous update, at a granularity fine enough that a running farm sends a
// few kilobytes, not the whole save. See docs/multiplayer.md ("The host protocol").
import type { Command } from '../sim/apply';
import type { Difficulty } from '../sim/data';
import type { FarmId, GameState } from '../sim/state';

/** Bumped whenever a message changes shape; a client refuses a host that speaks another version. */
export const PROTOCOL_VERSION = 1;

/**
 * Game hours per real second for each speed setting: Pause, Calm, Normal, Fast, Very fast.
 * Calm lets you watch a tractor work a medium field in about a minute; Very fast is a
 * development tool, offered only in development builds (the host accepts it either way).
 */
export const SPEEDS = [0, 1 / 15, 0.75, 8, 48];

/** A path into the game state, such as `['farms', 'p1', 'fields', 'f12']`. */
export type StatePath = string[];

/** The host's clock as of an update, so a client can carry time on smoothly until the next one. */
export interface ClockInfo {
  /** `world.hour` plus the part of the next hour that has already passed (0–1). */
  hour: number;
  /** Game hours per real second the clock is running at now (0 when paused or not yet started). */
  hoursPerSec: number;
  /** The speed setting asked for (index into `SPEEDS`). */
  speed: number;
}

/** How to open a game on the host: a state (a save, an import) or the parameters of a new game. */
export type OpenGame = { state: GameState } | { newGame: { regionId: string; seed: number; difficulty: Difficulty } };

/** Messages a client sends to the host. Requests with an `id` get one `reply` with that id. */
export type ClientMessage =
  | { t: 'open'; id: number; game: OpenGame }
  | { t: 'close'; id: number }
  | { t: 'send'; id: number; farmId: FarmId; cmd: Command }
  | { t: 'speed'; speed: number }
  /** Ask for a full snapshot, e.g. after missing an update. */
  | { t: 'resync' }
  | { t: 'snapshot'; id: number }
  /** This session's replay record, with the host's state at the same moment. */
  | { t: 'replay'; id: number }
  /** Development only: run `fn` (a function's source) on the host's state. Not honoured in production builds. */
  | { t: 'debug'; id: number; fn: string; arg?: unknown };

/** The answer to a client request with the same `id`. `error` is a failure of the request itself, not a refused command. */
export interface ReplyMessage {
  t: 'reply';
  id: number;
  value?: unknown;
  error?: string;
}

/** A full copy of the game (or `null`: no game open). Starts a new sequence of patches. */
export interface FullMessage {
  t: 'full';
  v: number;
  seq: number;
  game: GameState | null;
  clock: ClockInfo;
}

/**
 * What changed since update `seq - 1`. `set` replaces the value at each path (creating it if
 * new), `del` removes paths; both are applied in order, `del` first. Paths only go into plain
 * objects (never arrays), so a changed array is sent whole. An update may carry no changes at
 * all, only a new clock (a speed change, a pause).
 */
export interface PatchMessage {
  t: 'patch';
  seq: number;
  del: StatePath[];
  set: [StatePath, unknown][];
  clock: ClockInfo;
}

/** Messages the host sends to its clients. */
export type HostMessage = FullMessage | PatchMessage | ReplyMessage;

// ---------------------------------------------------------------------------------------------
// Host side: work out what changed.

/**
 * How deep patches reach into the state: `farms.p1.fields.f12` is depth 4. Deeper changes send
 * the whole value at depth 4 (one field, one job, one commodity's store).
 */
export const PATCH_DEPTH = 4;

/** What the differ remembers about one place in the state: a leaf's JSON, or an object's keys and children. */
type Seen = { json: string } | { keys: string[]; kids: Map<string, Seen> };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Remembers what the clients have been sent and works out patches against it. Each `diff` costs
 * about one `JSON.stringify` of the state (every leaf is serialised to compare it), which is well
 * under a millisecond for a five-year farm with neighbours (see docs/decisions.md).
 */
export class Differ {
  private seen: Seen | null = null;

  /** Forget what was sent: the next `diff` describes the whole state. */
  reset(state: unknown) {
    this.seen = record(state, 0);
  }

  /** What changed since the last `diff` or `reset`, and remember the new state. Values are fresh JSON copies. */
  diff(state: unknown): { set: [StatePath, unknown][]; del: StatePath[] } {
    const out = { set: [] as [StatePath, unknown][], del: [] as StatePath[] };
    this.seen = walk(state, this.seen, [], out);
    return out;
  }
}

/** Remember `value` as sent, without emitting anything. */
function record(value: unknown, depth: number): Seen {
  if (isPlainObject(value) && depth < PATCH_DEPTH) {
    const keys: string[] = [];
    const kids = new Map<string, Seen>();
    for (const k of Object.keys(value)) {
      if (value[k] === undefined) continue;
      keys.push(k);
      kids.set(k, record(value[k], depth + 1));
    }
    return { keys, kids };
  }
  return { json: JSON.stringify(value) };
}

function walk(value: unknown, prev: Seen | null, path: StatePath, out: { set: [StatePath, unknown][]; del: StatePath[] }): Seen {
  const depth = path.length;
  if (isPlainObject(value) && depth < PATCH_DEPTH) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    // New here, or its keys were reordered (removed and added again): send it whole, so the
    // client's copy serialises exactly like the host's.
    if (!prev || !('keys' in prev) || !keepsOrder(prev.keys, keys)) {
      const seen = record(value, depth);
      out.set.push([path, JSON.parse(JSON.stringify(value))]);
      return seen;
    }
    const kids = new Map<string, Seen>();
    for (const k of prev.keys) if (!(k in value) || value[k] === undefined) out.del.push([...path, k]);
    for (const k of keys) kids.set(k, walk(value[k], prev.kids.get(k) ?? null, [...path, k], out));
    return { keys, kids };
  }
  const json = JSON.stringify(value);
  if (!prev || !('json' in prev) || prev.json !== json) out.set.push([path, json === undefined ? null : JSON.parse(json)]);
  return { json };
}

/** True if `next` is `prev` with some keys removed and others added at the end. */
function keepsOrder(prev: string[], next: string[]): boolean {
  const kept = new Set(next);
  let i = 0;
  for (const k of prev) {
    if (!kept.has(k)) continue;
    if (next[i] !== k) return false;
    i++;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Client side: apply a patch.

/**
 * Apply a patch to `prev` without changing it: objects on a changed path are copied, everything
 * else is shared with `prev`. So an unchanged farm keeps its identity from one update to the next.
 * `freeze` (development) freezes what is new, so code that writes to the state fails loudly.
 */
export function applyPatch<T>(prev: T, patch: Pick<PatchMessage, 'set' | 'del'>, freeze = false): T {
  if (!patch.set.length && !patch.del.length) return prev;
  const copied = new Set<object>();
  let root: any = prev;
  /** The object at `path` (minus its last key), copied once per patch, ready to write to. */
  const parentOf = (path: StatePath): Record<string, unknown> => {
    if (!copied.has(root)) {
      root = { ...root };
      copied.add(root);
    }
    let node = root;
    for (let i = 0; i < path.length - 1; i++) {
      const k = path[i];
      let child = node[k];
      if (!copied.has(child)) {
        child = isPlainObject(child) ? { ...child } : {};
        node[k] = child;
        copied.add(child);
      }
      node = child;
    }
    return node;
  };
  for (const path of patch.del) delete parentOf(path)[path[path.length - 1]];
  for (const [path, value] of patch.set) {
    if (path.length === 0) {
      root = value;
      copied.add(root);
      continue;
    }
    parentOf(path)[path[path.length - 1]] = value;
  }
  if (freeze) {
    for (const [, value] of patch.set) deepFreeze(value);
    for (const o of copied) Object.freeze(o);
  }
  return root as T;
}

/** Freeze a value and everything in it. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
