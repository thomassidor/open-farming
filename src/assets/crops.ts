// Crop and soil textures: seamless tiles used as field fill patterns and as crop swatches in the UI.
// Each crop has its own illustrated look per growth stage, and rows can run in one of eight
// directions so they follow the field's working direction on the map (see tiles.ts).
// The id logic here is pure (no DOM), so the game loop can use `patternId` without a canvas.
import { CROPS, type CropId } from '../sim/data';
import type { FieldState } from '../sim/state';
import { circle, ellipse, mix, type Ctx } from './draw';
import { DIRS, PATTERN_PX, eachRow, rowFrame, scatter, stamp, type Frame, type Spot } from './tiles';

export { PATTERN_PX } from './tiles';

const SOIL = '#6e4b30';
const SOIL_DARK = '#4f3420';
const SOIL_LIGHT = '#87603f';

/** Pattern id for an owned field's current look. */
export function patternId(f: FieldState): string {
  switch (f.status) {
    case 'stubble':
      return 'p-stubble';
    case 'plowed':
      return 'p-plowed';
    case 'grass':
      return `p-grass-${Math.min(4, Math.floor(f.growth * 5))}`;
    case 'ripe':
      return `p-ripe-${f.crop}`;
    case 'growing': {
      const c = CROPS[f.crop!];
      if (c.bloom && f.growth > 0.45 && f.growth < 0.65) return `p-bloom-${f.crop}`;
      return `p-grow-${f.crop}-${Math.min(5, Math.floor(f.growth * 6))}`;
    }
  }
}

/** The texture that stands for a crop on its own (crop pickers, lists): its most recognisable look. */
export function cropPatternId(crop: CropId): string {
  if (crop === 'grass') return 'p-grass-4'; // grass fields use the grass textures, not the crop ones
  return CROPS[crop].bloom ? `p-bloom-${crop}` : `p-ripe-${crop}`;
}

/** Every pattern id `patternId()` can return. */
export function allPatternIds(): string[] {
  const ids = ['p-stubble', 'p-plowed'];
  for (let i = 0; i <= 4; i++) ids.push(`p-grass-${i}`);
  for (const c of Object.values(CROPS)) {
    ids.push(`p-ripe-${c.id}`);
    if (c.bloom) ids.push(`p-bloom-${c.id}`);
    for (let i = 0; i <= 5; i++) ids.push(`p-grow-${c.id}-${i}`);
  }
  return ids;
}

// ---------------- row directions ----------------

/** Number of row directions a texture can be drawn in. */
export const PATTERN_DIRS = DIRS.length;

/** True for textures with rows (everything but pasture), which come in every direction. */
export function hasRows(id: string): boolean {
  return id.startsWith('p-') && !id.startsWith('p-grass-');
}

/**
 * The row direction (index into the texture directions) nearest a field's working angle,
 * given in radians counter-clockwise from east, as `fieldAngle` returns it.
 */
export function patternDir(angle: number): number {
  const fold = (a: number) => ((a % Math.PI) + Math.PI) % Math.PI;
  const want = fold(-angle); // the screen's y axis points down
  let best = 0, bestD = Infinity;
  DIRS.forEach(([a, b], i) => {
    const d = Math.abs(fold(Math.atan2(b, a)) - want);
    const dist = Math.min(d, Math.PI - d);
    if (dist < bestD) {
      bestD = dist;
      best = i;
    }
  });
  return best;
}

/** The image id of texture `id` with its rows in direction `dir`. Direction 0 is the plain id. */
export function directedPattern(id: string, dir: number): string {
  return dir && hasRows(id) ? `${id}@${dir}` : id;
}

// ---------------- drawing ----------------

type Look = 'wheat' | 'barley' | 'oats' | 'rye' | 'rapeseed' | 'beans' | 'potato' | 'beet' | 'maize' | 'ley' | 'cover' | 'meadow';

