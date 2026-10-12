// Replays: a starting state plus the ordered commands applied to it reproduce a game exactly,
// because the clock (`tickHour`) and `apply` are the only things that change the state and both
// are deterministic. The command log lives outside `GameState`, so saves don't grow with play;
// the app keeps one for the current session (bug reports), and later it is the network protocol.
import { apply, type ApplyContext, type Command } from './apply';
import { tickHours } from './tick';
import type { FarmId, GameState } from './state';
import type { Difficulty } from './data';

/** One applied command: at which game hour, for which farm. */
export interface CommandEntry {
  hour: number;
  farmId: FarmId;
  cmd: Command;
}

/** Everything needed to play a session again: where it started and what was done. Plain JSON. */
export interface ReplayRecord {
  kind: 'open-farming-replay';
  regionId: string;
  seed: number;
  difficulty: Difficulty;
  /** The state the commands start from: a new game, or the save the session was loaded from. */
  start: GameState;
  entries: CommandEntry[];
  /** The game hour the session had reached; replays run the clock up to here. */
  endHour: number;
}

/**
 * Apply a command and, if it was done, append it to `log`. Refused commands change nothing, so
 * they are left out. Returns what `apply` returned.
 */
export function applyLogged(s: GameState, log: CommandEntry[], farmId: FarmId, cmd: Command, ctx: ApplyContext): string | null {
  const err = apply(s, farmId, cmd, ctx);
  if (!err) log.push({ hour: s.world.hour, farmId, cmd: structuredClone(cmd) });
  return err;
}

/** A replay record for a session that started at `start` (copied) and has applied `entries`. */
export function replayRecord(start: GameState, entries: readonly CommandEntry[], endHour: number): ReplayRecord {
  return {
    kind: 'open-farming-replay',
    regionId: start.world.regionId,
    seed: start.world.seed,
    difficulty: start.world.difficulty,
    start: structuredClone(start),
    entries: structuredClone([...entries]),
    endHour,
  };
}

/**
 * Play `entries` from `start` (which is left alone): run the clock to each entry's hour, apply
 * it, and finally run the clock on to `toHour`. Throws if an entry lies in the past or is refused,
 * which means the game no longer plays as it did when the log was made.
 */
export function replay(start: GameState, entries: readonly CommandEntry[], ctx: ApplyContext, toHour?: number): GameState {
  const s = structuredClone(start);
  for (const [i, e] of entries.entries()) {
    if (e.hour < s.world.hour) throw new Error(`Replay entry ${i} is at hour ${e.hour}, but the game is already at ${s.world.hour}.`);
    tickHours(s, e.hour - s.world.hour);
    const err = apply(s, e.farmId, e.cmd, ctx);
    if (err) throw new Error(`Replay diverged at entry ${i} (hour ${e.hour}, ${e.cmd.type}): ${err}`);
  }
  if (toHour !== undefined && toHour > s.world.hour) tickHours(s, toHour - s.world.hour);
  return s;
}

/** Play a whole record again, up to the hour it ended. */
export function replayAll(r: ReplayRecord, ctx: ApplyContext): GameState {
  return replay(r.start, r.entries, ctx, r.endHour);
}
