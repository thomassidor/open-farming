// Which game host this page uses. The real app runs the simulation in a Web Worker; `?host=local`
// (or a browser without module workers, or a worker that fails to start) runs it in the page.
import type { Region } from '../geo/region';
import { regionContext } from '../geo/context';
import type { GameHost } from '../host/host';
import { LocalHost } from '../host/local';
import { WorkerHost } from '../host/workerHost';

/** The host asked for in the URL (`?host=local` or `?host=worker`), if any. */
function askedFor(): string | null {
  try {
    return new URLSearchParams(location.search).get('host');
  } catch {
    return null;
  }
}

/** Start a game host for `region`: a WorkerHost when possible, else a LocalHost. */
export async function createHost(region: Region): Promise<GameHost> {
  const dev = import.meta.env.DEV;
  const local = () => new LocalHost(regionContext(region), { freeze: dev });
  if (askedFor() === 'local' || typeof Worker === 'undefined') return local();
  const url = new URL(`${import.meta.env.BASE_URL}data/regions/${region.id}.json`, location.href).href;
  let host: WorkerHost | null = null;
  try {
    host = new WorkerHost(url, { dev, freeze: dev });
    await host.ready;
    return host;
  } catch (e) {
    host?.dispose();
    console.warn(`Running the game in the page: ${(e as Error)?.message ?? e}`);
    return local();
  }
}
