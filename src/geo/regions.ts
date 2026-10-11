export interface RegionDef {
  id: string;
  name: string;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
  center: [number, number];
}

export const REGIONS: Record<string, RegionDef> = {
  'village-a': {
    id: 'village-a',
    name: 'Village A',
    bbox: [9.88, 55.237, 9.96, 55.282],
    center: [9.92, 55.26],
  },
  // Each box is about 5 × 5 km; coastal villages sit near an edge so the box covers farmland, not sea.
  village-b: {
    id: 'village-b',
    name: 'Village B',
    bbox: [10.14, 55.2825, 10.22, 55.3275],
    center: [10.18, 55.305],
  },
  'toroe-huse': {
    id: 'toroe-huse',
    name: 'Torø Huse',
    bbox: [9.885, 55.2325, 9.965, 55.2775],
    center: [9.925, 55.255],
  },
  'village-c': {
    id: 'village-c',
    name: 'Village C',
    bbox: [9.315, 56.2975, 9.395, 56.3425],
    center: [9.355, 56.32],
  },
  oesterlars: {
    id: 'oesterlars',
    name: 'Østerlars',
    bbox: [14.927, 55.142, 15.007, 55.187],
    center: [14.967, 55.1645],
  },
};

export const DEFAULT_REGION = 'village-a';
