import { formatMoney } from '../../sim/economy';
import { formatShortDate } from '../../sim/calendar';
import { standings, TEMPER_LABEL } from '../../sim/rivals';
import { RIVAL_COLOURS } from '../../assets';
import { useGame, useStore } from '../store';
import { Bar } from '../ui';

/** The player's own outline colour on the map. */
const YOUR_COLOUR = '#ffd34d';

/** The race: every farm by net worth, with how far each is from the target. */
export function RivalsPanel() {
  const g = useGame();
  const race = g.race;
  if (!race) return <p className="muted">You are farming on your own in this game.</p>;
  const rows = standings(g);
  const winner = race.winner ? rows.find((r) => r.id === race.winner) : null;
  return (
    <>
      <p className="muted small">
        The first farm worth {formatMoney(race.target)} wins. Net worth is cash and land, plus your stores, machines, animals and buildings, less any loan.
      </p>
      <ol className="list standings">
        {rows.map((r) => (
          <li key={r.id} className={r.id === 'player' ? 'you' : ''}>
            <div className="standing-head">
              <span className="rival-dot" style={{ background: r.rival ? RIVAL_COLOURS[r.rival.colour] : YOUR_COLOUR }} />
              <button className="link" title="Show on the map" onClick={() => useStore.getState().map?.flyToField(r.rival ? r.rival.homeFieldId : g.homeFieldId!)}>
                {r.name}
              </button>
              {r.rival && <span className="muted small">{TEMPER_LABEL[r.rival.temper]}</span>}
              {r.id === race.winner && <span title="Won the race">🏆</span>}
              <span className="right">{formatMoney(r.worth)}</span>
            </div>
            <Bar value={r.worth / race.target} color={r.rival ? RIVAL_COLOURS[r.rival.colour] : YOUR_COLOUR} label={`${Math.round((r.worth / race.target) * 100)}% of the way`} />
            <div className="muted small">
              {r.ha.toFixed(1)} ha farmed
              {r.rival && ` · ${Math.round(r.rival.harvestedT).toLocaleString('da-DK')} t harvested`}
            </div>
          </li>
        ))}
      </ol>
      {winner && (
        <p className="small">
          {winner.id === 'player' ? 'You' : winner.name} reached {formatMoney(race.target)} first, on {formatShortDate(race.wonAt!)}.
        </p>
      )}
    </>
  );
}
