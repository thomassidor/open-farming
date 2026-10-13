import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { CROPS, type CropId } from '../../sim/data';
import { formatWindow } from '../../sim/calendar';
import { grazersOn } from '../../sim/animals';
import { hasPerk, isUnlocked } from '../../sim/progress';
import { fieldLabel } from '../../sim/query';
import { absDay, dayOf, fieldTimeline, fromAbs, planBusy, planSpan, previewSpot, shortDay, windowAround, type PlanSegment } from '../../sim/planning';
import type { FieldState } from '../../sim/state';
import { useGame, useStore, type GameView } from '../store';
import { TextureSwatch, openFarmBook } from '../ui';
import { cropAsset } from '../../assets';

/** Fewest pixels per day on the timeline; a wide screen stretches the three years to fit, a narrow one scrolls sideways. */
const MIN_PX = 1.2;
/** Width of the field names on the left, which stay put while the timeline scrolls. */
const LABEL_W = 116;
/** A press that moves less than this is a click, not a drag. */
const DRAG_PX = 4;
const MONTH_STARTS = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** What is being dragged: a crop from the palette, or a planned crop (`planId`) being moved. */
interface Drag {
  crop: CropId;
  planId?: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  /** The row and sowing day under the pointer, and why it can't go there or what isn't ideal about it. */
  over: Over | null;
}

/** A spot on the timeline: a field and a day (as `absDay`), with `previewSpot`'s verdict on it. */
type Over = { fieldId: string; day: number } & ReturnType<typeof previewSpot>;

/** How a spot looks: refused, allowed but not ideal, or fine. */
function overState(o: Over): 'bad' | 'warn' | 'good' {
  if (o.blocker) return 'bad';
  return o.warn || (o.rotation && !o.rotation.good) ? 'warn' : 'good';
}

/** What a spot's ghost says: the sowing day and, in short, what isn't ideal, or why it can't go there. */
function overText(o: Over): string {
  if (o.blocker) return o.blocker;
  // Each warning up to its colon ("Outside the sowing window (…)"), so the ghost stays one short line; the bar's card has the rest.
  const warns = (o.warn ?? '').split(/(?<=\.) /).filter(Boolean).map((t) => `⚠ ${t.split(':')[0].replace(/\.$/, '')}`);
  return [`sow ${shortDay(o.day)}`, ...warns, o.rotation && !o.rotation.good && `⚠ ${o.rotation.text}`].filter(Boolean).join(' · ');
}

const byNumber = (a: FieldState, b: FieldState) => Number(a.id.slice(1)) - Number(b.id.slice(1));

/**
 * The crop plan: one row per field on a three-year timeline, filling the screen. Drag a crop from
 * the palette onto a row to plan it on any free day (a day outside its sowing window or a poor
 * rotation is marked, not refused), drag a planned crop to move it, and click a crop for its dates.
 * The crop in the ground now has a colour of its own. The farm is told when each planned job is due.
 */
