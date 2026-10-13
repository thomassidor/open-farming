// Field machines on the map: waiting badges, the drive out along the roads, the work route
// across the field with the strip worked so far, and the drive home. Visual only.
import type { Feature, LineString, Point } from 'geojson';
import { jobPhase } from '../sim/work';
import { BUILDINGS, TRAVEL, isDelivery } from '../sim/data';
import type { Farm, World } from '../sim/state';
import { pathPoint, type FieldPath } from '../geo/fieldLanes';
import type { Dispatch } from '../geo/dispatch';
import type { Polyline } from '../geo/roads';
import { WORK_COLOR, assetMetresPerPx, jobAsset } from '../assets';

/** A job's road trip, from its yard or shed to the field. */
interface Trip {
  route: Polyline | null;
  /** Game hours on the road each way (setting off takes longer, but only on the way out). */
  hours: number;
  icon: string;
  contractor: boolean;
  /** Game time the work was finished; the drive home starts then. */
  finishedAt: number | null;
}

/** The newest stretch of a worked strip: route points then the machine, `w` metres wide. */
export interface StripTip {
  coords: [number, number][];
  w: number;
  color: string;
}

/** Most real time between re-sends of the worked strips while machines pass route points. */
const WORK_RESEND_MS = 250;
/** Route points a strip's tip may hold before the strips are re-sent anyway. */
const MAX_TIP_POINTS = 24;

/**
 * What the machines show this frame, one list per map source; `null` where nothing changed since
 * the last frame. Re-sending a worked strip makes MapLibre re-tile it, so the strips are sent a few
 * times a second at most; `tips` is the rest of each strip, on to its machine, drawn every frame.
 */
export interface MachineFrame {
  entities: Feature<Point>[];
  work: Feature<LineString>[] | null;
  tips: StripTip[];
  markers: Feature<Point>[] | null;
}

/** Where water or feed is delivered on a field: beside its first trough, or null to use the field's middle. */
function deliverySpot(farm: Farm, fieldId: string): [number, number] | null {
  const b = farm.buildings.find((x) => x.fieldId === fieldId && BUILDINGS[x.type].kind === 'water');
  // A few metres off, so the tractor doesn't stand on the trough.
  return b ? [b.lon + 0.00006, b.lat + 0.00003] : null;
}

/**
 * Draws each job by its `jobPhase`: a waiting badge while queued, the machine along the road
 * route while driving, the field route while working, then home again along the way it came.
 */
export class Machines {
  /** Worked line per job, grown in place so long routes aren't copied every frame; `sent` route points of it are in the work source. */
  private workLines = new Map<string, { path: FieldPath; count: number; coords: [number, number][]; sent: number }>();
  /** When the work source was last sent (real ms). */
  private workSentAt = 0;
  /** Each job's road trip, kept after the job ends so the machines can drive home. */
  private trips = new Map<string, Trip>();
  /** What the work and markers sources last got, so unchanged lists aren't sent again. */
  private workKey = '';
  private markersKey = '';

  constructor(private dispatch: Dispatch) {}

