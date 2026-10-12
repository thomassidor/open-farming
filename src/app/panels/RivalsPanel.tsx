import { useState, type MouseEvent } from 'react';
import { CW, ChartTip, linear, pointerX, polyPoints, short, ticks } from '../charts';
import { formatMoney } from '../../sim/economy';
import { formatShortDate, toDate, yearStartHour } from '../../sim/calendar';
import { standings, TEMPER_LABEL, type Standing } from '../../sim/rivals';
import { farmLabel, fieldName, herdLabel, jobWhat } from '../../sim/labels';
import { CROPS, type CropId } from '../../sim/data';
import type { FarmId, GameState, Temper } from '../../sim/state';
import { RIVAL_COLOURS, cropAsset } from '../../assets';
import { useGame, useStore } from '../store';
import { Bar, Section, TextureSwatch } from '../ui';

/** The player's own outline colour on the map. */
const YOUR_COLOUR = '#ffd34d';

/** How each kind of neighbour runs their farm, for the temper tag's tooltip. */
const TEMPER_NOTE: Record<Temper, string> = {
  careful: 'Keeps plenty of cash in hand, never borrows and takes on land slowly.',
  steady: 'Grows when there is money to spare, but never borrows.',
  bold: 'Borrows to buy land, grows fast and tries potatoes and sugar beet.',
};

/** Weeks back for the "lately" change in each farm's worth: about a season. */
const LATELY_WEEKS = 13;

/** The race: where everyone stands, how they got there, and what each farm is up to. */
export function RivalsPanel() {
  const { s, w, me } = useGame();
  const race = w.race;
  if (!race) return <p className="muted">You are farming on your own in this game.</p>;
  const rows = standings(s);
  const colour = (id: FarmId) => (id === me ? YOUR_COLOUR : RIVAL_COLOURS[s.farms[id].colour]);
  const mine = rows.find((r) => r.id === me);
  return (
    <>
      <RaceSummary rows={rows} me={me} target={race.target} colour={colour} />
      <RaceTrack rows={rows} me={me} target={race.target} colour={colour} />
      <Section title="Net worth over time">
        <RaceChart s={s} rows={rows} me={me} target={race.target} colour={colour} />
      </Section>
      <Section title="The farms">
        <ol className="list standings">
          {rows.map((r, i) => (
            <FarmCard key={r.id} r={r} rank={i + 1} me={me} mine={mine} target={race.target} colour={colour(r.id)} won={r.id === race.winner} hour={w.hour} />
          ))}
        </ol>
      </Section>
      <p className="muted small">Net worth is cash and land, plus stores, machines, animals and buildings, less any loan.</p>
    </>
  );
}