/** Which illustration each crop uses (visual only, so it lives here rather than in sim data). */
const LOOK: Record<CropId, Look> = {
  winterWheat: 'wheat',
  springBarley: 'barley',
  oats: 'oats',
  winterRye: 'rye',
  winterRapeseed: 'rapeseed',
  fieldBeans: 'beans',
  potatoes: 'potato',
  sugarBeet: 'beet',
  maize: 'maize',
  grass: 'ley',
  catchCrop: 'cover',
  wildflowers: 'meadow',
};

/** Draw texture `id` into a PATTERN_PX square, rows in direction `dir`. Returns false for an unknown id. */
export function drawPattern(g: Ctx, id: string, dir = 0): boolean {
  const parts = id.split('-');
  const kind = parts[1];
  if (kind === 'plowed') plowed(g, dir);
  else if (kind === 'stubble') stubble(g, dir);
  else if (kind === 'grass') grass(g, Number(parts[2]) / 4, null, 0);
  else if (kind === 'grow' || kind === 'ripe' || kind === 'bloom') {
    const crop = CROPS[parts[2] as CropId];
    if (!crop) return false;
    const stage = kind === 'grow' ? Number(parts[3]) : kind === 'bloom' ? 3 : 6;
    const c = crop.colors;
    const look = LOOK[crop.id];
    switch (look) {
      case 'wheat':
      case 'barley':
      case 'oats':
      case 'rye':
        cereal(g, dir, stage, c, look);
        break;
      case 'beans':
        beans(g, dir, kind === 'bloom' ? -1 : stage, c, crop.bloom ?? '#efeadf');
        break;
      case 'beet':
        beet(g, dir, stage, c);
        break;
      case 'maize':
        maize(g, dir, stage, c);
        break;
      case 'meadow':
        meadow(g, dir, kind === 'bloom' ? -1 : stage, c);
        break;
      case 'rapeseed':
        rapeseed(g, dir, kind === 'bloom' ? -1 : stage, c, crop.bloom ?? '#f2d62c');
        break;
      case 'potato':
        potato(g, dir, stage, c);
        break;
      case 'ley':
        ley(g, dir, stage);
        break;
      case 'cover':
        cover(g, dir, stage, c);
        break;
    }
  } else return false;
  return true;
}

function fill(g: Ctx, color: string) {
  g.fillStyle = color;
  g.fillRect(0, 0, PATTERN_PX, PATTERN_PX);
}

/** A line in the rotated row frame. */
function stroke(g: Ctx, color: string, width: number, x1: number, y1: number, x2: number, y2: number) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

/** Bare tilled soil: ridges along the rows with a lit crest and a shaded furrow, and a few clods. */
function soil(g: Ctx, f: Frame, depth = 1) {
  fill(g, SOIL);
  eachRow(g, f, 2, (v, _row, u0, u1) => {
    g.fillStyle = mix(SOIL, SOIL_DARK, 0.6 + 0.4 * depth);
    g.fillRect(u0, v + f.gap * 0.5 - f.gap * 0.17, u1 - u0, f.gap * 0.34);
    g.fillStyle = SOIL_LIGHT;
    g.fillRect(u0, v - f.gap * 0.22, u1 - u0, f.gap * 0.22 * depth);
  });
  stamp(g, null, scatter(null, 7, 3), 1, (s, ink) => {
    g.fillStyle = ink(s.r < 0.5 ? SOIL_DARK : '#9a7150');
    ellipse(g, 0, 0, 0.5 + s.r * 0.6, 0.4 + s.r * 0.4);
  }, null);
}

function plowed(g: Ctx, dir: number) {
  const f = rowFrame(dir, 5);
  soil(g, f, 1);
  // Turned-over slices along each furrow.
  stamp(g, f, scatter(f, 9, 41, 0.3), 2, (s, ink) => {
    g.fillStyle = ink(s.r < 0.5 ? '#7d5638' : '#5c3d26');
    ellipse(g, 0, 0, 1.6 + s.r, 0.7);
  });
}

