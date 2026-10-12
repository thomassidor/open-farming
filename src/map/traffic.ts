// Ambient traffic: cars, vans, lorries and buses wander the real road network. Purely visual;
// nothing here touches the sim.
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { buildingDensity } from '../geo/density';
import { metresPerDeg, type XY } from '../geo/local';
import { PUBLIC_ROADS, type PublicRoad } from '../geo/roadKinds';
import { buildGraph, type GraphEdge } from '../geo/roads';
import { ROAD_VEHICLES, type RoadVehicle } from '../assets';

type Edge = GraphEdge<PublicRoad>;

interface Car {
  from: number;
  to: number;
  edge: Edge;
  /** Metres travelled along the current edge. */
  t: number;
  /** Cruising speed multiplier for this driver. */
  pace: number;
  /** Where the car is drawn: eases towards its lane position so corners and lane changes are smooth. */
  pos: XY;
  bearing: number;
  /** The car's sprite, moved in place each step. */
  feature: Feature<Point>;
}

/** Cruising speeds in m/s (about 80 and 50 km/h). */
const SPEED: Record<PublicRoad, number> = { major: 22, minor: 14 };
/** Busier roads attract more turning traffic. */
const PREFER: Record<PublicRoad, number> = { major: 4, minor: 1 };
const KEEP_RIGHT = 1.8; // metres from the centre line; Denmark drives on the right
/** Metres of driving over which the drawn position catches up with the lane (rounds off corners). */
const SMOOTH_POS = 3;
/** Metres of driving over which the car turns to face its direction of travel. */
const SMOOTH_TURN = 2.5;
const EDGE_MARGIN = 40; // metres from the edge of the road data counts as "leaving the map"
/** Share of new cars that start a local trip from a town street rather than driving in from the map edge. */
const LOCAL_TRIPS = 0.6;

/**
 * The mix of traffic: each kind's share of new trips, how its pace compares with a car's, and
 * whether it starts and ends local trips on town streets (lorries and buses come from further off).
 */
const MIX: { kind: RoadVehicle; share: number; pace: number; local: boolean }[] = [
  { kind: 'car', share: 0.74, pace: 1, local: true },
  { kind: 'van', share: 0.12, pace: 0.97, local: true },
  { kind: 'lorry', share: 0.05, pace: 0.85, local: false },
  { kind: 'articulated', share: 0.04, pace: 0.82, local: false },
  { kind: 'tanker', share: 0.02, pace: 0.85, local: false },
  { kind: 'bus', share: 0.03, pace: 0.8, local: false },
];

/** A kind of vehicle for a new trip; `local` trips (from a town street) only bring cars and vans. */
function pickKind(local: boolean): (typeof MIX)[number] {
  const options = local ? MIX.filter((m) => m.local) : MIX;
  let r = Math.random() * options.reduce((t, m) => t + m.share, 0);
  for (const m of options) if ((r -= m.share) <= 0) return m;
  return options[0];
}

/** Share of the maximum traffic on the road at each hour of the day. */
function trafficLevel(hour: number): number {
  const rush = Math.exp(-((hour - 7.5) ** 2) / 1.5) + Math.exp(-((hour - 16.5) ** 2) / 2);
  const day = hour >= 6 && hour <= 21 ? 0.65 : 0.1;
  return Math.min(1, day + 0.6 * rush);
}

export class Traffic {
  private nodes: XY[];
  private adj: Edge[][];
  /** Nodes at the edge of the region, where cars enter and leave. */
  private gates: number[] = [];
  private isGate = new Set<number>();
  /** 0 (open country) to 1 (town centre) for each node, from the buildings around it. */
  private town: number[] = [];
  /** Dead-end streets in built-up areas: cars start and finish local trips here. */
  private homes: number[] = [];
  private homesTotal = 0;
  /** Edges to scatter cars on when traffic first appears, weighted by length and busyness. */
  private spawnEdges: { from: number; edge: Edge; w: number }[] = [];
  private spawnTotal = 0;
  private cars: Car[] = [];
  /** The cars' sprites as of the last step. */
  private feats: Feature<Point>[] = [];
  /** Counts steps, so the map only re-sends the cars when they have moved. */
  version = 0;
  private kx: number;
  private ky: number;
  private seeded = false;

