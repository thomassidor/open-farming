// The farm's diesel: what is in the tanks, today's price, and buying more. Shown in the Machinery
// and Market panels.
import { BUILDINGS, FUEL } from '../sim/data';
import { formatMoney, fuelPrice, fuelSeasonal } from '../sim/economy';
import { formatLitre, fuelCapacity } from '../sim/fuel';
import { lockedReason } from '../sim/progress';
import { toDate } from '../sim/calendar';
import { useStore, type GameView } from './store';
import { AssetIcon, LevelBar, PriceButton, openFarmBook } from './ui';
import { buildingAsset } from '../assets';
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
  const trend = rel < 0.97 ? <span className="good">▼ cheap for the season</span> : rel > 1.03 ? <span className="warn">▲ dear for the season</span> : null;
  return (
    <section className="diesel">
      <header>
        <span className="icon-line">
          <AssetIcon id={buildingAsset('fuelTank')} size={24} />
          <strong>Diesel</strong>
        </span>
        <span className="diesel-price">
          {w.fuelHistory.length > 0 && <Sparkline values={[...w.fuelHistory, p]} base={FUEL.basePrice} />}
          <strong>{formatLitre(p)}</strong>
        </span>
      </header>
      {trend && <div className="small diesel-trend">{trend}</div>}
      {cap > 0 ? (
        <>
          <div className="diesel-level">
            <LevelBar value={farm.fuel} max={cap} warnBelow={cap * 0.2} />
            <span className="small">
              {litres(farm.fuel)} / {litres(cap)}
            </span>
          </div>
          <div className="diesel-buy">
            {room < 1 ? (
              <span className="muted small">The tanks are full.</span>
            ) : (
              <>
                <PriceButton className="btn small primary" price={Math.round(room * p)} onClick={() => buy(room)}>
                  Fill up · {formatMoney(room * p)}
                </PriceButton>
                {half >= 1 && (
                  <PriceButton price={Math.round(half * p)} onClick={() => buy(half)}>
                    {litres(half)} · {formatMoney(half * p)}
                  </PriceButton>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <p className="muted small">Place your farmhouse first: its yard tank holds {litres(BUILDINGS.farmhouse.fuel ?? 0)}.</p>
      )}
      <p className="muted small">
        Your machines run on the diesel in the tank. If it runs dry, work still goes ahead, but the rest is bought on the spot for {Math.round((FUEL.shortfallFactor - 1) * 100)}% over the day’s price. Diesel is
        dearest in May and cheapest in late autumn.
      </p>
      {!hasTank &&
        (tankLocked ? (
          <p className="muted small">
            Learn Fuel store in the{' '}
            <button className="link" onClick={openFarmBook} title={tankLocked}>
              farm book
            </button>{' '}
            for a {litres(BUILDINGS.fuelTank.fuel ?? 0)} tank.
          </p>
        ) : (
          <p className="muted small">Build a diesel tank for {litres(BUILDINGS.fuelTank.fuel ?? 0)} more.</p>
        ))}
    </section>
  );
}
