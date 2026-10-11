# Open Farming

A calm, Sim Farm–style farming game on **real fields around Kirke Hyllinge, Denmark**. It runs entirely in the browser.

Pick a real field, fence it in, plough and sow, watch tractors work the lanes, raise cows, sheep and pigs, sell at the market, and keep expanding. Cars drive the real roads, and when the sun sets the windows and street lamps come on.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # simulation, sun and route unit tests
npm run build      # static site in dist/ (host anywhere)
```

### Aerial imagery
By default the game uses **Danish orthophotos from Dataforsyningen**, which need a free token:

1. Create a token at <https://dataforsyningen.dk> (log in, then "Mine tokens"). Restrict it to your domain.
2. Either put it in `.env.local` as `VITE_DATAFORSYNINGEN_TOKEN=…` or paste it in-game under **Settings**, where it is stored in the browser only.

Without a token the game falls back to Esri World Imagery. To add another source, append an entry to `PROVIDERS` in `src/map/imagery/providers.ts`; nothing else needs to change.

### Real-world data
`public/data/regions/kirke-hyllinge.json` is pre-baked, so no data APIs are called at runtime. To regenerate it or add a region (add it to `src/geo/regions.ts` first):

```bash
npm run fetch-region -- kirke-hyllinge
```

- Field polygons come from Landbrugsstyrelsen "Marker 2026" (open WFS, geodata.fvm.dk). Owner identifiers are dropped; only geometry, area and the declared crop are kept.
- Roads, buildings, water and woods come from © OpenStreetMap contributors, via Overpass.

## Controls
Click a field · Space pauses · 1–4 set the speed · R / Shift+R rotate a building while placing · N toggles the day/night cycle · Esc cancels.

## Documentation

| Doc | Covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Layers, data flow, the game loop, who owns which state |
| [docs/simulation.md](docs/simulation.md) | Game rules: calendar and sun, weather, crops, field work, animals, economy, balance |
| [docs/map-rendering.md](docs/map-rendering.md) | Map layers, scaling, sprites, field-work routes, animals, traffic, day and night, imagery |
| [docs/data.md](docs/data.md) | Region file format, data sources, baking and adding regions, privacy |
| [docs/development.md](docs/development.md) | Workflow, testing (including browser hooks), recipes for adding content, gotchas |
| [CLAUDE.md](CLAUDE.md) | Short guide for AI coding agents working in this repo |

## Code map

| Path | What |
|---|---|
| `src/sim/` | Pure, deterministic simulation: hourly ticks, crops, weather, jobs, animals, market, commands. No UI or DOM. |
| `src/geo/` | Region loading, field-work routes, building placement, building density |
| `src/assets/` | Asset registry: every sprite, roof and texture, shared by map and UI, replaceable by image files |
| `src/map/` | MapLibre view: imagery providers, layers, traffic, night lights |
| `src/app/` | React UI (HUD, field panel, dock panels), Zustand store and the game loop |
| `src/save/` | IndexedDB saves, autosave, JSON export and import |
| `scripts/fetch-region.ts` | Bakes the region data |
