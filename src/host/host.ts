// The client side of a game host: what the UI and the map talk to. A `GameHost` sends commands
// and the speed to wherever the simulation runs, and keeps a read-only copy of the game that the
// host's updates bring up to date. `HostClient` does all of that over two functions, one to post a
// message to the host and one the transport calls with each message back, so a transport (in the
// page, a Web Worker, later WebRTC) only has to move messages.
import type { Command } from '../sim/apply';
import type { ReplayRecord } from '../sim/replay';
import type { FarmId, GameState } from '../sim/state';
import { PROTOCOL_VERSION, applyPatch, deepFreeze, type ClientMessage, type ClockInfo, type HostMessage, type OpenGame } from './protocol';

/** Where the simulation runs. */
export type HostKind = 'local' | 'worker' | 'remote';

/** One step of the game as the client sees it. */
export interface HostUpdate {
  /** The game now (read-only; null when none is open). */
  game: Readonly<GameState> | null;
  /** A whole new game (opened, loaded, resynced) rather than a change to the one before. */
  full: boolean;
}

/** The host's clock as this client estimates it right now. */
export interface ClientClock {
  /** Part of the current game hour (`game.world.hour`) that has passed, 0 to just under 1. */
  frac: number;
  /** Game hours per real second the host's clock runs at (0 when paused or not started). */
  hoursPerSec: number;
}

/**
 * A game simulation somewhere else, as the UI sees it. The UI never holds the live game: it
 * reads `game` (frozen in development), sends commands, and gets updates through `subscribe`.
 */
export interface GameHost {
  readonly kind: HostKind;
  /** The latest copy of the game, or null when none is open. Replaced, never changed, by updates. */
  readonly game: Readonly<GameState> | null;
  /** Counts the whole games received (open, load, resync), so a viewer can tell a new game from an update. */
  readonly epoch: number;
  /** Open a game on the host: a state (a save) or a new game's parameters. Resolves once this client has it. */
  open(game: OpenGame): Promise<void>;
  /** Close the game on the host. `game` is null at once. */
  close(): Promise<void>;
  /** Send a command as `farmId`. Resolves to null when done (the change has arrived by then) or the player-facing refusal. */
  send(farmId: FarmId, cmd: Command): Promise<string | null>;
  /** Ask for a speed (an index into `SPEEDS`). */
  setSpeed(speed: number): void;
  /** Listen to updates; returns the unsubscribe function. */
  subscribe(listener: (u: HostUpdate) => void): () => void;
  /** Where the host's clock is now, carried on from the last update at its speed. */
  clockAt(nowMs: number): ClientClock;
  /** A copy of the game straight from the host, for saving. */
  snapshot(): Promise<GameState | null>;
  /** This session's replay record and the host's state at the same moment. */
  replay(): Promise<{ record: ReplayRecord; state: GameState } | null>;
  /**
   * Development only: run `fn(state, arg, kit)` on the host's live game (cheats, scripted setups).
   * `fn` must be self-contained, as it may run in another thread: pass data through `arg`, and use
   * `kit` (the sim's state and farm-book helpers) rather than imports. Resolves to its result as JSON.
   */
  debug(fn: (s: GameState, arg: any, kit: any) => unknown, arg?: unknown): Promise<unknown>;
  /** Stop the host and its transport. */
  dispose(): void;
}

/** Transports extend this: implement `post` and call `receive` with each message from the host. */
export abstract class HostClient implements GameHost {
  abstract readonly kind: HostKind;
  game: Readonly<GameState> | null = null;
  epoch = 0;
  private seq = 0;
  /** Waiting for a full state (after open, close or a missed update): patches meanwhile are for an older game. */
  private stale = false;
  private clock: ClockInfo & { at: number } = { hour: 0, hoursPerSec: 0, speed: 2, at: 0 };
  /** The time `clockAt` last gave, which it never goes back from within an hour. */
  private shown = { epoch: -1, hour: -1, frac: 0 };
  private listeners = new Set<(u: HostUpdate) => void>();
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  /** Freeze each update's new parts, so code that writes to the game fails loudly (development). */
  constructor(protected freeze = false) {}

