// The game host's core: the one place that holds the live, mutable game. It owns the state, the
// region's ApplyContext, the clock (speed, pause, ticks), this session's replay log, and turns
// changes into protocol messages for its clients. It has no transport and no DOM, so the same
// code runs in the page (LocalHost), in a Web Worker (WorkerHost) and, later, in a Node server.
// Clients never see its objects: every message carries fresh copies.
import type { ApplyContext, Command } from '../sim/apply';
import { applyLogged, replayRecord, type CommandEntry, type ReplayRecord } from '../sim/replay';
import { refreshFieldFacts } from '../sim/fields';
import { refreshFarmsteads } from '../sim/farmstead';
import { tickHour, tickHours } from '../sim/tick';
import * as stateKit from '../sim/state';
import * as progressKit from '../sim/progress';
import { newGame, type FarmId, type GameState } from '../sim/state';
import { Differ, PROTOCOL_VERSION, SPEEDS, type ClientMessage, type ClockInfo, type HostMessage, type OpenGame } from './protocol';

/** Most game hours one `advance` runs; beyond that the clock drops time rather than freeze the host. */
export const MAX_TICKS_PER_STEP = 200;
/** Longest real time one `advance` counts, so a stalled host (a hidden tab, a debugger) doesn't race to catch up. */
export const MAX_STEP_SEC = 0.25;

export interface HostCoreOptions {
  /**
   * Least real time between updates while the clock runs. 0 (the default) sends one after every
   * step that ran a game hour, so a client always knows the current hour and only interpolates
   * within it; a network host would raise it to save bandwidth.
   */
  minUpdateMs?: number;
  /** Development: honour `debug` messages, which run code sent as source text. Never in production. */
  debugSource?: boolean;
}

/** What the debug hook's function gets besides the state: the sim's state and farm-book helpers, and `tickHours` to age a game (perf setups). */
export const DEBUG_KIT = { ...stateKit, ...progressKit, tickHours };
export type DebugFn = (s: GameState, arg: unknown, kit: typeof DEBUG_KIT) => unknown;

/**
 * The authoritative game. Transports call `handle` with each client message and `advance` from a
 * timer; everything for the clients comes out through `out`.
 */
export class HostCore {
  private s: GameState | null = null;
  private speed = 2;
  /** Game hours run up but not yet ticked (0–1). */
  private acc = 0;
  private seq = 0;
  private differ = new Differ();
  /** The state changed since the last update. */
  private dirty = false;
  private lastUpdate = -Infinity;
  /** The clock rate clients were last told, to tell them again when it changes. */
  private toldRate = -1;
  /** This session's replay log: where it started and every command done since. */
  private session: { start: GameState; entries: CommandEntry[] } | null = null;

  constructor(
    private ctx: ApplyContext,
    private out: (msg: HostMessage) => void,
    private opts: HostCoreOptions = {},
  ) {}

  /** The live game. Only for code running beside the host (tests, the local debug hook); never hand it to a client. */
  get state(): GameState | null {
    return this.s;
  }

  /** Game hours per real second the clock runs at now: 0 while paused, or before any player has a farm. */
  hoursPerSec(): number {
    const s = this.s;
    if (!s || !Object.values(s.farms).some((f) => f.controller.kind === 'human' && f.homeFieldId)) return 0;
    return SPEEDS[this.speed] ?? 0;
  }

  clock(): ClockInfo {
    return { hour: (this.s?.world.hour ?? 0) + this.acc, hoursPerSec: this.hoursPerSec(), speed: this.speed };
  }

  /** Handle one client message. */
  handle(msg: ClientMessage) {
    const reply = (id: number, value?: unknown, error?: string) => this.out({ t: 'reply', id, ...(error === undefined ? { value } : { error }) });
    try {
      switch (msg.t) {
        case 'open':
          this.open(msg.game);
          return reply(msg.id, null);
        case 'close':
          this.close();
          return reply(msg.id, null);
        case 'send':
          return reply(msg.id, this.send(msg.farmId, msg.cmd));
        case 'speed':
          return this.setSpeed(msg.speed);
        case 'resync':
          return this.full();
        case 'snapshot':
          return reply(msg.id, this.snapshot());
        case 'replay':
          return reply(msg.id, this.replay());
        case 'debug': {
          if (!this.opts.debugSource) return reply(msg.id, undefined, 'Debugging is only available in development builds.');
          const fn = new Function(`return (${msg.fn});`)() as DebugFn;
          return reply(msg.id, this.debug(fn, msg.arg));
        }
      }
    } catch (e) {
      if ('id' in msg) reply(msg.id, undefined, String((e as Error)?.message ?? e));
      else throw e;
    }
  }

