// Saving from the UI: the browser can refuse (storage full, private mode), and the player
// should hear about it calmly rather than lose a farm without a word. What is saved is the
// host's own copy of the game (`host.snapshot()`), not the page's, so a save is never an update behind.
import { AUTOSAVE, exportSave, saveGame } from '../save/persistence';
import type { GameState } from '../sim/state';
import { useStore } from './store';

export const SAVE_FAILED = 'Couldn’t save the farm — your browser storage may be full.';
export const LOAD_FAILED = 'That save could not be loaded.';

/** The game as the host has it now, or null when there is none. */
export async function hostSnapshot(): Promise<GameState | null> {
  return (await useStore.getState().host?.snapshot()) ?? null;
}

/** Save the host's game to a slot; on failure show a toast and resolve false. */
export async function trySave(slot: string): Promise<boolean> {
  try {
    const g = await hostSnapshot();
    if (!g) throw new Error('no game');
    await saveGame(slot, g, useStore.getState().me);
    return true;
  } catch {
    useStore.getState().toast(SAVE_FAILED, 'error');
    return false;
  }
}

/** Download the host's game as a file. */
export async function tryExport(): Promise<void> {
  const g = await hostSnapshot().catch(() => null);
  if (g) exportSave(g);
  else useStore.getState().toast(SAVE_FAILED, 'error');
}

/**
 * Save the farm to the autosave and go back to the title screen, where "Continue" picks it up again.
 * If the save fails the game stays open (the toast says why), so quitting never loses a farm.
 */
export async function quitToTitle(): Promise<void> {
  const { me } = useStore.getState();
  try {
    const g = await hostSnapshot();
    if (g?.farms[me]?.homeFieldId) await saveGame(AUTOSAVE, g, me);
  } catch (e) {
    console.warn(`Couldn't save before quitting: ${(e as Error)?.message ?? e}`);
    useStore.getState().toast(SAVE_FAILED, 'error');
    return;
  }
  useStore.getState().closeGame();
}
