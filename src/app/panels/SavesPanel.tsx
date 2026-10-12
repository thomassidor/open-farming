import { useEffect, useState } from 'react';
import { formatShortDate } from '../../sim/calendar';
import { formatMoney } from '../../sim/economy';
import { AUTOSAVE, deleteSave, exportSave, importSave, listSaves, loadGame, saveGame, type SaveMeta } from '../../save/persistence';
import { useGame, useStore } from '../store';
import { ConfirmButton } from '../ui';

export function SavesPanel() {
  const g = useGame();
  const toast = useStore((s) => s.toast);
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [name, setName] = useState('My farm');
  const refresh = () => void listSaves().then(setSaves);
  useEffect(refresh, []);

  const use = (s: typeof g) => useStore.getState().openGame(s);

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
            await saveGame(name.trim(), g);
            toast('Saved.', 'good');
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
              <button
                className="btn small"
                onClick={async () => {
                  const loaded = await loadGame(s.slot);
                  if (loaded) use(loaded);
                }}
              >
                Load
              </button>
              {s.slot !== AUTOSAVE && (
                <ConfirmButton
                  confirm="Sure? Delete it"
                  onConfirm={async () => {
                    await deleteSave(s.slot);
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
        <button className="btn small" onClick={() => exportSave(g)}>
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
            await saveGame(AUTOSAVE, g);
            useStore.setState({ game: null, panel: null, selectedFieldId: null, placing: null });
            useStore.getState().map?.setSelected(null);
            useStore.getState().map?.setPlacement(null);
          }}
        >
          Back to title
        </button>
      </div>
      <p className="muted small">The game autosaves every 20 seconds. Saves live in this browser; export them to move a farm to another computer.</p>
    </>
  );
}
