import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { animalAsset, cropAsset } from '../../assets';
import { CW, ChartTip, linear, polyPoints, short, ticks } from '../charts';
import { formatShortDate, toDate, yearStartHour } from '../../sim/calendar';
import { CROPS, SPECIES, type CropId, type Species } from '../../sim/data';
import { formatMoney, gradeLabel } from '../../sim/economy';
import { statement } from '../../sim/finance';
import { fieldLabel } from '../../sim/query';
import { PRODUCE_UNITS, cropGrade, cropYield, district, fieldRanking, haInYear, statSample, yearRows, type District } from '../../sim/stats';
import type { ProduceKind, StatSample } from '../../sim/state';
import { useGame, useStore, type GameView } from '../store';
import { AssetIcon, Bar, Section, TextureSwatch, Tile, signed, t1 } from '../ui';

type Tab = 'overview' | 'crops' | 'animals' | 'years' | 'district';

const TAB_KEY = 'of.statsTab';

function savedTab(): Tab {
  try {
    return (localStorage.getItem(TAB_KEY) as Tab | null) ?? 'overview';
  } catch {
    return 'overview';
  }
}

/** Colours for the lines of a chart with several series, in order. */
const SERIES = ['var(--worth-land)', 'var(--worth-buildings)', 'var(--worth-machines)', 'var(--worth-animals)', 'var(--worth-stores)', 'var(--worth-cash)', 'var(--soil)'];

