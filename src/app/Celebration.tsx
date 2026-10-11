import { useMemo } from 'react';
import { LEVELS, TREE, unlocksOf, type NodeId } from '../sim/progress';
import { useStore } from './store';
import { UnlockArt } from './ui';

const CONFETTI_COLOURS = ['#e8b931', '#c9792b', '#5c9a3c', '#b9553b', '#f4e3b0', '#4a77ad'];

/** A burst of confetti in harvest colours. Hidden by CSS for people who prefer less motion. */
function Confetti() {
  // Visual-only randomness, so Math.random is fine here.
  const bits = useMemo(
    () =>
      Array.from({ length: 48 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.5,
        dur: 1.6 + Math.random() * 1.4,
        drift: (Math.random() - 0.5) * 160,
        spin: (Math.random() - 0.5) * 900,
        colour: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
        round: i % 3 === 0,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i
          key={i}
          className={b.round ? 'round' : ''}
          style={{
            left: `${b.left}%`,
            background: b.colour,
            animationDelay: `${b.delay}s`,
            animationDuration: `${b.dur}s`,
            ['--drift' as string]: `${b.drift}px`,
            ['--spin' as string]: `${b.spin}deg`,
          }}
        />
      ))}
    </div>
  );
}

/** The card for a new farm level or something newly learned. The game waits until the player carries on. */
export function Celebration() {
  const c = useStore((s) => s.celebration);
  const panel = useStore((s) => s.panel);
  if (!c) return null;
  const level = c.levels.length ? Math.max(...c.levels) : null;
  const nodes = c.nodes.map((id) => TREE[id as NodeId]).filter(Boolean);
  const unlocks = nodes.flatMap((n) => unlocksOf(n));
  const end = () => useStore.getState().endCelebration();
  const openBook = () => {
    end();
    useStore.setState({ panel: 'progress' });
  };
  return (
    <div className="celebrate-backdrop" onClick={end}>
      <Confetti />
      <div className="celebrate card" role="dialog" aria-labelledby="celebrate-title" onClick={(e) => e.stopPropagation()}>
        {level ? (
          <>
            <div className="celebrate-badge">
              <span className="rays" aria-hidden="true" />
              <span className="level-badge big">{level}</span>
            </div>
            <p className="celebrate-kicker">Your farm has grown</p>
            <h2 id="celebrate-title">{LEVELS[level - 1].title}</h2>
            <p className="muted small">
              Level {level} of {LEVELS.length}. Spend your know-how in the farm book.
            </p>
          </>
        ) : (
          <>
            <p className="celebrate-kicker">Learned</p>
            <h2 id="celebrate-title">{nodes.map((n) => n.name).join(' & ')}</h2>
          </>
        )}
        {unlocks.length > 0 && (
          <>
            <p className="celebrate-kicker small">Now available</p>
            <ul className="celebrate-unlocks">
              {unlocks.map((u, i) => (
                <li key={u.kind + u.id} style={{ animationDelay: `${0.25 + i * 0.12}s` }}>
                  <UnlockArt kind={u.kind} id={u.id} size={84} />
                  <span>{u.name}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="btn-row">
          {panel !== 'progress' && (
            <button className="btn" onClick={openBook}>
              📖 Open the farm book
            </button>
          )}
          <button className="btn primary" autoFocus onClick={end}>
            Carry on
          </button>
        </div>
      </div>
    </div>
  );
}
