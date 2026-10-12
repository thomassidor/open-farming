// Saving from the UI: the browser can refuse (storage full, private mode), and the player
// should hear about it calmly rather than lose a farm without a word.
import { saveGame } from '../save/persistence';
import type { GameState } from '../sim/state';
import { useStore } from './store';

export const SAVE_FAILED = 'Couldn’t save the farm — your browser storage may be full.';
export const LOAD_FAILED = 'That save could not be loaded.';

/** Save to a slot; on failure show a toast and resolve false. */
export async function trySave(slot: string, g: GameState): Promise<boolean> {
  try {
    await saveGame(slot, g, useStore.getState().me);
    return true;
  } catch {
    useStore.getState().toast(SAVE_FAILED, 'error');
    return false;
  }
}
