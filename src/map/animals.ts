// Animals on their pastures: purely visual, so they wander with Math.random and are never saved.
// Cows and beef cattle graze as a herd around a shared spot that drifts across the field;
// other species wander alone, and beehives stand still in rows.
import type { Feature, Point, Polygon } from 'geojson';
import type { Herd } from '../sim/state';
import { metresPerDeg, type XY } from '../geo/local';
import { insideRings } from '../geo/polygon';
import { randomPointIn } from '../geo/placement';
import { assetMetresPerPx } from '../assets';

interface Agent {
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

/** The animals of one herd on one field. */
export interface AgentGroup {
  agents: Agent[];
  /** Set for species that keep together (cows). */
  herding: Herding | null;
}

/** Species that graze as a herd rather than scattering over the field. */
const HERDS: Partial<Record<Herd['species'], true>> = { cow: true, beef: true };
/** Species that never move: beehives stand in a tidy row, a few metres apart. */
const STILL: Partial<Record<Herd['species'], true>> = { bees: true };
/** At most this many sprites per herd: enough to read as a herd without crowding the frame. */
const MAX_SPRITES = 60;
/** Metres between hives, and hives per row. */
const HIVE_GAP = 3;
const HIVES_PER_ROW = 6;
const ANCHOR_SPEED = 0.9; // m per animation second; slower than walking so the herd keeps up
const WALK_SPEED = 3;
const PERSONAL_SPACE = 3; // m between cows

/** Most cows stick close; about a quarter are loners that graze well away from the rest. */
const rollRoam = () => (Math.random() < 0.25 ? 1.8 + Math.random() * 1.6 : 0.8 + Math.random() * 0.5);
/** Chance that a cow picking its next spot wanders off on a short excursion. */
const EXCURSION_CHANCE = 0.06;

/** Rough herd spread in metres: cows graze a few metres apart. */
const herdRadius = (n: number) => 8 + 4 * Math.sqrt(n);

/**
 * Every herd on a pasture, as sprites that graze and wander. Like `Traffic`, it has no MapLibre
 * dependency: `step` moves the animals and returns the features to draw.
 */
export class Herds {
  /** Animal groups by `herdId@fieldId`: when a herd moves, its key changes and it reappears in the new field. */
  readonly groups = new Map<string, AgentGroup>();

  /** `field` looks up a pasture's polygon by field id. */
  constructor(private field: (id: string) => Feature<Polygon> | undefined) {}

