import { useStore, type Note } from './store';

const ICON: Partial<Record<Note['kind'], string>> = { reminder: '🔔', warn: '⚠️', error: '⚠️', celebrate: '✨', good: '🌱' };

/**
 * The notification tray, just above the Diary button: reminders stay until dealt with, warnings and
 * feedback fade. Everything else waits in the diary. A card opens its field, or else the diary.
 */
export function Notifications({ floating = false }: { floating?: boolean }) {
  const notes = useStore((s) => s.notes);
  const dismiss = useStore((s) => s.dismiss);
  const dismissAll = useStore((s) => s.dismissAll);
  const open = (n: Note) => {
    const st = useStore.getState();
    if (n.fieldId) st.selectField(n.fieldId, true);
    else if (n.kind !== 'error' && st.panel !== 'log') st.setPanel('log');
    dismiss(n.id);
  };
  return (
    <div className={`notes ${floating ? 'floating' : ''}`} aria-live="polite">
      {notes.length > 2 && (
        <button className="notes-clear" onClick={dismissAll}>
          Dismiss all
        </button>
      )}
      {notes.map((n) => (
        <div key={n.id} className={`note card note-${n.kind}`} role="status">
          <button className="note-body" onClick={() => open(n)} title={n.fieldId ? 'Open the field' : n.kind === 'error' ? undefined : 'Open the diary'}>
            {ICON[n.kind] && <span className="note-icon">{ICON[n.kind]}</span>}
            <span>{n.msg}</span>
            {n.count > 1 && <span className="tag">×{n.count}</span>}
          </button>
          <button className="note-close" onClick={() => dismiss(n.id)} aria-label="Dismiss">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
