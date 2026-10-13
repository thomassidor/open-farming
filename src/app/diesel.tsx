// The farm's diesel: what is in the tanks, today's price, and buying more. Shown in the Machinery
// and Market panels.
import { BUILDINGS, FUEL } from '../sim/data';
import { formatMoney, fuelPrice, fuelSeasonal } from '../sim/economy';
import { formatLitre, fuelCapacity } from '../sim/fuel';
import { lockedReason } from '../sim/progress';
import { toDate } from '../sim/calendar';
import { useStore, type GameView } from './store';
import { LevelBar, PriceButton, openFarmBook } from './ui';
import { Sparkline } from './charts';

const litres = (l: number) => `${Math.floor(l).toLocaleString('da-DK')} L`;

/** Today's diesel price against what is usual for the time of year: below 1 is cheap. */
export function fuelPriceVsSeason(g: Pick<GameView, 'w'>): number {
  return fuelPrice(g.w) / (FUEL.basePrice * fuelSeasonal(toDate(g.w.hour).month));
}

export function Diesel({ g }: { g: GameView }) {
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const cap = fuelCapacity(farm);
  const p = fuelPrice(w);
  const rel = fuelPriceVsSeason(g);
  const room = Math.floor(cap - farm.fuel);
  const half = Math.floor(room / 2);
  const buy = (l: number) => void send({ type: 'buyFuel', litres: l });
  const hasTank = farm.buildings.some((b) => b.type === 'fuelTank');
  const tankLocked = lockedReason(farm, 'building', 'fuelTank');
  return (
    <div className="diesel">
      <div className="kv">
        {cap > 0 ? (
          <>
            <span>
              Diesel {litres(farm.fuel)} / {litres(cap)}
            </span>
            <LevelBar value={farm.fuel} max={cap} warnBelow={cap * 0.2} />
          </>
        ) : (
          <span className="muted small">Diesel: place your farmhouse first; its yard tank holds {litres(BUILDINGS.farmhouse.fuel ?? 0)}.</span>
        )}
      </div>
      <div className="kv">
        <span>
          Today {formatLitre(p)}{' '}
          <span className={rel < 0.97 ? 'good' : rel > 1.03 ? 'warn' : 'muted'}>{rel < 0.97 ? '▼ cheap for the season' : rel > 1.03 ? '▲ dear for the season' : ''}</span>
        </span>
        <Sparkline values={[...w.fuelHistory, p]} base={FUEL.basePrice} />
      </div>
      {cap > 0 && (
        <p>
          <PriceButton className="btn small primary" price={Math.round(room * p)} disabled={room < 1} onClick={() => buy(room)}>
            {room < 1 ? 'The tanks are full' : `Fill up · ${formatMoney(room * p)}`}
          </PriceButton>{' '}
          {half >= 1 && (
            <PriceButton price={Math.round(half * p)} onClick={() => buy(half)}>
              {litres(half)} · {formatMoney(half * p)}
            </PriceButton>
          )}
        </p>
      )}
      <p className="muted small">
        Your own machines run on the diesel in the tank. If it runs dry, work still goes ahead, but the rest is bought on the spot for {Math.round((FUEL.shortfallFactor - 1) * 100)}% over the day’s price. Diesel is
        dearest in May and cheapest in late autumn.
        {!hasTank &&
          (tankLocked ? (
            <>
              {' '}
              Learn Fuel store in the farm book for a {litres(BUILDINGS.fuelTank.fuel ?? 0)} tank.{' '}
              <button className="btn small ghost" onClick={openFarmBook} title={tankLocked}>
                Farm book
              </button>
            </>
          ) : (
            ` Build a diesel tank for ${litres(BUILDINGS.fuelTank.fuel ?? 0)} more.`
          ))}
      </p>
    </div>
  );
}
