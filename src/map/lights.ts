// Night lights (house windows, the farm's lights, street lamps) drawn straight into MapLibre's WebGL
// context. Each light comes on at its own darkness threshold `th`, which as a data-driven circle
// opacity made MapLibre reload the light sources (some ten thousand points) at every step of dusk
// and dawn. Here the points are uploaded once and darkness is one uniform per frame. They are drawn
// as MapLibre draws a blurred circle, sized by the same zoom stops (`LIGHT_BOOST`).
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MLMap } from 'maplibre-gl';
import type { Feature, Point } from 'geojson';
import { mpp, type Stops } from './scale';
import { glProgram, mercX, mercY, shiftedMatrix } from './sprites';

/** One set of lights drawn alike: radius and colour from each light or fixed, opacity at full dark, blur. */
export interface LightGroup {
  radius: number | 'r';
  color: string | 'color';
  opacity: number;
  blur: number;
}

/** Darkness over which a single light brightens once its threshold is passed. */
export const SWITCH_ON = 0.08;

const VERT = `#version 300 es
uniform mat4 u_matrix;
uniform float u_scale;
uniform vec2 u_stop;
uniform float u_t;
uniform float u_first;
uniform float u_dpr;
uniform float u_blur;
in vec2 a_corner;
in vec2 a_pos;
in float a_r;
in float a_th;
in vec3 a_color;
out vec2 v_extrude;
out float v_blur;
out float v_th;
out vec3 v_color;
void main() {
  // Radius in screen pixels, as metresExpr(lat, r, LIGHT_BOOST, 1) interpolates it.
  float p0 = a_r * u_stop.x;
  if (u_first > 0.5) p0 = max(1.0, p0);
  float px = p0 + (a_r * u_stop.y - p0) * u_t;
  v_extrude = a_corner;
  v_blur = -max(1.0 / u_dpr / px, u_blur);
  v_th = a_th;
  v_color = a_color;
  gl_Position = u_matrix * vec4(a_pos + a_corner * px / u_scale, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision mediump float;
uniform float u_dark;
uniform float u_opacity;
uniform float u_switch;
in vec2 v_extrude;
in float v_blur;
in float v_th;
in vec3 v_color;
out vec4 fragColor;
void main() {
  float on = clamp((u_dark - v_th) / u_switch, 0.0, 1.0) * u_opacity;
  float t = smoothstep(0.0, v_blur, length(v_extrude) - 1.0) * on;
  if (t < 0.002) discard;
  fragColor = vec4(v_color * t, t);
}`;

/** Floats per light: position (2, world px at zoom 0 from the reference), radius (m), threshold, colour (3). */
const STRIDE = 7;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

interface GroupGL {
  def: LightGroup;
  data: Float32Array;
  count: number;
  buffer: WebGLBuffer | null;
  vao: WebGLVertexArrayObject | null;
  dirty: boolean;
}

/**
 * A MapLibre custom layer of night lights in groups, bottom first. Set `darkness` each frame;
 * nothing is drawn by day. `setLights(i, points)` replaces group i's lights.
 */
export class LightLayer implements CustomLayerInterface {
  readonly type = 'custom';
  readonly renderingMode = '2d';
  private map: MLMap | null = null;
  private program: WebGLProgram | null = null;
  private corners: WebGLBuffer | null = null;
  private groups: GroupGL[];
  private darkness = 0;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private attrs: Record<string, number> = {};
  /** Positions are stored from here (zoom-0 world px), so float32 keeps them exact. */
  private ref: [number, number];

  constructor(
    readonly id: string,
    private lat: number,
    centre: [number, number],
    private stops: Stops,
    defs: LightGroup[],
  ) {
    this.ref = [mercX(centre[0]), mercY(centre[1])];
    this.groups = defs.map((def) => ({ def, data: new Float32Array(0), count: 0, buffer: null, vao: null, dirty: false }));
  }

  /** Replace group `i`'s lights: points with `th` (threshold) and, per the group, `r` and `color`. */
  setLights(i: number, points: Feature<Point>[]) {
    const g = this.groups[i];
    const fixed = typeof g.def.color === 'string' && g.def.color !== 'color' ? rgb(g.def.color) : null;
    const data = new Float32Array(points.length * STRIDE);
    points.forEach((f, k) => {
      const p = f.properties!;
      const [lon, lat] = f.geometry.coordinates;
      const c = fixed ?? rgb(p.color);
      data.set([mercX(lon) - this.ref[0], mercY(lat) - this.ref[1], g.def.radius === 'r' ? p.r : g.def.radius, p.th, c[0], c[1], c[2]], k * STRIDE);
    });
    g.data = data;
    g.count = points.length;
    g.dirty = true;
    if (this.darkness > 0) this.map?.triggerRepaint();
  }

