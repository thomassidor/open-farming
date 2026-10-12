// Small pieces of field UI shared by the field panel and the fields list.
import { queuedReason, type PastureNote, type Step } from '../sim/advice';
import { GRASS } from '../sim/data';
import { grazersOn, herdsAt, stocking } from '../sim/animals';
import { fieldName, herdLabel, jobWhat } from '../sim/labels';
import type { Farm, FieldState, World } from '../sim/state';
import { animalAsset } from '../assets';
import { AssetIcon, HERD_HEALTH_OK, LevelBar } from './ui';
import { useStore } from './store';

/** The field's year as steps, with the current one filling up. */
export function SeasonStrip({ steps, compact }: { steps: Step[]; compact?: boolean }) {
  return (
    <ol className={`season-strip ${compact ? 'compact' : ''}`}>
      {steps.map((s) => (
        <li key={s.label} className={s.state}>
          {s.state === 'now' && s.fill > 0 && <i style={{ width: `${Math.round(Math.min(1, s.fill) * 100)}%` }} />}
          <span>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** The animals on a field, each with its picture: "🐑 20 sheep  🐄 14 dairy cows". */
export function HerdLine({ farm, f, size = 18 }: { farm: Farm; f: FieldState; size?: number }) {
  return (
    <span className="herd-line">
      {herdsAt(farm, 'field', f.id).map((h) => (
        <span key={h.id} className="icon-line">
          <AssetIcon id={animalAsset(h.species)} size={size} /> {herdLabel(h.species, h.count)}
        </span>
      ))}
    </span>
  );
}

/** How a pasture is doing at a glance: grass left, the weakest herd's health, and how hard it is grazed. */
export function PastureMeters({ farm, f }: { farm: Farm; f: FieldState }) {
  const health = Math.min(...grazersOn(farm, f.id).map((h) => h.health));
  const use = stocking(farm, f.id);
  return (
    <div className="pasture-meters small">
      <span className="muted">Grass</span>
      {f.status === 'grass' ? <LevelBar value={f.growth} warnBelow={GRASS.grazeAbove + 0.01} label={`Grass ${Math.round(f.growth * 100)}%`} /> : <span className="warn">none</span>}
      <span className="muted">Health</span>
      <LevelBar value={health} warnBelow={HERD_HEALTH_OK} label={`Health ${Math.round(health * 100)}%`} />
      <span className={use > 1 ? 'warn' : 'muted'} title="How hard the animals graze the field (100% is what it carries for good)">
        Pasture use {Math.round(use * 100)}%
      </span>
    </div>
  );
}

/** What is wrong on a pasture, one line each (see `pastureNotes`). */
export function PastureNoteLines({ notes }: { notes: PastureNote[] }) {
  return (
    <>
      {notes.map((n) => (
        <div key={n.text} className={`small ${n.warn ? 'warn' : 'muted'}`}>
          {n.warn ? '⚠ ' : ''}
          {n.text}
        </div>
      ))}
    </>
  );
}

/**
 * Field work waiting for your own machines, with why it waits and a way to take it out of the
 * queue. `fieldId` limits it to one field; without it every entry names its field.
 */
export function QueueList({ w, farm, fieldId }: { w: World; farm: Farm; fieldId?: string }) {
  const send = useStore((s) => s.send);
  const queue = (farm.queue ?? []).filter((q) => !fieldId || q.fieldId === fieldId);
  if (!queue.length) return null;
  return (
    <ul className="list queue">
      {queue.map((q) => (
        <li key={q.id}>
          <span>
            ⏳ {capital(jobWhat(q))}
            {!fieldId && (
              <>
                {' '}
                <button className="link" onClick={() => useStore.getState().selectField(q.fieldId, true)}>
                  {fieldName(q.fieldId)}
                </button>
              </>
            )}
            <br />
            <span className="muted small">{queuedReason(w, farm, q)}</span>
          </span>
          <button className="btn ghost small" onClick={() => send({ type: 'cancelQueuedJob', queueId: q.id })}>
            Cancel
          </button>
        </li>
      ))}
    </ul>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
