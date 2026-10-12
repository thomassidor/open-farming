// WorkerHost: the game host in a Web Worker, so the simulation's ticks never hold up a frame on
// the main thread. Protocol messages cross with postMessage; the worker loads the region itself.
import { HostClient } from './host';
import type { ClientMessage, HostMessage } from './protocol';

/** What the page sends the worker: the region to load first, then protocol messages. */
export type WorkerInbound = { t: 'init'; regionUrl: string; dev: boolean } | ClientMessage;
/** What the worker sends besides protocol messages: whether it got going. */
export type WorkerOutbound = { t: 'ready' } | { t: 'failed'; error: string };

/** How long a worker may take to load the region before the page gives up on it. */
const READY_TIMEOUT_MS = 20_000;

export class WorkerHost extends HostClient {
  readonly kind = 'worker';
  private worker: Worker;
  /** Resolves once the worker has loaded the region and runs the host; rejects if it can't. */
  readonly ready: Promise<void>;

  /** `regionUrl` must be absolute: the worker resolves relative URLs against its own script. */
  constructor(regionUrl: string, opts: { dev?: boolean; freeze?: boolean } = {}) {
    super(opts.freeze);
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.ready = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('The game worker did not start in time.')), READY_TIMEOUT_MS);
      this.worker.onmessage = (e: MessageEvent<HostMessage | WorkerOutbound>) => {
        const msg = e.data;
        if (msg.t === 'ready') {
          clearTimeout(timeout);
          resolve();
        } else if (msg.t === 'failed') {
          clearTimeout(timeout);
          reject(new Error(msg.error));
        } else this.receive(msg);
      };
      this.worker.onerror = (e) => {
        clearTimeout(timeout);
        const why = `The game worker stopped: ${e.message || 'unknown error'}`;
        this.failPending(why);
        reject(new Error(why));
      };
    });
    this.worker.postMessage({ t: 'init', regionUrl, dev: !!opts.dev } satisfies WorkerInbound);
  }

  protected post(msg: ClientMessage) {
    this.worker.postMessage(msg);
  }

  dispose() {
    this.worker.terminate();
    this.failPending('The game host was closed.');
  }
}
