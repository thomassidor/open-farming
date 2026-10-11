import { useState, type MouseEvent, type ReactNode } from 'react';
import { repayLoan, takeLoan } from '../../sim/commands';
import { annualLease, formatMoney, maxLoan, startLoanInstalment } from '../../sim/economy';
import { formatMonth, formatShortDate, monthIndex, toDate, yearStartHour } from '../../sim/calendar';
import { ECONOMY } from '../../sim/data';
import { netWorth, statement, statementOf, worthParts, type StatementGroup, type WorthParts } from '../../sim/finance';
import type { FinanceSample, GameState } from '../../sim/state';
import { useGame, useStore } from '../store';
import { Bar, Section } from '../ui';

export function FinancePanel() {
  const g = useGame();
  const parts = worthParts(g);
  return (
    <>
      <Summary g={g} parts={parts} />
      <Section title="Net worth">
        <WorthChart samples={g.finance.weekly} now={{ hour: g.hour, cash: g.money, worth: netWorth(parts) }} />
      </Section>
      <Section title="Month by month">
        <MonthBars g={g} />
      </Section>
      <Section title="What the farm is worth">
        <WorthBreakdown parts={parts} />
      </Section>
      <YearStatement g={g} />
      <LoanSection g={g} />
    </>
  );
}

// ---------- summary ----------

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'good' | 'warn' }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className={`tile-value ${tone ?? ''}`}>{value}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </div>
  );
}

/** Signed money, with an explicit plus for gains. */
function signed(v: number): string {
  return v > 0 ? `+${formatMoney(v)}` : formatMoney(v);
}

function Summary({ g, parts }: { g: GameState; parts: WorthParts }) {
  const year = toDate(g.hour).year;
  const worth = netWorth(parts);
  // The first sample of the year is the baseline; a fresh farm has none yet.
  const start = g.finance.weekly.find((w) => w.hour >= yearStartHour(year));
  const st = statement(g, year);
  const max = maxLoan(g);
  return (
    <div className="tiles">
      <Tile label="Cash" value={formatMoney(g.money)} tone={g.money < 0 ? 'warn' : undefined} />
      <Tile
        label="Net worth"
        value={formatMoney(worth)}
        sub={start ? <span className={worth >= start.worth ? 'good' : 'warn'}>{signed(worth - start.worth)} this year</span> : 'Counting from this week'}
      />
      <Tile
        label={`Farming result, year ${year}`}
        value={signed(st.operating)}
        tone={st.operating >= 0 ? 'good' : 'warn'}
        sub={st.invested !== 0 ? `${formatMoney(Math.abs(st.invested))} ${st.invested < 0 ? 'invested' : 'freed up'}` : 'Income less running costs'}
      />
      <Tile
        label="Loan"
        value={formatMoney(g.loan)}
        sub={
          <>
            <Bar value={max ? g.loan / max : 0} color={g.loan / max > 0.8 ? 'var(--warn)' : 'var(--soil)'} />
            <span>of {formatMoney(max)} limit</span>
          </>
        }
      />
    </div>
  );
}

// ---------- charts ----------

const CW = 520;

