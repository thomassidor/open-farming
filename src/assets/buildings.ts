// Farm buildings: top-down roofs drawn to scale from the footprint in `BUILDINGS`.
import { BUILDINGS, type BuildingType } from '../sim/data';
import { circle, mix, poly, texture, withClip, type Ctx, type Pt } from './draw';
import type { Shape } from './vehicles';

/** Building sprites are drawn at this many CSS pixels per metre of footprint. */
export const BUILDING_PX_PER_M = 4;

interface RoofStyle {
  base: string;
  /** Lines: tiles run along the ridge, sheet metal ribs run across it. */
  lines: 'tiles' | 'ribs';
  hip?: boolean;
}

/**
 * A pitched roof seen from above: the ridge runs along the long side, the north-facing plane
 * catches the light and the south plane is in shade. Hipped roofs get sloped ends.
 */
function pitchedRoof(g: Ctx, w: number, h: number, st: RoofStyle) {
  const m = 0.6; // eaves overhang outline
  const mid = h / 2;
  const hip = st.hip ? Math.min(h * 0.55, w * 0.3) : 0;
  const lit = mix(st.base, '#ffffff', 0.16), shade = mix(st.base, '#000000', 0.22), end = mix(st.base, '#000000', 0.08);
  const top: Pt[] = [[m, m], [w - m, m], [w - m - hip, mid], [m + hip, mid]];
  const bottom: Pt[] = [[m + hip, mid], [w - m - hip, mid], [w - m, h - m], [m, h - m]];
  poly(g, top, lit);
  poly(g, bottom, shade);
  if (hip) {
    poly(g, [[m, m], [m + hip, mid], [m, h - m]], end);
    poly(g, [[w - m, m], [w - m, h - m], [w - m - hip, mid]], mix(st.base, '#000000', 0.15));
  }
  const lineColor = (c: string) => mix(c, '#000000', st.lines === 'tiles' ? 0.1 : 0.14);
  const gap = st.lines === 'tiles' ? 2.8 : 1.8;
  withClip(g, top, () => texture(g, w, h, lineColor(lit), gap, st.lines === 'ribs'));
  withClip(g, bottom, () => texture(g, w, h, lineColor(shade), gap, st.lines === 'ribs'));
  // ridge and eaves
  g.fillStyle = mix(st.base, '#ffffff', 0.3);
  g.fillRect(m + hip, mid - 0.5, w - 2 * m - 2 * hip, 1);
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.lineWidth = 1;
  g.strokeRect(m, m, w - 2 * m, h - 2 * m);
}

const ROOFS: Record<BuildingType, (g: Ctx, w: number, h: number) => void> = {
  farmhouse(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.farmhouse.roof, lines: 'tiles', hip: true });
    // chimneys and a dormer window
    for (const x of [w * 0.36, w * 0.66]) {
      g.fillStyle = '#5b5550';
      g.fillRect(x - 3, h / 2 - 4.5, 6, 6);
      g.fillStyle = '#2d2a28';
      g.fillRect(x - 1.8, h / 2 - 3.3, 3.6, 3.6);
    }
    g.fillStyle = '#eee8dc';
    g.fillRect(w * 0.48, h - 15, 10, 9);
    g.fillStyle = '#6d8fa6';
    g.fillRect(w * 0.48 + 2, h - 12, 6, 4);
  },
  barn(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.barn.roof, lines: 'ribs' });
    // translucent roof lights
    g.fillStyle = 'rgba(214,232,240,0.75)';
    for (const x of [0.2, 0.45, 0.7]) g.fillRect(w * x, 8, 9, 22);
  },
  machineShed(g, w, h) {
    // single-pitch sheet roof, open along the south side
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, mix(BUILDINGS.machineShed.roof, '#ffffff', 0.15));
    grad.addColorStop(1, mix(BUILDINGS.machineShed.roof, '#000000', 0.15));
    g.fillStyle = grad;
    g.fillRect(0.6, 0.6, w - 1.2, h - 1.2);
    texture(g, w, h, 'rgba(0,0,0,0.18)', 1.6, true);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0.6, h - 6, w - 1.2, 5.4); // shadowed open front
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.strokeRect(0.6, 0.6, w - 1.2, h - 1.2);
  },
  cowshed(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.cowshed.roof, lines: 'ribs' });
    // open ridge vent running the length of the roof
    g.fillStyle = '#d8d6cf';
    g.fillRect(6, h / 2 - 4, w - 12, 8);
    g.fillStyle = '#4a4a46';
    for (let x = 9; x < w - 9; x += 6) g.fillRect(x, h / 2 - 2, 3, 4);
  },
  henhouse(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.henhouse.roof, lines: 'ribs' });
    // a row of little ventilation chimneys along the ridge, and skylights on the sunny side
    for (let x = w * 0.08; x < w * 0.95; x += w * 0.12) {
      g.fillStyle = '#4a4f45';
      g.fillRect(x - 2, h / 2 - 2, 4, 4);
      g.fillStyle = '#2c2f28';
      g.fillRect(x - 1, h / 2 - 1, 2, 2);
    }
    g.fillStyle = 'rgba(214,232,240,0.7)';
    for (let x = w * 0.14; x < w * 0.9; x += w * 0.24) g.fillRect(x, 6, 10, 8);
  },
  pigsty(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.pigsty.roof, lines: 'ribs' });
    // round extraction fans along the ridge
    for (let x = w * 0.12; x < w * 0.92; x += w * 0.16) {
      g.fillStyle = '#7d7a72';
      circle(g, x, h / 2, 4);
      g.fillStyle = '#3c3b38';
      circle(g, x, h / 2, 2.2);
    }
  },
  silo(g, s) {
    const r = s / 2 - 1, cx = s / 2, cy = s / 2;
    // conical steel roof lit from the north-west
    const grad = g.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
    grad.addColorStop(0, '#f2f4f6');
    grad.addColorStop(0.6, BUILDINGS.silo.roof);
    grad.addColorStop(1, '#7f868d');
    g.fillStyle = grad;
    circle(g, cx, cy, r);
    // roof panel seams from the peak
    g.strokeStyle = 'rgba(60,66,72,0.35)';
    g.lineWidth = 0.7;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4);
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.stroke();
    }
    g.strokeStyle = 'rgba(40,44,48,0.6)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
    g.stroke();
    // filling hatch at the peak and a catwalk to the edge
    g.fillStyle = '#5a6066';
    circle(g, cx, cy, 4.5);
    g.fillStyle = '#d9a53a';
    g.fillRect(cx, cy - 1.2, r, 2.4);
  },
};

/** The roof of a building type, sized from its footprint `[width, depth]` so it matches the placed outline. */
export function roof(type: BuildingType): Shape {
  const [w, h] = BUILDINGS[type].size.map((m) => m * BUILDING_PX_PER_M);
  return { w, h, draw: (g) => ROOFS[type](g, w, h) };
}
