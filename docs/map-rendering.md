# Map and rendering

All drawing goes through MapLibre GL. The game is 2D top-down: aerial imagery underneath, with GeoJSON layers and canvas-drawn sprites on top. What moves every frame (cars, machines, animals, the newest bit of a worked strip) and the night lights are drawn by small custom WebGL layers instead of GeoJSON sources (see [Moving things and lights](#moving-things-and-lights-custom-layers)).

## Modules (`src/map/`)
| File | What it does |
|---|---|
| `MapView.ts` | The MapLibre map. Registers images, adds the sources, keeps the farm GeoJSON in step (`syncFarm(s, me)`: this browser's farm in full and pickable, every other farm's fields outlined in its `colour` from `RIVAL_COLOURS`, neighbours 0–3 and other players from 4, with their buildings) and each `frame(s, me, …)` pushes the moving parts to their sources (this farm's machines and animals; other players' aren't drawn yet). `destroy()` removes its listeners and the map. |
| `TitleMap.ts` | The map behind the start screen: only the chosen place's aerial imagery, with no region data. `App` shows it until the region's fields are needed (`store.regionNeeded`: a game is opened, or a new farm goes to choose its home field), then builds the `MapView` underneath and drops it once the fields are in; meanwhile a "Loading the fields of …" badge sits on the map. |
| `layers.ts` | `addLayers()`: every layer with its paint and layout, bottom to top. |
| `scale.ts` | `mpp()` and `metresExpr()`: sizes in metres as zoom expressions, with boost presets. |
| `machines.ts` | `Machines`: waiting badges, machines on the road and on the field, worked strips, the drive home. |
| `animals.ts` | `Herds`: grazing animals. No MapLibre dependency; `step(herds, dt)` returns sprites. |
| `traffic.ts` | `Traffic`: ambient road traffic, the same way. |
| `boats.ts` | `Boats`: dinghies sailing on the region's sea, the same way. |
| `fish.ts` | `Fish`: fish leaping in the sea in view, which can be clicked to catch. |
| `night.ts` | Night shade, the lights' data and `setDarkness`. |
| `sprites.ts` | `SpriteAtlas`, `SpriteLayer` (cars with their night glow, machines and animals) and `StripLayer` (the newest stretch of each worked strip): custom WebGL layers. |
| `lights.ts` | `LightLayer`: house, farm and street lights, a custom WebGL layer. |
| `interaction.ts` | Hover, clicks, icon picking (`MapPick`) and the building placement preview. |
| `imagery/providers.ts` | Imagery sources. |

Only `MapView` and the layer modules touch MapLibre. `Machines`, `Herds` and `Traffic` keep purely visual state, and nothing in `src/map` writes to the game state.

## Scale: metres to pixels
MapLibre uses **512 px tiles**, so at zoom `z` and latitude `lat`:

```
mpp(z) = 78271.52 × cos(lat) / 2^z      // metres per CSS pixel
```

Anything that should keep its real size uses an `['interpolate', ['exponential', 2], ['zoom'], …]` expression built from `mpp` by `metresExpr(lat, metres, stops, minPx?)` in `map/scale.ts`. Because `mpp` halves each zoom level, base-2 interpolation between two stops is exact. `metres` can be a number or a data expression such as `['get', 'k']`; each stop multiplies it by a boost. Examples:
- **Building roofs:** `icon-size = (1 / BUILDING_PX_PER_M) / mpp(z)` between zoom 10 and 24. Exact, with no boost.
- **Animals and machines (`entities` sprite layer):** true size scaled by a "boost" at low zoom so they stay visible (`SPRITE_BOOST`): ×14 at z13, ×7 at z15, ×3 at z17, ×1.5 at z19, ×1 at z22.
- **Cars:** a milder boost (`CAR_BOOST`, ×8 at z13 down to ×1), so they read as traffic rather than blobs.
- **Night lights:** `LIGHT_BOOST`, a little larger when zoomed out, and at least 1 px.
- **Worked strips:** each strip carries its width in metres (`w`), and the layer's `line-width` scales it with the zoom, so strips aren't resent when you zoom.
- The custom layers (`sprites.ts`, `lights.ts`) work out the same sizes on the CPU or in their shader: `pxPerMetre(stops, lat, zoom)` interpolates the stops' pixel values exponentially, base 2, as MapLibre does.

## Layer order (bottom to top)

| Layer | Source | Notes |
|---|---|---|
| `bg` | n/a | Background colour shown while tiles load. |
| `imagery` | `imagery` (raster) | From the active provider. Replaced by `setImagery()`. Its saturation, hue, contrast and brightness follow the season (`season.ts`). |
| `season-wash`, `season-fields`, `season-woods`, `season-ice` | `season-wash`, `fields`, `woods`, `water` | The seasons: a pale wash, snow on the fields, tints on the woods and ice on the water (see below). Inserted before `outside`; hidden when unused. |
| `roads` | `roads` | Region roads (subtle). |
| `boats` | custom | Dinghies on the sea (`SpriteLayer`), under `outside`, so beyond the round map they are dimmed with the sea there. |
| `outside` | `outside` | The land beyond the round region, dimmed: a world polygon with the circle and its border fields cut out (`outsideMask`, `map/outside.ts`), so the dim never cuts a field. The circle is drawn in the same flat projection as `insideCircle`, and fields within 3 m of the edge also count as border fields, because the 96-gon's sides cut up to 1.9 m inside the radius. The mask is built once per region and cached. Opacity 0.35 in play, 0.6 while choosing a home field (`MapView.setPicking`). |
| `fields-hit` | `fields` | Near-invisible fill used for hover and click picking. Feature-state `hover`, `selected`, `owned`, `tenure`. |
| `farm-fill` | `farm` | Owned fields: `fill-pattern` from `directedPattern(patternId(field), dir)` (crop and stage texture, rows along the field). |
| `work` | `work` | The strip a machine has worked so far, up to the last route point sent (see below). |
| `work-tips` | custom | The rest of each strip, on to its machine (`StripLayer`). |
| `season-farm` | `farm` | Snow on the farms' own crops, the same as `season-fields`. |
| `fields-outline` | `fields` | Outline styled by feature-state (owned, leased, selected, hover). Other fields' edges are hidden unless the player turns on "Show every field's outline" in Settings (`fieldOutlines` in the store, per browser) or is still choosing a home; the loop sends it with `MapView.setFieldOutlines`, which swaps the opacity expression (`fieldOutlineOpacity`). |
| `hedges`, `hedges-crown` | `hedges` | Shelterbelts on any farm's fields: the field's outline drawn 2 m inside its edge (`insetOutline` in `geo/inset.ts`, a polygon buffer made once per field and cached in `MapView`; the module, with its geometry library, loads with the first hedge), a dark band with round bush dots on top, wider and darker as the hedge grows (`g`, in tenths so it redraws a few times a year). Width from `HEDGE.width` with `HEDGE_BOOST`. |
| `fences-casing`, `fences` | `farm` | Dashed fence line on fenced fields. |
| `yard-gravel` | `courtyards` | Each farmstead's gravel yard (`yardShape`: `yardOutline` kept within the field), in the `p-gravel` texture. |
| `driveways-verge`, `driveways` | `driveways` | Each farmhouse's driveway to the road (`geo/farmstead.driveway`): a soft darker verge under a `drive-gravel` line pattern (wheel tracks, a grass strip down the middle, grassy edges). |
| `courtyards` | `courtyards` | Every farmhouse's cobbled courtyard (`courtyardFootprint`), in the `p-cobbles` texture. |
| `buildings-shadow` | `farm-buildings` | Footprint polygons, offset to look like a shadow (not under troughs and ponds, which are too small or flat for a fixed-pixel offset). |
| `buildings` | `farm-building-roofs` | Symbol layer: rotated roof sprite `bld-<type>` at the building centre. |
| `night-shade`, `night-lights` | `night-shade`, custom | Night overlay and lights (see below). Inserted before `ghost`. |
| `ghost` | `ghost` | Building placement preview, green or red. A farmhouse shows its yard (faint), its courtyard, its wings when it is moved, each side kept for a wing (paler; green where one fits) and, in `ghost-drive`, the driveway it would get; the Build panel previews a wing's side here too (`MapView.previewWing`). |
| `traffic` | custom | Ambient cars, with their headlight and tail-light glow under them at night (`SpriteLayer`). |
| `yards` | `yards` | Contractor yard signs (`mk-yard`), screen-sized. |
| `entities` | custom | Machines (sort key z=10) and animals (z=1) (`SpriteLayer`). |
| `signs` | `signs` | Field signs (`mk-harvest`, `mk-care`, …): one per field, its most urgent need from `fieldSigns` (`sim/advice.ts`) among the groups turned on (`fieldSigns` in the store: all of them for players; development builds can choose in Settings, remembered per browser). The loop works them out when the game or the choice changes and `MapView.setFieldSigns` re-sends them only when they differ. A field with work ordered shows none. |
| `markers` | `markers` | "Work waiting" badges (`mk-waiting`) on fields whose job hasn't set off yet. |
| `fish` | custom | Leaping fish over their rings (`SpriteLayer`, two passes), on top of everything so a click finds them. |

Visual properties that change come from **feature-state** (cheap) or from rebuilding GeoJSON in `syncFarm` (only when `visualKey` changes, and then only the sources whose content changed: a crop growing re-sends `farm`, not the buildings; feature-state is set only where it differs). Each frame, `frame()` hands the cars, machines and animals to their sprite layers; `work` is re-sent only when a job starts or ends, or a few times a second while machines pass route points (`WORK_RESEND_MS`), and `markers` only when they changed. While paused, nothing is resent unless the game changed.

## Moving things and lights (custom layers)
A GeoJSON source is cut into tiles in MapLibre's worker, and every `setData` lays out every visible tile again; for icon layers each tile also gets its own icon atlas, copied, premultiplied and uploaded on the main thread. Re-sending the cars and animals every frame that way took most of the main thread (about 0.5 s of every second at Normal). So what moves every frame is drawn by custom layers that write one small vertex buffer a frame:
- **`SpriteLayer`** (`traffic`, `entities`): one rotated quad per sprite from `SpriteAtlas`, a single texture of every vehicle, animal and glow sprite drawn up front with the map. Vertices are world pixels from the view's centre, so float32 stays sharp at any zoom. Cars draw in two passes, the night glow under the car. Machines and animals can't be queried with `queryRenderedFeatures`, so `Interaction` asks the layer (`pickAt`), which remembers where it drew each sprite.
- **`StripLayer`** (`work-tips`): the newest stretch of each worked strip, a short polyline from the last route point in `work` to the machine, with mitred joins and the `work` layer's opacity.
- **`LightLayer`** (`night-lights`): house, farm and street lights as instanced quads drawn like MapLibre's blurred circles. The points are uploaded once (the farm's again when its buildings change); darkness is a uniform, and each light fades in by its threshold in the shader. As a circle layer, its data-driven opacity made MapLibre reload ten thousand points at every step of dusk and dawn.

`setDarkness` and `setSeason` change only paint values and uniforms, and switch a layer's visibility only when it really changes (seasons with some hysteresis), because MapLibre reloads a layer's whole source when its visibility changes.

## The farmyard on the ground (`geo/farmstead.ts`)
- **The yard.** A farmhouse stands in a gravel yard (`yardOutline` in `geo/placement.ts`): the box round the house, its courtyard and the sides it keeps for wings (`farmsteadBox`), grown by `YARD.margin` with rounded corners, its edge pushed in and out by up to `YARD.wobble` with smooth noise seeded from where the house stands, so it looks laid by hand and the same every time. Nothing else may be built on it.
- **The driveway.** If the yard is more than `DRIVE_MIN_M` from a drivable road, a straight track runs from the edge of the yard facing the road to the nearest point on one (`RoadNet.closestPoint`). It is worked out from the farmhouse and the roads, not saved, and cached by where the farmhouse stands; the placement preview lays it afresh as the mouse moves (`layDriveway`).
- **Carved fields.** `carvedField(region, net, fieldId, farm)` is a field less the farm's yard and a `DRIVE_WIDTH_M` strip along its driveway (`turf.difference`, cached per field and farmhouse spot): the whole of what is left for the crop fill and the fence, and its largest piece for work routes (`Dispatch.fieldPath(fieldId, farm)`) and grazing (`Herds`). The driveway's strip isn't counted as built land in the sim (it is a few hundred square metres at most).

## Seasons (`season.ts`, `loop.ts`)
The aerial photo is a summer picture, so the map grades it through the year.
- **The calendar:** `seasonLook(day, snow, rime, ice)` blends keyframes by day of the year (wrapping over the new year): grey and flat in winter, fresh in spring, the photo as taken on 1 July (`SUMMER_DAY`), golden in late summer, brown in autumn. It sets the imagery's raster paint, a tint over the woods (`region.woods`, from OSM) and the shelterbelt colours.
- **Snow:** from the sim's lying snow (`weather.snow`). It drains the colour and lifts the shadows, and puts a soft snow texture (`snow-cover`, `assets/snow.ts`) on all fields (`season-fields`) and on the farms' own crops (`season-farm`, before `fields-outline`, so outlines stay crisp). Woods go darker, as they read on a real winter photo.
- **Rime:** on a frost day a pale wash lies at dawn and burns off by late morning (`rimeAt`). It only shows while the day/night cycle runs.
- **Ice:** on lakes and ponds (`region.water`) in hard cold or under snow.
- Snow, rime and ice ease in over about a second (`SNOW_EASE_SEC`), so a day's change at Very fast blends rather than pops. `setSeason` caches what it last sent, so a still frame costs nothing.
- The toggle lives in the store (`seasons`, saved under `open-farming:seasons`), in the game menu. Off, or while choosing a home field, the map shows the plain photo.

## Assets (`src/assets/`)
Every picture in the game, on the map and in the UI, comes from one registry in `src/assets/index.ts`. Each asset has an id, a group, a size in CSS px, an optional real length in metres, and a draw function.
- **Drawn in code.** The drawing lives by kind: `crops.ts` (textures), `vehicles.ts` (tractors, combines, implements, road traffic), `animals.ts`, `buildings.ts` and `markers.ts`. Shared canvas helpers are in `draw.ts`, and colours used by both map and UI in `palette.ts`.
- **Replaceable by files.** `src/assets/files/<id>.png` (or .webp, .svg, .jpg) replaces the drawing everywhere that asset appears, at the asset's size. `loadAssetFiles()` runs in `main.tsx` before anything renders, so the map can still register images synchronously. Open the app with `?assets` to see every id and size.
- **One picture per thing.** Use the lookups rather than hard-coding ids: `machineAsset`, `animalAsset`, `buildingAsset`, `cropAsset`, `patternId(field)` and `jobAsset(state, job)`. In the UI, `AssetIcon`, `TileArt` and `TextureSwatch` (in `app/ui.tsx`) render them from cached data URLs drawn at 3× resolution.
- **On the map**, every asset except bare implements is registered up front in `setup()` through `mapAssetIds()`, at pixel ratio 2 (`MAP_PIXEL_RATIO`). Adding images lazily through `styleimagemissing` left some tiles blank, so don't go back to that. Drawing all of them (over 800, mostly textures in eight row directions) takes over a second, so `mapImagesReady()` draws them in a worker (`imageWorker.ts`, with `OffscreenCanvas`) as soon as the app loads, while the start screen and the region load; `MapView` waits for them before adding its layers. Without `OffscreenCanvas`, or when image files override drawn assets, they are drawn on the page (`mapImage()`).
- Crop textures are seamless 48 px tiles keyed by `p-<state>-<crop>-<stage>`, each crop with its own illustrated look per stage (`crops.ts`). `patternId(field)` maps a field to its texture.
- **Crop rows follow the field.** Fill patterns can't rotate, so every texture with rows is also registered in 7 more directions as `<id>@<dir>`. `MapView` picks the nearest direction to the field's working lanes (`fieldAngle` → `patternDir` → `directedPattern`). The directions are small integer vectors (`DIRS` in `tiles.ts`), and the row spacing is chosen so the rows line up again one tile over, so turned tiles still have no seams. Pasture (`p-grass-*`) has no rows and comes in one direction only.
- **Machines at work** are one sprite per job: a combine, or a `rig-<own|hire>-<small|large>-<implement>` with the implement hitched behind the tractor. Contractors bring large tractors. Your own job uses a large tractor if one is assigned to it.
- Vehicle and animal sprites point **north**, and `icon-rotate` is the bearing in degrees clockwise from north. `assetMetresPerPx(id)` gives their real size, for scaling. Tractors and implements are drawn at `VEHICLE_PX_PER_M` (about 5.8 px per metre).
- Troughs and ponds are drawn the same way, at their footprint size. Herds on a field wander over to its water now and then (`Herds.step` takes the field's water points; visual only).
- Building roofs are drawn at `BUILDING_PX_PER_M` = 4 px per metre, sized from `BUILDINGS[type].size` and coloured from `BUILDINGS[type].roof`:
  - Pitched roofs have the ridge along the long side, a lit north plane and a shaded south plane.
  - The farmhouse roof is hipped.
  - Footprints rotate **anti-clockwise** (`Building.rotation`), so the icon uses `rotate: -rotation`.

## Field work routes (`geo/fieldLanes.ts`)
`fieldPath(polygon)` returns a back-and-forth route covering the field, in lon/lat with cumulative distance:
1. Convert to a local metric frame and rotate so the **longest edge** is horizontal: farmers work along the long side.
2. Lane spacing is `max(3, √area / 28)` m, so big fields don't get hundreds of lanes. A job's machines drive a route of their own, `Dispatch.workPath(fieldId, farm, job.width)`, in lanes as wide as the implement works (`MACHINES[].width`). The sim's hours come from the same width and working speed, so the machine crosses the field at its working speed. Trips are planned to the start of `fieldPath`; the work route begins at the lane end nearest it (`fieldPath`'s `start`). Each lane is cut into the stretches inside the field, with a half-lane headland at each end.
3. Stretches are grouped into **sections**: runs of lanes where exactly one stretch lines up with the next. Concave fields and fields with holes produce several sections.
4. Sections are worked nearest-first. Every move between lanes or sections goes through a `Router`:
   - A straight line if it stays inside the field.
   - Otherwise the shortest path through points just inside the boundary's corners.
   - If no such path exists, it retries with a tighter inset (0.3 m) for narrow necks.

## Machines on the road (`geo/roads.ts`, `geo/dispatch.ts`)
- `RoadNet` is a graph of major and minor roads **and farm tracks**, snapped to its largest connected part. `route(a, b)` drives straight onto the nearest road, takes the shortest path (Dijkstra), then drives straight off to the field's route start.
- **Contractor yards:** OSM has no tag for machine contractors, so `contractorYards` picks the largest rural farmyards (clustered buildings with big sheds, outside villages, near a road), spread at least 1.8 km apart. Only farmyards inside the circle count, though the baked buildings reach past it. A job uses the yard with the shortest road route to the field, not the nearest one as the crow flies. Across Roskilde Fjord those can differ by several kilometres.
- **Own machines** set off from the machine shed nearest the field, or from the farmhouse if there is no shed.
- **Clickable icons:** machines, animals, waiting badges, field signs and yard signs carry a flat `pick` property (`MapPick`, in `map/interaction.ts`). `Interaction.pickAt` finds the topmost one within a few pixels of a click (`PICK_RANK`: badges, then machines, animals, buildings, yards) and reports it through `onPick`. `app/MapPopup.tsx` then shows a MapLibre popup with React content from the game state. Icons take the click and the hover tooltip ahead of the field underneath.
- `Machines.step` (`map/machines.ts`) draws each job by its `jobPhase`: a waiting badge while queued, the machine parked at the yard or shed while it hitches up (the trip's `TRAVEL.setupHours`), then along the road route at `TRAVEL.kmPerHour`, the field route while working. When the work is done, the machine drives the same route home (`trips`, visual only) and disappears into the yard or shed.

`pathPoint(path, t)` gives how many route points are behind the machine, and its position and bearing at progress `t`; `Machines` grows each job's worked line from it in place (`pathUpTo` returns the whole worked polyline, for tests). `Dispatch.fieldPath(fieldId)` caches routes. Tests check that routes on U-shaped fields and fields with holes stay inside. Across all real fields, only about 66 m of roughly 1,900 km of routes leaves its field, all of it on one irregular edge field (f144).

## Animals (`map/animals.ts`)
- Visual only: up to 60 sprites per herd, kept in `Herds.groups: Map<"herdId@fieldId", AgentGroup>`. When a herd moves, its key changes and it reappears in the new field.
- Animals only choose targets they can reach in a straight line without leaving the pasture: `walkable` tests the line against the pasture's edges (`segmentInside`, as field routes do), so holes count as outside. Each pasture's rings and bounding box are prepared once. Sheep and pigs wander alone.
- **Cows herd** (`HERDS`): the herd shares an anchor that rests 15–55 s, then ambles 40–120 m.
  - Cows graze within `herdRadius(n)` of the anchor, a little ahead of it when it moves, and keep about 3 m apart.
  - Each cow has its own `roam` value: about 25% are loners that graze 2–3× further out. There are also occasional excursions.
  - Stragglers hurry back.
- **Beehives** stand still in rows round `Herd.spot`, or round a spot picked from the herd's id when none is set (`geo/hives.ts`: `hiveSpots`, `defaultHiveCentre`). Only spots inside the field and a few metres clear of its edge are used, so hives never stand outside it; they are laid out again when the spot, the count or the field's shape changes. Setting them down (`Interaction.setHivePlacement`, from the store's `setPlacingHives`) shows the same layout as a ghost round the pointer.
- Speeds are in metres per animation-second: walking 3 m/s, the anchor 0.9 m/s. One frame moves the animals at most 0.5 animation-seconds (`MAX_STEP`), so slow frames at Very fast don't make them jump.

## Ambient traffic (`traffic.ts`)
- **Network:** a graph built by `buildGraph` (`geo/roads.ts`, shared with `RoadNet`) from the `PUBLIC_ROADS` (`major` and `minor`, `geo/roadKinds.ts`). Junctions are vertices shared between ways. `track` and `path` roads are excluded.
- **How busy each place is:** `geo/density.ts` counts real buildings within about 250 m to give a 0–1 town score per road node. That score drives:
  - where cars spawn (weighted by length × busyness × town);
  - which way they turn (straight on and busier roads preferred, pulled towards towns);
  - local trips: 60% of new cars start from a dead-end street in town and usually "arrive home" at one.
- **Entering and leaving:** gates are dead ends within 40 m of the edge of the road data (which reaches past the circle), where cars enter and leave.
- **Volume and speed:** up to 180 cars, following `trafficLevel(hour)` (rush hours, quiet nights). Speeds are 22 m/s on major roads and 14 m/s on minor ones, and cars keep right (1.8 m from the centre line).
- **Vehicles:** each trip is a car, van, lorry, articulated lorry, milk tanker or bus (`MIX`: about three in four are cars). Heavy vehicles drive a little slower and never start local trips from town streets. Their sprites (`ROAD_VEHICLES` in the asset registry) are all drawn at `TRAFFIC_PX_PER_M`, so one icon size fits them all.
- **Smoothing:** each car's drawn position eases towards its exact lane position over about 3 m of driving, and its heading over about 2.5 m. That rounds corners and makes U-turns into arcs.

## The bay: boats and fish (`boats.ts`, `fish.ts`)
Both use the region's sea mask (`Region.sea`, see [data.md](data.md#the-sea-scriptsseats-bakesea-in-geoseats)) and `openSeaCells`, the sea cells some way from land (60 m for boats, 40 m for fish). Neither touches the sim, so both use `Math.random`.
- **Boats:** about one per 2 km² of open water within 1.2 km of the circle, at most 5, none with less than 0.3 km². They sail by day (7:00–20:30), all of them from May to September, 60% in April and October, a quarter in winter; they set out or come in one at a time, 20 s apart (all at once when the map opens). Each sails at 1.5–3 m/s towards a waypoint 150 m–1.5 km off with open water all the way (sampled every half cell), turning at most 12° a second. They move like the cars, `√(animDt · dt)`, so they stay calm at Very fast.
- **Fish:** every 20–45 real seconds while the clock runs, in daylight and at zoom 13.5 or closer, a fish leaps at a random open-sea spot in the middle 80% of the view, twice in a row (1.1 s a leap, about 22 screen pixels long at that zoom), and the rings fade over 1.2 s. They are sized with `FISH_BOOST`, about 20 px at every zoom. The fish is pickable (`MapPick` `fish`, ranked first, with 14 px more slack than other sprites); `App` then calls `MapView.catchFish` (the fish goes under with a splash) and sends the `catchFish` command, and the sim decides the catch ([simulation.md](simulation.md#fishing-fishingts)).

## Day and night (`night.ts`, `loop.ts`)
- **Darkness:** each frame, `darkness(hour + fraction, lat)` from the sun sets the darkness (0–1). It eases only after jumps: toggling, crossing the Very fast threshold, or loading a game. At Very fast (48 h/s) it stays day to avoid strobing.
- **Lights:**
  - `night-shade` is a dark blue fill over the world, with opacity 0.68 × darkness.
  - Each light has a threshold `th`. Its opacity is `clamp((darkness − th) / 0.08)`, worked out in `LightLayer`'s shader, so **lights come on one by one**: houses at 0.08–0.68, lamps at 0.28–0.40, the farmhouse at 0.15.
  - House lights: 72% of OSM buildings, as a warm glow sized from the footprint area. Street lamps: every 32 m along major and minor roads where town > 0.12 (or > 0.05 on major roads). Farm lights follow your own buildings.
  - Vehicle lights use a glow sprite per kind (`car-glow`, `bus-glow`, …, from `vehicleGlow(length)`): beams ahead and tail lights behind, centred on the vehicle, at 0.5 m per px. Each traffic feature names its glow in `glow`.
- **Sprites dim** to 1 − 0.4 × darkness. By day the shade is hidden and the light layers draw nothing, so they cost nothing.
- The toggle lives in the store (`dayNight`, saved in `localStorage` under `open-farming:daynight`). It is on by default, and **N** or the 🌗/☀️ button switches it.

## Imagery providers (`map/imagery/providers.ts`)
```ts
interface ImageryProvider { id; name; attribution; tiles: string[]; tileSize; maxZoom; tokenEnv?; tokenHelp? }
```
- `dataforsyningen-orto` (the default) is the Danish spring orthophoto WMTS `orto_foraar_webm_DAF` with the `DFD_GoogleMapsCompatible` matrix. It needs a token, replaced into `{token}`.
- `esri-world-imagery` is the fallback when no token is set.
- The token comes from `localStorage` (in-game Settings) or `VITE_DATAFORSYNINGEN_TOKEN`. `activeProvider()` picks the saved choice if it's usable, otherwise the first usable provider.
- To add a source, append to `PROVIDERS`. `MapView.setImagery()` swaps the raster source under the other layers, and no game code depends on which provider is active.
- Note: a browser app exposes its token. Use a free, domain-restricted token.
