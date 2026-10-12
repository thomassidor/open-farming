// Animals on their pastures: purely visual, so they wander with Math.random and are never saved.
// Cows and beef cattle graze as a herd around a shared spot that drifts across the field;
// other species wander alone, and beehives stand still in rows where the player set them.
import type { Feature, Point, Polygon } from 'geojson';
import type { Herd } from '../sim/state';
import { metresPerDeg, type XY } from '../geo/local';
import { insideRings, segmentInside } from '../geo/polygon';
import { randomPointIn } from '../geo/placement';
import { defaultHiveCentre, hiveSpots } from '../geo/hives';
import { assetMetresPerPx } from '../assets';

interface Agent {
  /** The sprite, kept and moved in place rather than rebuilt every frame. */
  feature: Feature<Point>;
  pos: XY;
  target: XY;
  wait: number;
  bearing: number;
  species: Herd['species'];
  /** Herd animals: how far this one strays from the others (1 = typical). */
  roam: number;
  /** On a short excursion away from the herd; not called back until it gets there. */
  away?: boolean;
}

/** A herd's shared grazing spot; it drifts across the field and the herd follows. */
interface Herding {
  anchor: XY;
  target: XY;
  wait: number;
  /** Unit direction (metres east, north) the anchor last moved in. */
  heading: XY;
}

/** A pasture's outline, prepared once for the many walkability tests a herd makes. */
interface Pasture {
  geo: Feature<Polygon>;
  rings: XY[][];
  /** Bounding box `[w, s, e, n]`, to turn away most outside points cheaply. */
  box: [number, number, number, number];
  /** Metres per degree at the pasture. */
  kx: number;
  ky: number;
}

/** The animals of one herd on one field. */
export interface AgentGroup {
  agents: Agent[];
  /** Set for species that keep together (cows). */
  herding: Herding | null;
  /** Hives: what they were laid out for (spot, count and field shape), so they are laid out again when it changes. */
  layout?: { spot: string; n: number; geo: Feature<Polygon> };
}

/** Species that graze as a herd rather than scattering over the field. */
const HERDS: Partial<Record<Herd['species'], true>> = { cow: true, beef: true };
/** Species that never move: beehives stand in a tidy row, a few metres apart. */
const STILL: Partial<Record<Herd['species'], true>> = { bees: true };
/** At most this many sprites per herd: enough to read as a herd without crowding the frame. */
export const MAX_SPRITES = 60;
const ANCHOR_SPEED = 0.9; // m per animation second; slower than walking so the herd keeps up
const WALK_SPEED = 3;
const PERSONAL_SPACE = 3; // m between cows
/**
 * Animation seconds one frame may move the animals. Very fast at 60 fps is about 0.4 s; slow
 * frames are clamped, so animals don't teleport and their pauses don't all expire at once.
 */
const MAX_STEP = 0.5;

/** Most cows stick close; about a quarter are loners that graze well away from the rest. */
const rollRoam = () => (Math.random() < 0.25 ? 1.8 + Math.random() * 1.6 : 0.8 + Math.random() * 0.5);
/** Chance that a cow picking its next spot wanders off on a short excursion. */
const EXCURSION_CHANCE = 0.06;

/** Chance that a herd picking its next grazing spot heads for water instead. */
const WATER_VISIT = 0.2;

/** Rough herd spread in metres: cows graze a few metres apart. */
const herdRadius = (n: number) => 8 + 4 * Math.sqrt(n);

/**
 * Every herd on a pasture, as sprites that graze and wander. Like `Traffic`, it has no MapLibre
 * dependency: `step` moves the animals and returns the features to draw.
 */
export class Herds {
  /** Animal groups by `herdId@fieldId`: when a herd moves, its key changes and it reappears in the new field. */
  readonly groups = new Map<string, AgentGroup>();
  private pastures = new Map<string, Pasture>();

