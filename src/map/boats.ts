// Dinghies sailing on the bay. Purely visual; nothing here touches the sim.
import type { Feature, Point } from 'geojson';
import { DINGHY_ICONS, assetMetresPerPx } from '../assets';
import { metresPerDeg, type XY } from '../geo/local';
import { cellPoint, isSea, openSeaCells, type SeaMask } from '../geo/sea';

interface Boat {
  pos: XY;
  /** Degrees clockwise from north. */
  bearing: number;
  /** Metres per second. */
  speed: number;
  to: XY;
  feature: Feature<Point>;
}

/** Boats keep this far from land, so they never seem to sail up the beach. */
const SHORE_M = 60;
/** Boats sail where they can be seen: within this far of the round map's edge. */
const REACH_M = 1200;
/** One boat for about this much open water, and never more than `MAX_BOATS`. */
const SEA_PER_BOAT_M2 = 2e6;
const MAX_BOATS = 5;
/** Less open water than this gets no boats at all. */
const MIN_SEA_M2 = 0.3e6;
/** Degrees a boat turns per second at most. */
const TURN = 12;
/** A boat's next waypoint is at most this far off, so it doesn't set out across a headland. */
const LEG_M = 1500;
/** Seconds between boats setting out or coming in, so they don't all come and go at once. */
const COME_AND_GO_S = 20;

/** The dinghies on a region's sea: a few by day in the sailing season, fewer otherwise, none at night. */
export class Boats {
  /** Bumped whenever the boats move, so the layer is only sent new positions then. */
  version = 0;
  private boats: Boat[] = [];
  private cells: number[] = [];
  private most = 0;
  private kx: number;
  private ky: number;
  private sinceChange = COME_AND_GO_S;

  constructor(
    private sea: SeaMask | null,
    center: [number, number],
    radiusM: number,
  ) {
    [this.kx, this.ky] = metresPerDeg(center[1]);
    if (!sea) return;
    const near = (p: XY) => Math.hypot((p[0] - center[0]) * this.kx, (p[1] - center[1]) * this.ky) <= radiusM + REACH_M;
    this.cells = openSeaCells(sea, SHORE_M).filter((i) => near(cellPoint(sea, i)));
    const area = this.cells.length * sea.cellM * sea.cellM;
    this.most = area < MIN_SEA_M2 ? 0 : Math.max(1, Math.min(MAX_BOATS, Math.round(area / SEA_PER_BOAT_M2)));
  }

  /** How many boats are out at this hour of the day (0–24) and month (1–12). */
  wanted(hourOfDay: number, month: number): number {
    if (hourOfDay < 7 || hourOfDay >= 20.5) return 0;
    const season = month >= 5 && month <= 9 ? 1 : month === 4 || month === 10 ? 0.6 : 0.25;
    return Math.round(this.most * season);
  }

  /** Move the boats on by `dt` seconds, and send boats out or bring them in to match the time of day and year. */
  step(dt: number, hourOfDay: number, month: number) {
    if (!this.sea || !this.most) return;
    this.sinceChange += dt;
    const want = this.wanted(hourOfDay, month);
    // The boats already out when the map opens are there at once; after that they come and go one by one.
    if (!this.version) for (let i = 0; i < want; i++) this.launch();
    if (this.sinceChange >= COME_AND_GO_S && this.boats.length !== want) {
      this.sinceChange = 0;
      if (this.boats.length < want) this.launch();
      else this.boats.splice(Math.floor(Math.random() * this.boats.length), 1);
      this.version++;
    }
    for (const b of this.boats) this.sail(b, dt);
    if (this.boats.length) this.version++;
  }

  features(): Feature<Point>[] {
    return this.boats.map((b) => b.feature);
  }

  private launch() {
    const at = this.randomCell();
    if (!at) return;
    const icon = DINGHY_ICONS[Math.floor(Math.random() * DINGHY_ICONS.length)];
    const b: Boat = {
      pos: at,
      bearing: Math.random() * 360,
      speed: 1.5 + Math.random() * 1.5,
      to: at,
      feature: { type: 'Feature', geometry: { type: 'Point', coordinates: [...at] }, properties: { icon, k: assetMetresPerPx(icon), bearing: 0 } },
    };
    b.to = this.nextWaypoint(b.pos);
    this.boats.push(b);
  }

  private sail(b: Boat, dt: number) {
    const dx = (b.to[0] - b.pos[0]) * this.kx, dy = (b.to[1] - b.pos[1]) * this.ky;
    if (Math.hypot(dx, dy) < 20) b.to = this.nextWaypoint(b.pos);
    // Ease round towards the waypoint, as a boat can't turn on the spot.
    const goal = (Math.atan2(dx, dy) * 180) / Math.PI;
    const diff = ((goal - b.bearing + 540) % 360) - 180;
    b.bearing = (b.bearing + Math.max(-TURN * dt, Math.min(TURN * dt, diff)) + 360) % 360;
    const a = (b.bearing * Math.PI) / 180;
    const next: XY = [b.pos[0] + (Math.sin(a) * b.speed * dt) / this.kx, b.pos[1] + (Math.cos(a) * b.speed * dt) / this.ky];
    if (isSea(this.sea!, next)) b.pos = next;
    else b.to = this.nextWaypoint(b.pos);
    b.feature.geometry.coordinates = [...b.pos];
    b.feature.properties!.bearing = b.bearing;
  }

  /** A spot in open water within a leg's sail, with sea all the way there; or staying put if none is found. */
  private nextWaypoint(from: XY): XY {
    for (let tries = 0; tries < 30; tries++) {
      const to = this.randomCell();
      if (!to) break;
      const d = Math.hypot((to[0] - from[0]) * this.kx, (to[1] - from[1]) * this.ky);
      if (d < 150 || d > LEG_M) continue;
      if (this.clearWater(from, to, d)) return to;
    }
    return from;
  }

  private clearWater(from: XY, to: XY, d: number): boolean {
    const n = Math.ceil(d / (this.sea!.cellM / 2));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (!isSea(this.sea!, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t])) return false;
    }
    return true;
  }

  private randomCell(): XY | null {
    if (!this.cells.length) return null;
    return cellPoint(this.sea!, this.cells[Math.floor(Math.random() * this.cells.length)], Math.random(), Math.random());
  }
}
