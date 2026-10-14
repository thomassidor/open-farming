// The asset registry: every image the game shows on the map or in the UI, by id.
//
// Each asset is drawn procedurally, but any of them can be swapped for an image file:
// drop `src/assets/files/<id>.png` (or .webp, .svg, .jpg) in and it is used everywhere
// that asset appears, at the asset's size. See src/assets/files/README.md.
import { BUILDINGS, MACHINES, implementFor, type BuildingType, type CropId, type MachineType, type Species } from '../sim/data';
import type { Farm, Job } from '../sim/state';
import type { FieldSignKind } from '../sim/advice';
import { allPatternIds, cropPatternId, directedPattern, drawPattern, hasRows, PATTERN_DIRS, PATTERN_PX } from './crops';
import { cobbles, driveGravel, gravel, roof } from './buildings';
import { beefCow, beehive, dairyCow, goat, hen, pig, sheep } from './animals';
import { markerAnimals, markerCare, markerFertilise, markerHarvest, markerMow, markerPlough, markerSow, markerWaiting, markerYard } from './markers';
import { snow } from './snow';
import { DINGHIES, dinghy, fish, splash } from './boats';
import { BUS_BODY, CAR_BODIES, HIRE_COLOUR, HIRE_HARVESTER_COLOUR, LORRY_COLOURS, OWN_COLOUR, OWN_HARVESTER_COLOUR, VAN_BODIES } from './palette';
import { IMPLEMENTS, TRAFFIC_PX_PER_M, VEHICLE_PX_PER_M, articulated, bus, car, combine, forageHarvester, lorry, milkTanker, rig, tractor, van, vehicleGlow, type ImplementType } from './vehicles';
import type { Ctx, Shape } from './draw';
import logoUrl from './logo.svg?url';

export { patternId, cropPatternId, directedPattern, patternDir } from './crops';
export { BUILDING_PX_PER_M } from './buildings';
export { CAR_GLOW } from './vehicles';
export * from './palette';
export { mix } from './draw';

export type AssetGroup = 'texture' | 'vehicle' | 'implement' | 'animal' | 'building' | 'marker' | 'effect';

export interface AssetDef {
  id: string;
  group: AssetGroup;
  /** Size in CSS px as drawn. Image file overrides are drawn at this size too. */
  w: number;
  h: number;
  /** Real length (north–south) in metres, for sprites that keep their true size on the map. */
  metres?: number;
  draw(g: Ctx): void;
}

/** The game's logo (`logo.svg`, also the favicon), for `<img>`. A file, not a drawn asset: it is never on the map. */
export const LOGO_URL: string = logoUrl;

/** Map images are rasterised at this pixel ratio. */
export const MAP_PIXEL_RATIO = 2;

const ASSETS = new Map<string, AssetDef>();

function add(id: string, group: AssetGroup, shape: Shape, metres?: number) {
  ASSETS.set(id, { id, group, w: shape.w, h: shape.h, metres, draw: shape.draw });
}

const vehicleMetres = (s: Shape) => s.h / VEHICLE_PX_PER_M;
type Owner = 'own' | 'hire';
type TractorSize = 'small' | 'large';
const OWNERS: Owner[] = ['own', 'hire'];
const SIZES: TractorSize[] = ['small', 'large'];
const BODY: Record<Owner, string> = { own: OWN_COLOUR, hire: HIRE_COLOUR };

for (const id of allPatternIds()) add(id, 'texture', { w: PATTERN_PX, h: PATTERN_PX, draw: (g) => void drawPattern(g, id) });

