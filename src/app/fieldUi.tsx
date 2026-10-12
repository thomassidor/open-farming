// Small pieces of field UI shared by the field panel and the fields list.
import type { Step } from '../sim/advice';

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