function stubble(g: Ctx, dir: number) {
  const f = rowFrame(dir, 4);
  fill(g, '#c9ad72');
  eachRow(g, f, 2, (v, row, u0, u1) => {
    // One windrow of loose straw per repeat, and fine shaded lines between the cut rows.
    if (row === 0) {
      g.fillStyle = '#ddc68e';
      g.fillRect(u0, v - f.gap * 0.9, u1 - u0, f.gap * 1.8);
    }
    g.fillStyle = '#b39858';
    g.fillRect(u0, v + f.gap * 0.5 - 0.35, u1 - u0, 0.7);
  });
  stamp(g, f, scatter(f, 14, 17, 0.2), 1.2, (s, ink) => {
    stroke(g, ink(s.r < 0.6 ? '#9c8048' : '#efdca4'), 0.55, -0.6, 0, 0.6, (s.r - 0.5) * 0.8);
  }, null);
  stamp(g, f, scatter(f, 5, 29, 1), 3, (s, ink) => {
    stroke(g, ink('#f0dfaa'), 0.5, -2.2, -0.4, 2.2, 0.4 * (s.r - 0.5));
  }, 'rgba(90,70,30,0.25)');
}

// ---- grassland ----

/** Grass and clover sward, `lvl` 0 (short) … 1 (lush). With a frame, faint drill rows show through. */
function grass(g: Ctx, lvl: number, f: Frame | null, rows: number) {
  const base = mix('#a3c06a', '#3f8a35', lvl);
  fill(g, base);
  if (f && rows > 0) {
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.globalAlpha = rows;
      g.fillStyle = mix(base, SOIL, 0.45);
      g.fillRect(u0, v + f.gap * 0.5 - f.gap * 0.2, u1 - u0, f.gap * 0.4);
      g.globalAlpha = 1;
    });
  }
  // Soft mottling, so the sward isn't one flat green.
  stamp(g, null, scatter(null, 4, 101), 6, (s) => {
    g.globalAlpha = 0.35;
    g.fillStyle = s.r < 0.5 ? mix(base, '#e4ef9e', 0.35) : mix(base, '#1f5a24', 0.3);
    circle(g, 0, 0, 3.5 + s.r * 2.5);
    g.globalAlpha = 1;
  }, null);
  const dark = mix('#5f8f3c', '#24601f', lvl), light = mix('#cfe08a', '#7cc25a', lvl);
  stamp(g, null, scatter(null, Math.round(8 + 5 * lvl), 113), 2.5, (s, ink) => {
    // a little tuft of blades
    const h = 1.4 + lvl * 1.4;
    const c = ink(s.r < 0.55 ? dark : light);
    stroke(g, c, 0.5, 0, 0, -0.7, -h);
    stroke(g, c, 0.5, 0, 0, 0.1, -h * 1.15);
    stroke(g, c, 0.5, 0, 0, 0.8, -h * 0.9);
  }, 'rgba(20,45,10,0.25)');
  if (lvl > 0.2) {
    stamp(g, null, scatter(null, 3, 127), 2.5, (s, ink) => {
      // clover: three round leaflets
      g.fillStyle = ink(mix('#4f9a45', '#2f7a33', lvl));
      for (let i = 0; i < 3; i++) {
        const a = s.r * 6 + (i * Math.PI * 2) / 3;
        circle(g, Math.cos(a) * 1, Math.sin(a) * 1, 0.9);
      }
      if (lvl > 0.7 && s.r > 0.6) {
        g.fillStyle = ink('#f4f0e2');
        circle(g, 0, 0, 0.7);
      }
    }, 'rgba(20,45,10,0.3)');
  }
}

function ley(g: Ctx, dir: number, stage: number) {
  const f = rowFrame(dir, 4);
  if (stage <= 1) {
    soil(g, f, 0.6);
    sprouts(g, f, stage, '#8ccf5c', 13);
    return;
  }
  grass(g, Math.min(1, (stage - 1) / 4), f, stage === 2 ? 0.5 : stage === 3 ? 0.2 : 0);
  if (stage === 6) {
    // ready to cut: seed heads above the sward
    stamp(g, null, scatter(null, 7, 131), 1.5, (s, ink) => {
      g.fillStyle = ink(s.r < 0.5 ? '#c9b36a' : '#a58c5a');
      ellipse(g, 0, 0, 0.5, 1.2, s.r * 3);
    }, 'rgba(20,45,10,0.25)');
  }
}