for (const o of OWNERS) {
  for (const size of SIZES) {
    const t = tractor(BODY[o], size === 'large');
    add(`tractor-${size}-${o}`, 'vehicle', t, vehicleMetres(t));
    for (const [type, impl] of Object.entries(IMPLEMENTS)) {
      const r = rig(t, impl);
      add(`rig-${o}-${size}-${type}`, 'vehicle', r, vehicleMetres(r));
    }
  }
}
add('combine-own', 'vehicle', combine(OWN_HARVESTER_COLOUR), 9);
add('combine-hire', 'vehicle', combine(HIRE_HARVESTER_COLOUR), 9);
add('forager-own', 'vehicle', forageHarvester(OWN_HARVESTER_COLOUR), 8);
add('forager-hire', 'vehicle', forageHarvester(HIRE_HARVESTER_COLOUR), 8);
for (const [type, impl] of Object.entries(IMPLEMENTS)) add(`impl-${type}`, 'implement', impl, vehicleMetres(impl));

// Road traffic, all drawn at `TRAFFIC_PX_PER_M` (the traffic layer sizes them alike), with a night glow for each length.
export type RoadVehicle = 'car' | 'van' | 'lorry' | 'articulated' | 'tanker' | 'bus';
/** Each kind of road vehicle's sprites (one is picked per vehicle) and its night glow. */
export const ROAD_VEHICLES = {} as Record<RoadVehicle, { icons: string[]; glow: string }>;
function roadVehicle(kind: RoadVehicle, shapes: Shape[]) {
  const icons = shapes.map((sh, i) => {
    add(`${kind}-${i}`, 'vehicle', sh);
    return `${kind}-${i}`;
  });
  const lengthM = shapes[0].h / TRAFFIC_PX_PER_M;
  const glow = kind === 'car' ? 'car-glow' : `${kind}-glow`;
  add(glow, 'effect', vehicleGlow(lengthM));
  ROAD_VEHICLES[kind] = { icons, glow };
}
roadVehicle('car', CAR_BODIES.map(car));
roadVehicle('van', VAN_BODIES.map(van));
roadVehicle('lorry', LORRY_COLOURS.map(([c, b]) => lorry(c, b)));
roadVehicle('articulated', LORRY_COLOURS.map(([c, t]) => articulated(c, t)));
roadVehicle('tanker', [milkTanker('#f1f1ee'), milkTanker('#2d5d9f')]);
roadVehicle('bus', [bus(BUS_BODY)]);

// Dinghies on the bay, true size, one picked per boat.
export const DINGHY_ICONS = DINGHIES.map((d, i) => {
  add(`dinghy-${i}`, 'vehicle', dinghy(d), 4.5);
  return `dinghy-${i}`;
});
// A fish leaping (larger than life, so it can be caught) and the rings where it went in.
add('fish', 'effect', fish, 1.6);
add('splash', 'effect', splash, 1.8);

add('cow', 'animal', dairyCow, 2.4);
add('beef', 'animal', beefCow, 2.4);
add('sheep', 'animal', sheep, 1.4);
add('pig', 'animal', pig, 1.5);
add('hen', 'animal', hen, 0.45);
add('goat', 'animal', goat, 1.3);
// Drawn larger than life (a hive is about half a metre), so an apiary reads on the aerial map.
add('bees', 'animal', beehive, 1.6);

for (const t of Object.keys(BUILDINGS) as BuildingType[]) add(`bld-${t}`, 'building', roof(t), BUILDINGS[t].size[1]);
add('p-gravel', 'texture', gravel);
add('p-cobbles', 'texture', cobbles);
add('drive-gravel', 'texture', driveGravel);
add('snow-cover', 'texture', snow);

add('mk-waiting', 'marker', markerWaiting);
add('mk-yard', 'marker', markerYard);
add('mk-harvest', 'marker', markerHarvest);
add('mk-sow', 'marker', markerSow);
add('mk-mow', 'marker', markerMow);
add('mk-plough', 'marker', markerPlough);
add('mk-care', 'marker', markerCare);
add('mk-fertilise', 'marker', markerFertilise);
add('mk-animals', 'marker', markerAnimals);

// ---------------- lookups: which asset stands for what ----------------

/** Every registered asset. */
export function allAssets(): AssetDef[] {
  return [...ASSETS.values()];
}

export function asset(id: string): AssetDef | undefined {
  return ASSETS.get(id);
}

