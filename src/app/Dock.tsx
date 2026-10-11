import { useStore, type PanelId } from './store';

const ITEMS: { id: PanelId; icon: string; label: string }[] = [
  { id: 'fields', icon: '🗺️', label: 'Fields' },
  { id: 'build', icon: '🏠', label: 'Build' },
  { id: 'machinery', icon: '🚜', label: 'Machinery' },
  { id: 'animals', icon: '🐄', label: 'Animals' },
  { id: 'market', icon: '🌾', label: 'Market' },
  { id: 'finance', icon: '🏦', label: 'Finance' },
  { id: 'rivals', icon: '🏁', label: 'Neighbours' },
  { id: 'log', icon: '📜', label: 'Diary' },
];

export function Dock() {
  const panel = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const rivals = useStore((s) => s.game?.rivals.length ?? 0);
  return (
    <nav className="dock">
      {ITEMS.filter((i) => i.id !== 'rivals' || rivals > 0).map((i) => (
        <button key={i.id} className={`dock-btn ${panel === i.id ? 'on' : ''}`} onClick={() => setPanel(i.id)}>
          <span className="dock-icon">{i.icon}</span>
          <span>{i.label}</span>
        </button>
      ))}
    </nav>
  );
}