  /** Advance the animals by `dt` animation seconds (0 while paused) and return their sprites. */
  step(herds: readonly Herd[], dt: number): Feature<Point>[] {
    const out: Feature<Point>[] = [];
    const live = new Set<string>();
    for (const h of herds) {
      if (h.location.kind !== 'field') continue;
      const geo = this.field(h.location.id);
      if (!geo) continue;
      const key = `${h.id}@${h.location.id}`;
      live.add(key);
      const group = this.group(key, h, geo);
      const hd = group.herding;
      const still = STILL[h.species];
      if (hd && dt > 0) this.stepAnchor(hd, geo, dt);
      for (const a of group.agents) {
        if (dt > 0 && !still) {
          if (hd) this.stepHerdMember(a, hd, geo, group.agents, dt);
          else this.stepAgent(a, geo, dt);
        }
        const icon = a.species;
        out.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: a.pos },
          properties: { icon, bearing: a.bearing, k: assetMetresPerPx(icon), z: 1, pick: 'herd', herdId: h.id },
        });
      }
    }
    for (const id of this.groups.keys()) if (!live.has(id)) this.groups.delete(id);
    return out;
  }

  /** Forget every animal (they are placed afresh on the next step). */
  clear() {
    this.groups.clear();
  }

  /** The herd's group, created on first sight and topped up or trimmed to the herd's size. */
  private group(key: string, h: Herd, geo: Feature<Polygon>): AgentGroup {
    const n = Math.min(h.count, MAX_SPRITES);
    const rnd = Math.random;
    let group = this.groups.get(key);
    if (!group) {
      const a = randomPointIn(geo, rnd);
      group = { agents: [], herding: HERDS[h.species] ? { anchor: a, target: a, wait: rnd() * 20, heading: [0, 1] } : null };
      this.groups.set(key, group);
    }
    const list = group.agents;
    const hd = group.herding;
    if (STILL[h.species] && !list.length) {
      // Hives in rows from one spot, all facing south to the sun.
      const a = randomPointIn(geo, rnd);
      const [kx, ky] = metresPerDeg(a[1]);
      for (let i = 0; i < n; i++) {
        const p: XY = [a[0] + ((i % HIVES_PER_ROW) * HIVE_GAP) / kx, a[1] - (Math.floor(i / HIVES_PER_ROW) * HIVE_GAP) / ky];
        list.push({ pos: p, target: p, wait: Infinity, bearing: 0, species: h.species, roam: 1 });
      }
    }
    while (list.length < n) {
      const p = hd ? (this.nearAnchor(hd, geo, herdRadius(n) * 1.5, list) ?? randomPointIn(geo, rnd)) : randomPointIn(geo, rnd);
      const bearing = hd ? (Math.atan2(hd.heading[0], hd.heading[1]) * 180) / Math.PI + (rnd() - 0.5) * 60 : rnd() * 360;
      list.push({ pos: p, target: p, wait: rnd() * 2, bearing, species: h.species, roam: hd ? rollRoam() : 1 });
    }
    list.length = n;
    return group;
  }

  /** Move the herd's grazing spot: rest a while, then amble to a new patch nearby. */
  private stepAnchor(hd: Herding, geo: Feature<Polygon>, dt: number) {
    if (hd.wait > 0) {
      hd.wait -= dt;
      return;
    }
    const [kx, ky] = metresPerDeg(hd.anchor[1]);
    const dx = (hd.target[0] - hd.anchor[0]) * kx, dy = (hd.target[1] - hd.anchor[1]) * ky;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) {
      // next patch: 40–120 m away, preferring to keep roughly the same direction
      for (let i = 0; i < 12; i++) {
        const turn = (Math.random() - 0.5) * (i < 6 ? Math.PI : 2 * Math.PI);
        const ang = Math.atan2(hd.heading[0], hd.heading[1]) + turn;
        const r = 40 + Math.random() * 80;
        const cand: XY = [hd.anchor[0] + (Math.sin(ang) * r) / kx, hd.anchor[1] + (Math.cos(ang) * r) / ky];
        if (this.walkable(hd.anchor, cand, geo)) {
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
  private nearAnchor(hd: Herding, geo: Feature<Polygon>, radius: number, herd: Agent[], self?: Agent): XY | null {
    const [kx, ky] = metresPerDeg(hd.anchor[1]);
    const moving = hd.wait <= 0;
    const lead = moving ? radius * 0.6 : 0;
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * 2 * Math.PI;
      const r = radius * Math.sqrt(Math.random());
      const ex = Math.sin(ang) * r + hd.heading[0] * lead, ny = Math.cos(ang) * r + hd.heading[1] * lead;
      const cand: XY = [hd.anchor[0] + ex / kx, hd.anchor[1] + ny / ky];
      if (self ? !this.walkable(self.pos, cand, geo) : !this.inside(cand, geo)) continue;
      const near = (p: XY) => Math.hypot((p[0] - cand[0]) * kx, (p[1] - cand[1]) * ky) < PERSONAL_SPACE;
      const crowded = herd.some((o) => o !== self && (near(o.target) || near(o.pos)));
      if (!crowded || i === 9) return cand;
    }
    return null;
  }

  private stepHerdMember(a: Agent, hd: Herding, geo: Feature<Polygon>, herd: Agent[], dt: number) {
    const [kx, ky] = metresPerDeg(a.pos[1]);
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
      const t = this.nearAnchor(hd, geo, excursion ? radius * 2.5 : radius, herd, a) ?? this.reachableNear(a.pos, geo, 30);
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

  private stepAgent(a: Agent, geo: Feature<Polygon>, dt: number) {
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    const [kx, ky] = metresPerDeg(a.pos[1]);
    const dx = (a.target[0] - a.pos[0]) * kx, dy = (a.target[1] - a.pos[1]) * ky;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.3) {
      // pick a nearby new spot (within ~40 m) inside the field
      for (let i = 0; i < 8; i++) {
        const cand: XY = [a.pos[0] + ((Math.random() - 0.5) * 80) / kx, a.pos[1] + ((Math.random() - 0.5) * 80) / ky];
        if (this.walkable(a.pos, cand, geo)) {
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

  private inside(p: XY, geo: Feature<Polygon>): boolean {
    return insideRings(p, geo.geometry.coordinates);
  }

  /** A random spot within `r` metres that can be walked to in a straight line, or null. */
  private reachableNear(from: XY, geo: Feature<Polygon>, r: number): XY | null {
    const [kx, ky] = metresPerDeg(from[1]);
    for (let i = 0; i < 8; i++) {
      const cand: XY = [from[0] + ((Math.random() - 0.5) * 2 * r) / kx, from[1] + ((Math.random() - 0.5) * 2 * r) / ky];
      if (this.walkable(from, cand, geo)) return cand;
    }
    return null;
  }

  /** True if an animal can walk straight from a to b without leaving the pasture. */
  private walkable(a: XY, b: XY, geo: Feature<Polygon>): boolean {
    const [kx, ky] = metresPerDeg(a[1]);
    const steps = Math.ceil(Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky) / 1.5);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.inside([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], geo)) return false;
    }
    return true;
  }
}
