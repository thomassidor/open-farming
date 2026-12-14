# Barley Bay

A calm, Sim Farm–style farming game on **real Danish fields**: around Torø Huse on Funen, Eskebjerg on Zealand, Nørre Rubjerg or Hejsager in Jutland, Roløkke on Lolland or Østerlars on Bornholm. It runs entirely in the browser.

Pick a real field, fence it in, plough and sow a dozen crops from barley and rapeseed to sugar beet and wildflower meadows, watch tractors work the lanes, keep dairy and beef cattle, sheep, pigs, laying hens, dairy goats and beehives, sell at the market or on contract, learn new skills in the farm book, and race up to four neighbouring farms to a net worth. Cars drive the real roads, and when the sun sets the windows and street lamps come on.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests, including the sim's determinism golden test
npm run check      # type check + lint + tests + import-cycle check (what CI runs, minus the build)
npm run build      # static site in dist/ (host anywhere)
```

### Aerial imagery
By default the game uses **Danish orthophotos from Dataforsyningen**, which need a free token:

1. Create a token at <https://dataforsyningen.dk> (log in, then "Mine tokens"). Restrict it to your domain.
2. Either put it in `.env.local` as `VITE_DATAFORSYNINGEN_TOKEN=…` or paste it in-game under **Settings**, where it is stored in the browser only.

Without a token the game falls back to Esri World Imagery. To add another source, append an entry to `PROVIDERS` in `src/map/imagery/providers.ts`; nothing else needs to change.

### Real-world data
Each region in `src/geo/regions.ts` has a pre-baked file in `public/data/regions/`, so no data APIs are called at runtime. To regenerate one or add a region (add it to `src/geo/regions.ts` first):

```bash
npm run fetch-region -- toroe-huse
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
| [docs/development.md](docs/development.md) | Workflow, testing (including browser hooks), lint and CI, recipes for adding content, gotchas |
| [docs/multiplayer.md](docs/multiplayer.md) | The plan for several competing farms in one region, and its roadmap |
| [docs/decisions.md](docs/decisions.md) | Short records of choices that shape the code |
| [CLAUDE.md](CLAUDE.md) | Short guide for AI coding agents working in this repo |

## Code map

| Path | What |
|---|---|
| `src/sim/` | Pure, deterministic simulation: hourly ticks, crops, weather, jobs, animals, market, commands. No UI or DOM. |
| `src/geo/` | Region loading, field-work routes, building placement, building density |
| `src/assets/` | Asset registry: every sprite, roof and texture, shared by map and UI, replaceable by image files |
| `src/map/` | MapLibre view: imagery providers, layers, animals, machines, traffic, night lights |
| `src/app/` | React UI (HUD, field panel, dock panels), Zustand store and the game loop |
| `src/save/` | IndexedDB saves, autosave, JSON export and import |
| `scripts/fetch-region.ts` | Bakes the region data |

## Contributing
Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Releases to <https://barleybay.net/> are made by the maintainer (`npm run deploy` needs access to the server); `npm run build` gives a static site you can host anywhere.

## Licence
The code is under the [MIT licence](LICENSE). The baked region data in `public/data/regions/` is not: roads, buildings, water and woods are © OpenStreetMap contributors under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), and the fields come from Landbrugsstyrelsen's open data. Aerial imagery is loaded at runtime under each provider's own terms. See [LICENSE](LICENSE) and [docs/data.md](docs/data.md#sources).