  /** `field` looks up a pasture's polygon by field id. */
  constructor(private field: (id: string) => Feature<Polygon> | undefined) {}

  /**
   * Advance the animals by `dt` animation seconds (0 while paused) and return their sprites.
   * `water` gives the troughs and ponds on a field, which herds wander over to now and then.
   */
  step(herds: readonly Herd[], dt: number, water: (fieldId: string) => XY[] = () => []): Feature<Point>[] {
    dt = Math.min(dt, MAX_STEP);
    const out: Feature<Point>[] = [];
    const live = new Set<string>();
    const fields = new Set<string>();
    for (const h of herds) {
      if (h.location.kind !== 'field') continue;
      const pasture = this.pasture(h.location.id);
      if (!pasture) continue;
      const key = `${h.id}@${h.location.id}`;
      live.add(key);
      fields.add(h.location.id);
      const group = this.group(key, h, pasture);
      const hd = group.herding;
      const still = STILL[h.species];
      if (hd && dt > 0) this.stepAnchor(hd, pasture, dt, water(h.location.id));
      for (const a of group.agents) {
        if (dt > 0 && !still) {
          if (hd) this.stepHerdMember(a, hd, pasture, group.agents, dt);
          else this.stepAgent(a, pasture, dt);
          a.feature.geometry.coordinates = a.pos;
          a.feature.properties!.bearing = a.bearing;
        }
        out.push(a.feature);
      }
    }
    for (const id of this.groups.keys()) if (!live.has(id)) this.groups.delete(id);
    for (const id of this.pastures.keys()) if (!fields.has(id)) this.pastures.delete(id);
    return out;
  }

  /** Forget every animal (they are placed afresh on the next step). */
  clear() {
    this.groups.clear();
    this.pastures.clear();
  }

  /** The field's outline as plain rings with a bounding box, built on first use. */
  private pasture(id: string): Pasture | undefined {
    let p = this.pastures.get(id);
    const geo = this.field(id);
    // A field's shape changes when a farmstead is built on it or moved.
    if (!p || p.geo !== geo) {
      if (!geo) return undefined;
      const rings = geo.geometry.coordinates.map((r) => r.map((c): XY => [c[0], c[1]]));
      const box: Pasture['box'] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
      const [kx, ky] = metresPerDeg((box[1] + box[3]) / 2);
      p = { geo, rings, box, kx, ky };
      this.pastures.set(id, p);
    }
    return p;
  }

  /** The herd's group, created on first sight and topped up or trimmed to the herd's size. */
  private group(key: string, h: Herd, pa: Pasture): AgentGroup {
    const n = Math.min(h.count, MAX_SPRITES);
    const rnd = Math.random;
    let group = this.groups.get(key);
    if (!group) {
      const a = randomPointIn(pa.geo, rnd);
      group = { agents: [], herding: HERDS[h.species] ? { anchor: a, target: a, wait: rnd() * 20, heading: [0, 1] } : null };
      this.groups.set(key, group);
    }
    if (STILL[h.species]) {
      // Hives in rows round their spot, all facing south to the sun, never outside the field.
      const l = group.layout;
      const spot = String(h.spot); // by value: each update from the host brings a fresh copy of a changed herd
      if (!l || l.spot !== spot || l.n !== n || l.geo !== pa.geo) {
        const centre = h.spot ?? defaultHiveCentre(pa.geo, h.id);
        group.agents = hiveSpots(pa.geo, centre, n).map((p) => agent(h, p, Infinity, 0, 1));
        group.layout = { spot, n, geo: pa.geo };
      }
      return group;
    }
    const list = group.agents;
    const hd = group.herding;
    while (list.length < n) {
      const p = hd ? (this.nearAnchor(hd, pa, herdRadius(n) * 1.5, list) ?? randomPointIn(pa.geo, rnd)) : randomPointIn(pa.geo, rnd);
      const bearing = hd ? (Math.atan2(hd.heading[0], hd.heading[1]) * 180) / Math.PI + (rnd() - 0.5) * 60 : rnd() * 360;
      list.push(agent(h, p, rnd() * 2, bearing, hd ? rollRoam() : 1));
    }
    list.length = n;
    return group;
  }

