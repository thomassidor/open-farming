// The Web Worker that runs the game host off the main thread (see `WorkerHost`). It loads the
// region's baked data itself, from the URL the page sends, so the page doesn't copy megabytes of
// geometry across, and then runs a `HostCore` on a timer, passing protocol messages through.
import { regionContext } from '../geo/context';
import { regionFromData } from '../geo/region';
import { dispatchFor } from '../geo/dispatch';
import { HostCore } from './core';
import { STEP_MS } from './local';
import type { ClientMessage, HostMessage } from './protocol';
import type { WorkerInbound, WorkerOutbound } from './workerHost';

const post = (msg: WorkerOutbound | HostMessage) => (self as unknown as Worker).postMessage(msg);

let core: HostCore | null = null;
/** Messages that arrive before the region has loaded, handled in order once it has. */
const queue: ClientMessage[] = [];

self.onmessage = (e: MessageEvent<WorkerInbound>) => {
  const msg = e.data;
  if (msg.t === 'init') return void init(msg.regionUrl, msg.dev);
  if (core) core.handle(msg);
  else queue.push(msg);
};

async function init(regionUrl: string, dev: boolean) {
  try {
    const res = await fetch(regionUrl);
    if (!res.ok) throw new Error(`Could not load the region (${res.status})`);
    const region = regionFromData(await res.json());
    const ctx = regionContext(region);
    const host = new HostCore(ctx, post, { debugSource: dev });
    core = host;
    for (const m of queue.splice(0)) host.handle(m);
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      host.advance((now - last) / 1000, now);
      last = now;
    }, STEP_MS);
    post({ t: 'ready' });
    // Build the region's road dispatch now, while the player looks around, rather than on the first job order.
    setTimeout(() => dispatchFor(region), 0);
  } catch (err) {
    post({ t: 'failed', error: String((err as Error)?.message ?? err) });
  }
}
