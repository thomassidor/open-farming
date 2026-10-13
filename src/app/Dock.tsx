import { hasPerk, learnable } from '../sim/progress';
import { unreadCount, useGameSelector, useStore, type PanelId } from './store';
import { Notifications } from './Notifications';

const ITEMS: { id: PanelId; icon: string; label: string }[] = [
  { id: 'fields', icon: '🗺️', label: 'Fields' },
  { id: 'build', icon: '🏠', label: 'Build' },
  { id: 'machinery', icon: '🚜', label: 'Machinery' },
  { id: 'animals', icon: '🐄', label: 'Animals' },
  { id: 'market', icon: '🌾', label: 'Market' },
  { id: 'finance', icon: '🏦', label: 'Finance' },
  { id: 'stats', icon: '📊', label: 'Stats' },
  { id: 'plan', icon: '📅', label: 'Plan' },
  { id: 'progress', icon: '📖', label: 'Farm book' },
  { id: 'rivals', icon: '🏁', label: 'Neighbours' },
  { id: 'log', icon: '📜', label: 'Diary' },
];

export function Dock() {
  const panel = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const racing = useStore((s) => !!s.game?.world.race);
  // A dot on the farm book while there is something to learn.
  const canLearn = useGameSelector(({ farm }) => learnable(farm).length > 0);
  // The crop plan comes with the farm office.
  const planner = useGameSelector(({ farm }) => hasPerk(farm, 'planner'));
  // A red count on the diary for news the player hasn't read.
  const seen = useStore((s) => s.diarySeen);
  const unread = useGameSelector(({ farm }) => unreadCount(farm.log, seen));
  return (
    // The tray sits outside the dock's own box, which scrolls sideways on narrow screens and would clip it.
    <div className="dock-wrap">
      <Notifications />
      <nav className="dock">
      {ITEMS.filter((i) => (i.id !== 'rivals' || racing) && (i.id !== 'plan' || planner)).map((i) => (
        <button key={i.id} className={`dock-btn ${panel === i.id ? 'on' : ''}`} onClick={() => setPanel(i.id)}>
          <span className="dock-icon">
            {i.icon}
            {i.id === 'progress' && canLearn && <span className="dock-dot" aria-label="Something to learn" />}
            {i.id === 'log' && unread > 0 && panel !== 'log' && (
              <span className="dock-badge" aria-label={`${unread} new in the diary`}>
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </span>
          <span>{i.label}</span>
        </button>
      ))}
      </nav>
    </div>
  );
}