  /** Move the herd's grazing spot: rest a while, then amble to a new patch nearby. */
  private stepAnchor(hd: Herding, pa: Pasture, dt: number, water: XY[]) {
    if (hd.wait > 0) {
      hd.wait -= dt;
      return;
    }
    const { kx, ky } = pa;
    const dx = (hd.target[0] - hd.anchor[0]) * kx, dy = (hd.target[1] - hd.anchor[1]) * ky;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) {
      // Now and then the herd goes for a drink, gathering a few metres off the trough or pond.
      const drink = water.length && Math.random() < WATER_VISIT ? water[Math.floor(Math.random() * water.length)] : null;
      const atWater: XY | null = drink && [drink[0] + ((Math.random() - 0.5) * 16) / kx, drink[1] + ((Math.random() - 0.5) * 16) / ky];
      if (atWater && walkable(hd.anchor, atWater, pa)) {
        hd.target = atWater;
        hd.wait = 10 + Math.random() * 20;
        return;
      }
      // next patch: 40–120 m away, preferring to keep roughly the same direction
      for (let i = 0; i < 12; i++) {
        const turn = (Math.random() - 0.5) * (i < 6 ? Math.PI : 2 * Math.PI);
        const ang = Math.atan2(hd.heading[0], hd.heading[1]) + turn;
        const r = 40 + Math.random() * 80;
        const cand: XY = [hd.anchor[0] + (Math.sin(ang) * r) / kx, hd.anchor[1] + (Math.cos(ang) * r) / ky];
        if (walkable(hd.anchor, cand, pa)) {
          hd.target = cand;
          break;
        }
      }
      hd.wait = 15 + Math.random() * 40;
      return;
    }
    hd.heading = [dx / dist, dy / dist];
    const step = Math.min(dist, ANCHOR_SPEED * dt);
    hd.anchor = [hd.anchor[0] + (hd.heading[0] * step) / kx, hd.anchor[1] + (hd.heading[1] * step) / ky];
  }

  /** A free spot near the herd's grazing spot, a little ahead of it while the herd is on the move. */
  private nearAnchor(hd: Herding, pa: Pasture, radius: number, herd: Agent[], self?: Agent): XY | null {
    const { kx, ky } = pa;
    const moving = hd.wait <= 0;
    const lead = moving ? radius * 0.6 : 0;
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * 2 * Math.PI;
      const r = radius * Math.sqrt(Math.random());
      const ex = Math.sin(ang) * r + hd.heading[0] * lead, ny = Math.cos(ang) * r + hd.heading[1] * lead;
      const cand: XY = [hd.anchor[0] + ex / kx, hd.anchor[1] + ny / ky];
      if (self ? !walkable(self.pos, cand, pa) : !inside(cand, pa)) continue;
      if (i === 9 || !crowded(cand, herd, self, pa)) return cand;
    }
    return null;
  }

  private stepHerdMember(a: Agent, hd: Herding, pa: Pasture, herd: Agent[], dt: number) {
    const { kx, ky } = pa;
    const radius = herdRadius(herd.length) * a.roam;
    const fromAnchor = Math.hypot((a.pos[0] - hd.anchor[0]) * kx, (a.pos[1] - hd.anchor[1]) * ky);
    const straggling = fromAnchor > radius * (a.away ? 3.2 : 1.6);
    // A cow left behind stops grazing and heads back to the others.
    if (straggling && a.wait > 0) a.wait = 0;
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    const dx = (a.target[0] - a.pos[0]) * kx, dy = (a.target[1] - a.pos[1]) * ky;
    const dist = Math.hypot(dx, dy);
    const targetAway = Math.hypot((a.target[0] - hd.anchor[0]) * kx, (a.target[1] - hd.anchor[1]) * ky) > radius * 1.3;
    if (dist < 0.3 || (straggling && targetAway)) {
      const excursion = !straggling && Math.random() < EXCURSION_CHANCE;
      // If a pond or a bay of the fence is in the way, amble somewhere reachable and try again from there.
      const t = this.nearAnchor(hd, pa, excursion ? radius * 2.5 : radius, herd, a) ?? reachableNear(a.pos, pa, 30);
      if (t) {
        a.target = t;
        a.away = excursion;
      }
      if (dist < 0.3) a.wait = hd.wait > 0 ? 1 + Math.random() * 5 : 0.3 + Math.random() * 1.5;
      return;
    }
    const step = Math.min(dist, (straggling ? WALK_SPEED * 1.5 : WALK_SPEED) * dt);
    a.pos = [a.pos[0] + ((dx / dist) * step) / kx, a.pos[1] + ((dy / dist) * step) / ky];
    a.bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
  }

  private stepAgent(a: Agent, pa: Pasture, dt: number) {
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    const { kx, ky } = pa;
    const dx = (a.target[0] - a.pos[0]) * kx, dy = (a.target[1] - a.pos[1]) * ky;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.3) {
      // pick a nearby new spot (within ~40 m) inside the field
      for (let i = 0; i < 8; i++) {
        const cand: XY = [a.pos[0] + ((Math.random() - 0.5) * 80) / kx, a.pos[1] + ((Math.random() - 0.5) * 80) / ky];
        if (walkable(a.pos, cand, pa)) {
          a.target = cand;
          break;
        }
      }
      a.wait = 0.5 + Math.random() * 3;
      return;
    }
    const step = Math.min(dist, WALK_SPEED * dt);
    a.pos = [a.pos[0] + ((dx / dist) * step) / kx, a.pos[1] + ((dy / dist) * step) / ky];
    a.bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
  }
}

