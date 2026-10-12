import { formatShortDate } from '../../sim/calendar';
import type { LogEntry } from '../../sim/state';
import { useMemo } from 'react';
import { useGameSelector } from '../store';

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

/** A row's key that stays with its entry as new ones arrive on top (an index would shift every row). */
function rowKeys(rows: { e: LogEntry; first: number }[]): string[] {
  const seen = new Map<string, number>();
  return rows.map(({ e, first }) => {
    const k = `${first}|${e.t}|${e.kind}|${e.msg}`;
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return `${k}|${n}`;
  });
}

export function LogPanel() {
  // Only the diary: the panel re-renders when an entry arrives, not with every tick of the clock.
  const log = useGameSelector(({ farm }) => farm.log);
  const rows = useMemo(() => grouped(log), [log]);
  const keys = useMemo(() => rowKeys(rows), [rows]);
  return (
    <ul className="log">
      {rows.map(({ e, n, first }, i) => {
        const from = formatShortDate(first), to = formatShortDate(e.t);
        return (
          <li key={keys[i]} className={`log-${e.kind}`}>
            <span className="muted small log-date">{from === to ? to : `${from} – ${to}`}</span>
            <span>{e.msg}</span>
            {n > 1 && <span className="tag log-count">×{n}</span>}
          </li>
        );
      })}
    </ul>
  );
}