/** "1st", "2nd"… */
function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${tail}`;
}

type Colour = (id: FarmId) => string;

// ---------- the summary ----------

/** One line on where the player stands, or who won. */
function RaceSummary({ rows, me, target, colour }: { rows: Standing[]; me: FarmId; target: number; colour: Colour }) {
  const { w } = useGame();
  const race = w.race!;
  const i = rows.findIndex((r) => r.id === me);
  const winner = race.winner ? rows.find((r) => r.id === race.winner) : null;
  let line: string;
  if (winner) {
    line = winner.id === me
      ? `You reached ${formatMoney(target)} first, on ${formatShortDate(race.wonAt!)}. The parish is yours.`
      : `${winner.name} reached ${formatMoney(target)} first, on ${formatShortDate(race.wonAt!)}. There is still plenty of farming to do.`;
  } else if (i < 0) {
    line = `The first farm worth ${formatMoney(target)} wins.`;
  } else if (i === 0) {
    const next = rows[1];
    line = next ? `You lead, ${formatMoney(rows[0].worth - next.worth)} ahead of ${next.name}.` : 'You lead the parish.';
  } else {
    const ahead = rows[i - 1];
    line = `You are ${ordinal(i + 1)} of ${rows.length}, ${formatMoney(ahead.worth - rows[i].worth)} behind ${farmLabel(ahead.farm, me)}.`;
  }
  const leader = rows[0];
  return (
    <div className="race-summary">
      <div className="race-place" style={{ borderColor: i >= 0 ? colour(me) : undefined }}>
        {winner ? '🏆' : i >= 0 ? ordinal(i + 1) : '–'}
      </div>
      <div>
        <div className="race-line">{line}</div>
        <div className="muted small">
          First to {formatMoney(target)} wins
          {leader && !winner && ` · the leader is ${Math.round((leader.worth / target) * 100)}% of the way`}
        </div>
      </div>
    </div>
  );
}

/** Every farm as a marker on one track from nothing to the target, so the gaps show at a glance. */
function RaceTrack({ rows, me, target, colour }: { rows: Standing[]; me: FarmId; target: number; colour: Colour }) {
  const pos = (worth: number) => `${Math.max(0, Math.min(1, worth / target)) * 100}%`;
  // Draw the player last so their marker sits on top.
  const order = [...rows].reverse().sort((a, b) => Number(a.id === me) - Number(b.id === me));
  return (
    <div className="race-track" aria-label="How far each farm is towards the target">
      <div className="race-lane">
        {[0.25, 0.5, 0.75].map((q) => (
          <span key={q} className="race-tick" style={{ left: `${q * 100}%` }} />
        ))}
        {order.map((r) => (
          <span
            key={r.id}
            className={`race-marker ${r.id === me ? 'you' : ''}`}
            style={{ left: pos(r.worth), background: colour(r.id) }}
            title={`${farmLabel(r.farm, me)}: ${formatMoney(r.worth)}`}
          />
        ))}
        <span className="race-flag" title={`The target: ${formatMoney(target)}`}>
          🏁
        </span>
      </div>
      <div className="race-scale muted small">
        <span>0</span>
        <span>{short(target / 2)}</span>
        <span>{short(target)}</span>
      </div>
    </div>
  );
}

// ---------- the chart ----------

/** Every farm's weekly net worth on one chart, two years at most. */
function RaceChart({ s, rows, me, target, colour }: { s: GameState; rows: Standing[]; me: FarmId; target: number; colour: Colour }) {
  const [hover, setHover] = useState<number | null>(null);
  const hour = s.world.hour;
  const series = rows.map((r) => ({ r, pts: [...r.farm.finance.weekly.map((p) => ({ hour: p.hour, worth: p.worth })), { hour, worth: r.worth }] }));
  const longest = series.reduce((a, b) => (b.pts.length > a.pts.length ? b : a), series[0]);
  if (!longest || longest.pts.length < 3) return <p className="muted small">The chart fills in week by week.</p>;
  const H = 160;
  const top = 8;
  const bottom = H - 20;
  const left = 34;
  const values = series.flatMap((x) => x.pts.map((p) => p.worth));
  const hiValue = Math.max(...values);
  // Show the target once someone is getting near it; before then it would flatten every line.
  const showTarget = hiValue >= target * 0.6;
  const grid = ticks(Math.min(...values), showTarget ? Math.max(hiValue, target) : hiValue);
  const lo = grid[0];
  const hi = grid[grid.length - 1];
  const h0 = longest.pts[0].hour;
  const x = linear(h0, hour, left, CW - 4);
  const y = linear(lo, hi, bottom, top);
  const years: number[] = [];
  for (let yr = toDate(h0).year + 1; yearStartHour(yr) <= hour; yr++) years.push(yr);
  const hours = longest.pts.map((p) => p.hour);
  const onMove = (e: MouseEvent<SVGElement>) => {
    const px = pointerX(e);
    let best = 0;
    hours.forEach((h, i) => Math.abs(x(h) - px) < Math.abs(x(hours[best]) - px) && (best = i));
    setHover(best);
  };
  const at = hover !== null ? hours[hover] : null;
  // Draw the player's line last, on top.
  const drawn = [...series].reverse().sort((a, b) => Number(a.r.id === me) - Number(b.r.id === me));
  const valueAt = (pts: { hour: number; worth: number }[], h: number) => pts.find((p) => p.hour === h)?.worth;
  return (
    <div className="chart race-chart">
      <div className="legend">
        {rows.map((r) => (
          <span key={r.id}>
            <i className="key" style={{ background: colour(r.id) }} /> {farmLabel(r.farm, me)}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${CW} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Each farm's net worth over time">
        {grid.map((v) => (
          <g key={v} className={v === 0 ? 'axis zero' : 'axis'}>
            <line x1={left} x2={CW} y1={y(v)} y2={y(v)} />
            <text x={left - 6} y={y(v) + 4} textAnchor="end">
              {short(v)}
            </text>
          </g>
        ))}
        {years.map((yr) => (
          <g key={yr} className="axis">
            <line x1={x(yearStartHour(yr))} x2={x(yearStartHour(yr))} y1={top} y2={bottom} />
            <text x={x(yearStartHour(yr))} y={H - 5} textAnchor="middle">
              Year {yr}
            </text>
          </g>
        ))}
        {showTarget && (
          <g className="target">
            <line x1={left} x2={CW} y1={y(target)} y2={y(target)} />
            <text x={CW - 4} y={y(target) - 4} textAnchor="end">
              Target
            </text>
          </g>
        )}
        {drawn.map(({ r, pts }) => {
          const points = polyPoints(pts.map((p) => [x(p.hour), y(p.worth)]));
          return (
            <g key={r.id} className={`rival-series ${r.id === me ? 'you' : ''}`}>
              <polyline className="casing" points={points} />
              <polyline className="line" points={points} style={{ stroke: colour(r.id) }} />
            </g>
          );
        })}
        {at !== null && (
          <g className="cursor">
            <line x1={x(at)} x2={x(at)} y1={top} y2={bottom} />
            {drawn.map(({ r, pts }) => {
              const v = valueAt(pts, at);
              return v === undefined ? null : <circle key={r.id} cx={x(at)} cy={y(v)} r={4} style={{ fill: colour(r.id) }} />;
            })}
          </g>
        )}
      </svg>
      {at !== null && (
        <ChartTip x={x(at)}>
          <b>{formatShortDate(at)}</b>
          {series
            .map(({ r, pts }) => ({ r, v: valueAt(pts, at) }))
            .filter((x): x is { r: Standing; v: number } => x.v !== undefined)
            .sort((a, b) => b.v - a.v)
            .map(({ r, v }) => (
              <span key={r.id} className="tip-row">
                <i className="key" style={{ background: colour(r.id) }} /> {farmLabel(r.farm, me)} <span className="right">{formatMoney(v)}</span>
              </span>
            ))}
        </ChartTip>
      )}
    </div>
  );
}

// ---------- the farms ----------

/** One farm: its place, worth and trend, its land and crops, its animals and what it is busy with. */
function FarmCard(props: { r: Standing; rank: number; me: FarmId; mine?: Standing; target: number; colour: string; won: boolean; hour: number }) {
  const { r, rank, me, mine, target, colour, won, hour } = props;
  const farm = r.farm;
  const you = r.id === me;
  const weekly = farm.finance.weekly;
  const then = weekly.length ? weekly[Math.max(0, weekly.length - LATELY_WEEKS)] : null;
  const lately = then ? r.worth - then.worth : null;
  const fields = Object.values(farm.fields);
  const leased = fields.filter((f) => f.tenure === 'leased').length;
  const crops = cropAreas(fields);
  const npc = farm.controller.kind === 'npc' ? farm.controller : null;
  const busy = npc ? Object.entries(npc.work).sort((a, b) => a[1].doneHour - b[1].doneHour) : [];
  const gap = mine && !you ? r.worth - mine.worth : null;
  return (
    <li className={`standing ${you ? 'you' : ''}`} style={{ borderLeftColor: colour }}>
      <div className="standing-head">
        <span className="standing-rank">{rank}</span>
        <span className="rival-dot" style={{ background: colour }} />
        <button className="link" title="Show on the map" onClick={() => useStore.getState().map?.flyToField(farm.homeFieldId!)}>
          {farmLabel(farm, me)}
        </button>
        {npc && (
          <span className={`tag temper ${npc.temper}`} title={TEMPER_NOTE[npc.temper]}>
            {TEMPER_LABEL[npc.temper]}
          </span>
        )}
        {won && <span title="Won the race">🏆</span>}
        <span className="standing-worth">
          <b>{formatMoney(r.worth)}</b>
          {lately !== null && then && then.hour < hour && (
            <span className={`small ${lately >= 0 ? 'good' : 'warn'}`} title={`Since ${formatShortDate(then.hour)}`}>
              {lately >= 0 ? '▲' : '▼'} {short(Math.abs(lately))}
            </span>
          )}
        </span>
      </div>
      <Bar value={r.worth / target} color={colour} label={`${Math.round((r.worth / target) * 100)}% of the way to ${formatMoney(target)}`} />
      <div className="standing-sub muted small">
        <span>{Math.round((r.worth / target) * 100)}% of the way</span>
        {gap !== null && <span>{gap >= 0 ? `${formatMoney(gap)} ahead of you` : `${formatMoney(-gap)} behind you`}</span>}
      </div>
      <dl className="standing-facts small">
        <dt>Land</dt>
        <dd>
          {r.ha.toFixed(1)} ha in {fields.length} {fields.length === 1 ? 'field' : 'fields'}
          {leased > 0 && `, ${leased} leased`}
        </dd>
        <dt>Growing</dt>
        <dd className="crop-chips">
          {crops.length ? (
            crops.map(([crop, ha]) => (
              <span key={crop} className="crop-chip">
                <TextureSwatch id={cropAsset(crop)} size={11} /> {CROPS[crop].name} <span className="muted">{ha.toFixed(1)} ha</span>
              </span>
            ))
          ) : (
            <span className="muted">Nothing in the ground</span>
          )}
        </dd>
        {farm.herds.length > 0 && (
          <>
            <dt>Animals</dt>
            <dd>{farm.herds.map((h) => herdLabel(h.species, h.count)).join(', ')}</dd>
          </>
        )}
        {farm.machines.length > 0 && (
          <>
            <dt>Machines</dt>
            <dd>{farm.machines.length}</dd>
          </>
        )}
        <dt>Harvested</dt>
        <dd>{Math.round(farm.progress.harvestedT).toLocaleString('da-DK')} t so far</dd>
        {farm.loan > 0 && (
          <>
            <dt>Loan</dt>
            <dd>{formatMoney(farm.loan)}</dd>
          </>
        )}
        {npc && (
          <>
            <dt>Busy with</dt>
            <dd>
              {busy.length
                ? busy
                    .slice(0, 2)
                    .map(([id, job]) => `${job.kind === 'sow' ? 'sowing' : 'harvesting'}${job.crop ? ` ${CROPS[job.crop].name.toLowerCase()}` : ''} on ${fieldName(id)}`)
                    .join('; ') + (busy.length > 2 ? ` and ${busy.length - 2} more` : '')
                : <span className="muted">Nothing just now</span>}
            </dd>
          </>
        )}
        {!npc && !you && Object.keys(farm.jobs).length > 0 && (
          <>
            <dt>Busy with</dt>
            <dd>{Object.values(farm.jobs).slice(0, 2).map(jobWhat).join('; ')}</dd>
          </>
        )}
      </dl>
    </li>
  );
}

/** Hectares under each crop on the farm, largest first. */
function cropAreas(fields: { crop: CropId | null; ha: number }[]): [CropId, number][] {
  const ha = new Map<CropId, number>();
  for (const f of fields) if (f.crop) ha.set(f.crop, (ha.get(f.crop) ?? 0) + f.ha);
  return [...ha].sort((a, b) => b[1] - a[1]);
}