  /** Where every machine of `farm` (this browser's) is at fraction `fracHour` of the current game hour. */
  step(w: World, farm: Farm, fracHour: number): MachineFrame {
    const entities: Feature<Point>[] = [];
    const work: Feature<LineString>[] = [];
    const tips: StripTip[] = [];
    const strips: { id: string; kind: string; pos: [number, number]; color: string; width: number }[] = [];
    const markers: Feature<Point>[] = [];
    let workKey = '', markersKey = '';
    for (const id of this.workLines.keys()) if (!farm.jobs[id]) this.workLines.delete(id);
    const now = w.hour + fracHour;
    const machine = (icon: string, contractor: boolean, pos: [number, number], bearing: number, jobId: string, home = false) =>
      entities.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: pos },
        properties: { icon, bearing, k: assetMetresPerPx(icon), z: 10, pick: 'machine', jobId, contractor, home },
      });
    for (const job of Object.values(farm.jobs)) {
      // Water and feed are carted to a trough (or the field's middle), not worked in lanes.
      const delivery = isDelivery(job.kind);
      const p = delivery ? null : this.dispatch.workPath(job.fieldId, farm, job.width);
      const spot = delivery ? deliverySpot(farm, job.fieldId) ?? this.dispatch.fieldMarker(job.fieldId, farm) : null;
      if (!p && !spot) continue;
      const icon = jobAsset(farm, job);
      const route = job.from ? this.dispatch.route(job.from, job.fieldId, farm) : null;
      const phase = jobPhase(w, job, fracHour);
      const roadHours = Math.max(0, job.travelTotal - TRAVEL.setupHours);
      this.updateTrip(job.id, route, roadHours, icon, job.contractor, phase.kind === 'returning' ? now - phase.hours : null);
      if (phase.kind === 'queued') {
        const at = this.dispatch.fieldMarker(job.fieldId, farm);
        if (at) markers.push({ type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: { icon: 'mk-waiting', pick: 'waiting', jobId: job.id } });
        markersKey += `${job.id},`;
        continue;
      }
      if (phase.kind === 'driving') {
        if (route) {
          const r = pathPoint(route, phase.t);
          machine(icon, job.contractor, r.pos, r.bearing, job.id);
        }
        continue;
      }
      if (!p) {
        // Parked by the trough while the water or feed goes in.
        if (phase.kind === 'working' || !route) machine(icon, job.contractor, spot!, 0, job.id);
        continue;
      }
      const t = phase.kind === 'working' ? phase.t : 1;
      const { index, pos, bearing } = pathPoint(p, t);
      this.workLine(job.id, p, index);
      strips.push({ id: job.id, kind: job.kind, pos, color: WORK_COLOR[job.kind], width: p.spacing * 1.05 });
      if (phase.kind === 'working' || !route) machine(icon, job.contractor, pos, bearing, job.id);
    }
    // Finished jobs: the machines drive home along the way they came, then disappear into the yard or shed.
    for (const [id, trip] of this.trips) {
      if (!trip.route || trip.hours <= 0) {
        if (!farm.jobs[id]) this.trips.delete(id);
        continue;
      }
      if (trip.finishedAt === null) {
        if (farm.jobs[id]) continue;
        trip.finishedAt = now; // finished between frames, e.g. at high speed
      }
      const home = (now - trip.finishedAt) / trip.hours;
      if (home < 0 || home >= 1) {
        if (!farm.jobs[id]) this.trips.delete(id);
        continue;
      }
      const r = pathPoint(trip.route, 1 - home);
      machine(trip.icon, trip.contractor, r.pos, r.bearing + 180, id, true);
    }
    // The worked strips: re-sent when a job starts or ends, else a few times a second while machines pass route points.
    let behind = 0;
    for (const s of strips) {
      const l = this.workLines.get(s.id)!;
      behind = Math.max(behind, l.count - l.sent);
      workKey += `${s.id}:${s.kind},`;
    }
    const clock = performance.now();
    const workChanged = workKey !== this.workKey || behind > MAX_TIP_POINTS || (behind > 0 && clock - this.workSentAt >= WORK_RESEND_MS);
    if (workChanged) this.workSentAt = clock;
    for (const s of strips) {
      const l = this.workLines.get(s.id)!;
      if (workChanged) l.sent = l.count;
      // The strip's width in metres; the layer scales it with the zoom.
      if (workChanged && l.sent >= 2) work.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.coords.slice(0, l.sent) }, properties: { color: s.color, w: s.width } });
      if (l.count) tips.push({ coords: [...l.coords.slice(Math.max(0, l.sent - 1), l.count), s.pos], w: s.width, color: s.color });
    }
    const markersChanged = markersKey !== this.markersKey;
    this.workKey = workKey;
    this.markersKey = markersKey;
    return { entities, work: workChanged ? work : null, tips, markers: markersChanged ? markers : null };
  }

  /** Keep the job's trip up to date, reusing its record. */
  private updateTrip(id: string, route: Polyline | null, hours: number, icon: string, contractor: boolean, finishedAt: number | null) {
    const t = this.trips.get(id);
    if (!t) return void this.trips.set(id, { route, hours, icon, contractor, finishedAt });
    t.route = route;
    t.hours = hours;
    t.icon = icon;
    t.contractor = contractor;
    t.finishedAt = finishedAt;
  }

  /** Part of the paused-frame key: what the machines depend on besides the clock. */
  stillKey(farm: Farm): string {
    return Object.values(farm.jobs).map((j) => `${j.id}:${j.progress}:${j.travelH}`).join(',') + `|${this.trips.size}`;
  }

  /** Forget every route in progress. */
  clear() {
    this.workLines.clear();
    this.trips.clear();
    this.workKey = this.markersKey = '';
  }

  /** Grow the job's worked route to its route points up to `index`; it starts afresh (and is re-sent) if the route changed. */
  private workLine(jobId: string, path: FieldPath, index: number) {
    let w = this.workLines.get(jobId);
    if (!w || w.path !== path || w.count > index) {
      w = { path, count: 0, coords: [], sent: 0 };
      this.workLines.set(jobId, w);
      this.workKey = '';
    }
    while (w.count < index) w.coords.push(path.coords[w.count++]);
  }
}