export function StatsPanel() {
  const g = useGame();
  const [tab, setTabState] = useState<Tab>(savedTab);
  const neighbours = Object.keys(g.s.farms).length > 1;
  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      // A remembered tab is only a convenience.
    }
  };
  const tabs: [Tab, string][] = [['overview', 'Overview'], ['crops', 'Crops'], ['animals', 'Animals'], ['years', 'Years'], ...(neighbours ? [['district', 'District'] as [Tab, string]] : [])];
  const shown = tab === 'district' && !neighbours ? 'overview' : tab;
  return (
    <>
      <div className="tabs scroll">
        {tabs.map(([id, label]) => (
          <button key={id} className={`tab ${shown === id ? 'on' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {shown === 'overview' && <Overview g={g} />}
      {shown === 'crops' && <Crops g={g} />}
      {shown === 'animals' && <Animals g={g} />}
      {shown === 'years' && <Years g={g} />}
      {shown === 'district' && <DistrictTab g={g} />}
    </>
  );
}

// ---------- a line chart over time ----------

interface Series {
  label: string;
  color: string;
  dashed?: boolean;
  /** How a value reads in the hover tip. */
  format: (v: number) => string;
}

interface Point {
  x: number;
  /** One value per series; null where a series has none. */
  values: (number | null)[];
}

/** The width of an element in CSS pixels, following it as it resizes. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth) || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, width] as const;
}

/**
 * Lines on one scale, with a hover tip listing every series at the nearest point. `x` is a game
 * hour unless `xLabel` says otherwise; with hours, years are marked along the bottom.
 */
function LineChart(props: {
  points: Point[];
  series: Series[];
  label: string;
  tick?: (v: number) => string;
  xLabel?: (x: number) => string;
  xMarks?: { x: number; label: string }[];
  dots?: boolean;
  empty: string;
}) {
  const { points, series, label, tick = short, empty } = props;
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the panel's own width, so the labels stay small in the wide panel and on a phone.
  const [ref, W] = useWidth(CW);
  const values = points.flatMap((p) => p.values.filter((v): v is number => v !== null));
  if (points.length < 2 || values.length < 2) return <p className="muted small">{empty}</p>;
  const H = 160;
  const top = 8;
  const bottom = H - 20;
  const left = 38;
  const grid = ticks(Math.min(0, ...values), Math.max(...values));
  const x0 = points[0].x;
  const x1 = points[points.length - 1].x;
  const x = linear(x0, x1, left + 6, W - 6);
  const y = linear(grid[0], grid[grid.length - 1], bottom, top);
  let marks = props.xMarks;
  if (!marks) {
    marks = [];
    for (let yr = toDate(x0).year + 1; yearStartHour(yr) <= x1; yr++) marks.push({ x: yearStartHour(yr), label: `Year ${yr}` });
  }
  const xLabel = props.xLabel ?? formatShortDate;
  const onMove = (e: MouseEvent<SVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    points.forEach((p, i) => Math.abs(x(p.x) - px) < Math.abs(x(points[best].x) - px) && (best = i));
    setHover(best);
  };
  const p = hover !== null ? points[hover] : null;
  return (
    <div className="chart" ref={ref}>
      <div className="legend">
        {series.map((s) => (
          <span key={s.label}>
            <i className={`key line ${s.dashed ? 'dashed' : ''}`} style={{ color: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={label}>
        {grid.map((v) => (
          <g key={v} className={v === 0 ? 'axis zero' : 'axis'}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} />
            <text x={left - 6} y={y(v) + 4} textAnchor="end">
              {tick(v)}
            </text>
          </g>
        ))}
        {marks.map((m) => (
          <g key={m.x} className="axis">
            {!props.xMarks && <line x1={x(m.x)} x2={x(m.x)} y1={top} y2={bottom} />}
            <text x={x(m.x)} y={H - 5} textAnchor="middle">
              {m.label}
            </text>
          </g>
        ))}
        {series.map((s, i) => {
          const pts = points.filter((pt) => pt.values[i] !== null).map((pt): [number, number] => [x(pt.x), y(pt.values[i]!)]);
          return (
            <g key={s.label} style={{ color: s.color }}>
              <polyline className={`series line ${s.dashed ? 'dashed' : ''}`} points={polyPoints(pts)} />
              {props.dots && pts.map(([cx, cy]) => <circle key={cx} className="dot" cx={cx} cy={cy} r={3} />)}
            </g>
          );
        })}
        {p && (
          <g className="cursor">
            <line x1={x(p.x)} x2={x(p.x)} y1={top} y2={bottom} />
            {series.map((s, i) => p.values[i] !== null && <circle key={s.label} style={{ fill: s.color }} cx={x(p.x)} cy={y(p.values[i]!)} r={4} />)}
          </g>
        )}
      </svg>
      {p && (
        // The tip places itself in the shared charts' view-box units.
        <ChartTip x={(x(p.x) / W) * CW}>
          <b>{xLabel(p.x)}</b>
          {series.map((s, i) => p.values[i] !== null && <span key={s.label}>{`${s.label} ${s.format(p.values[i]!)}`}</span>)}
        </ChartTip>
      )}
    </div>
  );
}

/** The monthly samples and, last, the farm as it is now. */
function samplesNow(g: GameView): StatSample[] {
  return [...g.farm.stats.monthly, statSample(g.w, g.farm)];
}

const ha = (v: number) => `${t1(v)} ha`;
const tonnes = (v: number) => `${t1(v)} t`;

// ---------- overview ----------

function Overview({ g }: { g: GameView }) {
  const { w, farm } = g;
  const year = toDate(w.hour).year;
  const samples = samplesNow(g);
  const now = samples[samples.length - 1];
  // The sample nearest a year ago, if the record goes back that far.
  const ago = farm.stats.monthly.filter((m) => m.hour <= w.hour - 24 * 365).at(-1);
  const harvested = (y: number) => Object.values(farm.stats.years[y]?.crops ?? {}).reduce((a, c) => a + c.tonnes, 0);
  const animals = Object.values(now.animals).reduce((a, n) => a + n, 0);
  const kinds = Object.keys(now.animals).length;
  const perHa = now.ha > 0 ? statement(farm, year).operating / haInYear(farm, year, now.ha) : 0;
  return (
    <>
      <div className="tiles four">
        <Tile
          label="Land farmed"
          value={ha(now.ha)}
          sub={ago && Math.abs(now.ha - ago.ha) >= 0.05 ? `${now.ha > ago.ha ? '+' : '−'}${t1(Math.abs(now.ha - ago.ha))} ha on a year ago` : `${t1(now.owned)} ha of it owned`}
        />
        <Tile label={`Harvested, year ${year}`} value={tonnes(harvested(year))} sub={farm.stats.years[year - 1] ? `${t1(harvested(year - 1))} t last year` : 'So far this year'} />
        <Tile label="Animals" value={animals.toLocaleString('da-DK')} sub={kinds ? `${kinds} kind${kinds === 1 ? '' : 's'}` : 'None yet'} />
        <Tile label="Farming result per ha" value={signed(perHa)} tone={perHa >= 0 ? 'good' : 'warn'} sub={`Year ${year} so far`} />
      </div>
      <Section title="The farm over the years">
        <LineChart
          label="Net worth and cash over the farm's life"
          points={samples.map((s) => ({
            x: s.hour,
            values: [s.worth, s.cash],
          }))}
          series={[
            { label: 'Net worth', color: 'var(--green)', format: formatMoney },
            {
              label: 'Cash',
              color: 'var(--soil)',
              dashed: true,
              format: formatMoney,
            },
          ]}
          empty="The chart fills in month by month."
        />
      </Section>
      <Section title="Land">
        <LineChart
          label="Hectares farmed and owned over the farm's life"
          tick={(v) => `${Math.round(v)}`}
          points={samples.map((s) => ({ x: s.hour, values: [s.ha, s.owned] }))}
          series={[
            { label: 'Farmed', color: 'var(--worth-land)', format: ha },
            { label: 'Owned', color: 'var(--soil)', dashed: true, format: ha },
          ]}
          empty="The chart fills in month by month."
        />
      </Section>
      <RecordNote g={g} />
    </>
  );
}

/** For a game saved before the record began: where it starts. */
function RecordNote({ g }: { g: GameView }) {
  const first = g.farm.stats.monthly[0];
  const books = Math.min(...Object.keys(g.farm.ledger).map(Number));
  if (!first || toDate(first.hour).year <= books) return null;
  return (
    <p className="muted small">
      This record is kept from {formatShortDate(first.hour)}, year {toDate(first.hour).year}; the accounts go back further.
    </p>
  );
}

// ---------- crops ----------

/** A crop's yield, said the way a farmer would: per hectare, or per cut for grass. */
function yieldText(t: number, cuts?: number): string {
  return `${t.toFixed(1)} t/ha${cuts ? ' a cut' : ''}`;
}

function Crops({ g }: { g: GameView }) {
  const { w, farm } = g;
  const current = toDate(w.hour).year;
  const years = Object.keys(farm.stats.years)
    .map(Number)
    .filter((y) => Object.keys(farm.stats.years[y].crops).length > 0)
    .sort((a, b) => a - b);
  const [picked, setPicked] = useState<number | null>(null);
  const year = picked !== null && years.includes(picked) ? picked : (years.at(-1) ?? current);
  if (!years.length) return <p className="muted">The record fills in as you harvest. Each crop’s yield, field by field, shows here.</p>;
  const crops = farm.stats.years[year].crops;
  const prev = farm.stats.years[year - 1]?.crops;
  const rows = (Object.keys(crops) as CropId[]).sort((a, b) => crops[b]!.ha - crops[a]!.ha);
  // The crops grown most, by area over every year, for the chart.
  const area = new Map<CropId, number>();
  for (const y of years) for (const [c, v] of Object.entries(farm.stats.years[y].crops)) area.set(c as CropId, (area.get(c as CropId) ?? 0) + v.ha);
  const charted = [...area.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, SERIES.length)
    .map(([c]) => c);
  return (
    <>
      <Section
        title={`Harvests, year ${year}`}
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
        <table className="table stats">
          <thead>
            <tr>
              <th>Crop</th>
              <th className="right">Area</th>
              <th className="right">Harvest</th>
              <th className="right">Yield</th>
              <th>Grade</th>
              <th className="right">On year {year - 1}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const v = crops[c]!;
              const before = prev?.[c];
              const change = before && before.ha > 0 ? cropYield(v) / cropYield(before) - 1 : null;
              return (
                <tr key={c}>
                  <td>
                    <TextureSwatch id={cropAsset(c)} size={14} /> {CROPS[c].name}
                    {v.cuts ? (
                      <span className="muted small">
                        {' '}
                        · {v.cuts} cut{v.cuts === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </td>
                  <td className="right">{ha(v.ha)}</td>
                  <td className="right">{tonnes(v.tonnes)}</td>
                  <td className="right">{yieldText(cropYield(v), v.cuts)}</td>
                  <td className="muted">{CROPS[c].perennial ? '—' : gradeLabel(cropGrade(v))}</td>
                  <td className="right">{change === null ? <span className="muted">—</span> : <Change v={change} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
      {years.length > 1 && (
        <Section title="Yield over the years">
          <LineChart
            label="Yield per hectare of each crop, year by year"
            tick={(v) => v.toFixed(v < 10 ? 1 : 0)}
            dots
            points={years.map((y) => ({
              x: y,
              values: charted.map((c) => (farm.stats.years[y].crops[c] ? cropYield(farm.stats.years[y].crops[c]!) : null)),
            }))}
            series={charted.map((c, i) => ({
              label: CROPS[c].name,
              color: SERIES[i],
              format: (v) => yieldText(v, farm.stats.years[year]?.crops[c]?.cuts),
            }))}
            xLabel={(y) => `Year ${y}`}
            xMarks={years.map((y) => ({ x: y, label: `Year ${y}` }))}
            empty=""
          />
        </Section>
      )}
      <FieldTable g={g} />
    </>
  );
}

/** A change as a percentage, green up and orange down. */
function Change({ v }: { v: number }) {
  const pct = Math.round(v * 100);
  if (pct === 0) return <span className="muted">same</span>;
  return <span className={pct > 0 ? 'good' : 'warn'}>{`${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`}</span>;
}

function FieldTable({ g }: { g: GameView }) {
  const ranking = fieldRanking(g.farm);
  if (!ranking.length) return null;
  const best = Math.max(1.2, ...ranking.map((r) => r.score));
  const shown = ranking.length > 8 ? [...ranking.slice(0, 5), null, ...ranking.slice(-3)] : ranking;
  return (
    <Section title="Your fields, best first">
      <table className="table stats fields">
        <tbody>
          {shown.map((r, i) =>
            r === null ? (
              <tr key="gap">
                <td colSpan={3} className="muted small">
                  {ranking.length - 8} more in between
                </td>
              </tr>
            ) : (
              <tr key={r.fieldId} className="expandable" onClick={() => useStore.getState().selectField(r.fieldId, true)}>
                <td>
                  Field {fieldLabel(r.fieldId)} <span className="muted small">· last {CROPS[r.lastCrop].name.toLowerCase()}</span>
                </td>
                <td className="bar-cell">
                  <Bar value={r.score / best} color={r.score >= 1 ? 'var(--green)' : 'var(--warn)'} />
                </td>
                <td className="right" title={`${r.harvests} harvest${r.harvests === 1 ? '' : 's'}`}>
                  {Math.round(r.score * 100)}%{i === 0 && ranking.length > 1 ? ' ★' : ''}
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      <p className="muted small">Each field’s yields against what its crops give on a typical field, so fields with different crops can be compared. Click one to see it on the map.</p>
    </Section>
  );
}

// ---------- animals ----------

const PRODUCE_ORDER: ProduceKind[] = ['Milk', 'Goat milk', 'Eggs', 'Wool', 'Honey', 'Young sold', 'Animals sold'];

function Animals({ g }: { g: GameView }) {
  const { w, farm } = g;
  const samples = samplesNow(g);
  const species = (Object.keys(SPECIES) as Species[]).filter((sp) => samples.some((s) => (s.animals[sp] ?? 0) > 0));
  const years = Object.keys(farm.stats.years)
    .map(Number)
    .sort((a, b) => a - b)
    .slice(-4);
  const kinds = PRODUCE_ORDER.filter((k) => years.some((y) => (farm.stats.years[y].produce[k] ?? 0) > 0));
  const income = (y: number) => statement(farm, y).income.find((gr) => gr.group === 'Animals')?.total ?? 0;
  if (!species.length && !kinds.length) return <p className="muted">No animals on the farm yet. Once you keep some, their numbers and what they give show here.</p>;
  const now = samples[samples.length - 1];
  return (
    <>
      <div className="tiles four">
        {species
          .filter((sp) => (now.animals[sp] ?? 0) > 0)
          .map((sp) => (
            <div className="tile" key={sp}>
              <span className="tile-label">
                <AssetIcon id={animalAsset(sp)} size={18} /> {SPECIES[sp].plural}
              </span>
              <span className="tile-value">{now.animals[sp]}</span>
            </div>
          ))}
      </div>
      <Section title="Herds over time">
        <LineChart
          label="Head of each kind of animal over time"
          tick={(v) => `${Math.round(v)}`}
          points={samples.map((s) => ({
            x: s.hour,
            values: species.map((sp) => s.animals[sp] ?? 0),
          }))}
          series={species.map((sp, i) => ({
            label: SPECIES[sp].plural,
            color: SERIES[i % SERIES.length],
            format: (v) => `${Math.round(v)}`,
          }))}
          empty="The chart fills in month by month."
        />
      </Section>
      {kinds.length > 0 && (
        <Section title="What the animals gave">
          <table className="table stats">
            <thead>
              <tr>
                <th />
                {years.map((y) => (
                  <th key={y} className="right">
                    Year {y}
                    {y === toDate(w.hour).year ? ' so far' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {kinds.map((k) => (
                <tr key={k}>
                  <td>{k}</td>
                  {years.map((y) => (
                    <td key={y} className="right">
                      {amount(farm.stats.years[y].produce[k], k)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="total">
                <td>Animal income, less animals bought</td>
                {years.map((y) => (
                  <td key={y} className="right">
                    {formatMoney(income(y))}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </Section>
      )}
    </>
  );
}

function amount(v: number | undefined, k: ProduceKind): ReactNode {
  if (!v) return <span className="muted">—</span>;
  return `${Math.round(v).toLocaleString('da-DK')} ${PRODUCE_UNITS[k]}`;
}

// ---------- year by year ----------

function Years({ g }: { g: GameView }) {
  const rows = yearRows(g.w, g.farm);
  const current = toDate(g.w.hour).year;
  if (!rows.length) return <p className="muted">Your first year shows here as it goes.</p>;
  return (
    <>
      <table className="table stats years">
        <thead>
          <tr>
            <th>Year</th>
            <th className="right">Land</th>
            <th className="right">Net worth</th>
            <th className="right">Farming result</th>
            <th className="right">Harvested</th>
            <th className="right">Animals</th>
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => {
            const prev = rows.find((p) => p.year === r.year - 1);
            return (
              <tr key={r.year}>
                <td>
                  {r.year}
                  {r.year === current && <span className="muted small"> so far</span>}
                </td>
                <td className="right">
                  {ha(r.ha)} {prev && <Arrow now={r.ha} before={prev.ha} />}
                </td>
                <td className="right">
                  {r.worth === null ? '—' : formatMoney(r.worth)} {prev?.worth != null && r.worth !== null && <Arrow now={r.worth} before={prev.worth} />}
                </td>
                <td className={`right ${r.operating >= 0 ? 'good' : 'warn'}`}>{signed(r.operating)}</td>
                <td className="right">{r.tonnes > 0 ? tonnes(r.tonnes) : <span className="muted">—</span>}</td>
                <td className="right">{r.animals === null ? '—' : r.animals}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">Land, net worth and animals as each year ended. The farming result is income less running costs, as in Finance.</p>
      <RecordNote g={g} />
    </>
  );
}

function Arrow({ now, before }: { now: number; before: number }) {
  if (Math.abs(now - before) < 1e-6 * Math.max(1, Math.abs(before))) return null;
  return <span className={now > before ? 'good' : 'warn'}>{now > before ? '▲' : '▼'}</span>;
}

// ---------- district ----------

function DistrictTab({ g }: { g: GameView }) {
  const { s, w, me } = g;
  const current = toDate(w.hour).year;
  const years = [...new Set(Object.values(s.farms).flatMap((f) => Object.keys(f.stats.years).map(Number)))].sort((a, b) => a - b);
  const [picked, setPicked] = useState<number | null>(null);
  // Last year is complete; this year's harvest may still be in the field.
  const fallback = years.includes(current - 1) ? current - 1 : current;
  const year = picked !== null && years.includes(picked) ? picked : fallback;
  const d = district(s, me, year);
  return (
    <>
      <Section
        title={`Year ${year}${year === current ? ' so far' : ''}`}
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
        <div className="tiles">
          <Tile label="Your farming result per ha" value={signed(d.resultPerHa.mine)} tone={d.resultPerHa.mine >= 0 ? 'good' : 'warn'} />
          <Tile label="District average per ha" value={d.resultPerHa.theirs === null ? '—' : signed(d.resultPerHa.theirs)} sub={`Over ${d.others} other farm${d.others === 1 ? '' : 's'}`} />
        </div>
      </Section>
      <Section title="Yields against the district">
        <YieldBars d={d} />
      </Section>
    </>
  );
}

function YieldBars({ d }: { d: District }) {
  const rows = d.crops.filter((c) => c.mine !== null || c.theirs !== null);
  if (!rows.length) return <p className="muted small">No harvests in the district yet this year.</p>;
  return (
    <>
      <div className="legend">
        <span>
          <i className="key" style={{ background: 'var(--green)' }} /> Your farm
        </span>
        <span>
          <i className="key" style={{ background: 'var(--muted)' }} /> District average
        </span>
      </div>
      <table className="table stats district">
        <tbody>
          {rows.map((c) => {
            // Each crop on its own scale: a tonne of potatoes is not a tonne of rapeseed.
            const max = Math.max(c.mine ?? 0, c.theirs ?? 0) * 1.15 || 1;
            return (
              <tr key={c.crop}>
                <td>
                  <TextureSwatch id={cropAsset(c.crop)} size={14} /> {CROPS[c.crop].name}
                </td>
                <td className="bar-cell">
                  <Bar value={(c.mine ?? 0) / max} color="var(--green)" label={c.mine === null ? 'Not grown' : `${c.mine.toFixed(1)} t/ha`} />
                  <Bar value={(c.theirs ?? 0) / max} color="var(--muted)" label={c.theirs === null ? 'Not grown' : `${c.theirs.toFixed(1)} t/ha on ${c.farms} farm${c.farms === 1 ? '' : 's'}`} />
                </td>
                <td className="right">
                  {c.mine === null ? <span className="muted">—</span> : `${c.mine.toFixed(1)} t/ha`}
                  <br />
                  <span className="muted">{c.theirs === null ? '—' : `${c.theirs.toFixed(1)} t/ha`}</span>
                </td>
                <td className="right">{c.mine !== null && c.theirs !== null ? <Change v={c.mine / c.theirs - 1} /> : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">Grass is counted per cut. Neighbours sell their harvest straight off the field, while what you keep in store counts towards your result once it is sold.</p>
    </>
  );
}
