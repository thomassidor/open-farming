// Small canvas drawing helpers shared by the procedural assets.

export type Ctx = CanvasRenderingContext2D;
export type Pt = [number, number];

/** Deterministic 0..1 noise, so textures look the same every time they're drawn. */
export function hash(i: number) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Blend two `#rrggbb` colours; `t` = 0 gives `a`, 1 gives `b`. */
export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1, 7), 16), pb = parseInt(b.slice(1, 7), 16);
  const ch = (p: number, s: number) => (p >> s) & 255;
  const m = (s: number) => Math.round(ch(pa, s) + (ch(pb, s) - ch(pa, s)) * t);
  return `#${[16, 8, 0].map((s) => m(s).toString(16).padStart(2, '0')).join('')}`;
}

export function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}

export function ellipse(g: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  g.fill();
}

export function circle(g: Ctx, x: number, y: number, r: number) {
  ellipse(g, x, y, r, r);
}

/** A soft drop shadow to the south-east, as if lit from the north-west. Clear it with `noShadow`. */
export function shadow(g: Ctx) {
  g.shadowColor = 'rgba(0,0,0,0.45)';
  g.shadowBlur = 2;
  g.shadowOffsetX = 1;
  g.shadowOffsetY = 1.5;
}

export function noShadow(g: Ctx) {
  g.shadowColor = 'transparent';
}

export function speckle(g: Ctx, size: number, color: string, n: number, seed: number, r = 0.7) {
  g.fillStyle = color;
  for (let i = 0; i < n; i++) circle(g, hash(seed + i * 2) * size, hash(seed + i * 2 + 1) * size, r);
}

/** Horizontal stripes every `gap` px (crop rows, furrows). */
export function rows(g: Ctx, size: number, color: string, thickness: number, gap = 6) {
  g.fillStyle = color;
  for (let y = 0; y < size; y += gap) g.fillRect(0, y + (gap - thickness) / 2, size, thickness);
}

export function poly(g: Ctx, pts: Pt[], fill: string | CanvasGradient) {
  g.fillStyle = fill;
  path(g, pts);
  g.fill();
}

function path(g: Ctx, pts: Pt[]) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
  g.closePath();
}

/** Clip to a polygon while drawing texture onto one part of a shape. */
export function withClip(g: Ctx, pts: Pt[], draw: () => void) {
  g.save();
  path(g, pts);
  g.clip();
  draw();
  g.restore();
}

/** Lines along the width (`across` = false) or the height, every `gap` px. */
export function texture(g: Ctx, w: number, h: number, color: string, gap: number, across: boolean, width = 0.6) {
  g.fillStyle = color;
  if (across) for (let x = gap / 2; x < w; x += gap) g.fillRect(x, 0, width, h);
  else for (let y = gap / 2; y < h; y += gap) g.fillRect(0, y, w, width);
}
