import { BUILDINGS } from '../sim/data';
import { formatMoney } from '../sim/economy';
import { relocateCost } from '../sim/rules';
import { fieldName } from '../sim/labels';
import { useStore } from './store';

/** Set down a herd of beehives: close what covers the map, go to their field and wait for a click there. */
export function setDownHives(herdId: string) {
  const st = useStore.getState();
  const h = st.game?.farms[st.me]?.herds.find((x) => x.id === herdId);
  if (!h || h.location.kind !== 'field') return;
  useStore.setState({ panel: null, picked: null });
  st.setPlacingHives(herdId);
  st.map?.flyToField(h.location.id);
}

export function PlacementBar() {
  const placing = useStore((s) => s.placing);
  const hives = useStore((s) => s.placingHives);
  if (hives) return <HivesBar herdId={hives} />;
  if (!placing) return null;
  const def = BUILDINGS[placing.type];
  const cancel = () => useStore.getState().setPlacing(null);
  const rotate = (d: number) => useStore.getState().setPlacing({ ...placing, rotation: (placing.rotation + d) % 360 });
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

/** Setting down beehives: where to click, and a way out. */
function HivesBar({ herdId }: { herdId: string }) {
  const h = useStore((s) => s.game?.farms[s.me]?.herds.find((x) => x.id === herdId));
  const cancel = () => useStore.getState().setPlacingHives(null);
  if (!h) return null;
  return (
    <div className="placebar card">
      <span>
        Setting down <strong>{h.count === 1 ? 'the beehive' : `${h.count} beehives`}</strong>: click a spot on {fieldName(h.location.id)}.
      </span>
      <button className="btn small ghost" onClick={cancel}>
        Cancel (Esc)
      </button>
    </div>
  );
}
