import { COMMODITIES, ORGANIC, SPECIES, type Commodity, type Species } from '../../sim/data';
import { animalPrice, formatMoney, gradeLabel, organicStatus, price, salePrice, storageCapacity, storageUsed } from '../../sim/economy';
import { contractPenalty, owed } from '../../sim/contracts';
import { activeOffer } from '../../sim/offers';
import { offerText } from '../../sim/events';
import { formatShortDate } from '../../sim/calendar';
import type { Contract } from '../../sim/state';
import { useGame, useStore, type GameView } from '../store';
import { Bar, Section, openFarmBook, t1 } from '../ui';
import { Sparkline } from '../charts';
import { Diesel } from '../diesel';
import { lockedReason } from '../../sim/progress';

export function MarketPanel() {
  const g = useGame();
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const cap = storageCapacity(farm);
  const used = storageUsed(farm);
  return (
    <>
      <div className="kv">
        <span>
          Storage {t1(used)} / {cap} t
        </span>
        <Bar value={cap ? used / cap : 0} color={used / cap > 0.9 ? 'var(--warn)' : 'var(--accent)'} />
      </div>
      <p className="muted small">
        Prices drift day to day: low after harvest and higher in spring. Store your crops and sell when the price is right. Healthy crops on well-fed soil
        grade as premium and fetch more.
      </p>
      {activeOffer(w, farm, 'buyer') && <p className="good small">{offerText(w, activeOffer(w, farm, 'buyer')!)}</p>}
      <table className="table">
        <thead>
          <tr>
            <th>Crop</th>
            <th>Price / t</th>
            <th>Past year</th>
            <th>Stored</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {(Object.keys(COMMODITIES) as Commodity[]).map((c) => {
            const p = price(w, c);
            const rel = p / COMMODITIES[c].basePrice;
            const have = farm.storage[c];
            const grade = have > 0.05 ? gradeLabel(farm.quality[c] ?? 1) : null;
            return (
              <tr key={c}>
                <td>{COMMODITIES[c].name}</td>
                <td>
                  {formatMoney(p)}{' '}
                  <span className={rel > 1.04 ? 'good' : rel < 0.96 ? 'warn' : 'muted'}>{rel > 1.04 ? '▲' : rel < 0.96 ? '▼' : ''}</span>
                </td>
                <td>
                  <Sparkline values={[...(w.priceHistory[c] ?? []), p]} base={COMMODITIES[c].basePrice} />
                </td>
                <td>
                  {COMMODITIES[c].direct ? '—' : `${t1(have)} t`}
                  {grade && grade !== 'Standard' && <span className={`tag ${grade === 'Premium' ? 'ok' : ''}`}> {grade}</span>}
                </td>
                {COMMODITIES[c].direct ? (
                  <td className="right muted small">Goes straight to the factory at harvest</td>
                ) : (
                <td className="right">
                  <button className="btn small" disabled={have < 0.05} onClick={() => send({ type: 'sell', commodity: c, tonnes: Math.min(10, farm.storage[c]) })}>
                    Sell 10 t
                  </button>{' '}
                  <button className="btn small primary" disabled={have < 0.05} onClick={() => send({ type: 'sell', commodity: c, tonnes: farm.storage[c] })}>
                    Sell all · {formatMoney(have * salePrice(w, farm, c))}
                  </button>
                </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Diesel</h3>
      <Diesel g={g} />
      <Contracts g={g} />
      <Organic g={g} />
      <h3>Livestock prices</h3>
      <table className="table">
        <tbody>
          {(Object.keys(SPECIES) as Species[]).map((s) => (
            <tr key={s}>
              <td>{SPECIES[s].plural}</td>
              <td>Buy {formatMoney(animalPrice(w, s, 'buy'))}</td>
              <td>Sell {formatMoney(animalPrice(w, s, 'sell'))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Signed contracts first, then open offers. */
function Contracts({ g }: { g: GameView }) {
  const { farm } = g;
  const signed = farm.contracts.filter((c) => c.accepted);
  const offers = farm.contracts.filter((c) => !c.accepted);
  return (
    <Section title="Contracts">
      <p className="muted small">
        Lock in a price above today's market by promising a quantity by a date. Deliver from your store whenever you like before the deadline.
      </p>
      {signed.length === 0 && offers.length === 0 && <p className="muted small">No offers right now. Buyers come by in March and September.</p>}
      <ul className="list">
        {signed.map((c) => (
          <ContractRow key={c.id} g={g} c={c} />
        ))}
        {offers.map((c) => (
          <ContractRow key={c.id} g={g} c={c} />
        ))}
      </ul>
    </Section>
  );
}

function ContractRow({ g, c }: { g: GameView; c: Contract }) {
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const name = COMMODITIES[c.commodity].name;
  const vsMarket = c.pricePerT / price(w, c.commodity) - 1;
  if (!c.accepted) {
    return (
      <li>
        <span>
          <b>{c.tonnes} t {name.toLowerCase()}</b> at {formatMoney(c.pricePerT)}/t
          <span className="muted small"> · {vsMarket >= 0 ? '+' : '−'}{Math.round(Math.abs(vsMarket) * 100)}% on today, for a standard sample</span>
        </span>
        <span className="muted small">
          Deliver by {formatShortDate(c.deliverBy)} · offer open until {formatShortDate(c.offeredUntil)}
        </span>
        {lockedReason(farm, 'perk', 'contracts') ? (
          <button className="btn small ghost" onClick={openFarmBook} title={lockedReason(farm, 'perk', 'contracts')!}>
            🔒 Learn forward contracts
          </button>
        ) : (
          <button className="btn small primary" onClick={() => send({ type: 'acceptContract', contractId: c.id })}>
            Sign
          </button>
        )}
      </li>
    );
  }
  const have = farm.storage[c.commodity];
  return (
    <li>
      <span>
        ✍️ <b>{name}</b>: {t1(c.delivered)} / {c.tonnes} t at {formatMoney(c.pricePerT)}/t
      </span>
      <span className="muted small">
        By {formatShortDate(c.deliverBy)} · missing it costs {formatMoney(contractPenalty(w, c))}
      </span>
      <button className="btn small" disabled={have < 0.05} onClick={() => send({ type: 'deliverContract', contractId: c.id })}>
        Deliver {t1(Math.min(have, owed(c)))} t
      </button>
    </li>
  );
}

function Organic({ g }: { g: GameView }) {
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const status = organicStatus(w, farm);
  const premium = `+${Math.round((ORGANIC.cropPremium - 1) * 100)}% for crops and +${Math.round((ORGANIC.milkPremium - 1) * 100)}% for milk`;
  return (
    <Section title="Organic farming" right={status !== 'none' ? <span className="tag ok">{status === 'certified' ? 'Certified' : 'Converting'}</span> : null}>
      {status === 'none' && (
        <>
          <p className="muted small">
            Farm without mineral fertiliser or chemical sprays: feed the soil with clover, catch crops, manure and poultry pellets, and keep pests down with the hoe, ladybirds and wildflowers. After {ORGANIC.conversionYears} years of
            conversion you sell at organic prices: {premium}.
          </p>
          {lockedReason(farm, 'perk', 'organic') ? (
            <button className="btn small ghost" onClick={openFarmBook}>
              🔒 Learn organic farming in the farm book
            </button>
          ) : (
            <button className="btn small" onClick={() => send({ type: 'startOrganic' })}>
              Start organic conversion
            </button>
          )}
        </>
      )}
      {status === 'converting' && (
        <p className="muted small">
          Converting since {formatShortDate(farm.organic!.since)}. Organic prices ({premium}) start on {formatShortDate(farm.organic!.since + ORGANIC.conversionYears * 365 * 24)}.
        </p>
      )}
      {status === 'certified' && <p className="muted small">Your crops and milk sell at organic prices: {premium}.</p>}
      {status !== 'none' && (
        <button className="btn ghost small" onClick={() => send({ type: 'stopOrganic' })}>
          Return to conventional farming
        </button>
      )}
    </Section>
  );
}
