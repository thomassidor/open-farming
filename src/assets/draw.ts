// Small canvas drawing helpers shared by the procedural assets.

import { TEXTURE_HASH, hash01 } from '../geo/hash';

export type Ctx = CanvasRenderingContext2D;
export type Pt = [number, number];

/** A drawable picture: its size in CSS px and how to draw it. */
export interface Shape {
  /** Size in CSS px. */
  w: number;
  h: number;
  draw(g: Ctx): void;
}

/** Deterministic 0..1 noise, so textures look the same every time they're drawn. */
export const hash = (i: number) => hash01(i, TEXTURE_HASH);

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

/** A canvas drop shadow: colour, blur and offset in px. */
export interface ShadowStyle {
  color: string;
  blur: number;
  x: number;
  y: number;
}

/** Shadows used across the assets, all falling as if lit from the north-west. */
export const SHADOWS = {
  /** Vehicles, animals and hives standing on the ground. */
  drop: { color: 'rgba(0,0,0,0.45)', blur: 2, x: 1, y: 1.5 },
  /** Parts lying over the same body (a cow's head over its neck), where a full shadow would draw a collar. */
  faint: { color: 'rgba(0,0,0,0.25)', blur: 1, x: 0.5, y: 0.5 },
  /** Map markers floating just above the map. */
  badge: { color: 'rgba(0,0,0,0.4)', blur: 3, x: 0, y: 1 },
} satisfies Record<string, ShadowStyle>;

/** Draw what follows with a shadow (by default a soft drop shadow to the south-east). Clear it with `noShadow`. */
export function shadow(g: Ctx, style: ShadowStyle = SHADOWS.drop) {
  g.shadowColor = style.color;
  g.shadowBlur = style.blur;
  g.shadowOffsetX = style.x;
  g.shadowOffsetY = style.y;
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

/** A straight line from (x1, y1) to (x2, y2). */
export function stroke(g: Ctx, color: string, width: number, x1: number, y1: number, x2: number, y2: number, cap: CanvasLineCap = 'round') {
  strokeLines(g, color, width, [[[x1, y1], [x2, y2]]], cap);
}

/** Stroke polylines (each a list of points) as one path, so where they cross isn't drawn twice. */
export function strokeLines(g: Ctx, color: string, width: number, lines: Pt[][], cap: CanvasLineCap = 'butt') {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = cap;
  g.beginPath();
  for (const line of lines) {
    g.moveTo(line[0][0], line[0][1]);
    for (const p of line.slice(1)) g.lineTo(p[0], p[1]);
  }
  g.stroke();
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