// ---- arable crops ----

/** First green: tiny paired leaves along the rows. */
function sprouts(g: Ctx, f: Frame, stage: number, color: string, cells: number) {
  if (stage > 0) {
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.globalAlpha = 0.45;
      g.fillStyle = color;
      g.fillRect(u0, v - 0.4, u1 - u0, 0.8);
      g.globalAlpha = 1;
    });
  }
  const h = 0.8 + stage * 0.5;
  stamp(g, f, scatter(f, cells + stage * 3, 7 + stage), 2, (s, ink) => {
    const c = ink(s.r < 0.5 ? color : mix(color, '#ffffff', 0.2));
    stroke(g, c, 0.55, 0, 0, -h * 0.6, -h);
    stroke(g, c, 0.55, 0, 0, h * 0.6, -h * 0.8);
  }, 'rgba(35,22,8,0.35)');
}

/** Blade tufts that fill out the rows: three to five leaves fanning from one point. */
function tufts(g: Ctx, f: Frame, spots: Spot[], size: number, dark: string, light: string) {
  stamp(g, f, spots, size + 1, (s, ink) => {
    const n = 3 + Math.floor(s.r * 3);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * 2.2 + (s.r - 0.5) * 0.6;
      const l = size * (0.7 + 0.3 * ((i * 7 + s.r * 10) % 1));
      stroke(g, ink(i % 2 ? light : dark), 0.65, 0, 0, Math.cos(a) * l, Math.sin(a) * l);
    }
  });
}

function cereal(g: Ctx, dir: number, stage: number, c: readonly string[], look: 'wheat' | 'barley' | 'oats' | 'rye') {
  const f = rowFrame(dir, look === 'oats' ? 6.5 : 6);
  const [young, mature, ripe] = c;
  if (stage <= 1) {
    soil(g, f, 0.7);
    sprouts(g, f, stage, young, 8);
    return;
  }
  if (stage <= 5) {
    // From soil showing between the rows to a closed green canopy.
    const t = (stage - 2) / 3;
    const base = mix(mix(SOIL, young, 0.45), mature, t);
    fill(g, base);
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.fillStyle = mix(base, '#1d3d12', 0.35);
      g.fillRect(u0, v + f.gap * 0.5 - 0.5, u1 - u0, 1);
      g.fillStyle = mix(young, mature, t);
      g.fillRect(u0, v - f.gap * (0.15 + 0.2 * t), u1 - u0, f.gap * (0.3 + 0.4 * t));
    });
    const dark = mix(mature, '#244f16', 0.35), light = mix(young, '#f2f7c8', 0.2 + 0.1 * t);
    tufts(g, f, scatter(f, 6 + stage * 2, 20 + stage, 0.1), 1.8 + stage * 0.4, dark, light);
    return;
  }
  // Ripe.
  fill(g, ripe);
  eachRow(g, f, 2, (v, _row, u0, u1) => {
    g.fillStyle = mix(ripe, '#5a3f12', 0.3);
    g.fillRect(u0, v + f.gap * 0.5 - 0.8, u1 - u0, 1.6);
    g.fillStyle = mix(ripe, '#fff6d0', 0.2);
    g.fillRect(u0, v - f.gap * 0.3, u1 - u0, f.gap * 0.35);
  });
  const light = mix(ripe, '#fff6d0', 0.45), dark = mix(ripe, '#6b4a14', 0.3);
  if (look === 'wheat') {
    // Plump upright ears with a bright tip.
    stamp(g, f, scatter(f, 11, 61, 0.3), 2.5, (s, ink) => {
      g.fillStyle = ink(s.r < 0.3 ? dark : mix(ripe, '#c9902c', 0.3));
      ellipse(g, 0, 0, 1.9, 1, (s.r - 0.5) * 0.6);
      g.fillStyle = ink(light);
      ellipse(g, -0.5, -0.3, 0.8, 0.4, (s.r - 0.5) * 0.6);
    });
  } else if (look === 'barley') {
    // Nodding ears trailing long, silky awns.
    stamp(g, f, scatter(f, 10, 67, 0.3), 4, (s, ink) => {
      const a = (s.r - 0.5) * 1.2;
      stroke(g, ink(mix(ripe, '#fff9e0', 0.55)), 0.35, 0, 0, Math.cos(a) * 3.6, Math.sin(a) * 3.6 + 0.6);
      stroke(g, ink(mix(ripe, '#fff9e0', 0.4)), 0.35, 0, 0, Math.cos(a + 0.35) * 3.2, Math.sin(a + 0.35) * 3.2 + 0.6);
      g.fillStyle = ink(s.r < 0.3 ? dark : mix(ripe, '#b8963e', 0.3));
      ellipse(g, 0, 0, 1.2, 0.7, a);
    });
  } else if (look === 'rye') {
    // Rye: tall, slender ears nodding over, with short bristly awns.
    stamp(g, f, scatter(f, 12, 73, 0.35), 3.5, (s, ink) => {
      const a = (s.r - 0.5) * 0.9;
      g.fillStyle = ink(s.r < 0.3 ? dark : mix(ripe, '#a88a52', 0.35));
      ellipse(g, 0, 0, 2.4, 0.55, a);
      stroke(g, ink(mix(ripe, '#fff6d8', 0.5)), 0.3, Math.cos(a) * 2.2, Math.sin(a) * 2.2, Math.cos(a) * 3.4, Math.sin(a) * 3.4 + 0.4);
    });
  } else {
    // Oats: loose panicles of small hanging spikelets on fine stalks.
    stamp(g, f, scatter(f, 8, 71, 0.4), 3.5, (s, ink) => {
      const n = 4 + Math.floor(s.r * 3);
      for (let i = 0; i < n; i++) {
        const a = s.r * 9 + i * 2.4, d = 1.2 + ((i * 0.37 + s.r) % 1) * 1.8;
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        stroke(g, ink(dark), 0.3, 0, 0, x, y);
        g.fillStyle = ink(i % 2 ? '#f3ead0' : mix(ripe, '#fff6e0', 0.3));
        ellipse(g, x, y, 0.75, 0.5, a);
      }
    });
  }
}

