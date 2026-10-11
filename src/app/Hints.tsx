import { useState } from 'react';
import { useGame } from './store';
import { goalProgressText } from '../sim/goals';
import { offerText } from '../sim/events';
import { formatMoney } from '../sim/economy';
import type { GameState } from '../sim/state';
import { learnable } from '../sim/progress';
import { openFarmBook } from './ui';

export function Hints() {
  const g = useGame();
  const [open, setOpen] = useState(true);
  const steps = [
    { done: g.buildings.some((b) => b.type === 'farmhouse'), text: 'Place your farmhouse' },
    { done: !!(g.flags.job_plow || g.flags.job_sow), text: 'Plough or sow a field (click it)' },
    { done: !!g.flags.fenced, text: 'Fence a field for animals' },
    { done: !!g.flags.animals, text: 'Buy some animals' },
    { done: !!g.flags.harvested, text: 'Bring in a harvest' },
    { done: !!g.flags.sold, text: 'Sell crops at the market' },
    { done: Object.keys(g.fields).length > 1, text: 'Expand: buy or lease another field' },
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
function KnowHowChip({ g }: { g: GameState }) {
  if (!learnable(g).length) return null;
  return (
    <button className="knowhow-chip" onClick={openFarmBook}>
      📖 {g.progress.points} know-how to spend
    </button>
  );
}

/** Once the farm is up and running: this year's goals and any offers worth knowing about. */
function ThisYear({ g }: { g: GameState }) {
  const [open, setOpen] = useState(true);
  const offers = (g.offers ?? []).filter((o) => o.until > g.hour);
  if (!g.goals?.length && !offers.length && !learnable(g).length) return null;
  const met = g.goals.filter((x) => x.done).length;
  return (
    <div className={`hints card ${open ? '' : 'closed'}`}>
      <button className="hints-head" onClick={() => setOpen(!open)}>
        This year {met}/{g.goals.length} {open ? '▾' : '▸'}
      </button>
      {open && (
        <ul>
          {g.goals.map((x) => (
            <li key={x.id} className={x.done ? 'done' : ''} title={`Grant: ${formatMoney(x.reward)}`}>
              {x.done ? '✔' : '○'} {x.text}
              {!x.done && goalProgressText(x) && <span className="muted"> · {goalProgressText(x)}</span>}
            </li>
          ))}
          {offers.map((o) => (
            <li key={o.id} className="offer">
              {offerText(g, o)}
            </li>
          ))}
        </ul>
      )}
      <KnowHowChip g={g} />
    </div>
  );
}
