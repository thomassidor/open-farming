# Real-world data

The game loads one static file per region. Nothing is fetched from public APIs while you play, apart from imagery tiles.

```
public/data/regions/<region-id>.json   (0.5–2.0 MB)
```

## Regions

Each region is round: a circle of `radiusM` around its `center`, usually `REGION_RADIUS_M` (3.45 km, about 37 km², 50% more land than the 5 × 5 km boxes the game started with). A field belongs to the region when a point inside it lies in the circle, and then it keeps its whole shape, so border fields reach up to a few hundred metres past the edge. On the map the land beyond is dimmed ([map-rendering.md](map-rendering.md#layer-order-bottom-to-top)).

| Id | Place | Fields | Notes |
|---|---|---|---|
| `toroe-huse` | Torø Huse (Thorøhuse), south of Assens, Funen | 291 | The default. The centre is near the coast, so about a sixth of the circle is sea; it includes the south of Assens. The most buildings for its size (about 6,500). |
| `eskebjerg` | Eskebjerg, near Kalundborg, Zealand | 659 | A larger circle (4.5 km, about 64 km²), centred just west of the village so a tenth of it is Sejerø Bugt. The largest file (2.0 MB). |
| `noerre-rubjerg` | Nørre Rubjerg, near Lønstrup, North Jutland | 604 | Reaches the North Sea coast by Rubjerg Knude in the north-west: about a tenth sea. |
| `hejsager` | Hejsager, near Haderslev, South Jutland | 385 | West of the village, away from the Little Belt; a little sea in the south-east. |
| `roloekke` | Roløkke, north of Nakskov, Lolland | 347 | The smallest file (0.5 MB): few buildings. A little sea in the north-west. |
| `oesterlars` | Østerlars, Bornholm | 459 | |

The start screen offers every region in `REGIONS`, and the browser remembers the last choice (`open-farming:region` in `localStorage`). A save keeps its `regionId`. Loading one from another region rebuilds the map for that region first (`store.openGame`). The day/night cycle uses each region's longitude, so sunset on Bornholm is about 20 minutes earlier than in South Jutland.

## Format (`RegionData` in `geo/region.ts`)

| Key | Content |
|---|---|
| `id`, `name`, `center`, `radiusM`, `attribution`, `generated` | Metadata |
| `bbox` `[w,s,e,n]` | Around everything kept: the circle and the border fields that reach past it. The map's bounds use it. Roads and buildings reach about 600 m past the circle, beyond the bbox, so traffic, lamps and the building-density grid work from the extent of that data instead. |
| `fields` | `FeatureCollection<Polygon, { id: 'f<n>', ha, soil, realCrop }>`. The feature `id` is the number `n`, which MapLibre feature-state needs (`numericId('f12') === 12`). |
| `roads` | `FeatureCollection<LineString, { kind: 'major'\|'minor'\|'track'\|'path', name }>` |
| `buildings` | `[firstLon, firstLat, centreLon, centreLat, areaM2][]` (`bakeBuildings` in `geo/region.ts`): where each outline starts (the building-density grid counts that point), its centre and its floor area at the region's centre latitude. Outlines are never drawn, so the bake doesn't keep them; this made the files about half the size (Jyllinge, a region since removed, went from 6.5 to 2.9 MB). `regionFromData` turns them into `RegionBuilding`s, and still reads older files that hold outlines. |
| `water`, `woods` | `FeatureCollection<Polygon>`. `water` (OSM `natural=water`) gives fields their natural water for animals (`geo/region.fieldHasWater`, worked out per field when asked and cached). |
| `sea` (optional) | The sea, as a grid (`SeaFile` in `geo/sea.ts`): `cellM` (25 m) cells from the `origin` `[west, north]`, `cols` × `rows`, run-length encoded row by row from the north as alternating land and sea runs, starting with land. Missing where there is no sea. `regionFromData` decodes it into `Region.sea` (`SeaMask`), for the boats, the fish and `ApplyContext.hasSea`. A few KB. |

For Torø Huse that's 291 fields (22 with holes), 2,139 roads and 6,528 buildings.

## Sources

| Data | Source | Licence and notes |
|---|---|---|
| Field polygons | Landbrugsstyrelsen "Marker" (`Marker:Marker_2026`, open WFS at geodata.fvm.dk) | Open data. **Owner identifiers (CVR and journal numbers) are dropped** while baking. Only geometry, area and the declared crop name (`realCrop`, shown as flavour text) are kept. The service answers in Latin-1, so the script decodes it as UTF-8 and falls back to windows-1252 (otherwise "Vårbyg" breaks). |
| Roads, buildings, water, woods, coastline | © OpenStreetMap contributors via the Overpass API | ODbL. Keep the attribution visible on the map. |
| Soil quality | Generated: `0.45 + 0.55 × valueNoise(x, y)`, seeded | Not real soil data. |
| Imagery | Dataforsyningen orthophoto, or Esri World Imagery | Loaded live as tiles. See [map-rendering.md](map-rendering.md#imagery-providers-mapimageryprovidersts). |

## Baking a region (`scripts/fetch-region.ts`)
```bash
npm run fetch-region -- toroe-huse
```
1. Read the region definition from `src/geo/regions.ts` (`center`, `radiusM`).
2. Fetch the fields from the WFS within the circle's square (`circleBbox`); the service returns whole fields. Simplify each polygon (tolerance 8e-6°, high quality), drop anything under 0.3 ha, keep it whole if its `turf.pointOnFeature` lies in the circle (`insideCircle`), and round coordinates to 1e-7. Fields are never cut.
3. Fetch OSM ways from Overpass within the square grown by `OSM_MARGIN_M` (600 m), keep the ways that reach the circle grown by the same margin (so roads run along the outer edge of border fields), and sort them into buildings, water, woods and roads. Road kinds (`roadKind()` in `src/geo/roadKinds.ts`, which also defines `PUBLIC_ROADS` and `DRIVABLE` for traffic, lamps and machine routing):
   - `major`: motorway, trunk, primary and secondary.
   - `minor`: tertiary, unclassified, residential and living street.
   - `track`: track and service.
   - `path`: everything else.
4. Bake the sea (`fetchSea` in `scripts/sea.ts`, below).
5. Write the JSON file, with `radiusM` and the `bbox` of the circle and the kept fields.

### The sea (`scripts/sea.ts`, `bakeSea` in `geo/sea.ts`)
```bash
npm run fetch-sea -- all        # or one region id
```
`fetch-sea` refreshes only the `sea` key of already baked files, so their fields (and saves) stay as they are; `fetch-region` bakes it too.

OpenStreetMap has no sea polygons: the sea is implied by `natural=coastline` ways, which run with the land on their left. Lakes and ponds are `natural=water`, never coastline, so they are never sea; fjords (Roskilde Fjord, Isefjord) are inside the coastline, so they are.
1. Fetch coastline ways from 4 km past the circle (`COAST_SEARCH_M`), so the nearest coastline to every cell is among them.
2. Lay a grid of 25 m cells over the circle's square grown by `SEA_MARGIN_M` (1.5 km, so the sea just past the play area is in).
3. Mark the cells the coastline passes through, and flood the rest four ways into stretches walled off by it.
4. Each stretch is sea when most of up to 15 of its cells lie to the right of their nearest coastline segment (`seaSide`; at a corner shared by segments, each has a say). Cells on the coastline count as land.
5. No coastline nearby, no sea. Overpass's main server often answers 504 to this; the script tries mirrors.

### Adding a new region
1. Add an entry to `REGIONS` in `src/geo/regions.ts` (with `radiusM: REGION_RADIUS_M`; larger areas mean larger files and more traffic and lights).
2. Run `npm run fetch-region -- <id>` and commit `public/data/regions/<id>.json`. Overpass sometimes answers 504 when busy; the script retries, so just run it again if it gives up.
3. That's it: the start screen lists it, and `geo/regions.test.ts` checks the baked file. For coastal places, move the centre inland so the circle covers farmland rather than sea.
4. Saves store their `regionId`; a save only makes sense in its own region. Don't rename a region id once saves exist. Re-baking a region renumbers its fields, so saves made on the old bake no longer fit it: bump `SAVE_VERSION` and `OLDEST_SAVE_VERSION` so the older saves are refused (see [development.md](development.md#change-the-save-format)).

## Privacy
Field geometry is public. Owner identifiers in the source data are **never** written to the region file. Keep it that way if you extend the script.
