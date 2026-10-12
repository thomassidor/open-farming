// Moving sprites (machines, animals, cars and their night glows) drawn straight into MapLibre's
// WebGL context as a custom layer. A GeoJSON source would be re-tiled in MapLibre's worker every
// time they move, which is every frame: each visible tile laid out again, its icon atlas copied,
// premultiplied and uploaded on the main thread. Here a frame is one small vertex buffer.
// Sizes follow the same zoom stops as the symbol layers did (`scale.ts`), so nothing looks different.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MLMap } from 'maplibre-gl';
import type { Feature, Point } from 'geojson';
import { MAP_PIXEL_RATIO, allAssets, assetSize, renderAsset } from '../assets';
import { mpp, type Stops } from './scale';

/** Where each sprite sits in the shared atlas texture, in texture coordinates. */
interface Slot {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/** Device pixels between atlas slots, so linear filtering never bleeds a neighbour in. */
const PAD = 2;

/**
 * Every moving sprite (vehicles, animals, glows) drawn once into one canvas. Built up front with the
 * map, like the map's other images; each WebGL context gets its texture on first use.
 */
export class SpriteAtlas {
  readonly slots = new Map<string, Slot>();
  private canvas: HTMLCanvasElement;
  private textures = new WeakMap<WebGL2RenderingContext, WebGLTexture>();

  constructor() {
    const ids = allAssets()
      .filter((a) => a.group === 'vehicle' || a.group === 'animal' || a.group === 'effect')
      .map((a) => a.id);
    const pics = ids.map((id) => ({ id, c: renderAsset(id, MAP_PIXEL_RATIO) })).sort((a, b) => b.c.height - a.c.height);
    // Shelf packing, tallest first, into a square-ish texture.
    const area = pics.reduce((s, p) => s + (p.c.width + PAD) * (p.c.height + PAD), 0);
    const width = Math.min(4096, 2 ** Math.ceil(Math.log2(Math.sqrt(area) * 1.2)));
    const at = new Map<string, [number, number]>();
    let x = PAD,
      y = PAD,
      shelf = 0;
    for (const p of pics) {
      if (x + p.c.width + PAD > width) {
        x = PAD;
        y += shelf + PAD;
        shelf = 0;
      }
      at.set(p.id, [x, y]);
      x += p.c.width + PAD;
      shelf = Math.max(shelf, p.c.height);
    }
    const height = 2 ** Math.ceil(Math.log2(y + shelf + PAD));
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const g = this.canvas.getContext('2d')!;
    for (const p of pics) {
      const [px, py] = at.get(p.id)!;
      g.drawImage(p.c, px, py);
      this.slots.set(p.id, { u0: px / width, v0: py / height, u1: (px + p.c.width) / width, v1: (py + p.c.height) / height });
    }
  }

