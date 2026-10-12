# Real-world data

The game loads one static file per region. Nothing is fetched from public APIs while you play, apart from imagery tiles.

```
public/data/regions/<region-id>.json   (~2.5 MB for Kirke Hyllinge)
```

## Regions

| Id | Place | Fields | Notes |
|---|---|---|---|
| `kirke-hyllinge` | Kirke Hyllinge, Zealand | 360 | The original map and the default. |
| `jyllinge` | Jyllinge, by Roskilde Fjord | 303 | The box sits east of the town, over the farmland towards Gundsømagle. It still holds much of the town (about 10,000 buildings). |
| `toroe-huse` | Torø Huse (Thorøhuse), south of Assens, Funen | 208 | The box is shifted inland from the coast, so it includes the south of Assens. |
| `morup-moelle` | Morup Mølle, Thy | 456 | Many small fields, and few buildings. |
| `oesterlars` | Østerlars, Bornholm | 341 | |

The start screen offers every region in `REGIONS`, and the browser remembers the last choice (`open-farming:region` in `localStorage`). A save keeps its `regionId`. Loading one from another region rebuilds the map for that region first (`store.openGame`). The day/night cycle uses each region's longitude, so sunset on Bornholm is about 12 minutes earlier than in Thy.

## Format (`RegionData` in `geo/region.ts`)

| Key | Content |
|---|---|
| `id`, `name`, `bbox` `[w,s,e,n]`, `center`, `attribution`, `generated` | Metadata |
| `fields` | `FeatureCollection<Polygon, { id: 'f<n>', ha, soil, realCrop }>`. The feature `id` is the number `n`, which MapLibre feature-state needs (`numericId('f12') === 12`). |
| `roads` | `FeatureCollection<LineString, { kind: 'major'\|'minor'\|'track'\|'path', name }>` |
| `buildings`, `water`, `woods` | `FeatureCollection<Polygon>` |

For Kirke Hyllinge that's 360 fields (43 with holes), 1,685 roads and 6,681 buildings.

## Sources

| Data | Source | Licence and notes |
|---|---|---|
| Field polygons | Landbrugsstyrelsen "Marker" (`Marker:Marker_2026`, open WFS at geodata.fvm.dk) | Open data. **Owner identifiers (CVR and journal numbers) are dropped** while baking. Only geometry, area and the declared crop name (`realCrop`, shown as flavour text) are kept. The service answers in Latin-1, so the script decodes it as UTF-8 and falls back to windows-1252 (otherwise "Vårbyg" breaks). |
| Roads, buildings, water, woods | © OpenStreetMap contributors via the Overpass API | ODbL. Keep the attribution visible on the map. |
| Soil quality | Generated: `0.45 + 0.55 × valueNoise(x, y)`, seeded | Not real soil data. |
| Imagery | Dataforsyningen orthophoto, or Esri World Imagery | Loaded live as tiles. See [map-rendering.md](map-rendering.md#imagery-providers-mapimageryprovidersts). |

## Baking a region (`scripts/fetch-region.ts`)
```bash
npm run fetch-region -- kirke-hyllinge
```
1. Read the region definition from `src/geo/regions.ts` (`bbox`, `center`).
2. Fetch the fields from the WFS within the bbox, clip them to the bbox, simplify them (tolerance 8e-6°, high quality), drop anything under 0.3 ha, and round coordinates to 1e-7.
3. Fetch OSM ways from Overpass and sort them into buildings, water, woods and roads. Road kinds (`roadKind()` in `src/geo/roadKinds.ts`, which also defines `PUBLIC_ROADS` and `DRIVABLE` for traffic, lamps and machine routing):
   - `major`: motorway, trunk, primary and secondary.
   - `minor`: tertiary, unclassified, residential and living street.
   - `track`: track and service.
   - `path`: everything else.
4. Write the JSON file.

### Adding a new region
1. Add an entry to `REGIONS` in `src/geo/regions.ts` (keep the bbox around 5 × 5 km; larger areas mean larger files and more traffic and lights).
2. Run `npm run fetch-region -- <id>` and commit `public/data/regions/<id>.json`. Overpass sometimes answers 504 when busy; the script retries, so just run it again if it gives up.
3. That's it: the start screen lists it, and `geo/regions.test.ts` checks the baked file. For coastal places, shift the box inland so it covers farmland rather than sea.
4. Saves store their `regionId`; a save only makes sense in its own region. Don't rename a region id once saves exist.

## Privacy
Field geometry is public. Owner identifiers in the source data are **never** written to the region file. Keep it that way if you extend the script.
