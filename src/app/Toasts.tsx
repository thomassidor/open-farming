import { useStore } from './store';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const notices = useStore((s) => s.notices);
  const dismiss = useStore((s) => s.dismiss);
  const open = (id: number, fieldId: string) => {
    useStore.getState().selectField(fieldId, true);
    dismiss(id);
  };
  return (
    <div className="toasts" aria-live="polite">
      {notices.map((n) => (
        <div key={n.id} className="notice card" role="status">
          <span>🔔 {n.msg}</span>
          <div className="btn-row">
            {n.fieldId && (
              <button className="btn small primary" onClick={() => open(n.id, n.fieldId!)}>
                Open field
              </button>
            )}
            <button className="btn small ghost" onClick={() => dismiss(n.id)}>
              Dismiss
            </button>
          </div>
        </div>
      ))}
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.msg}
        </div>
      ))}
    </div>
  );
}
