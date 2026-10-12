import { useState } from 'react';
import { useGame, type GameView } from './store';
import { goalProgressText } from '../sim/goals';
import { offerText } from '../sim/events';
import { formatMoney } from '../sim/economy';
import { learnable } from '../sim/progress';
import { openFarmBook } from './ui';
import { waterCapacity } from '../sim/animals';

export function Hints() {
  const g = useGame();
  const { farm } = g;
  const [open, setOpen] = useState(true);
  const steps = [
    { done: farm.buildings.some((b) => b.type === 'farmhouse'), text: 'Place your farmhouse' },
    { done: !!(farm.flags.job_plow || farm.flags.job_sow), text: 'Plough or sow a field (click it)' },
    { done: !!farm.flags.fenced && Object.values(farm.fields).some((f) => f.fenced && waterCapacity(farm, f.id) > 0), text: 'Fence a field and give it water' },
    { done: !!farm.flags.animals, text: 'Buy some animals' },
    { done: !!farm.flags.harvested, text: 'Bring in a harvest' },
    { done: !!farm.flags.sold, text: 'Sell crops at the market' },
    { done: Object.keys(farm.fields).length > 1, text: 'Expand: buy or lease another field' },
  ];
  if (steps.every((s) => s.done)) return <ThisYear g={g} />;
  return (
    <div className={`hints card ${open ? '' : 'closed'}`}>
      <button className="hints-head" onClick={() => setOpen(!open)}>
        Getting started {steps.filter((s) => s.done).length}/{steps.length} {open ? '▾' : '▸'}
      </button>
      {open && (
        <ul>
          {steps.map((s) => (
            <li key={s.text} className={s.done ? 'done' : ''}>
              {s.done ? '✔' : '○'} {s.text}
            </li>
          ))}
        </ul>
      )}
      <KnowHowChip g={g} />
    </div>
  );
}

/** A nudge when there's know-how to spend on something new. */
function KnowHowChip({ g }: { g: GameView }) {
  const { farm } = g;
  if (!learnable(farm).length) return null;
  return (
    <button className="knowhow-chip" onClick={openFarmBook}>
      📖 {farm.progress.points} know-how to spend
    </button>
  );
}

/** Once the farm is up and running: this year's goals and any offers worth knowing about. */
function ThisYear({ g }: { g: GameView }) {
  const { w, farm } = g;
  const [open, setOpen] = useState(true);
  const offers = (farm.offers ?? []).filter((o) => o.until > w.hour);
  if (!farm.goals?.length && !offers.length && !learnable(farm).length) return null;
  const met = farm.goals.filter((x) => x.done).length;
  return (
    <div className={`hints card ${open ? '' : 'closed'}`}>
      <button className="hints-head" onClick={() => setOpen(!open)}>
        This year {met}/{farm.goals.length} {open ? '▾' : '▸'}
      </button>
      {open && (
        <ul>
          {farm.goals.map((x) => (
            <li key={x.id} className={x.done ? 'done' : ''} title={`Grant: ${formatMoney(x.reward)}`}>
              {x.done ? '✔' : '○'} {x.text}
              {!x.done && goalProgressText(x) && <span className="muted"> · {goalProgressText(x)}</span>}
            </li>
          ))}
          {offers.map((o) => (
            <li key={o.id} className="offer">
              {offerText(w, o)}
            </li>
          ))}
        </ul>
      )}
      <KnowHowChip g={g} />
    </div>
  );
}