  protected abstract post(msg: ClientMessage): void;
  abstract dispose(): void;

  /** The transport calls this with every message from the host, in order. */
  receive(msg: HostMessage) {
    if (msg.t === 'reply') {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error !== undefined) p?.reject(new Error(msg.error));
      else p?.resolve(msg.value);
      return;
    }
    if (msg.t === 'full') {
      if (msg.v !== PROTOCOL_VERSION) throw new Error(`The game host speaks protocol ${msg.v}, this page ${PROTOCOL_VERSION}.`);
      this.seq = msg.seq;
      this.stale = false;
      this.game = this.freeze && msg.game ? deepFreeze(msg.game) : msg.game;
      this.epoch++;
      this.setClock(msg.clock);
      this.emit(true);
      return;
    }
    if (this.stale) return;
    if (msg.seq !== this.seq + 1) {
      // A missed update: ask for the whole game again rather than guess.
      this.stale = true;
      this.post({ t: 'resync' });
      return;
    }
    this.seq = msg.seq;
    this.setClock(msg.clock);
    const before = this.game;
    if (before) this.game = applyPatch(before, msg, this.freeze);
    this.emit(false);
  }

  private setClock(c: ClockInfo) {
    this.clock = { ...c, at: now() };
  }

  private emit(full: boolean) {
    for (const l of this.listeners) l({ game: this.game, full });
  }

  private request<T>(msg: RequestBody): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.post({ ...msg, id } as ClientMessage);
    });
  }

  open(game: OpenGame): Promise<void> {
    this.stale = true;
    return this.request({ t: 'open', game });
  }

  close(): Promise<void> {
    this.stale = true;
    this.game = null;
    this.epoch++;
    this.emit(true);
    return this.request({ t: 'close' });
  }

  send(farmId: FarmId, cmd: Command): Promise<string | null> {
    return this.request({ t: 'send', farmId, cmd });
  }

  setSpeed(speed: number) {
    this.post({ t: 'speed', speed });
  }

  subscribe(listener: (u: HostUpdate) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  clockAt(nowMs: number): ClientClock {
    const g = this.game;
    const c = this.clock;
    if (!g) return { frac: 0, hoursPerSec: 0 };
    // The host is at most one hour past the game we have; never show more than that.
    let frac = Math.min(0.999, Math.max(0, c.hour + (Math.max(0, nowMs - c.at) / 1000) * c.hoursPerSec - g.world.hour));
    // Carrying the clock on runs a little ahead of the host when it pauses or slows down; hold
    // still until it catches up rather than step back (machines would twitch backwards).
    const shown = this.shown;
    if (shown.epoch === this.epoch && shown.hour === g.world.hour && frac < shown.frac) frac = shown.frac;
    this.shown = { epoch: this.epoch, hour: g.world.hour, frac };
    return { frac, hoursPerSec: c.hoursPerSec };
  }

  snapshot(): Promise<GameState | null> {
    return this.request({ t: 'snapshot' });
  }

  replay(): Promise<{ record: ReplayRecord; state: GameState } | null> {
    return this.request({ t: 'replay' });
  }

  debug(fn: (s: GameState, arg: any, kit: any) => unknown, arg?: unknown): Promise<unknown> {
    return this.request({ t: 'debug', fn: fn.toString(), arg });
  }

  /** Fail every request still waiting (the transport broke down). */
  protected failPending(why: string) {
    for (const p of this.pending.values()) p.reject(new Error(why));
    this.pending.clear();
  }
}

/** A client request without its id, which `request` adds. */
type RequestBody = ClientMessage extends infer M ? (M extends { id: number } ? Omit<M, 'id'> : never) : never;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