  constructor(
    roads: FeatureCollection<LineString, { kind: string }>,
    buildings: FeatureCollection<Polygon>,
    private maxCars = 180,
  ) {
    const first = roads.features[0]?.geometry.coordinates[0] ?? [0, 0];
    [this.kx, this.ky] = metresPerDeg(first[1]);
    const graph = buildGraph(roads, PUBLIC_ROADS, this.kx, this.ky);
    this.nodes = graph.nodes;
    // Cars come and go where the road data stops, which reaches a little past the round map.
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of this.nodes) (w = Math.min(w, x)), (s = Math.min(s, y)), (e = Math.max(e, x)), (n = Math.max(n, y));
    this.adj = graph.adj;
    this.spawnEdges = graph.segments.map((sg) => ({ ...sg, w: 0 }));

    // How built-up is the area around each road point?
    const density = buildingDensity(buildings);
    this.town = this.nodes.map(density);

    for (const se of this.spawnEdges) {
      const town = (this.town[se.from] + this.town[se.edge.to]) / 2;
      se.w = se.edge.len * PREFER[se.edge.kind] * (0.3 + 3 * town);
      this.spawnTotal += se.w;
    }
    this.nodes.forEach((p, i) => {
      if (this.adj[i].length !== 1) return;
      const nearEdge = Math.min((p[0] - w) * this.kx, (e - p[0]) * this.kx, (p[1] - s) * this.ky, (n - p[1]) * this.ky);
      if (nearEdge < EDGE_MARGIN) {
        this.gates.push(i);
        this.isGate.add(i);
      } else if (this.town[i] > 0.2) {
        this.homes.push(i);
        this.homesTotal += this.town[i];
      }
    });
  }

  private newCar(from: number, edge: Edge, t = 0, local = false): Car {
    const kind = pickKind(local);
    const pace = kind.pace * (0.9 + Math.random() * 0.2);
    const { icons, glow } = ROAD_VEHICLES[kind.kind];
    const icon = icons[Math.floor(Math.random() * icons.length)];
    const feature: Feature<Point> = { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { icon, glow, bearing: 0 } };
    const car: Car = { from, to: edge.to, edge, t, pace, pos: [0, 0], bearing: 0, feature };
    const lane = this.lane(car);
    car.pos = lane.pos;
    car.bearing = lane.bearing;
    return car;
  }

  /** The exact point in the car's lane (right of the centre line) and the road's bearing there. */
  private lane(car: Car): { pos: XY; bearing: number } {
    const a = this.nodes[car.from], b = this.nodes[car.to];
    const f = car.edge.len > 0 ? car.t / car.edge.len : 0;
    const dx = (b[0] - a[0]) * this.kx, dy = (b[1] - a[1]) * this.ky;
    const l = Math.hypot(dx, dy) || 1;
    const ox = (dy / l) * KEEP_RIGHT, oy = (-dx / l) * KEEP_RIGHT;
    return {
      pos: [a[0] + (b[0] - a[0]) * f + ox / this.kx, a[1] + (b[1] - a[1]) * f + oy / this.ky],
      bearing: (Math.atan2(dx, dy) * 180) / Math.PI,
    };
  }

  /** Ease the drawn position towards the lane; how far depends on distance driven, not frame rate. */
  private follow(car: Car, driven: number) {
    const lane = this.lane(car);
    const k = 1 - Math.exp(-driven / SMOOTH_POS);
    const prev = car.pos;
    car.pos = [prev[0] + (lane.pos[0] - prev[0]) * k, prev[1] + (lane.pos[1] - prev[1]) * k];
    const mx = (car.pos[0] - prev[0]) * this.kx, my = (car.pos[1] - prev[1]) * this.ky;
    if (Math.hypot(mx, my) < 1e-3) return;
    const heading = (Math.atan2(mx, my) * 180) / Math.PI;
    const diff = ((heading - car.bearing + 540) % 360) - 180;
    car.bearing += diff * (1 - Math.exp(-driven / SMOOTH_TURN));
  }

  /** A car somewhere on the network (only used to fill the roads at the start). */
  private scatter(): Car | null {
    let r = Math.random() * this.spawnTotal;
    for (const s of this.spawnEdges) {
      r -= s.w;
      if (r <= 0) return Math.random() < 0.5 ? this.newCar(s.from, s.edge, Math.random() * s.edge.len) : this.newCar(s.edge.to, this.adj[s.edge.to].find((x) => x.to === s.from)!, Math.random() * s.edge.len);
    }
    return null;
  }

  /** A new trip: mostly from a town street, otherwise driving in from the edge of the map. */
  private arrive(): Car | null {
    if (this.homes.length && (Math.random() < LOCAL_TRIPS || !this.gates.length)) {
      let r = Math.random() * this.homesTotal;
      for (const h of this.homes) if ((r -= this.town[h]) <= 0) return this.newCar(h, this.adj[h][0], 0, true);
    }
    if (!this.gates.length) return this.scatter();
    const g = this.gates[Math.floor(Math.random() * this.gates.length)];
    return this.newCar(g, this.adj[g][0]);
  }

  /** Pick the next road at a junction: mostly straight on, busier roads preferred. */
  private next(car: Car): Edge | null {
    const here = this.nodes[car.to], prev = this.nodes[car.from];
    const options = this.adj[car.to].filter((e) => e.to !== car.from);
    if (!options.length) return null;
    const hx = (here[0] - prev[0]) * this.kx, hy = (here[1] - prev[1]) * this.ky;
    const hl = Math.hypot(hx, hy) || 1;
    let total = 0;
    const weights = options.map((e) => {
      const p = this.nodes[e.to];
      const dx = (p[0] - here[0]) * this.kx, dy = (p[1] - here[1]) * this.ky;
      const straight = (hx * dx + hy * dy) / (hl * (Math.hypot(dx, dy) || 1));
      // town streets pull traffic in, so centres stay busier than the open country
      const wgt = PREFER[e.kind] * (0.15 + (1 + straight) ** 2) * (0.5 + 1.5 * this.town[e.to]);
      total += wgt;
      return wgt;
    });
    let r = Math.random() * total;
    for (let i = 0; i < options.length; i++) if ((r -= weights[i]) <= 0) return options[i];
    return options[options.length - 1];
  }

  /** Advance traffic by `dt` seconds of driving at game hour `hour` (0–24). */
  step(dt: number, hour: number) {
    const target = Math.round(this.maxCars * trafficLevel(hour));
    if (!this.seeded) {
      this.seeded = true;
      for (let i = 0; i < target; i++) {
        const c = this.scatter();
        if (c) this.cars.push(c);
      }
    }
    // Top up gradually from map edges and side streets so cars never pop into view mid-road.
    for (let k = 0; k < 3 && this.cars.length < target && Math.random() < dt * 4; k++) {
      const c = this.arrive();
      if (c) this.cars.push(c);
    }
    const surplus = this.cars.length > target;
    this.cars = this.cars.filter((car) => {
      const driven = SPEED[car.edge.kind] * car.pace * dt;
      let move = driven;
      while (car.t + move >= car.edge.len) {
        move -= car.edge.len - car.t;
        const nxt = this.next(car);
        if (!nxt) {
          // Leaving the map, arriving home on a town street, or turning round at a dead end.
          if (this.isGate.has(car.to) || surplus) return false;
          if (Math.random() < this.town[car.to]) return false;
          const back = this.adj[car.to].find((e) => e.to === car.from)!;
          car.from = car.to;
          car.to = back.to;
          car.edge = back;
        } else {
          car.from = car.to;
          car.to = nxt.to;
          car.edge = nxt;
        }
        car.t = 0;
      }
      car.t += move;
      this.follow(car, driven);
      return true;
    });
    this.feats = this.cars.map((car) => {
      car.feature.geometry.coordinates = car.pos;
      car.feature.properties!.bearing = car.bearing;
      return car.feature;
    });
    this.version++;
  }

  /** The cars' sprites as of the last `step`; the same array until the next one. */
  features(): Feature<Point>[] {
    return this.feats;
  }
}
