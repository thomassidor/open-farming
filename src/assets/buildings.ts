// Farm buildings: top-down roofs drawn to scale from the footprint in `BUILDINGS`.
import { BUILDINGS, type BuildingType } from '../sim/data';
import { circle, ellipse, hash, mix, poly, roundRect, speckle, texture, withClip, type Ctx, type Pt, type Shape } from './draw';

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
  hayloft(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.hayloft.roof, lines: 'tiles' });
    // loft hatches on both slopes, with a wisp of hay
    for (const y of [h * 0.22, h * 0.62]) {
      g.fillStyle = '#5a3a26';
      g.fillRect(w * 0.45, y, 12, 7);
      g.fillStyle = '#d8b65a';
      g.fillRect(w * 0.45 + 2, y + 4, 8, 2);
    }
  },
  workshop(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.workshop.roof, lines: 'ribs' });
    // roof lights along the ridge and a stove pipe
    g.fillStyle = 'rgba(200,225,240,0.85)';
    for (const x of [w * 0.2, w * 0.4, w * 0.6]) g.fillRect(x, h * 0.2, 10, 6);
    g.fillStyle = '#3b3633';
    circle(g, w * 0.82, h * 0.32, 2.6);
  },
  farmShop(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.farmShop.roof, lines: 'tiles' });
    // a striped awning over the shop door and a chimney
    const ax = w * 0.62;
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? '#f3efe4' : '#3e7a4a';
      g.fillRect(ax + i * 3, h - 7, 3, 7);
    }
    g.fillStyle = '#5b5550';
    g.fillRect(w * 0.25 - 3, h / 2 - 4.5, 6, 6);
  },
  farmhand(g, w, h) {
    pitchedRoof(g, w, h, { base: BUILDINGS.farmhand.roof, lines: 'tiles', hip: true });
    // a chimney and two dormer windows
    g.fillStyle = '#5b5550';
    g.fillRect(w * 0.5 - 3, h / 2 - 4.5, 6, 6);
    for (const x of [w * 0.3, w * 0.7]) {
      g.fillStyle = '#eee8dc';
      g.fillRect(x - 5, h - 15, 10, 9);
      g.fillStyle = '#6d8fa6';
      g.fillRect(x - 3, h - 12, 6, 4);
    }
  },
  trough(g, w, h) {
    // A galvanised tank with a rolled rim, the water inside catching the sky.
    g.fillStyle = '#6f777c';
    roundRect(g, 0.5, 0.5, w - 1, h - 1, 2.5);
    g.fillStyle = BUILDINGS.trough.roof;
    roundRect(g, 1.5, 1.5, w - 3, h - 3, 2);
    const water = g.createLinearGradient(0, 0, w, h);
    water.addColorStop(0, '#9cc7da');
    water.addColorStop(1, '#4f86a3');
    g.fillStyle = water;
    roundRect(g, 3, 3, w - 6, h - 6, 1.2);
    // the float valve at one end
    g.fillStyle = '#c9cdd0';
    circle(g, w - 5, h / 2, 1.4);
  },
  pond(g, w, h) {
    // A dug pond: muddy margin, reeds round the edge, open water in the middle.
    const cx = w / 2, cy = h / 2;
    g.fillStyle = '#7d7254';
    ellipse(g, cx, cy, w / 2 - 0.5, h / 2 - 0.5);
    g.fillStyle = '#6f8a4a';
    ellipse(g, cx, cy, w / 2 - 3, h / 2 - 3);
    const water = g.createRadialGradient(cx - w * 0.12, cy - h * 0.12, 2, cx, cy, w / 2);
    water.addColorStop(0, '#6fa3b8');
    water.addColorStop(1, BUILDINGS.pond.roof);
    g.fillStyle = water;
    ellipse(g, cx, cy, w / 2 - 8, h / 2 - 7);
    // reed clumps round the margin
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + hash(i) * 0.3;
      const x = cx + Math.cos(a) * (w / 2 - 5), y = cy + Math.sin(a) * (h / 2 - 5);
      g.fillStyle = hash(i + 7) < 0.5 ? '#4f6b33' : '#8a9a4c';
      circle(g, x, y, 1.6 + hash(i + 3) * 1.6);
    }
    // a few lily pads
    g.fillStyle = '#5f8d45';
    for (const [x, y] of [[0.38, 0.42], [0.62, 0.58], [0.55, 0.36]]) circle(g, w * x, h * y, 2.2);
  },
  well(g, w, h) {
    // A concrete well head with a round steel lid, and the pump box beside it.
    const cx = w / 2, cy = h / 2;
    g.fillStyle = '#9c9a93';
    roundRect(g, 0.5, 0.5, w - 1, h - 1, 2);
    g.fillStyle = '#b9b6ad';
    circle(g, cx, cy, Math.min(w, h) * 0.32);
    g.fillStyle = BUILDINGS.well.roof;
    circle(g, cx, cy, Math.min(w, h) * 0.22);
    g.fillStyle = '#3f6f86';
    roundRect(g, w * 0.66, h * 0.1, w * 0.26, h * 0.26, 1);
  },
  fuelTank(g, w, h) {
    // A steel diesel tank lying on its side in a concrete bund, the pump box at one end.
    g.fillStyle = '#a3a097';
    roundRect(g, 0.5, 0.5, w - 1, h - 1, 2);
    g.fillStyle = '#8c8980';
    roundRect(g, 2, 2, w - 4, h - 4, 1.5);
    const x0 = 3, x1 = w - 9, y0 = 3.5, y1 = h - 3.5;
    // the barrel, lit from the north
    const grad = g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, mix(BUILDINGS.fuelTank.roof, '#ffffff', 0.35));
    grad.addColorStop(0.45, BUILDINGS.fuelTank.roof);
    grad.addColorStop(1, mix(BUILDINGS.fuelTank.roof, '#000000', 0.35));
    g.fillStyle = grad;
    roundRect(g, x0, y0, x1 - x0, y1 - y0, (y1 - y0) / 2);
    // welded bands round it, and the walkway along the top
    g.strokeStyle = 'rgba(30,40,30,0.35)';
    g.lineWidth = 0.8;
    for (const t of [0.25, 0.5, 0.75]) {
      const x = x0 + (x1 - x0) * t;
      g.beginPath();
      g.moveTo(x, y0 + 0.5);
      g.lineTo(x, y1 - 0.5);
      g.stroke();
    }
    g.fillStyle = 'rgba(60,64,60,0.55)';
    g.fillRect(x0 + 4, h / 2 - 2.6, x1 - x0 - 8, 1.2);
    g.fillStyle = '#3d3f3c';
    circle(g, x0 + (x1 - x0) * 0.62, h / 2 - 2, 1.4);
    // the pump box, with its hose reel
    g.fillStyle = '#c9c4b6';
    roundRect(g, w - 8, h * 0.22, 5.5, h * 0.56, 1);
    g.fillStyle = '#2f2f2c';
    circle(g, w - 5.25, h / 2, 1.5);
  },
};

