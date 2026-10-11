import { BUILDINGS } from '../sim/data';
import { formatMoney } from '../sim/economy';
import { relocateCost } from '../sim/commands';
import { useStore } from './store';

export function PlacementBar() {
  const placing = useStore((s) => s.placing);
  if (!placing) return null;
  const def = BUILDINGS[placing.type];
  const cancel = () => {
    useStore.setState({ placing: null });
    useStore.getState().map?.setPlacement(null);
  };
  const rotate = (d: number) => {
    const p = { ...placing, rotation: (placing.rotation + d) % 360 };
    useStore.setState({ placing: p });
    useStore.getState().map?.setPlacement(p.type, p.rotation, p.moving);
  };
  return (
    <div className="placebar card">
      <span>
        {placing.moving ? 'Moving' : 'Placing'} <strong>{def.name}</strong>
        {placing.moving ? ` · ${formatMoney(relocateCost(placing.type))}` : def.price > 0 && ` · ${formatMoney(def.price)}`}. Click inside a field you own.
      </span>
      <button className="btn small" onClick={() => rotate(-15)} title="Shift+R">
        ⟲
      </button>
      <button className="btn small" onClick={() => rotate(15)} title="R">
        ⟳
      </button>
      {(placing.type !== 'farmhouse' || placing.moving) && (
        <button className="btn small ghost" onClick={cancel}>
          Cancel (Esc)
        </button>
      )}
    </div>
  );
}