/** Metres per CSS px of a true-size sprite, for zoom scaling on the map. */
export function assetMetresPerPx(id: string): number {
  const a = ASSETS.get(id);
  return a?.metres ? a.metres / a.h : 0;
}

/** The picture of a machine you can buy or own. */
export function machineAsset(type: MachineType): string {
  if (type === 'tractorSmall') return 'tractor-small-own';
  if (type === 'tractorLarge') return 'tractor-large-own';
  if (type === 'combine') return 'combine-own';
  if (type === 'forageHarvester') return 'forager-own';
  return `impl-${type}`;
}

export const animalAsset = (sp: Species) => sp;
/** The map sign for what a field needs (`fieldSigns` in sim/advice). */
export const signAsset = (kind: FieldSignKind) => `mk-${kind}`;
export const buildingAsset = (t: BuildingType) => `bld-${t}`;
export const cropAsset = (crop: CropId) => cropPatternId(crop);

/**
 * The machines working a job, as one sprite: a combine, or a tractor with the implement hitched on.
 * Contractors bring large tractors; your own job uses a large one if it has it.
 */
export function jobAsset(farm: Pick<Farm, 'machines'>, job: Job): string {
  const owner: Owner = job.contractor ? 'hire' : 'own';
  const impl = implementFor(job.kind, job.crop ?? undefined);
  if (impl === 'forageHarvester') return `forager-${owner}`;
  if (MACHINES[impl].sprite === 'combine') return `combine-${owner}`;
  const large = job.contractor || job.machineIds.some((id) => farm.machines.find((m) => m.id === id)?.type === 'tractorLarge');
  return `rig-${owner}-${large ? 'large' : 'small'}-${impl as ImplementType}`;
}

// ---------------- rendering ----------------

