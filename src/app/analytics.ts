import { init, trackEvent } from '@aptabase/web';
import type { Command } from '../sim/apply';
import { CHANGELOG } from './changelog';

// Anonymous usage counts through Aptabase (EU, no cookies). Only what the player does in the UI,
// never anything from the game state that could tell one player from another: no ids, seeds or places
// beyond the village chosen. See docs/decisions.md.

const PREF_KEY = 'marklands.analytics';
/** How often a game left open says it is still being played, so sessions get a length. */
const HEARTBEAT_MS = 10 * 60 * 1000;

type Props = Record<string, string | number>;

let on = false;
let playing = false;

/** Whether this browser shares usage counts (the Settings toggle). On unless turned off. */
export function analyticsEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Turn sharing on or off for this browser. Turning it on takes effect on the next visit. */
export function setAnalyticsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? '1' : '0');
  } catch {
    // the choice still holds for this visit
  }
  if (!enabled) on = false;
}

/** The browser asks not to be tracked (Do Not Track or Global Privacy Control). */
function browserOptsOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
}

/** Start sending usage counts, unless there is no key, the player or browser opted out, or a test drives the page. */
export function initAnalytics(): void {
  const key = import.meta.env.VITE_APTABASE_APP_KEY as string | undefined;
  // Automated runs (the smoke test) send nothing; `?analytics=debug` lets a dev build send anyway.
  const forced = import.meta.env.DEV && new URLSearchParams(location.search).get('analytics') === 'debug';
  if (!key || !analyticsEnabled() || browserOptsOut() || (navigator.webdriver && !forced)) return;
  try {
    // The newest changelog date stands in for a version: it moves whenever players notice a change.
    init(key, { appVersion: CHANGELOG[0]?.date, isDebug: import.meta.env.DEV });
  } catch {
    return;
  }
  on = true;
  track('app_opened');
  setInterval(() => {
    if (playing && document.visibilityState === 'visible') track('still_playing');
  }, HEARTBEAT_MS);
}

/** Count one event. Never throws; does nothing when sharing is off. */
export function track(name: string, props?: Props): void {
  if (!on) return;
  trackEvent(name, props).catch(() => {});
}

/** Whether a game is open, for the heartbeat. */
export function setPlaying(p: boolean): void {
  playing = p;
}

/** Count a command the farm carried out, if it is one of the milestones worth knowing about. */
export function trackCommand(cmd: Command): void {
  switch (cmd.type) {
    case 'startFarm':
      return track('farm_started');
    case 'buyField':
      return track('field_acquired', { how: 'buy' });
    case 'leaseField':
      return track('field_acquired', { how: 'lease' });
    case 'buyMachine':
      return track('machine_bought', { machine: cmd.machine });
    case 'buyAnimals':
      return track('animals_bought', { species: cmd.species });
    case 'placeBuilding':
      return track('building_placed', { building: cmd.building });
    case 'buildWing':
      return track('building_placed', { building: cmd.wing });
    case 'learnNode':
      return track('node_learned', { node: cmd.node });
    case 'takeLoan':
      return track('loan_taken');
    case 'startOrganic':
      return track('organic_started');
  }
}
