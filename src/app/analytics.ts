import type { Command } from '../sim/apply';
import { CHANGELOG } from './changelog';

// A few milestones counted as custom events in tallykeeper (Thomas's own analytics, no cookies, no
// personal data), through the tracker `index.html` loads. Only what the player does in the UI, never
// anything from the game state that could tell one player from another: no ids, seeds or places beyond
// the village chosen. The tracker itself sends nothing on localhost or under Playwright.
// See docs/decisions.md.

type Props = Record<string, string | number>;
type Tallykeeper = ((name: string, props?: Props) => void) & { q?: [string, Props?][] };

/** The newest changelog date stands in for a version: it moves whenever players notice a change. */
const VERSION = CHANGELOG[0]?.date ?? '';

/** Count one event. Never throws. Before the tracker has loaded, events wait in its queue. */
export function track(name: string, props: Props = {}): void {
  try {
    const w = window as Window & { tallykeeper?: Tallykeeper };
    if (!w.tallykeeper) {
      const queue: Tallykeeper = (n, p) => { (queue.q ??= []).push([n, p]); };
      w.tallykeeper = queue;
    }
    w.tallykeeper(name, { ...props, version: VERSION });
  } catch {
    // analytics must never break the game
  }
}

/** Count a command the farm carried out, if it is one of the milestones worth knowing about. */
export function trackCommand(cmd: Command): void {
  switch (cmd.type) {
    case 'startFarm':
      return track('Farm started');
    case 'buyField':
      return track('Field acquired', { how: 'buy' });
    case 'leaseField':
      return track('Field acquired', { how: 'lease' });
    case 'buyMachine':
      return track('Machine bought', { machine: cmd.machine });
    case 'buyAnimals':
      return track('Animals bought', { species: cmd.species });
    case 'placeBuilding':
      return track('Building placed', { building: cmd.building });
    case 'buildWing':
      return track('Building placed', { building: cmd.wing });
    case 'learnNode':
      return track('Skill learned', { node: cmd.node });
    case 'takeLoan':
      return track('Loan taken');
    case 'startOrganic':
      return track('Organic started');
  }
}
