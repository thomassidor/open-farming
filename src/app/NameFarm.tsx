import { useEffect, useMemo, useState } from 'react';
import { MAX_FARM_NAME, tidyFarmName } from '../sim/rules';
import { useGame, useStore } from './store';

/** Old Danish farm names to offer, for a player who'd rather not think one up. */
const SUGGESTIONS = ['Toftegården', 'Engly', 'Bøgely', 'Kildegården', 'Mosegården', 'Fjordly', 'Vestergaard', 'Nørregård', 'Havbakken', 'Solbjerg', 'Egelund', 'Kærgården', 'Strandgården', 'Hyldebjerg'];

/**
 * The card for naming the farm, once, right after the farmhouse is placed. The name is for good, so
 * the game waits while the player chooses, and there is no way past it but giving one.
 */
export function NameFarm() {
  const { s, farm } = useGame();
  const placing = useStore((st) => !!st.placing);
  const show = !farm.named && !placing && farm.buildings.some((b) => b.type === 'farmhouse');
  return show ? <NameCard taken={Object.values(s.farms).filter((f) => f.id !== farm.id).map((f) => f.name)} /> : null;
}

function NameCard({ taken }: { taken: string[] }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const isTaken = (n: string) => taken.some((t) => t.toLocaleLowerCase('da') === n.toLocaleLowerCase('da'));
  // A few names to pick from; visual-only randomness, so Math.random is fine here.
  const ideas = useMemo(() => SUGGESTIONS.filter((n) => !isTaken(n)).sort(() => Math.random() - 0.5).slice(0, 3), []);

  // The game waits while the farm is named, then carries on at the speed it had.
  useEffect(() => {
    const resume = useStore.getState().speed;
    useStore.setState({ speed: 0 });
    return () => {
      if (useStore.getState().speed === 0) useStore.setState({ speed: resume || 2 });
    };
  }, []);

  const tidy = tidyFarmName(name);
  const problem = [...tidy].length > MAX_FARM_NAME ? `Keep it to ${MAX_FARM_NAME} letters or fewer.` : isTaken(tidy) ? `A neighbour is already called ${tidy}.` : null;
  const submit = async () => {
    if (!tidy || problem || busy) return;
    setBusy(true);
    await useStore.getState().send({ type: 'nameFarm', name: tidy });
    setBusy(false);
  };

  return (
    <div className="celebrate-backdrop">
      <form
        className="celebrate card name-farm"
        role="dialog"
        aria-labelledby="name-farm-title"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="celebrate-kicker">The farmhouse is up</p>
        <h2 id="name-farm-title">Name your farm</h2>
        <p className="muted small">It goes on the sign by the road, and it's how the neighbours will know you. Choose with care: a farm keeps its name.</p>
        <input autoFocus className="name-farm-input" value={name} maxLength={MAX_FARM_NAME + 10} placeholder="e.g. Engly" aria-label="Farm name" aria-invalid={!!problem} onChange={(e) => setName(e.target.value)} />
        <p className={`small name-farm-note ${problem ? 'warn' : 'muted'}`}>{problem ?? ' '}</p>
        {ideas.length > 0 && (
          <div className="name-farm-ideas" aria-label="Suggestions">
            {ideas.map((n) => (
              <button key={n} type="button" className={`chip ${tidy === n ? 'on' : ''}`} onClick={() => setName(n)}>
                {n}
              </button>
            ))}
          </div>
        )}
        <div className="btn-row">
          <button type="submit" className="btn primary" disabled={!tidy || !!problem || busy}>
            Put up the sign
          </button>
        </div>
      </form>
    </div>
  );
}