/** A new animal standing at `pos`, with its sprite. */
function agent(h: Herd, pos: XY, wait: number, bearing: number, roam: number): Agent {
  const icon = h.species;
  const feature: Feature<Point> = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: pos },
    properties: { icon, bearing, k: assetMetresPerPx(icon), z: 1, pick: 'herd', herdId: h.id },
  };
  return { feature, pos, target: pos, wait, bearing, species: h.species, roam };
}

function inside(p: XY, pa: Pasture): boolean {
  const [w, s, e, n] = pa.box;
  return p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n && insideRings(p, pa.rings);
}

/** True if an animal can walk straight from a to b without leaving the pasture or crossing a pond. */
function walkable(a: XY, b: XY, pa: Pasture): boolean {
  return inside(b, pa) && segmentInside(a, b, pa.rings);
}

/** True if another animal stands at, or is heading for, a spot within `PERSONAL_SPACE` of `p`. */
function crowded(p: XY, herd: Agent[], self: Agent | undefined, pa: Pasture): boolean {
  const { kx, ky } = pa;
  const r2 = PERSONAL_SPACE * PERSONAL_SPACE;
  for (const o of herd) {
    if (o === self) continue;
    let dx = (o.target[0] - p[0]) * kx, dy = (o.target[1] - p[1]) * ky;
    if (dx * dx + dy * dy < r2) return true;
    dx = (o.pos[0] - p[0]) * kx;
    dy = (o.pos[1] - p[1]) * ky;
    if (dx * dx + dy * dy < r2) return true;
  }
  return false;
}

/** A random spot within `r` metres that can be walked to in a straight line, or null. */
function reachableNear(from: XY, pa: Pasture, r: number): XY | null {
  for (let i = 0; i < 8; i++) {
    const cand: XY = [from[0] + ((Math.random() - 0.5) * 2 * r) / pa.kx, from[1] + ((Math.random() - 0.5) * 2 * r) / pa.ky];
    if (walkable(from, cand, pa)) return cand;
  }
  return null;
}
