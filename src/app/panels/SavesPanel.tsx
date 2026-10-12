import { useEffect, useState } from 'react';
import { formatShortDate } from '../../sim/calendar';
import { formatMoney } from '../../sim/economy';
import { AUTOSAVE, CANT_OPEN, cantOpen, deleteSave, importSave, listSaves, loadGame, opensOnThisMap, type SaveMeta } from '../../save/persistence';
import type { GameState } from '../../sim/state';
import { LOAD_FAILED, trySave, tryExport } from '../saving';
import { useGame, useStore } from '../store';
import { ConfirmButton } from '../ui';

export function SavesPanel() {
  useGame();
  const toast = useStore((s) => s.toast);
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [name, setName] = useState('My farm');
  const refresh = () => void listSaves().then(setSaves);
  useEffect(refresh, []);

  const use = (loaded: GameState) => void useStore.getState().openGame(loaded);

  return (
    <>
      <div className="buy-row">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        {/* Saving over a farm already saved under this name asks first. */}
        <ConfirmButton
          className="btn primary small"
          ask={saves.some((s) => s.slot === name.trim())}
          confirm={`Sure? Replace “${name.trim()}”`}
          disabled={!name.trim() || name.trim() === AUTOSAVE}
          onConfirm={async () => {
            if (await trySave(name.trim())) toast('Saved.', 'good');
            refresh();
          }}
        >
          Save
        </ConfirmButton>
      </div>
      <ul className="list">
        {saves.map((s) => (
          <li key={s.slot}>
            <span>{s.slot === AUTOSAVE ? 'Autosave' : s.slot}</span>
            <span className="muted small">
              {formatShortDate(s.hour)} · {formatMoney(s.money)}
            </span>
            <span className="inline">
              {opensOnThisMap(s) ? (
                <button
                  className="btn small"
                  onClick={async () => {
                    const loaded = await loadGame(s.slot);
                    if (loaded) use(loaded);
                    else toast(LOAD_FAILED, 'error');
                  }}
                >
                  Load
                </button>
              ) : (
                <span className="muted small" title={CANT_OPEN[cantOpen(s.version)!].error}>
                  {cantOpen(s.version) === 'newerGame' ? 'Newer version' : 'Older map'}
                </span>
              )}
              {s.slot !== AUTOSAVE && (
                <ConfirmButton
                  confirm="Sure? Delete it"
                  onConfirm={async () => {
                    try {
                      await deleteSave(s.slot);
                    } catch {
                      toast('Couldn’t delete that save. Try again in a moment.', 'error');
                    }
                    refresh();
                  }}
                >
                  Delete
                </ConfirmButton>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div className="btn-row">
        <button className="btn small" onClick={() => void tryExport()}>
          Export to file
        </button>
        <label className="btn small">
          Import from file
          <input
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                use(await importSave(f));
              } catch (err: any) {
                toast(err.message, 'error');
              }
            }}
          />
        </label>
        <button
          className="btn ghost small danger"
          onClick={async () => {
            // Stay with the farm if it couldn't be saved, so nothing is lost; export still works.
            if (await trySave(AUTOSAVE)) useStore.getState().closeGame();
          }}
        >
          Back to title
        </button>
      </div>
      <p className="muted small">The game autosaves every 20 seconds. Saves live in this browser; export them to move a farm to another computer.</p>
    </>
  );
}
