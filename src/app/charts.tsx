// Shared bits for the small SVG charts in the Finance and Market panels.
import type { MouseEvent, ReactNode } from 'react';

/** Width of the full-width charts' view box; they scale to the panel. */
export const CW = 520;

/** A straight-line map from `d0..d1` onto `r0..r1`. An empty domain maps everything to `r0`. */
export function linear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const span = d1 - d0 || 1;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** SVG polyline points from x, y pairs, to a tenth of a unit. */
export function polyPoints(pts: [number, number][]): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

/** "1.2m", "850k" and so on, for axis labels. */
export function short(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}m`;
  if (a >= 1e3) return `${sign}${Math.round(a / 1e3)}k`;
  return `${sign}${Math.round(a)}`;
}

/** About three round gridline values, rounded outwards so the first and last enclose lo..hi. */
export function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step - 1e-9; v += step) out.push(v);
  return out;
}

/** Where the pointer is across a full-width chart, in view-box units. */
export function pointerX(e: MouseEvent<SVGElement>): number {
  const r = e.currentTarget.getBoundingClientRect();
  return ((e.clientX - r.left) / r.width) * CW;
}

/** A hover tip over a full-width chart at view-box x. */
export function ChartTip({ x, children }: { x: number; children: ReactNode }) {
  // Flip to the left of the pointer past the middle so the tip stays inside the panel.
  const left = x / CW < 0.5;
  return (
    <div className="chart-tip" style={left ? { left: `${(x / CW) * 100}%` } : { right: `${100 - (x / CW) * 100}%` }}>
      {children}
    </div>
  );
}

/** A bar path with its far end rounded and the end on the zero line square. */
export function roundedBar(x: number, y: number, w: number, h: number, dir: 'up' | 'down'): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return dir === 'up'
    ? `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
    : `M${x},${y} V${y + h - r} Q${x},${y + h} ${x + r},${y + h} H${x + w - r} Q${x + w},${y + h} ${x + w},${y + h - r} V${y} Z`;
}

/** A year of weekly prices as a tiny line, with the base price as a faint guide. */
export function Sparkline({ values, base }: { values: number[]; base: number }) {
  if (values.length < 2) return <span className="muted small">—</span>;
  const W = 64;
  const H = 18;
  const y = linear(Math.min(base * 0.8, ...values), Math.max(base * 1.25, ...values), H, 0);
  const x = linear(0, values.length - 1, 0, W);
  return (
    <svg className="sparkline" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-label="Price over the past year">
      <line x1={0} x2={W} y1={y(base)} y2={y(base)} />
      <polyline points={polyPoints(values.map((v, i) => [x(i), y(v)]))} />
    </svg>
  );
}