/** "1.2m", "850k" and so on, for axis labels. */
function short(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}m`;
  if (a >= 1e3) return `${sign}${Math.round(a / 1e3)}k`;
  return `${sign}${Math.round(a)}`;
}

/** About three round gridline values, rounded outwards so the first and last enclose lo..hi. */
function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step - 1e-9; v += step) out.push(v);
  return out;
}

/** Index of the column under the pointer, for charts drawn across the full width. */
function pointerX(e: MouseEvent<SVGElement>): number {
  const r = e.currentTarget.getBoundingClientRect();
  return ((e.clientX - r.left) / r.width) * CW;
}

function ChartTip({ x, children }: { x: number; children: ReactNode }) {
  // Flip to the left of the pointer past the middle so the tip stays inside the panel.
  const left = x / CW < 0.5;
  return (
    <div className="chart-tip" style={left ? { left: `${(x / CW) * 100}%` } : { right: `${100 - (x / CW) * 100}%` }}>
      {children}
    </div>
  );
}

/** Weekly net worth with cash beneath it, two years at most. */
function WorthChart({ samples, now }: { samples: FinanceSample[]; now: FinanceSample }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = [...samples, now];
  if (pts.length < 3) return <p className="muted small">The chart fills in week by week.</p>;
  const H = 150;
  const top = 8;
  const bottom = H - 20;
  const left = 34;
  const values = pts.flatMap((p) => [p.worth, p.cash]);
  const grid = ticks(Math.min(...values), Math.max(...values));
  const lo = grid[0];
  const hi = grid[grid.length - 1];
  const h0 = pts[0].hour;
  const h1 = pts[pts.length - 1].hour;
  const x = (h: number) => left + ((h - h0) / (h1 - h0 || 1)) * (CW - left - 4);
  const y = (v: number) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top);
  const line = (k: 'worth' | 'cash') => pts.map((p) => `${x(p.hour).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
  const years: number[] = [];
  for (let yr = toDate(h0).year + 1; yearStartHour(yr) <= h1; yr++) years.push(yr);
  const onMove = (e: MouseEvent<SVGElement>) => {
    const px = pointerX(e);
    let best = 0;
    pts.forEach((p, i) => Math.abs(x(p.hour) - px) < Math.abs(x(pts[best].hour) - px) && (best = i));
    setHover(best);
  };
  const p = hover !== null ? pts[hover] : null;
  return (
    <div className="chart">
      <div className="legend">
        <span>
          <i className="key worth" /> Net worth
        </span>
        <span>
          <i className="key cash" /> Cash
        </span>
      </div>
      <svg viewBox={`0 0 ${CW} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Net worth and cash over time">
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
        <polyline className="series cash" points={line('cash')} />
        <polyline className="series worth" points={line('worth')} />
        {p && (
          <g className="cursor">
            <line x1={x(p.hour)} x2={x(p.hour)} y1={top} y2={bottom} />
            <circle className="cash" cx={x(p.hour)} cy={y(p.cash)} r={4} />
            <circle className="worth" cx={x(p.hour)} cy={y(p.worth)} r={4} />
          </g>
        )}
      </svg>
      {p && (
        <ChartTip x={x(p.hour)}>
          <b>{formatShortDate(p.hour)}</b>
          <span>Net worth {formatMoney(p.worth)}</span>
          <span>Cash {formatMoney(p.cash)}</span>
        </ChartTip>
      )}
    </div>
  );
}

/** The last twelve months: income up, running costs down, the net as a dot. Investments are left out. */
function MonthBars({ g }: { g: GameState }) {
  const [hover, setHover] = useState<number | null>(null);
  const last = monthIndex(g.hour);
  const months = Array.from({ length: 12 }, (_, i) => last - 11 + i).filter((m) => m >= 2); // the game starts in March of year 1
  const data = months.map((m) => {
    const st = statementOf(g.finance.months[m] ?? {});
    return { m, income: st.totalIncome, costs: st.totalCosts, net: st.operating, recorded: m in g.finance.months };
  });
  if (!data.some((d) => d.recorded)) return <p className="muted small">Income and costs show here month by month.</p>;
  const H = 150;
  const top = 6;
  const bottom = H - 18;
  const left = 34;
  const grid = ticks(Math.min(0, ...data.map((d) => d.costs)), Math.max(1, ...data.map((d) => d.income)));
  const lo = grid[0];
  const hi = grid[grid.length - 1];
  const y = (v: number) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top);
  const col = (CW - left) / 12;
  const bw = Math.min(22, col * 0.5);
  const cx = (i: number) => left + col * (i + 0.5);
  const d = hover !== null ? data[hover] : null;
  return (
    <div className="chart">
      <div className="legend">
        <span>
          <i className="key income" /> Income
        </span>
        <span>
          <i className="key costs" /> Running costs
        </span>
        <span>
          <i className="key net" /> Net
        </span>
      </div>
      <svg viewBox={`0 0 ${CW} ${H}`} onMouseLeave={() => setHover(null)} role="img" aria-label="Income and running costs by month">
        {grid.map((v) => (
          <g key={v} className={v === 0 ? 'axis zero' : 'axis'}>
            <line x1={left} x2={CW} y1={y(v)} y2={y(v)} />
            <text x={left - 6} y={y(v) + 4} textAnchor="end">
              {short(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => (
          <g key={d.m} className={hover === i ? 'month on' : 'month'} onMouseEnter={() => setHover(i)}>
            <rect className="hit" x={cx(i) - col / 2} y={top} width={col} height={bottom - top} />
            {d.income > 0 && <path className="bar income" d={roundedBar(cx(i) - bw / 2, y(d.income), bw, y(0) - y(d.income) - 1, 'up')} />}
            {d.costs < 0 && <path className="bar costs" d={roundedBar(cx(i) - bw / 2, y(0) + 1, bw, y(d.costs) - y(0) - 1, 'down')} />}
            {d.recorded && <circle className="net" cx={cx(i)} cy={y(d.net)} r={4} />}
            <text className="month-label" x={cx(i)} y={H - 4} textAnchor="middle">
              {formatMonth(d.m)}
            </text>
          </g>
        ))}
      </svg>
      {d && (
        <ChartTip x={cx(hover!)}>
          <b>{formatMonth(d.m, true)}</b>
          <span>Income {formatMoney(d.income)}</span>
          <span>Running costs {formatMoney(-d.costs)}</span>
          <span className={d.net >= 0 ? 'good' : 'warn'}>Net {signed(d.net)}</span>
        </ChartTip>
      )}
    </div>
  );
}

/** A bar with its far end rounded and the end on the zero line square. */
function roundedBar(x: number, y: number, w: number, h: number, dir: 'up' | 'down'): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return dir === 'up'
    ? `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
    : `M${x},${y} V${y + h - r} Q${x},${y + h} ${x + r},${y + h} H${x + w - r} Q${x + w},${y + h} ${x + w},${y + h - r} V${y} Z`;
}

// ---------- worth ----------

const WORTH: { key: Exclude<keyof WorthParts, 'loan'>; label: string; color: string }[] = [
  { key: 'land', label: 'Land', color: '#4f8a34' },
  { key: 'buildings', label: 'Buildings', color: '#2f6fa8' },
  { key: 'machines', label: 'Machinery', color: '#c96a3d' },
  { key: 'animals', label: 'Animals', color: '#8a5fa8' },
  { key: 'stores', label: 'Crops in store', color: '#b8860b' },
  { key: 'cash', label: 'Cash', color: '#2a9d8f' },
];

function WorthBreakdown({ parts }: { parts: WorthParts }) {
  const shown = WORTH.filter((w) => parts[w.key] > 0);
  const total = shown.reduce((a, w) => a + parts[w.key], 0);
  return (
    <>
      <div className="stack" role="img" aria-label="What the farm is worth, by kind">
        {shown.map((w) => (
          <span key={w.key} style={{ flexGrow: parts[w.key] / (total || 1), background: w.color }} title={`${w.label}: ${formatMoney(parts[w.key])}`} />
        ))}
      </div>
      <table className="table worth">
        <tbody>
          {shown.map((w) => (
            <tr key={w.key}>
              <td>
                <i className="key" style={{ background: w.color }} /> {w.label}
              </td>
              <td className="muted right">{Math.round((parts[w.key] / total) * 100)}%</td>
              <td className="right">{formatMoney(parts[w.key])}</td>
            </tr>
          ))}
          {parts.loan > 0 && (
            <tr>
              <td>Less the loan</td>
              <td />
              <td className="right warn">{formatMoney(-parts.loan)}</td>
            </tr>
          )}
          <tr className="total">
            <td>Net worth</td>
            <td />
            <td className="right">{formatMoney(netWorth(parts))}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

// ---------- the year's statement ----------

function YearStatement({ g }: { g: GameState }) {
  const current = toDate(g.hour).year;
  const years = Object.keys(g.ledger)
    .map(Number)
    .sort((a, b) => b - a);
  const [picked, setPicked] = useState<number | null>(null);
  const year = picked !== null && g.ledger[picked] ? picked : current;
  const st = statement(g, year);
  const prev = g.ledger[year - 1] ? statement(g, year - 1) : null;
  const scale = Math.max(1, ...[...st.income, ...st.costs, ...st.investment].map((x) => Math.abs(x.total)));
  const before = (kind: 'income' | 'costs' | 'investment', group: string) => prev?.[kind].find((x) => x.group === group)?.total;
  return (
    <Section
      title="Accounts"
      right={
        years.length > 1 && (
          <div className="crop-chips">
            {years.map((y) => (
              <button key={y} className={`chip ${y === year ? 'on' : ''}`} onClick={() => setPicked(y)}>
                Year {y}
              </button>
            ))}
          </div>
        )
      }
    >
      <table className="table statement">
        <thead>
          <tr>
            <th>Year {year}</th>
            <th />
            <th className="right">Amount</th>
            {prev && <th className="right">Year {year - 1}</th>}
          </tr>
        </thead>
        <StatementRows title="Income" groups={st.income} total={st.totalIncome} scale={scale} kind="income" prev={prev ? (gr) => before('income', gr) : null} prevTotal={prev?.totalIncome} />
        <StatementRows title="Running costs" groups={st.costs} total={st.totalCosts} scale={scale} kind="costs" prev={prev ? (gr) => before('costs', gr) : null} prevTotal={prev?.totalCosts} />
        <tbody>
          <tr className="total">
            <td colSpan={2}>Farming result</td>
            <td className={`right ${st.operating >= 0 ? 'good' : 'warn'}`}>{signed(st.operating)}</td>
            {prev && <td className="right muted">{signed(prev.operating)}</td>}
          </tr>
        </tbody>
        {st.investment.length > 0 && (
          <StatementRows title="Investment" groups={st.investment} total={st.invested} scale={scale} kind="investment" prev={prev ? (gr) => before('investment', gr) : null} prevTotal={prev?.invested} />
        )}
        <tbody>
          <tr className="total grand">
            <td colSpan={2}>Result</td>
            <td className={`right ${st.result >= 0 ? 'good' : 'warn'}`}>{signed(st.result)}</td>
            {prev && <td className="right muted">{signed(prev.result)}</td>}
          </tr>
        </tbody>
      </table>
      <p className="muted small">Loans and your starting capital are not counted. The farming result leaves out land, machines and buildings bought or sold.</p>
    </Section>
  );
}

function StatementRows(props: {
  title: string;
  groups: StatementGroup[];
  total: number;
  scale: number;
  kind: 'income' | 'costs' | 'investment';
  prev: ((group: string) => number | undefined) | null;
  prevTotal?: number;
}) {
  const { title, groups, total, scale, kind, prev, prevTotal } = props;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const cols = prev ? 4 : 3;
  return (
    <tbody>
      <tr className="group-head">
        <td colSpan={2}>{title}</td>
        <td className="right">{groups.length > 0 ? formatMoney(total) : ''}</td>
        {prev && <td className="right muted">{prevTotal ? formatMoney(prevTotal) : ''}</td>}
      </tr>
      {groups.length === 0 && (
        <tr>
          <td colSpan={cols} className="muted small">
            Nothing yet this year.
          </td>
        </tr>
      )}
      {groups.map((gr) => {
        const p = prev?.(gr.group);
        const many = gr.items.length > 1;
        return [
          <tr key={gr.group} className={many ? 'expandable' : ''} onClick={() => many && setOpen((o) => ({ ...o, [gr.group]: !o[gr.group] }))}>
            <td>
              {many && <span className="caret">{open[gr.group] ? '▾' : '▸'}</span>}
              {gr.group}
            </td>
            <td className="bar-cell">
              <Bar value={Math.abs(gr.total) / scale} color={kind === 'income' ? 'var(--green)' : kind === 'costs' ? 'var(--warn)' : 'var(--soil)'} />
            </td>
            <td className="right">{formatMoney(gr.total)}</td>
            {prev && <td className="right muted">{p !== undefined ? formatMoney(p) : '—'}</td>}
          </tr>,
          ...(open[gr.group]
            ? gr.items.map(([cat, v]) => (
                <tr key={`${gr.group}/${cat}`} className="item">
                  <td colSpan={2}>{cat}</td>
                  <td className="right">{formatMoney(v)}</td>
                  {prev && <td />}
                </tr>
              ))
            : []),
        ];
      })}
    </tbody>
  );
}

// ---------- loan ----------

function LoanSection({ g }: { g: GameState }) {
  const act = useStore((s) => s.act);
  const max = maxLoan(g);
  const lease = Object.values(g.fields)
    .filter((f) => f.tenure === 'leased')
    .reduce((a, f) => a + annualLease(f.value), 0);
  const interest = g.loan * ECONOMY.loanInterest;
  const instalment = startLoanInstalment(g.startLoanLeft, g.loan);
  const monthsLeft = Math.ceil(g.startLoanLeft / (ECONOMY.startLoan / (ECONOMY.startLoanYears * 12)) - 1e-6);
  return (
    <Section title="Loan & bills">
      <dl className="facts">
        <dt>Loan</dt>
        <dd>
          {formatMoney(g.loan)} <span className="muted small">at {(ECONOMY.loanInterest * 100).toFixed(1)}% · you can borrow up to {formatMoney(max)}</span>
        </dd>
        <dt>Interest</dt>
        <dd>{formatMoney(interest / 12)} / month</dd>
        {instalment > 0 && (
          <>
            <dt>Start loan</dt>
            <dd>
              {formatMoney(instalment)} / month{' '}
              <span className="muted small">
                · {formatMoney(g.startLoanLeft)} left, paid off in {monthsLeft >= 24 ? `${Math.round(monthsLeft / 12)} years` : `${monthsLeft} months`}
              </span>
            </dd>
          </>
        )}
        {lease > 0 && (
          <>
            <dt>Leases</dt>
            <dd>
              {formatMoney(lease / 12)} / month <span className="muted small">· {formatMoney(lease)} a year</span>
            </dd>
          </>
        )}
      </dl>
      <p className="muted small">
        Bills and the start loan instalment are paid on the first of each month. Repaying early goes off the start loan first. The borrowing limit grows with the land you own.
      </p>
      <div className="btn-row">
        {[100_000, 500_000].map((a) => (
          <button key={a} className="btn small" disabled={g.loan + a > max} onClick={() => act((s) => takeLoan(s, a))}>
            Borrow {formatMoney(a)}
          </button>
        ))}
        {[100_000, g.loan].map((a, i) => (
          <button key={i} className="btn small" disabled={g.loan <= 0 || g.money < Math.min(a, g.loan)} onClick={() => act((s) => repayLoan(s, a))}>
            Repay {i === 1 ? 'all' : formatMoney(a)}
          </button>
        ))}
      </div>
    </Section>
  );
}