/** Winter rapeseed. `stage` −1 is in flower. */
function rapeseed(g: Ctx, dir: number, stage: number, c: readonly string[], bloom: string) {
  const f = rowFrame(dir, 6);
  const [young, mature, ripe] = c;
  const leaf = mix(young, '#3f8486', 0.3), leafDark = mix(mature, '#1f4f4a', 0.35);
  if (stage === -1) {
    fill(g, mix(mature, bloom, 0.35));
    const flower = (spots: Spot[], r: number, a: string, b: string) =>
      stamp(g, null, spots, r + 1, (s, ink) => {
        g.fillStyle = ink(s.r < 0.5 ? a : b);
        circle(g, 0, 0, r * (0.75 + s.r * 0.5));
      }, null);
    flower(scatter(null, 9, 81), 2.4, bloom, mix(bloom, '#e0b416', 0.5));
    flower(scatter(null, 11, 83), 1.5, mix(bloom, '#fff8c0', 0.45), bloom);
    stamp(g, null, scatter(null, 9, 85), 1, (s, ink) => {
      g.fillStyle = ink(s.r < 0.7 ? '#fffbe0' : '#c99a10');
      circle(g, 0, 0, 0.45);
    }, null);
    return;
  }
  if (stage === 6) {
    // Ripe: olive-brown with dry pods sticking out every way.
    fill(g, ripe);
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.fillStyle = mix(ripe, '#3a2f14', 0.3);
      g.fillRect(u0, v + f.gap * 0.5 - 0.6, u1 - u0, 1.2);
    });
    stamp(g, null, scatter(null, 13, 91), 2.5, (s, ink) => {
      const a = s.r * 7;
      stroke(g, ink(s.r < 0.5 ? mix(ripe, '#d8c78a', 0.5) : mix(ripe, '#2e2410', 0.35)), 0.45, -Math.cos(a) * 1.8, -Math.sin(a) * 1.8, Math.cos(a) * 1.8, Math.sin(a) * 1.8);
    }, 'rgba(30,20,5,0.3)');
    return;
  }
  // Rosettes of broad, lobed leaves that grow until they meet.
  const t = stage / 5;
  if (stage <= 2) soil(g, f, 0.6);
  else fill(g, mix(mix(SOIL, leafDark, 0.6), leafDark, (stage - 3) / 2));
  const r = 1.3 + t * 3.4;
  stamp(g, f, scatter(f, 5 + Math.round(t * 2), 95, 0.1), r + 1, (s, ink) => {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = s.r * 6 + (i * Math.PI * 2) / n;
      g.fillStyle = ink(i % 2 ? leaf : mix(leaf, leafDark, 0.4));
      ellipse(g, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.55, r * 0.38, a);
    }
    g.fillStyle = ink(mix(leaf, '#d8f0c0', 0.35));
    circle(g, 0, 0, r * 0.2);
  });
}