export function PlanPanel() {
  const g = useGame();
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** A crop picked with a click, to place with a click on a row (for touch and for anyone who'd rather not drag). */
  const [picked, setPicked] = useState<CropId | null>(null);
  /** The selected crop: a plan's id, or `now:<fieldId>` for the crop in the ground. */
  const [selected, setSelected] = useState<string | null>(null);
  const [px, setPx] = useState(MIN_PX);
  const span = planSpan(w);
  const today = dayOf(w.hour);
  const planner = hasPerk(farm, 'planner');
  const x = (abs: number) => (Math.min(Math.max(abs, span.from), span.to + 1) - span.from) * px;
  const trackW = x(span.to + 1);
  // The rows and their timelines, worked out day by day for every field: only again when the day, the fields, the plan or the herds change.
  const { fields, segs, isPasture } = useMemo(() => {
    const all = Object.values(farm.fields);
    const isPasture = (f: FieldState) => grazersOn(farm, f.id).length > 0;
    const fields = [...all.filter((f) => !isPasture(f)).sort(byNumber), ...all.filter(isPasture).sort(byNumber)];
    return { fields, isPasture, segs: new Map(fields.map((f) => [f.id, fieldTimeline(w, farm, f.id)])) };
  }, [farm.fields, farm.plan, farm.herds, today]);

  // Stretch the timeline to the pane's width, and open on today with a little of the past showing.
  const days = span.to + 1 - span.from;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const fitPx = () => Math.max(MIN_PX, (el.clientWidth - LABEL_W) / days);
    const fit = () => setPx(fitPx());
    fit();
    el.scrollLeft = Math.max(0, (today - span.from) * fitPx() - 80);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [days, planner]); // scroll to today only when the pane opens

  /** The field and sowing day under a point on screen, if it is over a row. */
  const spotAt = (cx: number, cy: number, crop: CropId, planId?: string): Over | null => {
    const row = document.elementFromPoint(cx, cy)?.closest<HTMLElement>('[data-plan-field]');
    const track = row?.querySelector<HTMLElement>('.plan-track');
    if (!row || !track) return null;
    const fieldId = row.dataset.planField!;
    const rect = track.getBoundingClientRect();
    if (cx < rect.left) return null;
    const day = span.from + Math.floor((cx - rect.left) / px);
    const { year, day: doy } = fromAbs(day);
    return { fieldId, day, ...previewSpot(w, farm, { fieldId, crop, year, day: doy }, planId) };
  };

  const place = async (crop: CropId, over: Over, planId?: string) => {
    if (over.blocker) return useStore.getState().toast(over.blocker, 'error');
    const { year, day } = fromAbs(over.day);
    const ok = await send(planId ? { type: 'movePlan', planId, fieldId: over.fieldId, year, day } : { type: 'planCrop', fieldId: over.fieldId, crop, year, day });
    if (ok && !planId) setPicked(null);
  };

  // While dragging, follow the pointer anywhere on the page.
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      setDrag((d) => {
        if (!d) return d;
        const moved = d.moved || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > DRAG_PX;
        return { ...d, x: e.clientX, y: e.clientY, moved, over: moved ? spotAt(e.clientX, e.clientY, d.crop, d.planId) : null };
      });
    };
    const up = () => {
      setDrag(null);
      if (!drag.moved) {
        // A click: a palette crop is picked to place, a planned crop is selected.
        if (drag.planId) setSelected(drag.planId === selected ? null : drag.planId);
        else setPicked(picked === drag.crop ? null : drag.crop);
        return;
      }
      if (drag.over) void place(drag.crop, drag.over, drag.planId);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  });

  const startDrag = (e: ReactPointerEvent, crop: CropId, planId?: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setDrag({ crop, planId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, moved: false, over: null });
  };

  if (!planner) {
    return (
      <div className="plan-locked">
        <p>Plan every field’s crops years ahead, and be told when each job is due.</p>
        <button className="btn primary" onClick={openFarmBook}>
          🔒 Learn Farm office in the farm book
        </button>
      </div>
    );
  }

  const crops = (Object.keys(CROPS) as CropId[]).filter((c) => isUnlocked(farm, 'crop', c));
  const showing = drag?.moved ? drag.crop : picked;
  const nowField = selected?.startsWith('now:') ? selected.slice(4) : null;
  const sel = nowField ? segs.get(nowField)?.find((s) => s.kind === 'current') : selected ? [...segs.values()].flat().find((s) => s.planId === selected) : undefined;
  const selField = nowField ?? (sel && farm.plan?.find((p) => p.id === selected)?.fieldId);

  return (
    <div className="plan">
      <p className="muted small">
        Drag a crop onto a field on any free day to plan it. The green bands are its sowing window; a day outside them or a poor rotation is marked ⚠. Drag a planned crop
        to move it, or click a crop for its dates. You’ll be told a week before it wants ploughing and on the day to sow.
      </p>
      <div className="plan-palette">
        {crops.map((c) => (
          <button
            key={c}
            className={`chip plan-chip ${picked === c ? 'on' : ''}`}
            onPointerDown={(e) => startDrag(e, c)}
            title={`${CROPS[c].name}: sow ${formatWindow(CROPS[c].sowWindow)}`}
          >
            <TextureSwatch id={cropAsset(c)} size={12} />
            {CROPS[c].name}
          </button>
        ))}
      </div>
      <div className="plan-legend small muted">
        <span>
          <i className="plan-key current" /> In the ground
        </span>
        <span>
          <i className="plan-key planned" /> Planned
        </span>
        <span>
          <i className="plan-key window" /> Sowing window
        </span>
        <span>⚠ Not ideal</span>
      </div>
      {picked && !drag?.moved && (
        <p className="small plan-hint">
          Click a field’s row to plan {CROPS[picked].name.toLowerCase()} there, best sown {formatWindow(CROPS[picked].sowWindow)}.{' '}
          <button className="link" onClick={() => setPicked(null)}>
            Cancel
          </button>
        </p>
      )}
      <div className={`plan-scroll ${drag?.moved ? 'dragging' : ''}`} ref={scroller}>
        <div className="plan-grid" style={{ width: LABEL_W + trackW }}>
          <div className="plan-row plan-axis">
            <div className="plan-label" style={{ width: LABEL_W }} />
            <div className="plan-track" style={{ width: trackW }}>
              {axisMonths(span).map((m) => (
                <span key={m.abs} className={`plan-month ${m.jan ? 'jan' : ''}`} style={{ left: x(m.abs) }}>
                  {m.label}
                </span>
              ))}
            </div>
          </div>
          {fields.map((f) => (
            <PlanRow
              key={f.id}
              g={g}
              f={f}
              pasture={isPasture(f)}
              segs={segs.get(f.id) ?? []}
              x={x}
              trackW={trackW}
              span={span}
              showing={showing}
              selected={selected}
              drag={drag?.moved ? drag : null}
              onBarDown={startDrag}
              onNowClick={(fieldId) => setSelected(selected === `now:${fieldId}` ? null : `now:${fieldId}`)}
              onTrackClick={(e) => {
                if (!picked) return;
                const over = spotAt(e.clientX, e.clientY, picked);
                if (over) void place(picked, over);
              }}
            />
          ))}
          <div className="plan-today" style={{ left: LABEL_W + x(today) }} title="Today" />
        </div>
      </div>
      {fields.length === 0 && <p className="muted small">No fields yet.</p>}
      {sel && selField && <SegmentCard seg={sel} fieldId={selField} onClose={() => setSelected(null)} />}
      {drag?.moved && (
        <div className={`plan-ghost ${drag.over ? overState(drag.over) : ''}`} style={drag.x > window.innerWidth / 2 ? { right: window.innerWidth - drag.x + 12, top: drag.y + 12 } : { left: drag.x + 12, top: drag.y + 12 }}>
          <TextureSwatch id={cropAsset(drag.crop)} size={12} />
          {CROPS[drag.crop].name}
          {drag.over && <span className="muted"> · {overText(drag.over)}</span>}
        </div>
      )}
    </div>
  );
}

