// LocalHost: the game host in the page itself. Messages go straight to a `HostCore` and back,
// through the same protocol as every other transport, so the UI never touches the live game here
// either. Used by tests, as the fallback when Web Workers aren't available, and with `?host=local`.
import type { ApplyContext } from '../sim/apply';
import type { GameState } from '../sim/state';
import { HostCore, type HostCoreOptions } from './core';
import { HostClient } from './host';
import type { ClientMessage } from './protocol';

/** How often the clock steps when the host runs its own timer. About a frame. */
export const STEP_MS = 16;

export interface LocalHostOptions extends HostCoreOptions {
  /** Run the clock from a timer (the default). Tests leave it off and call `step` themselves. */
  timer?: boolean;
  /** Freeze the game copies the UI gets (development). */
  freeze?: boolean;
}

export class LocalHost extends HostClient {
  readonly kind = 'local';
  /** The host itself. Only tests and the debug hook should reach in here. */
  readonly core: HostCore;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;

  constructor(ctx: ApplyContext, opts: LocalHostOptions = {}) {
    super(opts.freeze);
    this.core = new HostCore(ctx, (msg) => this.receive(msg), opts);
    if (opts.timer ?? true) {
      this.last = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now();
        this.step((now - this.last) / 1000, now);
        this.last = now;
      }, STEP_MS);
    }
  }

  /** Run the clock on by `dtSec` real seconds. */
  step(dtSec: number, nowMs = performance.now()) {
    this.core.advance(dtSec, nowMs);
  }

  protected post(msg: ClientMessage) {
    this.core.handle(msg);
  }

  /** In the page the function runs as it is, closures and all. */
  override debug(fn: (s: GameState, arg: any, kit: any) => unknown, arg?: unknown): Promise<unknown> {
    try {
      return Promise.resolve(this.core.debug(fn, arg));
    } catch (e) {
      return Promise.reject(e);
    }
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