  /** The atlas as a texture in `gl`, uploaded once per context (premultiplied, as MapLibre blends). */
  texture(gl: WebGL2RenderingContext): WebGLTexture {
    let t = this.textures.get(gl);
    if (t) return t;
    t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(gl, t);
    return t;
  }
}

/**
 * Screen pixels per sprite metre at `zoom`, as MapLibre interpolates `metresExpr(lat, 1, stops)`:
 * exponential base 2 between the stops' pixel values.
 */
export function pxPerMetre(stops: Stops, lat: number, zoom: number): number {
  const v = (i: number) => stops[i][1] / mpp(stops[i][0], lat);
  if (zoom <= stops[0][0]) return v(0);
  const last = stops.length - 1;
  if (zoom >= stops[last][0]) return v(last);
  let i = 0;
  while (zoom > stops[i + 1][0]) i++;
  const [z0, z1] = [stops[i][0], stops[i + 1][0]];
  const t = (2 ** (zoom - z0) - 1) / (2 ** (z1 - z0) - 1);
  return v(i) + (v(i + 1) - v(i)) * t;
}

/** Web Mercator in world pixels (512 px tiles) at zoom 0; scaled by 2^zoom when drawn. */
export function mercX(lon: number): number {
  return ((lon + 180) / 360) * 512;
}
export function mercY(lat: number): number {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 512;
}

/** Compile and link a shader program, throwing with the driver's log if it fails. */
export function glProgram(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram {
  const shader = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(sh)}`);
    return sh;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, shader(gl.VERTEX_SHADER, vert));
  gl.attachShader(p, shader(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

/**
 * MapLibre's view-projection matrix (world pixels at the current zoom) times translate(rx, ry) and
 * scale(k): vertices can then be small offsets from a reference point, worked out in doubles so
 * float32 stays sharp when zoomed in.
 */
export function shiftedMatrix(m: ArrayLike<number>, rx: number, ry: number, k = 1): Float32Array {
  const out = new Float32Array(16);
  for (let i = 0; i < 8; i++) out[i] = m[i] * k;
  for (let i = 8; i < 12; i++) out[i] = m[i];
  for (let r = 0; r < 4; r++) out[12 + r] = m[r] * rx + m[4 + r] * ry + m[12 + r];
  return out;
}

/** One kind of sprite this layer draws: which picture, at what metres per sprite pixel and zoom stops. */
export interface SpriteKind {
  icon: (p: Record<string, any>) => string | undefined;
  metresPerPx: (p: Record<string, any>) => number;
  stops: Stops;
}

/** A sprite drawn last frame, in screen pixels, for picking. */
interface Drawn {
  x: number;
  y: number;
  r: number;
  f: Feature<Point>;
}

const VERT = `#version 300 es
uniform mat4 u_matrix;
in vec2 a_pos;
in vec2 a_uv;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform float u_opacity;
in vec2 v_uv;
out vec4 fragColor;
void main() {
  fragColor = texture(u_tex, v_uv) * u_opacity;
}`;

/** Floats per vertex: position (2, world px from the reference point) and texture coordinate (2). */
const STRIDE = 4;

/**
 * A MapLibre custom layer of rotated sprites, one per point feature, drawn in passes (for cars: the
 * night glow under the car). Call `setFeatures` when they move; it asks the map for a repaint.
 */
export class SpriteLayer implements CustomLayerInterface {
  readonly type = 'custom';
  readonly renderingMode = '2d';
  /** Each pass's opacity (0 skips it); set by the day/night cycle. */
  readonly opacity: number[];
  private feats: Feature<Point>[] = [];
  private map: MLMap | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private loc: { matrix: WebGLUniformLocation | null; opacity: WebGLUniformLocation | null; tex: WebGLUniformLocation | null } = { matrix: null, opacity: null, tex: null };
  private verts = new Float32Array(0);
  private drawn: Drawn[] = [];
  private warned = new Set<string>();

  constructor(
    readonly id: string,
    private atlas: SpriteAtlas,
    private lat: number,
    /** Passes, bottom first; each draws every feature with its own picture, or none. */
    private passes: SpriteKind[],
    /** Sort key: higher draws on top (MapLibre's `symbol-sort-key`). */
    private sortKey?: (p: Record<string, any>) => number,
    private minzoom = 0,
  ) {
    this.opacity = passes.map((_, i) => (i === passes.length - 1 ? 1 : 0));
  }

  /** The sprites to draw from now on. The array and its features may be reused between calls. */
  setFeatures(feats: Feature<Point>[]) {
    this.feats = feats;
    this.map?.triggerRepaint();
  }

  setOpacity(pass: number, value: number) {
    if (this.opacity[pass] === value) return;
    this.opacity[pass] = value;
    this.map?.triggerRepaint();
  }

  onAdd(map: MLMap, gl: WebGL2RenderingContext) {
    this.map = map;
    const p = glProgram(gl, VERT, FRAG);
    this.program = p;
    this.loc = { matrix: gl.getUniformLocation(p, 'u_matrix'), opacity: gl.getUniformLocation(p, 'u_opacity'), tex: gl.getUniformLocation(p, 'u_tex') };
    this.buffer = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const pos = gl.getAttribLocation(p, 'a_pos'),
      uv = gl.getAttribLocation(p, 'a_uv');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, STRIDE * 4, 8);
    gl.bindVertexArray(null);
    this.atlas.texture(gl);
  }

  onRemove(_map: MLMap, gl: WebGL2RenderingContext) {
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    this.map = null;
    this.drawn = [];
  }

  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput) {
    const map = this.map;
    if (!map || !this.program || !this.feats.length) {
      this.drawn = [];
      return;
    }
    const g = gl as WebGL2RenderingContext;
    const zoom = map.getZoom();
    if (zoom < this.minzoom) {
      this.drawn = [];
      return;
    }
    const scale = 2 ** zoom;
    // Vertices are world pixels relative to the view's centre, so float32 keeps them sharp when zoomed in.
    const c = map.getCenter();
    const rx = mercX(c.lng) * scale,
      ry = mercY(c.lat) * scale;
    const feats = this.sortKey ? [...this.feats].sort((a, b) => this.sortKey!(a.properties!) - this.sortKey!(b.properties!)) : this.feats;
    const live = this.passes.map((_, i) => this.opacity[i] > 0);
    const quads = feats.length * live.filter(Boolean).length;
    if (this.verts.length < quads * 6 * STRIDE) this.verts = new Float32Array(Math.ceil(quads * 1.5) * 6 * STRIDE);
    const v = this.verts;
    let n = 0;
    const ranges: [number, number, number][] = [];
    const drawn: Drawn[] = [];
    const last = this.passes.length - 1;
    const canvas = map.getCanvas();
    const half = [canvas.clientWidth / 2, canvas.clientHeight / 2];
    this.passes.forEach((pass, pi) => {
      if (!live[pi]) return;
      const start = n;
      const k = pxPerMetre(pass.stops, this.lat, zoom);
      for (const f of feats) {
        const p = f.properties!;
        const icon = pass.icon(p);
        if (!icon) continue;
        const slot = this.atlas.slots.get(icon);
        if (!slot) {
          if (!this.warned.has(icon)) console.warn(`No sprite for ${icon}`);
          this.warned.add(icon);
          continue;
        }
        const size = assetSize(icon);
        const s = pass.metresPerPx(p) * k;
        const hw = (size.w * s) / 2,
          hh = (size.h * s) / 2;
        const [lon, lat] = f.geometry.coordinates;
        const cx = mercX(lon) * scale - rx,
          cy = mercY(lat) * scale - ry;
        const a = ((p.bearing ?? 0) * Math.PI) / 180;
        const cos = Math.cos(a),
          sin = Math.sin(a);
        // Corners rotated clockwise (y points down in world pixels), as `icon-rotate` turns them.
        const corner = (dx: number, dy: number, u: number, vv: number) => {
          v[n++] = cx + dx * cos - dy * sin;
          v[n++] = cy + dx * sin + dy * cos;
          v[n++] = u;
          v[n++] = vv;
        };
        corner(-hw, -hh, slot.u0, slot.v0);
        corner(hw, -hh, slot.u1, slot.v0);
        corner(-hw, hh, slot.u0, slot.v1);
        corner(hw, -hh, slot.u1, slot.v0);
        corner(hw, hh, slot.u1, slot.v1);
        corner(-hw, hh, slot.u0, slot.v1);
        // The map is never pitched or rotated, so world pixels from the centre are screen pixels.
        if (pi === last) drawn.push({ x: half[0] + cx, y: half[1] + cy, r: Math.max(Math.abs(hw * cos) + Math.abs(hh * sin), Math.abs(hw * sin) + Math.abs(hh * cos)), f });
      }
      ranges.push([pi, start / STRIDE, (n - start) / STRIDE]);
    });
    this.drawn = drawn;
    if (!n) return;

    const mat = shiftedMatrix(args.modelViewProjectionMatrix as unknown as ArrayLike<number>, rx, ry);

    g.useProgram(this.program);
    g.bindVertexArray(this.vao);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffer);
    g.bufferData(g.ARRAY_BUFFER, v.subarray(0, n), g.STREAM_DRAW);
    g.uniformMatrix4fv(this.loc.matrix, false, mat);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, this.atlas.texture(g));
    g.uniform1i(this.loc.tex, 0);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    for (const [pi, first, count] of ranges) {
      if (!count) continue;
      g.uniform1f(this.loc.opacity, this.opacity[pi]);
      g.drawArrays(g.TRIANGLES, first, count);
    }
    g.bindVertexArray(null);
  }

  /**
   * Features whose sprite (as drawn last frame) is within `slack` pixels of screen point `pt`, with
   * their position; for clicks, since a custom layer can't be queried like a source.
   */
  pickAt(pt: { x: number; y: number }, slack: number): Feature<Point>[] {
    return this.drawn.filter((d) => Math.abs(d.x - pt.x) <= d.r + slack && Math.abs(d.y - pt.y) <= d.r + slack).map((d) => d.f);
  }
}

const STRIP_VERT = `#version 300 es
uniform mat4 u_matrix;
in vec2 a_pos;
in vec4 a_color;
out vec4 v_color;
void main() {
  v_color = a_color;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;
const STRIP_FRAG = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 fragColor;
void main() {
  fragColor = v_color;
}`;

/** Floats per strip vertex: position (2) and premultiplied colour (4). */
const STRIP_STRIDE = 6;

/** A short strip: a polyline (lon, lat), `w` metres wide, in a `#rrggbb` colour. */
export interface Strip {
  coords: [number, number][];
  w: number;
  color: string;
}

/** Sharper bends than this (the cosine between segments) get a bevel; gentler ones a mitre. */
const MITRE_MIN_COS = 0.2;

/**
 * The newest stretch of each worked strip, from the last route point in the `work` source on to the
 * machine: drawn as the `work` line layer draws it (butt ends, the same opacity, joined without
 * overlaps), so the long strip needn't be re-sent to its source every frame.
 */
export class StripLayer implements CustomLayerInterface {
  readonly type = 'custom';
  readonly renderingMode = '2d';
  private strips: Strip[] = [];
  private map: MLMap | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private matrixLoc: WebGLUniformLocation | null = null;
  private verts = new Float32Array(0);
  private colors = new Map<string, [number, number, number]>();

  constructor(
    readonly id: string,
    private lat: number,
    private opacity: number,
  ) {}

  setStrips(strips: Strip[]) {
    if (!strips.length && !this.strips.length) return;
    this.strips = strips;
    this.map?.triggerRepaint();
  }

  onAdd(map: MLMap, gl: WebGL2RenderingContext) {
    this.map = map;
    const p = (this.program = glProgram(gl, STRIP_VERT, STRIP_FRAG));
    this.matrixLoc = gl.getUniformLocation(p, 'u_matrix');
    this.buffer = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const pos = gl.getAttribLocation(p, 'a_pos'),
      col = gl.getAttribLocation(p, 'a_color');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, STRIP_STRIDE * 4, 0);
    gl.enableVertexAttribArray(col);
    gl.vertexAttribPointer(col, 4, gl.FLOAT, false, STRIP_STRIDE * 4, 8);
    gl.bindVertexArray(null);
  }

  onRemove(_map: MLMap, gl: WebGL2RenderingContext) {
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    this.map = null;
  }

  private rgb(hex: string): [number, number, number] {
    let c = this.colors.get(hex);
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      this.colors.set(hex, (c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]));
    }
    return c;
  }

  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput) {
    const map = this.map;
    if (!map || !this.program || !this.strips.length) return;
    const g = gl as WebGL2RenderingContext;
    const zoom = map.getZoom();
    const scale = 2 ** zoom;
    const c = map.getCenter();
    const rx = mercX(c.lng) * scale,
      ry = mercY(c.lat) * scale;
    // True width: w metres in screen pixels at this zoom, as the line layer's `metresExpr(lat, w)`.
    const pxPerM = 1 / mpp(zoom, this.lat);
    // Each segment is a quad between its two ends' offset points; a bevel triangle fills a sharp bend.
    const need = this.strips.reduce((k, s) => k + s.coords.length, 0) * 9 * STRIP_STRIDE;
    if (this.verts.length < need) this.verts = new Float32Array(need * 2);
    const v = this.verts;
    const o = this.opacity;
    let n = 0;
    for (const s of this.strips) {
      const half = (s.w * pxPerM) / 2;
      const [r, gg, b] = this.rgb(s.color);
      const put = (x: number, y: number) => {
        v[n++] = x;
        v[n++] = y;
        v[n++] = r * o;
        v[n++] = gg * o;
        v[n++] = b * o;
        v[n++] = o;
      };
      // The points in world pixels from the centre, without repeats.
      const pts: [number, number][] = [];
      for (const c of s.coords) {
        const x = mercX(c[0]) * scale - rx,
          y = mercY(c[1]) * scale - ry;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(x - last[0], y - last[1]) > 1e-6) pts.push([x, y]);
      }
      if (pts.length < 2) continue;
      // Unit normals of each segment.
      const nrm = pts.slice(1).map((p, i) => {
        const dx = p[0] - pts[i][0],
          dy = p[1] - pts[i][1],
          len = Math.hypot(dx, dy);
        return [-dy / len, dx / len] as const;
      });
      // Offset at each point: the segment's normal at the ends, a mitre where two meet gently.
      const side = (i: number, seg: number): [number, number] => {
        const a = nrm[Math.max(0, i - 1)],
          bb = nrm[Math.min(nrm.length - 1, i)];
        if (i === 0 || i === pts.length - 1 || a[0] * bb[0] + a[1] * bb[1] < MITRE_MIN_COS) return [nrm[seg][0] * half, nrm[seg][1] * half];
        const mx = a[0] + bb[0],
          my = a[1] + bb[1],
          k = half / ((mx * bb[0] + my * bb[1]) / Math.hypot(mx, my)) / Math.hypot(mx, my);
        return [mx * k, my * k];
      };
      for (let i = 0; i < nrm.length; i++) {
        const [ax, ay] = pts[i],
          [bx, by] = pts[i + 1];
        const [sx, sy] = side(i, i),
          [ex, ey] = side(i + 1, i);
        put(ax + sx, ay + sy);
        put(bx + ex, by + ey);
        put(ax - sx, ay - sy);
        put(bx + ex, by + ey);
        put(bx - ex, by - ey);
        put(ax - sx, ay - sy);
        // A sharp bend after this segment: fill the outer wedge.
        if (i + 1 < nrm.length) {
          const c = nrm[i],
            d = nrm[i + 1];
          if (c[0] * d[0] + c[1] * d[1] < MITRE_MIN_COS) {
            const turn = Math.sign((bx - ax) * (pts[i + 2][1] - by) - (by - ay) * (pts[i + 2][0] - bx)) || 1;
            put(bx, by);
            put(bx - turn * c[0] * half, by - turn * c[1] * half);
            put(bx - turn * d[0] * half, by - turn * d[1] * half);
          }
        }
      }
    }
    if (!n) return;
    g.useProgram(this.program);
    g.bindVertexArray(this.vao);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffer);
    g.bufferData(g.ARRAY_BUFFER, v.subarray(0, n), g.STREAM_DRAW);
    g.uniformMatrix4fv(this.matrixLoc, false, shiftedMatrix(args.modelViewProjectionMatrix as unknown as ArrayLike<number>, rx, ry));
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.drawArrays(g.TRIANGLES, 0, n / STRIP_STRIDE);
    g.bindVertexArray(null);
  }
}