  /** Open a game (a copy of the given state, or a new one); clients get it in full. */
  open(game: OpenGame) {
    const s = 'state' in game ? structuredClone(game.state) : newGame(game.newGame.regionId, game.newGame.seed, game.newGame.difficulty);
    // A save may predate a fact about its fields (natural water); the region knows it.
    if ('state' in game) {
      refreshFieldFacts(s, (id) => this.ctx.fieldInfo(id));
      refreshFarmsteads(s, (farm, house) => this.ctx.wingRoom(farm, house, house.id));
    }
    this.s = s;
    this.acc = 0;
    this.session = { start: structuredClone(s), entries: [] };
    this.full();
  }

  /** Close the game; clients are told there is none. */
  close() {
    this.s = null;
    this.session = null;
    this.acc = 0;
    this.full();
  }

  /**
   * Apply a command as `farmId` and log it for the replay. Returns null when done or the
   * player-facing refusal; a command that was done reaches the clients at once.
   */
  send(farmId: FarmId, cmd: Command): string | null {
    const s = this.s;
    if (!s || !this.session) return 'No game is open.';
    const err = applyLogged(s, this.session.entries, farmId, cmd, this.ctx);
    if (!err) {
      this.dirty = true;
      this.update();
    }
    return err;
  }

  /** Change the speed (an index into `SPEEDS`); clients hear of it at once. */
  setSpeed(speed: number) {
    if (!(speed >= 0 && speed < SPEEDS.length) || Math.floor(speed) !== speed) return;
    this.speed = speed;
    this.update();
  }

  /**
   * Run the clock on by `dtSec` real seconds (capped) and send what changed. `nowMs` is the
   * transport's clock, used only to space updates out.
   */
  advance(dtSec: number, nowMs: number) {
    const s = this.s;
    if (!s) return;
    const rate = this.hoursPerSec();
    this.acc += Math.min(MAX_STEP_SEC, Math.max(0, dtSec)) * rate;
    let ticks = 0;
    while (this.acc >= 1 && ticks < MAX_TICKS_PER_STEP) {
      tickHour(s);
      this.acc -= 1;
      ticks++;
    }
    if (ticks === MAX_TICKS_PER_STEP) this.acc = 0;
    if (ticks) this.dirty = true;
    if (rate !== this.toldRate || (this.dirty && nowMs - this.lastUpdate >= (this.opts.minUpdateMs ?? 0))) {
      this.lastUpdate = nowMs;
      this.update();
    }
  }

  /** A copy of the game, for saving. */
  snapshot(): GameState | null {
    return this.s && structuredClone(this.s);
  }

  /** This session's replay record and, at the same moment, the state it should replay to. */
  replay(): { record: ReplayRecord; state: GameState } | null {
    const s = this.s;
    if (!s || !this.session) return null;
    return { record: replayRecord(this.session.start, this.session.entries, s.world.hour), state: structuredClone(s) };
  }

  /**
   * Development: change the live game directly (cheats, scripted setups). The replay record
   * starts again from the changed state, since no command explains the change.
   */
  debug(fn: DebugFn, arg?: unknown): unknown {
    const s = this.s;
    if (!s) throw new Error('No game is open.');
    const value = fn(s, arg, DEBUG_KIT);
    this.session = { start: structuredClone(s), entries: [] };
    this.dirty = true;
    this.update();
    // Only plain data goes back to the client.
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value) ?? 'null');
  }

  /** Send the whole game, starting a new sequence of patches. */
  private full() {
    this.differ.reset(this.s);
    this.dirty = false;
    this.toldRate = this.hoursPerSec();
    this.out({ t: 'full', v: PROTOCOL_VERSION, seq: ++this.seq, game: this.s && structuredClone(this.s), clock: this.clock() });
  }

  /** Send what changed since the last update, with the clock. */
  private update() {
    if (!this.s) return;
    const { set, del } = this.dirty ? this.differ.diff(this.s) : { set: [], del: [] };
    this.dirty = false;
    this.toldRate = this.hoursPerSec();
    this.out({ t: 'patch', seq: ++this.seq, set, del, clock: this.clock() });
  }
}
