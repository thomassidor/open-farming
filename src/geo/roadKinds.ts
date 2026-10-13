// Road classes, shared by the region baker (scripts/fetch-region.ts), machine routing,
// traffic and the map, so what counts as a road can't drift between them.

export type RoadKind = 'major' | 'minor' | 'track' | 'path';

/** OSM `highway` values for each kind; anything else is a `path`. */
const HIGHWAYS: Record<Exclude<RoadKind, 'path'>, readonly string[]> = {
  major: ['motorway', 'trunk', 'primary', 'secondary'],
  minor: ['tertiary', 'unclassified', 'residential', 'living_street'],
  track: ['track', 'service'],
};

/** The kind of road an OSM `highway` tag stands for. */
export function roadKind(highway: string): RoadKind {
  for (const kind of ['major', 'minor', 'track'] as const) if (HIGHWAYS[kind].includes(highway)) return kind;
  return 'path';
}

/**
 * About half the width of the tarmac or gravel of each kind of road (metres), as it shows on the
 * aerial imagery: where a driveway meets the road's edge rather than its centreline.
 */
export const ROAD_HALF_WIDTH_M: Record<RoadKind, number> = { major: 4, minor: 3, track: 1.5, path: 1 };

/** Public roads: cars drive them, street lamps line them and the map draws them. */
export const PUBLIC_ROADS = ['major', 'minor'] as const;
export type PublicRoad = (typeof PUBLIC_ROADS)[number];

/** Roads farm machines use: public roads plus farm tracks; footpaths are left out. */
export const DRIVABLE = ['major', 'minor', 'track'] as const;

/** True for `major` and `minor` roads. */
export function isPublicRoad(kind: string): kind is PublicRoad {
  return (PUBLIC_ROADS as readonly string[]).includes(kind);
}