function potato(g: Ctx, dir: number, stage: number, c: readonly string[]) {
  const f = rowFrame(dir, 9);
  const [young, mature, ripe] = c;
  // Ridged soil: wide rounded ridges, lit on the north-west side.
  const ridges = (base: string) => {
    fill(g, mix(base, SOIL_DARK, 0.5));
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.fillStyle = base;
      g.fillRect(u0, v - f.gap * 0.32, u1 - u0, f.gap * 0.64);
      g.fillStyle = mix(base, '#e8c9a0', 0.18);
      g.fillRect(u0, v - f.gap * 0.28, u1 - u0, f.gap * 0.22);
    });
  };
  if (stage === 6) {
    // Haulm died back: brown ridges with yellowed, sparse leaves.
    ridges(mix(ripe, SOIL, 0.4));
    leafClumps(g, f, scatter(f, 6, 141, 0.2), 1.8, '#b59b4a', '#8a6f35');
    return;
  }
  ridges(SOIL);
  if (stage === 0) return;
  const t = (stage - 1) / 4;
  if (stage >= 4) {
    // Canopy closing over the furrows.
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.fillStyle = mix(mature, '#1c3a14', 0.3);
      g.fillRect(u0, v - f.gap * (0.3 + 0.2 * t), u1 - u0, f.gap * (0.6 + 0.4 * t));
    });
  }
  leafClumps(g, f, scatter(f, 5 + stage, 151 + stage, 0.15 + 0.3 * t), 1.6 + t * 2.8, young, mature);
}

/** Clumps of round leaves, for potatoes and broadleaf cover crops. */
function leafClumps(g: Ctx, f: Frame, spots: Spot[], size: number, light: string, dark: string) {
  stamp(g, f, spots, size + 1.5, (s, ink) => {
    for (let i = 0; i < 5; i++) {
      const a = s.r * 5 + i * 1.26, d = i === 4 ? 0 : size * 0.55;
      g.fillStyle = ink(i % 2 ? dark : light);
      circle(g, Math.cos(a) * d, Math.sin(a) * d, size * (i === 4 ? 0.42 : 0.5));
    }
    g.fillStyle = ink(mix(light, '#ffffff', 0.3));
    circle(g, -size * 0.2, -size * 0.25, size * 0.14);
  });
}

function cover(g: Ctx, dir: number, stage: number, c: readonly string[]) {
  const f = rowFrame(dir, 5);
  const [young, mature] = c;
  if (stage <= 1) {
    soil(g, f, 0.6);
    // Broad seed leaves in pairs.
    stamp(g, f, scatter(f, 9 + stage * 3, 171 + stage, 0.2), 2, (s, ink) => {
      g.fillStyle = ink(s.r < 0.5 ? young : mix(young, '#ffffff', 0.2));
      const r = 0.7 + stage * 0.35;
      ellipse(g, -r * 0.8, 0, r, r * 0.65, s.r);
      ellipse(g, r * 0.8, 0, r, r * 0.65, -s.r);
    });
    return;
  }
  const t = (stage - 2) / 4;
  fill(g, mix(mix(SOIL, mature, 0.55), mature, t));
  leafClumps(g, f, scatter(f, 7 + stage, 181 + stage, 0.6), 1.5 + t * 1.8, mix(young, '#d6ef9a', 0.15), mix(mature, '#2a5a1e', 0.2));
  if (stage >= 5) {
    // a scatter of small pale mustard flowers
    stamp(g, null, scatter(null, stage === 6 ? 8 : 5, 191), 1.2, (s, ink) => {
      g.fillStyle = ink(s.r < 0.5 ? '#f6f2d8' : '#eee18a');
      circle(g, 0, 0, 0.75);
    }, 'rgba(20,45,10,0.3)');
  }
}