  /** How dark it is, 0 (day: nothing drawn) to 1. */
  setDarkness(d: number) {
    if (d === this.darkness) return;
    this.darkness = d;
    this.map?.triggerRepaint();
  }

  onAdd(map: MLMap, gl: WebGL2RenderingContext) {
    this.map = map;
    const p = (this.program = glProgram(gl, VERT, FRAG));
    for (const u of ['u_matrix', 'u_scale', 'u_stop', 'u_t', 'u_first', 'u_dpr', 'u_blur', 'u_dark', 'u_opacity', 'u_switch']) this.uniforms[u] = gl.getUniformLocation(p, u);
    for (const a of ['a_corner', 'a_pos', 'a_r', 'a_th', 'a_color']) this.attrs[a] = gl.getAttribLocation(p, a);
    this.corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    for (const g of this.groups) g.dirty = true;
  }

  onRemove(_map: MLMap, gl: WebGL2RenderingContext) {
    for (const g of this.groups) {
      if (g.buffer) gl.deleteBuffer(g.buffer);
      if (g.vao) gl.deleteVertexArray(g.vao);
      g.buffer = g.vao = null;
    }
    if (this.corners) gl.deleteBuffer(this.corners);
    if (this.program) gl.deleteProgram(this.program);
    this.map = null;
  }

  /** Upload a group's lights and describe its attributes, once per change. */
  private upload(gl: WebGL2RenderingContext, g: GroupGL) {
    g.buffer ??= gl.createBuffer();
    g.vao ??= gl.createVertexArray();
    gl.bindVertexArray(g.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.enableVertexAttribArray(this.attrs.a_corner);
    gl.vertexAttribPointer(this.attrs.a_corner, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(this.attrs.a_corner, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, g.data, gl.STATIC_DRAW);
    const attr = (name: string, size: number, offset: number) => {
      gl.enableVertexAttribArray(this.attrs[name]);
      gl.vertexAttribPointer(this.attrs[name], size, gl.FLOAT, false, STRIDE * 4, offset * 4);
      gl.vertexAttribDivisor(this.attrs[name], 1);
    };
    attr('a_pos', 2, 0);
    attr('a_r', 1, 2);
    attr('a_th', 1, 3);
    attr('a_color', 3, 4);
    gl.bindVertexArray(null);
    g.dirty = false;
  }

  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput) {
    const map = this.map;
    if (!map || !this.program || this.darkness <= 0) return;
    const g2 = gl as WebGL2RenderingContext;
    const zoom = map.getZoom();
    const scale = 2 ** zoom;
    // The zoom stops either side, and how far between them (exponential base 2, as MapLibre interpolates).
    const s = this.stops;
    let i = 0;
    while (i < s.length - 2 && zoom > s[i + 1][0]) i++;
    const z = Math.min(Math.max(zoom, s[0][0]), s[s.length - 1][0]);
    const t = Math.min(1, Math.max(0, (2 ** (z - s[i][0]) - 1) / (2 ** (s[i + 1][0] - s[i][0]) - 1)));
    const u = this.uniforms;
    g2.useProgram(this.program);
    g2.uniformMatrix4fv(u.u_matrix, false, shiftedMatrix(args.modelViewProjectionMatrix as unknown as ArrayLike<number>, this.ref[0] * scale, this.ref[1] * scale, scale));
    g2.uniform1f(u.u_scale, scale);
    g2.uniform2f(u.u_stop, s[i][1] / mpp(s[i][0], this.lat), s[i + 1][1] / mpp(s[i + 1][0], this.lat));
    g2.uniform1f(u.u_t, t);
    g2.uniform1f(u.u_first, i === 0 ? 1 : 0);
    g2.uniform1f(u.u_dpr, devicePixelRatio || 1);
    g2.uniform1f(u.u_dark, this.darkness);
    g2.uniform1f(u.u_switch, SWITCH_ON);
    g2.enable(g2.BLEND);
    g2.blendFunc(g2.ONE, g2.ONE_MINUS_SRC_ALPHA);
    for (const g of this.groups) {
      if (!g.count) continue;
      if (g.dirty || !g.vao) this.upload(g2, g);
      g2.bindVertexArray(g.vao);
      g2.uniform1f(u.u_opacity, g.def.opacity);
      g2.uniform1f(u.u_blur, g.def.blur);
      g2.drawArraysInstanced(g2.TRIANGLES, 0, 6, g.count);
    }
    g2.bindVertexArray(null);
  }
}
