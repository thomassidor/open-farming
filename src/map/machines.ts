// Field machines on the map: waiting badges, the drive out along the roads, the work route
// across the field with the strip worked so far, and the drive home. Visual only.
import type { Feature, LineString, Point } from 'geojson';
import { jobPhase } from '../sim/work';
import type { Farm, World } from '../sim/state';
import { pathPoint, type FieldPath } from '../geo/fieldLanes';
import type { Dispatch } from '../geo/dispatch';
import type { Polyline } from '../geo/roads';
import { WORK_COLOR, assetMetresPerPx, jobAsset } from '../assets';

/** A job's road trip, from its yard or shed to the field. */
interface Trip {
  route: Polyline | null;
  /** Game hours the drive takes each way. */
  hours: number;
  icon: string;
  contractor: boolean;
  /** Game time the work was finished; the drive home starts then. */
  finishedAt: number | null;
}

/** What the machines show this frame, one list per map source; `null` where nothing changed since the last frame. */
export interface MachineFrame {
  entities: Feature<Point>[];
  work: Feature<LineString>[] | null;
  markers: Feature<Point>[] | null;
}

/**
 * Draws each job by its `jobPhase`: a waiting badge while queued, the machine along the road
 * route while driving, the field route while working, then home again along the way it came.
 */
export class Machines {
  /** Worked line per job, grown in place so long routes aren't copied every frame. */
  private workLines = new Map<string, { path: FieldPath; count: number; coords: [number, number][] }>();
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
      const p = this.dispatch.fieldPath(job.fieldId, farm);
      if (!p) continue;
      const icon = jobAsset(farm, job);
      const route = job.from ? this.dispatch.route(job.from, job.fieldId, farm) : null;
      const phase = jobPhase(w, job, fracHour);
      this.updateTrip(job.id, route, job.travelTotal, icon, job.contractor, phase.kind === 'returning' ? now - phase.hours : null);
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
      const t = phase.kind === 'working' ? phase.t : 1;
      const { index, pos, bearing } = pathPoint(p, t);
      const done = this.workLine(job.id, p, index, pos);
      if (done.length >= 2) {
        work.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: done },
          // The strip's width in metres; the layer scales it with the zoom.
          properties: { color: WORK_COLOR[job.kind], w: p.spacing * 1.05 },
        });
        workKey += `${job.id}:${job.kind}:${done.length}:${pos[0]},${pos[1]};`;
      }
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
    const workChanged = workKey !== this.workKey, markersChanged = markersKey !== this.markersKey;
    this.workKey = workKey;
    this.markersKey = markersKey;
    return { entities, work: workChanged ? work : null, markers: markersChanged ? markers : null };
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

  /** The worked route of a job up to route point `index`, ending at the machine. */
  private workLine(jobId: string, path: FieldPath, index: number, pos: [number, number]): [number, number][] {
    let w = this.workLines.get(jobId);
    if (!w || w.path !== path || w.count > index) {
      w = { path, count: 0, coords: [] };
      this.workLines.set(jobId, w);
    } else w.coords.pop(); // the machine's previous position
    while (w.count < index) w.coords.push(path.coords[w.count++]);
    w.coords.push(pos);
    return w.coords;
  }
}