/** Field beans: upright stems in rows with paired grey-green leaves. `stage` −1 is in flower. */
function beans(g: Ctx, dir: number, stage: number, c: readonly string[], bloom: string) {
  const f = rowFrame(dir, 7);
  const [young, mature, ripe] = c;
  const leaf = mix(young, '#7fa89a', 0.25), leafDark = mix(mature, '#244d3a', 0.3);
  if (stage === 6) {
    // Ripe: blackened stems and pods, standing in rows.
    fill(g, mix(ripe, SOIL, 0.35));
    eachRow(g, f, 2, (v, _row, u0, u1) => {
      g.fillStyle = mix(ripe, '#1d1610', 0.4);
      g.fillRect(u0, v - f.gap * 0.25, u1 - u0, f.gap * 0.5);
    });
    stamp(g, f, scatter(f, 9, 211, 0.2), 2.5, (s, ink) => {
      g.fillStyle = ink(s.r < 0.5 ? '#2a2018' : '#5a4a36');
      ellipse(g, 0, 0, 2, 0.6, (s.r - 0.5) * 2);
    }, 'rgba(20,12,4,0.35)');
    return;
  }
  if (stage === 0 || stage === 1) {
    soil(g, f, 0.6);
    sprouts(g, f, stage, young, 7);
    return;
  }
  const t = stage === -1 ? 1 : (stage - 2) / 3;
  fill(g, mix(mix(SOIL, leafDark, 0.5), leafDark, t));
  eachRow(g, f, 2, (v, _row, u0, u1) => {
    g.fillStyle = mix(leafDark, leaf, 0.3);
    g.fillRect(u0, v - f.gap * (0.2 + 0.2 * t), u1 - u0, f.gap * (0.4 + 0.4 * t));
  });
  // Pairs of oval leaflets along each stem.
  stamp(g, f, scatter(f, 8, 221 + Math.max(0, stage), 0.1), 2.6 + t, (s, ink) => {
    const r = 1 + t * 0.8;
    g.fillStyle = ink(s.r < 0.5 ? leaf : mix(leaf, '#d8ecd0', 0.25));
    ellipse(g, -r * 0.7, 0, r, r * 0.55, 0.5);
    ellipse(g, r * 0.7, 0, r, r * 0.55, -0.5);
    g.fillStyle = ink(leafDark);
    circle(g, 0, 0, r * 0.3);
  });
  if (stage === -1) {
    // White flowers, each with its black blotch.
    stamp(g, null, scatter(null, 9, 231), 1.4, (s, ink) => {
      g.fillStyle = ink(s.r < 0.6 ? bloom : '#f6f0ff');
      ellipse(g, 0, 0, 1, 0.75, s.r * 3);
      g.fillStyle = ink('#1c1a20');
      circle(g, 0.3, 0, 0.35);
    }, 'rgba(20,45,10,0.3)');
  }
}