/** The farmhouse's courtyard: a seamless tile of raked gravel, as a fill pattern. */
export const GRAVEL_PX = 48;
export const gravel: Shape = {
  w: GRAVEL_PX,
  h: GRAVEL_PX,
  draw(g) {
    g.fillStyle = '#cbbd9f';
    g.fillRect(0, 0, GRAVEL_PX, GRAVEL_PX);
    speckle(g, GRAVEL_PX, '#a8987a', 70, 501, 0.9);
    speckle(g, GRAVEL_PX, '#e6dcc6', 60, 733, 0.8);
    speckle(g, GRAVEL_PX, '#8d7f66', 25, 911, 0.6);
  },
};

/** The courtyard: old field-stone cobbles (brosten), as a seamless fill tile. */
export const COBBLES_PX = 48;
export const cobbles: Shape = {
  w: COBBLES_PX,
  h: COBBLES_PX,
  draw(g) {
    g.fillStyle = '#8a8172';
    g.fillRect(0, 0, COBBLES_PX, COBBLES_PX);
    // Staggered rows of rounded stones in greys and warm browns; stones at the edge wrap round.
    const rows = 6, per = 6, sw = COBBLES_PX / per, sh = COBBLES_PX / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < per; c++) {
        const i = r * 16 + c + 1;
        const x = c * sw + (r % 2 ? sw / 2 : 0) + (hash(i + 40) - 0.5) * 1.2;
        const y = r * sh + sh / 2 + (hash(i + 80) - 0.5) * 1.2;
        const tone = hash(i + 120);
        g.fillStyle = tone < 0.35 ? '#a9a294' : tone < 0.7 ? '#bdb3a0' : '#9c8d78';
        // Drawn again a tile away, so a stone cut by one edge carries on at the other.
        for (const dx of [-COBBLES_PX, 0, COBBLES_PX]) for (const dy of [-COBBLES_PX, 0, COBBLES_PX]) ellipse(g, x + dx, y + dy, sw * 0.42, sh * 0.4);
      }
    }
    speckle(g, COBBLES_PX, 'rgba(255,255,255,0.25)', 30, 211, 0.6);
  },
};

/**
 * A farm driveway seen from above, for a line pattern: x runs along the drive, y across it. Gravel
 * with two worn wheel tracks, a thin strip of grass between them and ragged grassy edges.
 */
export const DRIVE_PX = { w: 64, h: 32 };
export const driveGravel: Shape = {
  w: DRIVE_PX.w,
  h: DRIVE_PX.h,
  draw(g) {
    const { w, h } = DRIVE_PX;
    g.fillStyle = '#c4b490';
    g.fillRect(0, 0, w, h);
    speckle(g, w, '#a8977a', 90, 307, 0.8);
    speckle(g, w, '#ddd0b2', 70, 409, 0.7);
    // Wheel tracks: darker, packed gravel.
    g.fillStyle = 'rgba(120,104,78,0.45)';
    g.fillRect(0, h * 0.22, w, h * 0.16);
    g.fillRect(0, h * 0.62, w, h * 0.16);
    // A broken strip of grass down the middle, and grass creeping in at the edges.
    for (let i = 0; i < 18; i++) {
      g.fillStyle = hash(i + 500) < 0.5 ? '#7d9550' : '#8fa65c';
      ellipse(g, (i / 18) * w + hash(i + 520) * 3, h * 0.5 + (hash(i + 540) - 0.5) * 2, 1.6 + hash(i + 560), 1.2);
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = hash(i + 600) < 0.5 ? '#6f8a45' : '#86a05a';
      const x = (i / 26) * w + hash(i + 620) * 2;
      ellipse(g, x, hash(i + 640) * 2.5, 2 + hash(i + 660) * 1.5, 1.5);
      ellipse(g, x + 1.3, h - hash(i + 680) * 2.5, 2 + hash(i + 700) * 1.5, 1.5);
    }
  },
};

/** The roof of a building type, sized from its footprint `[width, depth]` so it matches the placed outline. */
export function roof(type: BuildingType): Shape {
  const [w, h] = BUILDINGS[type].size.map((m) => m * BUILDING_PX_PER_M);
  return { w, h, draw: (g) => ROOFS[type](g, w, h) };
}
