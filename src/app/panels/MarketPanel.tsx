import { COMMODITIES, ORGANIC, SPECIES, type Commodity, type Species } from '../../sim/data';
import { acceptContract, deliverContract, sell, startOrganic, stopOrganic } from '../../sim/commands';
import { animalPrice, formatMoney, gradeLabel, organicStatus, price, salePrice, storageCapacity, storageUsed } from '../../sim/economy';
import { contractPenalty, owed } from '../../sim/contracts';
import { activeOffer } from '../../sim/offers';
import { offerText } from '../../sim/events';
import { formatShortDate } from '../../sim/calendar';
import type { Contract, GameState } from '../../sim/state';
import { useGame, useStore } from '../store';
import { Bar, Section, openFarmBook, t1 } from '../ui';
import { lockedReason } from '../../sim/progress';

export function MarketPanel() {
  const g = useGame();
  const act = useStore((s) => s.act);
  const cap = storageCapacity(g);
  const used = storageUsed(g);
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
      {activeOffer(g, 'buyer') && <p className="good small">{offerText(g, activeOffer(g, 'buyer')!)}</p>}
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
            const p = price(g, c);
            const rel = p / COMMODITIES[c].basePrice;
            const have = g.storage[c];
            const grade = have > 0.05 ? gradeLabel(g.quality[c] ?? 1) : null;
            return (
              <tr key={c}>
                <td>{COMMODITIES[c].name}</td>
                <td>
                  {formatMoney(p)}{' '}
                  <span className={rel > 1.04 ? 'good' : rel < 0.96 ? 'warn' : 'muted'}>{rel > 1.04 ? '▲' : rel < 0.96 ? '▼' : ''}</span>
                </td>
                <td>
                  <Sparkline values={[...(g.priceHistory[c] ?? []), p]} base={COMMODITIES[c].basePrice} />
                </td>
                <td>
                  {COMMODITIES[c].direct ? '—' : `${t1(have)} t`}
                  {grade && grade !== 'Standard' && <span className={`tag ${grade === 'Premium' ? 'ok' : ''}`}> {grade}</span>}
                </td>
                {COMMODITIES[c].direct ? (
                  <td className="right muted small">Goes straight to the factory at harvest</td>
                ) : (
                <td className="right">
                  <button className="btn small" disabled={have < 0.05} onClick={() => act((s) => sell(s, c, Math.min(10, s.storage[c])))}>
                    Sell 10 t
                  </button>{' '}
                  <button className="btn small primary" disabled={have < 0.05} onClick={() => act((s) => sell(s, c, s.storage[c]))}>
                    Sell all · {formatMoney(have * salePrice(g, c))}
                  </button>
                </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <Contracts g={g} />
      <Organic g={g} />
      <h3>Livestock prices</h3>
      <table className="table">
        <tbody>
          {(Object.keys(SPECIES) as Species[]).map((s) => (
            <tr key={s}>
              <td>{SPECIES[s].plural}</td>
              <td>Buy {formatMoney(animalPrice(g, s, 'buy'))}</td>
              <td>Sell {formatMoney(animalPrice(g, s, 'sell'))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** A year of weekly prices as a tiny line, with the base price as a faint guide. */
function Sparkline({ values, base }: { values: number[]; base: number }) {
  if (values.length < 2) return <span className="muted small">—</span>;
  const W = 64;
  const H = 18;
  const lo = Math.min(base * 0.8, ...values);
  const hi = Math.max(base * 1.25, ...values);
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="sparkline" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-label="Price over the past year">
      <line x1={0} x2={W} y1={y(base)} y2={y(base)} />
      <polyline points={pts} />
    </svg>
  );
}

/** Signed contracts first, then open offers. */
function Contracts({ g }: { g: GameState }) {
  const signed = g.contracts.filter((c) => c.accepted);
  const offers = g.contracts.filter((c) => !c.accepted);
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

function ContractRow({ g, c }: { g: GameState; c: Contract }) {
  const act = useStore((s) => s.act);
  const name = COMMODITIES[c.commodity].name;
  const vsMarket = c.pricePerT / price(g, c.commodity) - 1;
  if (!c.accepted) {
    return (
      <li>
        <span>
          <b>{c.tonnes} t {name.toLowerCase()}</b> at {formatMoney(c.pricePerT)}/t
          <span className="muted small"> · {vsMarket >= 0 ? '+' : '−'}{Math.round(Math.abs(vsMarket) * 100)}% on today</span>
        </span>
        <span className="muted small">
          Deliver by {formatShortDate(c.deliverBy)} · offer open until {formatShortDate(c.offeredUntil)}
        </span>
        {lockedReason(g, 'perk', 'contracts') ? (
          <button className="btn small ghost" onClick={openFarmBook} title={lockedReason(g, 'perk', 'contracts')!}>
            🔒 Learn forward contracts
          </button>
        ) : (
          <button className="btn small primary" onClick={() => act((s) => acceptContract(s, c.id))}>
            Sign
          </button>
        )}
      </li>
    );
  }
  const have = g.storage[c.commodity];
  return (
    <li>
      <span>
        ✍️ <b>{name}</b>: {t1(c.delivered)} / {c.tonnes} t at {formatMoney(c.pricePerT)}/t
      </span>
      <span className="muted small">
        By {formatShortDate(c.deliverBy)} · missing it costs {formatMoney(contractPenalty(g, c))}
      </span>
      <button className="btn small" disabled={have < 0.05} onClick={() => act((s) => deliverContract(s, c.id))}>
        Deliver {t1(Math.min(have, owed(c)))} t
      </button>
    </li>
  );
}

function Organic({ g }: { g: GameState }) {
  const act = useStore((s) => s.act);
  const status = organicStatus(g);
  const premium = `+${Math.round((ORGANIC.cropPremium - 1) * 100)}% for crops and +${Math.round((ORGANIC.milkPremium - 1) * 100)}% for milk`;
  return (
    <Section title="Organic farming" right={status !== 'none' ? <span className="tag ok">{status === 'certified' ? 'Certified' : 'Converting'}</span> : null}>
      {status === 'none' && (
        <>
          <p className="muted small">
            Farm without mineral fertiliser or chemical sprays: feed the soil with clover, catch crops, manure and poultry pellets, and keep pests down with the hoe, ladybirds and wildflowers. After {ORGANIC.conversionYears} years of
            conversion you sell at organic prices: {premium}.
          </p>
          {lockedReason(g, 'perk', 'organic') ? (
            <button className="btn small ghost" onClick={openFarmBook}>
              🔒 Learn organic farming in the farm book
            </button>
          ) : (
            <button className="btn small" onClick={() => act((s) => startOrganic(s))}>
              Start organic conversion
            </button>
          )}
        </>
      )}
      {status === 'converting' && (
        <p className="muted small">
          Converting since {formatShortDate(g.organic!.since)}. Organic prices ({premium}) start on {formatShortDate(g.organic!.since + ORGANIC.conversionYears * 365 * 24)}.
        </p>
      )}
      {status === 'certified' && <p className="muted small">Your crops and milk sell at organic prices: {premium}.</p>}
      {status !== 'none' && (
        <button className="btn ghost small" onClick={() => act((s) => stopOrganic(s))}>
          Return to conventional farming
        </button>
      )}
    </Section>
  );
}