/** Sugar beet: big glossy rosettes in wide rows; at lifting time the pale crowns show. */
function beet(g: Ctx, dir: number, stage: number, c: readonly string[]) {
  const f = rowFrame(dir, 8);
  const [young, mature, ripe] = c;
  if (stage <= 1) {
    soil(g, f, 0.6);
    sprouts(g, f, stage, young, 6);
    return;
  }
  const t = Math.min(1, (stage - 2) / 3);
  const leafA = stage === 6 ? ripe : mix(young, mature, t);
  const leafB = mix(stage === 6 ? ripe : mature, '#1d4a1a', 0.35);
  if (stage <= 3) soil(g, f, 0.5);
  else fill(g, mix(mix(SOIL, leafB, 0.6), leafB, t));
  const r = 1.6 + t * 3;
  stamp(g, f, scatter(f, 5, 241 + Math.min(stage, 5), 0.05), r + 1.2, (s, ink) => {
    // Six long spoon-shaped leaves, each with a glossy streak.
    for (let i = 0; i < 6; i++) {
      const a = s.r * 4 + (i * Math.PI) / 3;
      g.fillStyle = ink(i % 2 ? leafA : leafB);
      ellipse(g, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.6, r * 0.3, a);
      g.fillStyle = ink(mix(leafA, '#f4ffe0', 0.35));
      ellipse(g, Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.3, r * 0.06, a);
    }
    if (stage === 6) {
      g.fillStyle = ink('#efe2c4');
      circle(g, 0, 0, r * 0.28);
    }
  });
}

/** Silage maize: wide rows of tall plants with long strap leaves; tasselled and drying when ripe. */
function maize(g: Ctx, dir: number, stage: number, c: readonly string[]) {
  const f = rowFrame(dir, 10);
  const [young, mature, ripe] = c;
  if (stage <= 1) {
    soil(g, f, 0.6);
    sprouts(g, f, stage, young, 5);
    return;
  }
  const t = Math.min(1, (stage - 2) / 3);
  const leaf = stage === 6 ? ripe : mix(young, mature, t);
  const dark = mix(leaf, '#173a12', 0.4);
  if (stage <= 3) soil(g, f, 0.5);
  else fill(g, mix(mix(SOIL, dark, 0.55), dark, t));
  const l = 2 + t * 4.5;
  stamp(g, f, scatter(f, 6, 251 + Math.min(stage, 5), 0.05), l + 1, (s, ink) => {
    // Leaves arch out from each stem in every direction.
    for (let i = 0; i < 6; i++) {
      const a = s.r * 3 + i * 2.1;
      const len = l * (0.6 + 0.4 * ((i * 0.31 + s.r) % 1));
      stroke(g, ink(i % 2 ? leaf : mix(leaf, '#e8f5c0', 0.25)), 0.9, 0, 0, Math.cos(a) * len, Math.sin(a) * len);
    }
    if (stage >= 5) {
      // Tassels at the top.
      g.fillStyle = ink(stage === 6 ? '#d9c48a' : '#e3d98a');
      for (let i = 0; i < 4; i++) ellipse(g, Math.cos(i * 1.6) * 0.8, Math.sin(i * 1.6) * 0.8, 0.9, 0.3, i * 1.6);
    }
  }, 'rgba(20,35,8,0.35)');
}

/** Wildflower meadow: grass with cornflowers, poppies, chamomile and marigolds. `stage` −1 is in full flower. */
function meadow(g: Ctx, dir: number, stage: number, c: readonly string[]) {
  const f = rowFrame(dir, 5);
  const [young, mature] = c;
  if (stage === 0 || stage === 1) {
    soil(g, f, 0.5);
    sprouts(g, f, stage, young, 10);
    return;
  }
  const lvl = stage === -1 ? 1 : Math.min(1, (stage - 1) / 4);
  fill(g, mix(mix(SOIL, young, 0.6), mature, lvl));
  tufts(g, f, scatter(null, 9, 261), 1.6 + lvl, mix(mature, '#244f16', 0.3), mix(young, '#eef7c8', 0.2));
  const n = stage === -1 ? 12 : Math.round(lvl * 7);
  if (n === 0) return;
  const colours = ['#3d6fd1', '#d9343a', '#f7f4ea', '#f2c230', '#b45ad6'];
  stamp(g, null, scatter(null, n, 271), 1.6, (s, ink) => {
    const col = colours[Math.floor(s.r * colours.length)];
    g.fillStyle = ink(col);
    circle(g, 0, 0, 0.75 + (stage === -1 ? 0.35 : 0));
    if (col === '#f7f4ea') {
      g.fillStyle = ink('#f2c230');
      circle(g, 0, 0, 0.35);
    }
  }, 'rgba(20,45,10,0.3)');
}
