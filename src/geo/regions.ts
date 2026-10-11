export interface RegionDef {
  id: string;
  name: string;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
  center: [number, number];
}

export const REGIONS: Record<string, RegionDef> = {
  'kirke-hyllinge': {
    id: 'kirke-hyllinge',
    name: 'Kirke Hyllinge',
    bbox: [11.84, 55.682, 11.92, 55.727],
    center: [11.88, 55.705],
  },
  // Each box is about 5 × 5 km; coastal villages sit near an edge so the box covers farmland, not sea.
  jyllinge: {
    id: 'jyllinge',
    name: 'Jyllinge',
    bbox: [12.1, 55.7275, 12.18, 55.7725],
    center: [12.14, 55.75],
  },
  'toroe-huse': {
    id: 'toroe-huse',
    name: 'Torø Huse',
    bbox: [9.885, 55.2325, 9.965, 55.2775],
    center: [9.925, 55.255],
  },
  'morup-moelle': {
    id: 'morup-moelle',
    name: 'Morup Mølle',
    bbox: [8.315, 56.7975, 8.395, 56.8425],
    center: [8.355, 56.82],
  },
  oesterlars: {
    id: 'oesterlars',
    name: 'Østerlars',
    bbox: [14.927, 55.142, 15.007, 55.187],
    center: [14.967, 55.1645],
  },
};

export const DEFAULT_REGION = 'kirke-hyllinge';
