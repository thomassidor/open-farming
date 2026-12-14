<p align="center">
  <img src="src/assets/logo.svg" alt="Barley Bay logo: a ripe barley ear leaning over a wave" width="120" />
</p>

<h1 align="center">Barley Bay</h1>

<p align="center"><em>A calm farming game on real Danish fields, in the browser.</em></p>

<p align="center">
  <a href="https://barleybay.net/"><img src="https://img.shields.io/badge/Play-barleybay.net-c9792b?style=flat-square" alt="Play at barleybay.net" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/code-MIT-5c9a3c?style=flat-square" alt="Code under the MIT licence" /></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/pull_requests-welcome-8a6142?style=flat-square" alt="Pull requests welcome" /></a>
</p>

<p align="center">
  <a href="https://barleybay.net/"><img src="public/og-image.jpg" alt="Farm fields seen from the air, with Barley Bay's start screen" width="720" /></a>
</p>

Barley Bay is a calm, Sim Farm–style farming game played over aerial photos of six real Danish villages. It's free and runs entirely in the browser: **[play it at barleybay.net](https://barleybay.net/)**.

## The farm

- **Real land.** Choose a field around Torø Huse (Funen), Eskebjerg (Zealand), Nørre Rubjerg or Hejsager (Jutland), Roløkke (Lolland) or Østerlars (Bornholm). The fields are the ones farmed there today.
- **Crops.** Plough, sow, spray and harvest a dozen crops, from barley and rapeseed to sugar beet and wildflower meadows, with contractors or your own machines, and plan rotations years ahead.
- **Animals.** Keep dairy and beef cattle, sheep, pigs, laying hens, dairy goats and beehives on fenced and watered fields.
- **The farmstead.** Name your farm, put up barns and sheds, plant shelterbelts, and take a dinghy out to fish where the fields run down to the sea.
- **Trade.** Sell at the market or on contract, and keep an eye on the books in the Finance panel.
- **Neighbours.** Up to four neighbouring farms work the land around you; race them to a net worth.
- **A living map.** Seasons and weather, tractors on the lanes, cars on the real roads, and street lamps that come on when the sun sets.

### Controls

| Key | Does |
|---|---|
| Click | Choose a field |
| Space | Pause and resume |
| 1–4 | Game speed |
| R / Shift+R | Rotate a building while placing it |
| N | Day and night cycle on or off |
| Esc | Cancel, or close a panel |

## Run it yourself

You need Node 24 (what CI uses).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests, including the sim's determinism golden test
npm run check      # type check + lint + tests + import-cycle check (what CI runs, minus the build)
npm run build      # static site in dist/ (host anywhere)
```

### Aerial imagery
By default the game uses **Danish orthophotos from Dataforsyningen** (© Klimadatastyrelsen, CC BY 4.0), which need a free token:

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

## How it's built

A static site: Vite, TypeScript, React, Zustand and MapLibre GL, with no backend. The simulation is pure and deterministic and runs in a Web Worker behind a small JSON protocol, so the same seed and the same commands always grow the same farm, and multiplayer can come later without a rewrite.

| Path | What |
|---|---|
| `src/sim/` | Pure, deterministic simulation: hourly ticks, crops, weather, jobs, animals, market, commands. No UI or DOM. |
| `src/host/` | The game host: owns the live game and the clock, takes commands and sends updates (in a Web Worker by default) |
| `src/geo/` | Region loading, field-work routes, building placement, building density |
| `src/assets/` | Asset registry: every sprite, roof and texture, shared by map and UI (browse it at `/?assets`) |
| `src/map/` | MapLibre view: imagery providers, layers, animals, machines, traffic, night lights |
| `src/app/` | React UI (HUD, field panel, dock panels), Zustand store and the animation loop |
| `src/save/` | IndexedDB saves, autosave, JSON export and import |
| `scripts/fetch-region.ts` | Bakes the region data |

### Documentation

| Doc | Covers |
|---|---|
| [Architecture](docs/architecture.md) | Layers, data flow, the game loop, who owns which state |
| [Simulation](docs/simulation.md) | Game rules: calendar and sun, weather, crops, field work, animals, economy, balance |
| [Map and rendering](docs/map-rendering.md) | Map layers, scaling, sprites, field-work routes, animals, traffic, day and night, imagery |
| [Data](docs/data.md) | Region file format, data sources, baking and adding regions, privacy |
| [Development](docs/development.md) | Workflow, testing (including browser hooks), lint and CI, recipes for adding content, gotchas |
| [Multiplayer](docs/multiplayer.md) | The plan for several competing farms in one region, and its roadmap |
| [Decisions](docs/decisions.md) | Short records of choices that shape the code |
| [CLAUDE.md](CLAUDE.md) | Short guide for AI coding agents working in this repo |

## Contributing
Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Releases to <https://barleybay.net/> are made by the maintainer (`npm run deploy` needs access to the server); `npm run build` gives a static site you can host anywhere.

## Licence
The code is under the [MIT licence](LICENSE). The baked region data in `public/data/regions/` is not: roads, buildings, water and woods are © OpenStreetMap contributors under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), and the fields come from Landbrugsstyrelsen's open data. Aerial imagery is loaded at runtime under each provider's own terms. See [NOTICE](NOTICE) and [docs/data.md](docs/data.md#sources).