const FILES = import.meta.glob('./files/*.{png,webp,svg,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const overrides = new Map<string, HTMLImageElement>();

/**
 * Load the image files that replace procedural assets. Call once before the map or UI draws,
 * so every image is ready when the map registers them up front.
 */
export async function loadAssetFiles(): Promise<void> {
  await Promise.all(
    Object.entries(FILES).map(async ([path, url]) => {
      const id = path.replace(/^.*\//, '').replace(/\.[a-z]+$/, '');
      if (!ASSETS.has(id)) {
        console.warn(`[assets] ${path} doesn't match any asset id; ignored.`);
        return;
      }
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
        overrides.set(id, img);
      } catch {
        console.warn(`[assets] couldn't load ${path}; using the drawn version.`);
      }
    }),
  );
}

/** Split a map image id into its asset and row direction: `p-grow-oats-3@2` → `['p-grow-oats-3', 2]`. */
function splitDir(id: string): [string, number] {
  const i = id.indexOf('@');
  return i < 0 ? [id, 0] : [id.slice(0, i), Number(id.slice(i + 1))];
}

/**
 * Draw asset `id` onto a new canvas at `pixelRatio` device px per CSS px. Textures with rows can
 * be asked for in another direction (`directedPattern`); an override file is used unrotated.
 * Pass `readBack` when the pixels will be read with `getImageData`.
 */
export function renderAsset(id: string, pixelRatio: number, readBack = false): HTMLCanvasElement {
  const [base, dir] = splitDir(id);
  const a = ASSETS.get(base);
  if (!a) throw new Error(`Unknown asset ${id}`);
  const c = document.createElement('canvas');
  c.width = Math.round(a.w * pixelRatio);
  c.height = Math.round(a.h * pixelRatio);
  // Canvases whose pixels are read back stay in memory: reading a GPU canvas costs ~15 ms each.
  const g = c.getContext('2d', { willReadFrequently: readBack })!;
  g.scale(pixelRatio, pixelRatio);
  drawAsset(g, a, base, dir);
  return c;
}

/** Draw an asset at the context's origin, in CSS px: its override file, a turned texture, or its drawing. */
function drawAsset(g: Ctx, a: AssetDef, base: string, dir: number) {
  const file = overrides.get(base);
  if (file) g.drawImage(file, 0, 0, a.w, a.h);
  else if (dir) drawPattern(g, base, dir);
  else a.draw(g);
}

/** Pixels of an image for `map.addImage(id, img, { pixelRatio: MAP_PIXEL_RATIO })`. */
export type MapImage = { width: number; height: number; data: Uint8ClampedArray };

/** Pixels of asset `id` for `map.addImage(id, img, { pixelRatio: MAP_PIXEL_RATIO })`. */
export function mapImage(id: string): MapImage {
  const c = renderAsset(id, MAP_PIXEL_RATIO, true);
  return { width: c.width, height: c.height, data: c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data };
}

/**
 * Draw asset `id` at MAP_PIXEL_RATIO on an `OffscreenCanvas` (in a worker, see `imageWorker.ts`).
 * Override files aren't available there; `mapImagesReady` draws on the page when there are any.
 */
export function offscreenImage(id: string): MapImage {
  const [base, dir] = splitDir(id);
  const a = ASSETS.get(base);
  if (!a) throw new Error(`Unknown asset ${id}`);
  const c = new OffscreenCanvas(Math.round(a.w * MAP_PIXEL_RATIO), Math.round(a.h * MAP_PIXEL_RATIO));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.scale(MAP_PIXEL_RATIO, MAP_PIXEL_RATIO);
  drawAsset(g as unknown as Ctx, a, base, dir);
  return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
}

let ready: Promise<Map<string, MapImage>> | null = null;

/**
 * Every map image (`mapAssetIds`), drawn once per page. Drawing them all takes over a second, so
 * they are drawn in a worker, started as the app loads, while the start screen and the region
 * load; the map waits for them before adding its layers. Without OffscreenCanvas, or with image
 * files overriding drawn assets, they are drawn here instead.
 */
export function mapImagesReady(): Promise<Map<string, MapImage>> {
  ready ??= drawMapImages();
  return ready;
}

function onPage(ids: string[]): Map<string, MapImage> {
  return new Map(ids.map((id) => [id, mapImage(id)]));
}

function drawMapImages(): Promise<Map<string, MapImage>> {
  const ids = mapAssetIds();
  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined' || overrides.size) return Promise.resolve(onPage(ids));
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./imageWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      return resolve(onPage(ids));
    }
    const fallBack = () => {
      worker.terminate();
      resolve(onPage(ids));
    };
    worker.onerror = fallBack;
    worker.onmessage = (e: MessageEvent<{ images: [string, number, number, ArrayBuffer][] } | { error: string }>) => {
      if ('error' in e.data) {
        console.warn(`[assets] drawing map images in a worker failed (${e.data.error}); drawing them here.`);
        return fallBack();
      }
      worker.terminate();
      resolve(new Map(e.data.images.map(([id, width, height, buf]) => [id, { width, height, data: new Uint8ClampedArray(buf) }])));
    };
    worker.postMessage({ ids });
  });
}

/** Ids of every image the map shows, textures in every row direction; all registered up front in `MapView.setup()`. */
export function mapAssetIds(): string[] {
  const ids: string[] = [];
  for (const a of ASSETS.values()) {
    if (a.group === 'implement') continue;
    ids.push(a.id);
    if (a.group === 'texture' && hasRows(a.id)) for (let d = 1; d < PATTERN_DIRS; d++) ids.push(directedPattern(a.id, d));
  }
  return ids;
}

const urls = new Map<string, string>();

/** A data URL of asset `id` for `<img>`, drawn sharply for high-density screens and cached. */
export function assetUrl(id: string): string {
  let u = urls.get(id);
  if (!u) {
    u = renderAsset(id, 3).toDataURL();
    urls.set(id, u);
  }
  return u;
}

/** The asset's size in CSS px. */
export function assetSize(id: string): { w: number; h: number } {
  const a = ASSETS.get(id);
  return a ? { w: a.w, h: a.h } : { w: 0, h: 0 };
}