/** One field's row: its name, then the crop in the ground and the planned ones as bars. */
function PlanRow(props: {
  g: GameView;
  f: FieldState;
  pasture: boolean;
  segs: PlanSegment[];
  x: (abs: number) => number;
  trackW: number;
  span: { from: number; to: number };
  showing: CropId | null;
  selected: string | null;
  drag: Drag | null;
  onBarDown: (e: ReactPointerEvent, crop: CropId, planId: string) => void;
  onNowClick: (fieldId: string) => void;
  onTrackClick: (e: ReactMouseEvent) => void;
}) {
  const { f, segs, x, trackW, span, showing, selected, drag } = props;
  const over = drag?.over?.fieldId === f.id ? drag.over : null;
  const ghost = over ? planBusy({ crop: drag!.crop, ...fromAbs(over.day) }) : null;
  return (
    <div className={`plan-row ${props.pasture ? 'pasture' : ''} ${over ? overState(over) : ''}`} data-plan-field={f.id}>
      <button className="plan-label" style={{ width: LABEL_W }} onClick={() => useStore.getState().selectField(f.id, true)} title="Show on the map">
        <strong>{fieldLabel(f.id)}</strong>
        <span className="muted small">
          {f.ha.toFixed(1)} ha{props.pasture ? ' · pasture' : ''}
        </span>
      </button>
      <div className="plan-track" style={{ width: trackW }} onClick={props.onTrackClick}>
        {showing &&
          sowBands(showing, span).map((b) => (
            <span key={b.from} className="plan-window" style={{ left: x(b.from), width: x(b.to + 1) - x(b.from) }} />
          ))}
        {segs.map((s, i) => (
          <Bar
            key={s.planId ?? `now${i}`}
            seg={s}
            x={x}
            on={s.planId ? s.planId === selected : selected === `now:${f.id}`}
            hidden={!!s.planId && s.planId === drag?.planId}
            onDown={props.onBarDown}
            onNowClick={() => props.onNowClick(f.id)}
          />
        ))}
        {ghost && over && (
          <span className={`plan-bar ghost ${overState(over)}`} style={{ left: x(ghost.from), width: Math.max(8, x(ghost.ripe === null ? ghost.from + 30 : ghost.to) - x(ghost.from)) }}>
            {CROPS[drag!.crop].name}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * A crop on the timeline: sown, growing, then its harvest time hatched. A planned crop is in its own
 * colours; the crop in the ground now is in the plan's "in the ground" colour, so the two stand apart.
 */
function Bar({
  seg,
  x,
  on,
  hidden,
  onDown,
  onNowClick,
}: {
  seg: PlanSegment;
  x: (abs: number) => number;
  on: boolean;
  hidden: boolean;
  onDown: (e: ReactPointerEvent, crop: CropId, planId: string) => void;
  onNowClick: () => void;
}) {
  const c = CROPS[seg.crop];
  const left = x(seg.sow);
  const growEnd = x(seg.ripe ?? seg.end);
  const right = Math.max(left + 6, x(seg.end));
  if (right <= 0 || hidden) return null;
  const title = [
    c.name,
    seg.kind === 'current' ? 'in the ground now' : `sow ${shortDay(seg.sow)}`,
    seg.ripe !== null ? `ripe about ${shortDay(seg.ripe)}` : c.cover ? 'until ploughed in' : 'until the next crop',
    seg.ripe !== null ? `harvest by ${shortDay(seg.end)}` : null,
    seg.rotation?.text,
    seg.warn,
  ]
    .filter(Boolean)
    .join(' · ');
  const planned = seg.kind === 'plan';
  return (
    <span
      className={`plan-bar ${planned ? 'planned' : 'current'} ${seg.warn ? 'warn' : ''} ${on ? 'on' : ''} ${seg.open ? 'open' : ''}`}
      style={{ left, width: right - left }}
      title={title}
      onPointerDown={planned ? (e) => onDown(e, seg.crop, seg.planId!) : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (!planned) onNowClick();
      }}
    >
      <span className="plan-grow" style={{ width: Math.max(0, growEnd - left), background: planned ? c.colors[1] : undefined }} />
      {seg.ripe !== null && <span className="plan-harvest" style={{ left: growEnd - left, width: Math.max(0, right - growEnd), background: planned ? c.colors[2] : undefined }} />}
      <span className="plan-bar-name">
        {seg.warn ? '⚠ ' : ''}
        {planned ? '' : 'Now: '}
        {c.name}
        {seg.rotation && <span className={`plan-rot ${seg.rotation.good ? 'good' : 'bad'}`}>{seg.rotation.text.split(' ')[0]}</span>}
      </span>
    </span>
  );
}

/** The selected crop's dates, with a way to take a planned one out of the plan. */
function SegmentCard({ seg, fieldId, onClose }: { seg: PlanSegment; fieldId: string; onClose: () => void }) {
  const send = useStore((s) => s.send);
  const c = CROPS[seg.crop];
  return (
    <div className="plan-card">
      <div className="plan-card-head">
        <TextureSwatch id={cropAsset(seg.crop)} size={14} />
        <strong>
          {c.name} on field {fieldLabel(fieldId)}
        </strong>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <ul className="small plan-dates">
        {seg.kind === 'current' ? (
          <li>In the ground now</li>
        ) : (
          <li>
            Sow {shortDay(seg.sow)}
            {seg.sowWindow && <span className="muted"> (window {formatWindow(c.sowWindow)})</span>}
          </li>
        )}
        {seg.ripe !== null ? (
          <>
            <li>Ripe about {shortDay(seg.ripe)}, in an ordinary year</li>
            <li>Harvest by {shortDay(seg.end)}, before it starts to spoil</li>
          </>
        ) : (
          <li className="muted">{c.cover ? 'Grows until it is ploughed in before the next crop.' : 'Stays until the next crop: mow or graze it as it grows.'}</li>
        )}
        {seg.rotation && <li className={seg.rotation.good ? 'good' : 'warn'}>{seg.rotation.text}</li>}
        {seg.warn && <li className="warn">⚠ {seg.warn}</li>}
      </ul>
      <div className="buy-row">
        <button className="btn small ghost" onClick={() => useStore.getState().selectField(fieldId, true)}>
          Open field
        </button>
        {seg.planId && (
          <button
            className="btn small"
            onClick={async () => {
              if (await send({ type: 'unplanCrop', planId: seg.planId! })) onClose();
            }}
          >
            Take out of the plan
          </button>
        )}
      </div>
    </div>
  );
}

/** Month starts across the plan, labelled, with the year on each January. */
function axisMonths(span: { from: number; to: number }): { abs: number; label: string; jan: boolean }[] {
  const out: { abs: number; label: string; jan: boolean }[] = [];
  for (let y = fromAbs(span.from).year; y <= fromAbs(span.to).year; y++) {
    MONTH_STARTS.forEach((d, m) => {
      const abs = absDay(y, d);
      if (abs >= span.from && abs <= span.to) out.push({ abs, label: m === 0 ? `Jan Y${y}` : MONTHS[m], jan: m === 0 });
    });
  }
  return out;
}

/** The crop's sowing windows across the plan, as `absDay` ranges. */
function sowBands(crop: CropId, span: { from: number; to: number }): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let y = fromAbs(span.from).year - 1; y <= fromAbs(span.to).year; y++) {
    const b = windowAround(crop, absDay(y, CROPS[crop].sowWindow.from));
    if (b.to >= span.from && b.from <= span.to && !out.some((o) => o.from === b.from)) out.push(b);
  }
  return out;
}
