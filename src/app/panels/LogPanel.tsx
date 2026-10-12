import { formatShortDate } from '../../sim/calendar';
import type { LogEntry } from '../../sim/state';
import { useGame } from '../store';

/** Newest first, with runs of the same message (buying ten lots of sheep) folded into one line. */
function grouped(log: LogEntry[]): { e: LogEntry; n: number; first: number }[] {
  const out: { e: LogEntry; n: number; first: number }[] = [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    const last = out.at(-1);
    if (last && last.e.msg === e.msg && last.e.kind === e.kind) {
      last.n++;
      last.first = e.t;
    } else out.push({ e, n: 1, first: e.t });
  }
  return out;
}

export function LogPanel() {
  const g = useGame();
  return (
    <ul className="log">
      {grouped(g.farm.log).map(({ e, n, first }, i) => {
        const from = formatShortDate(first), to = formatShortDate(e.t);
        return (
          <li key={i} className={`log-${e.kind}`}>
            <span className="muted small log-date">{from === to ? to : `${from} – ${to}`}</span>
            <span>{e.msg}</span>
            {n > 1 && <span className="tag log-count">×{n}</span>}
          </li>
        );
      })}
    </ul>
  );
}
