# Simulation

The game rules live in `src/sim/`. The target feel is **cozy-light**: calm, readable and forgiving, loosely grounded in Danish farming. Prices are in DKK. Every content definition and balance number lives in `sim/data/` (one file per topic, all re-exported from `sim/data/index.ts`, so `import … from './data'` finds everything), and tests in `sim/balance.test.ts` guard the important ratios. This page explains the rules and names the tables and constants that hold the numbers; read the numbers there, so this page doesn't drift when they are tuned.

## Determinism
- `newGame(regionId, seed, difficulty?)` seeds mulberry32 random streams whose states are saved in the game. The seed is required: the start screen passes `Date.now()`, so the sim never reads the clock. Use the functions in `rng.ts`, **never `Math.random()`**.
- **Separate streams** (save version 15), so one farm's choices never change the weather, the prices or another farm's luck ([multiplayer.md](multiplayer.md#3-random-streams)):

  | Stream | State | Draws |
  |---|---|---|
  | World | `World.rng`, `rand(w)`/`randn(w)` | Weather (`weather.rollWeather`) and the market's price drift (`economy`). Nothing else. |
  | Each player farm | `Farm.rng`, `farmRand(farm)`, seeded with `streamSeed(seed, farmId)` | Machine breakdowns (`jobs`), births, weaners and swarms and the hungry-animals note (`animals`), pest and disease outbreaks on its fields (`protection`), its events and offers, hail, illness, fences and the fox included (`events`), its yearly goals (`goals`) and contract offers (`contracts`). |
  | Each neighbour | `Farm.rng`, `farmRand(farm)`, seeded as it always was | Its crop choice, sowing and harvest timing, and land deals (`rivals`). |

  There are no region-wide random events yet; one that hits every farm (a storm, a price shock) would draw from the world stream. Lint keeps the farm modules off `rand` and the world modules off `farmRand`. The first day's weather is a fixed mild March day, rolled from the world stream from the first midnight on (starting a farm no longer rolls it). A test (`sim/streams.test.ts`) checks that a busy farm with animals and breakdowns sees exactly the weather and prices of an idle one.
- Every farm, player's or neighbour's, is a `Farm` in `GameState.farms`, and the clock runs them in sorted id order after the world's daily roll (see [architecture.md](architecture.md#the-game-state-world-and-farms)). Players and neighbours share the same rules where they do the same thing: `commands.settleFarm` (the start), `buyField`/`leaseField`/`releaseField` (land), `crops.harvestField` (what a harvest yields and leaves behind), `economy.contractorPerHa`, `economy.monthlyCharges`, `economy.reduceLoan`, `economy.maxLoan` and `finance.farmNetWorth`. When refactoring, keep the order and number of `rand()` calls in every path, or saved games replay differently.
- The same seed and the same commands give the same state. The save round-trip test and the determinism golden test (`sim/determinism.test.ts`, see [development.md](development.md#determinism-golden-test)) rely on this.
- Visual randomness in `src/map` (animals, cars) may use `Math.random()` because it isn't part of the game state.

## Calendar and sun (`calendar.ts`)
- `toDate(hour)` returns `{ year, month, day, hour, weekday, dayOfYear }`. Year 1 starts on 1 March.
- `isWorkHour(h)`: field work runs in daylight hours, from `WORK_START` to `WORK_END`.
- `sunElevation(hour, lat)` gives the sun's height in degrees. It uses solar declination, the equation of time and Danish summer time (April–October, approximated by month).
- `SEASON_MONTHS` names the stretches of the year the rules use, read with `inMonths(month, range)`: `dormant` (November–February, crops barely grow), `housing` (November–March, dairy animals want shelter), `grassGrowth` (April–October), `summer` (May–August: droughts and disease), `earlySummer` (May–July: insect outbreaks and bee forage) and `summerTime`. They overlap on purpose; each rule keeps its own.
- `DAY` = 24 hours.
- `darkness(hour, lat)` goes from 0 to 1. It is a smooth step from +2° down to −7° elevation, which covers civil twilight. Tests check real sunset times for Roskilde to within about 10 minutes.

## Weather (`weather.ts`)
- Rolled daily from Zealand-like monthly mean temperatures and rain chances. Possible weather: sun, cloud, rain, storm, snow and frost.
- `dryDays` counts consecutive dry days. More than `DROUGHT_DRY_DAYS` in May–August is a drought (`isDroughtDay`), which slows growth and lowers crop health.
- `canWork(weather, harvesting)`: storms and snow stop all field work, and rain also stops harvesting and mowing.
- `weather.snow` is the lying snow, 0 to 1 (`nextSnow`): a snow day adds 0.45, frost and days at or below 0 °C keep it, and milder days thaw it by 0.12 per degree, plus 0.35 in rain. It draws nothing from the world's stream. For now only the map uses it (the seasons, below); field work still looks only at the day's weather.

## Land
- `landPrice(ha, soil) = ha × ECONOMY.landPricePerHa × (0.7 + 0.6 × soil)`, so the best soil costs a little over twice the poorest. Soil quality (0.45–1) comes from smooth seeded noise baked into the region file.
- Leasing costs `ECONOMY.leaseRate` of the value a year, billed monthly. Selling returns `ECONOMY.sellFieldFactor` of it.
- **Start budget:** `startFarm` buys the home field from `startBudget()` = savings (`ECONOMY.startMoney`) + the bank's start loan (`ECONOMY.startLoan`). A field that costs more is refused, and the start screen shades those fields red on the map (`MapView.setBudget`). What is left of the budget is the money to farm with. The purchase is booked as 'Home field' in the 'Starting capital' group, so it isn't counted in the year's result.
- **Start loan:** it is part of `s.loan`, and `s.startLoanLeft` (added in save version 12) tracks what is still owed on it. Each month `monthlyBills` pays an equal instalment over `ECONOMY.startLoanYears` on top of the interest. Early repayments go off the start loan first, so it ends sooner. What is left of it is added to the credit line in `maxLoan`.
- `initialStatus(realCrop)`: fields whose real declared crop contains "græs" or "kløver" start as grass. All others start as stubble. `realCropId` matches the declared name against each crop's `realName` pattern in `CROPS`, grass first. `fields.makeField` builds a newly acquired field (player's or neighbour's).
- `effectiveHa` is the field area minus what is built on it (`builtArea`: building footprints, and the farmhouse's whole yard, `yardArea`, which takes in its courtyard, the sides kept for wings and the gravel round them) and half a shelterbelt's strip (`hedgeHa`). Yields and pasture capacity use it.
- **Shelterbelts (læhegn):** `plantHedge` plants a hedge round an owned field for `HEDGE.perMetre` a metre of its edge, from November to March (`SEASON_MONTHS.hedgePlanting`), once *Shelterbelts* is learned (`hedgeBlocker` in `rules.ts`). `FieldState.hedge` is how grown it is (0 to 1, null for none); it grows a step a day over `HEDGE.yearsToGrow` years (`dailyCrops`). As it grows it lifts the yield by up to `HEDGE.yieldBonus` (`shelterFactor`), takes `HEDGE.shelter` off storm and frost damage (`weatherHit`), counts towards the bees' flowers (`flowerHa`) and the beneficial insects that cut pest outbreaks (`beneficialShare`). From planting, the area payment adds `HEDGE.paymentPerMetre` a year. `removeHedge` grubs it out for `HEDGE.removePerMetre`. A hedge goes with the field when it is sold or handed back. Neighbours plant none, so their numbers are unchanged.

## Difficulty
`World.difficulty` is `'cozy'` ("Relaxed", the default) or `'hard'` ("Challenging"), chosen on the start screen. Every penalty knob lives in `DIFFICULTY` in `data/difficulty.ts` and is read with `tuning(w)`: rotation penalty, winter milk loss, contract penalty, frost and storm damage, machine wear and breakdowns, contractor waits, and how hard weeds, pests and disease hit (`pestDamage`). Challenging makes the same mistakes cost two to three times as much. Adverse events (hail, illness, broken fences, a fox among free-range hens) only happen on Challenging.

## Soil fertility and rotation (`crops.ts`)
- Each field has `nitrogen` (0–`N_MAX`, shown as fertility) and a `history` of its last three crops. New fields start with fertility and lime that follow their soil (`fields.makeField`), and the real 2026 crop counts as the previous crop.
- Yield is multiplied by `fertilityFactor(n) = 0.7 + 0.3 × min(1, n)` and by `rotation`, which is set when sowing from `rotationFactor(history, crop, penalty)`:
  - Each preceding crop of the same family (cereal, oilseed, pulse, root, ley) costs the difficulty's `rotationPenalty`, twice that for roots (potatoes, sugar beet), never below ×0.5.
  - A cereal after a break crop (`BREAK_FAMILIES`: rapeseed, field beans, potatoes, sugar beet or grass) gets `BREAK_CROP_BONUS`. Catch crops and wildflowers don't count.
- Nitrogen goes out with each harvest or cut (`nUse` in `CROPS`) and comes back from clover and field beans (`nFix` per growing day), ploughed-in grass (`GRASS.plowedInN`), chopped straw (`STRAW_CHOPPED_N`), catch crops (`CATCH_CROP_N` × growth), manure on pasture (`PASTURE_MANURE_N_PER_T`), whatever is spread (`SPREADS[].n`) and slow mineralisation (`N_MINERALISE` a year). The soil constants are in `data/soil.ts`.
- **Catch crop** (`catchCrop`, sown 1 August–15 September) and **wildflower meadow** (`wildflowers`, 1 April–15 June) are `cover` crops: they never ripen or harvest. Plough them in before the next crop.
- **Spreading** (`spread` job, `spreader` machine) takes a `source` from `SPREADS` (cost per hectare, nitrogen, lime and whether it is organic-approved): mineral fertiliser, poultry pellets, lime, or `MANURE_PER_HA` of stored manure. It is allowed until a crop is `SPREAD_UNTIL_GROWTH` grown.

## Lime (`crops.ts`)
- Each field has `lime` (0 sour to 1), starting higher on better soil. It leaches away at `LIME.lossPerYear`, mineral fertiliser takes some more (`SPREADS.fertiliser.lime`), and liming adds `SPREADS.lime.lime`.
- `limeFactor(f, crop) = 1 − limeSense × max(0, LIME.good − lime) / LIME.good`: no loss above `LIME.good`. `limeSense` is per crop in `CROPS` (beans and beet are the most sensitive, rye the least). Neighbours lime when it runs low (`LIME_BELOW` in `rivals.ts`).

## Weeds, pests and disease (`protection.ts`)
Gentle by design: an untreated crop loses roughly 5–15% on Relaxed and about twice that on Challenging. A test guards both and checks that an early herbicide pays for itself.
- Each field has `weeds`, `pests` and `disease` (0–1) and `damage`, the share of this crop's yield already lost (at most `PRESSURE.maxDamage`). They reset at sowing, ploughing and harvest. `expectedYield` multiplies by `1 − damage`, and quality drops with damage.
- `CropDef.pressure` sets per-crop sensitivities (default 1): beet is touchy about weeds, rapeseed about pests (pollen beetles), potatoes about disease (blight), and rye shrugs off weeds and disease.
- **At sowing** (`seedWeeds`): `PRESSURE.weeds.base` × sensitivity, more when drilled into stubble, after the same family, or on organic farms.
- **Daily** (`dailyPressure`, player's fields only, so the neighbours' random streams are untouched; neighbours pay `CROP_PROTECTION_PER_HA` at sowing instead):
  - Weeds multiply until the canopy closes (`PRESSURE.weeds.untilGrowth`): about fourfold, so a field cleaned early stays clean.
  - Pests break out in May–July on warm days (`PRESSURE.pests`), less often with wildflowers on the farm (`outbreakReduction`: the more of the farm in flower, the fewer outbreaks), then build until it cools.
  - Disease starts and spreads on damp, mild days and eases in dry spells (`PRESSURE.disease`).
  - Damage grows each day by `PRESSURE.damagePerDay × pestDamage ×` the weighted pressure (`PRESSURE.load`, disease weighing most) `× growthFactor`, so winter costs little.
  - Crossing `PRESSURE.careAt` writes one warning to the diary, and `needsCare(f)` marks the field for the UI. Every pressure number is in `PRESSURE` (`data/soil.ts`); pest and disease names are `pestName`/`diseaseName` in `CROPS`.
- **Treatments:** the `spray` job (`sprayer`) with a `product` from `SPRAYS` (what each treats, what it leaves, and until what growth): herbicide, insecticide, fungicide and ladybirds (biocontrol, organic-approved). The `weed` job ("Hoe", `weeder`) cuts weeds while the crop is small (`HOEING`). Organic farms can't use the chemicals. Spraying stops in rain.

## Field lifecycle
```
stubble ──plough──► plowed ──sow(crop)──► growing ──(growth≥1)──► ripe ──harvest──► stubble
   │                                                                          
   ├──sow(grass)──► grass ◄──mow (growth resets to GRASS.afterMowing)
   └─────────────── grass ──plough──► plowed
```
- **Growth** goes from 0 to 1. Each day adds `growthFactor(month, temp, dryDays) / growDays`. Winter (`SEASON_MONTHS.dormant`) is slow.
- **Ripe** crops spoil after `RIPE.spoilAfterDays`: health drops each day.
- **Yield** = `baseYield × effectiveHa × soilFactor × health × sowFactor × rotation × fertilityFactor × limeFactor × pollinationFactor × (1 − damage)`, where `soilFactor = 1.15 − soilWeight × (1 − soil)`. `soilWeight` is per crop in `CROPS` (hardy rye cares least about poor soil).
- **Crops at a glance:** spring barley, winter wheat, oats and winter rye (frost-hardy, good on poor soil) are cereals; winter rapeseed is an oilseed; field beans are a pulse that fixes nitrogen; potatoes and sugar beet are roots; silage maize is a cereal chopped by the forage harvester into `silage`; grass & clover is the ley. Sugar beet's commodity is `direct`: it goes straight to the factory at harvest (`sellDirect`) and is never stored.
- **sowFactor** is set when sowing: ×1 in season, less out of season or when sown on stubble without ploughing (`SOWING`).
- **Grass** is perennial. It regrows from April to October, and mowing yields hay in proportion to growth (from `GRASS.mowFrom`).

## Field work (`jobs.ts`, `work.ts`)
- Kinds: `plow`, `sow`, `harvest`, `mow`, `spread`, `spray` and `weed`. `implementFor(kind, crop)` picks the machine: plough, seed drill, mower, spreader, sprayer, row hoe, combine, root harvester or forage harvester.
- `jobBlocker(w, farm, f, kind, crop?)` says why a job can't start:
  - A field with animals can't be ploughed.
  - It can only be sown with grass, which they can then graze.
  - Grass must be ploughed before any other crop is sown.
- `quoteJob` has two options:
  - Hours are hectares over `haPerHour`: an implement's working `width` × its top working speed `workKmh` / 10, at the tractor's `pull` (a share of that speed; self-propelled machines and contractors work at full speed). Working speeds are 2–4 km/h in game time, below the road speed, so machines work calmly and drive briskly.
  - **Contractor:** always available. Charges `CONTRACTOR_PER_HA` plus seed, and pulls at full speed.
  - **Own machines:** needs a free implement and, for implements that need one, a free tractor. Costs seed, plus any diesel the tank lacks (see [Diesel](#diesel-fuelts)); wear is paid in repairs. A small tractor pulls at 75% of the implement's top speed, a large one at full speed.
- Progress is `rate` per working hour (`1 / hours`). It only advances in work hours and workable weather. While a job waits, the field panel shows why.
- **Driving out:** `startJob` takes an optional trip (`from`, `hours`) worked out by `geo/dispatch` from the road map. The sim has no roads of its own, so `apply` asks the `ApplyContext` for the trip (`planTrip`); the `startJob` command itself carries no route.
  - The machines set off at the first workable hour **after** the hour the job was ordered in (`createdHour`), so a job never starts mid-hour.
  - Machines leaving the farmhouse (with no machine shed) go down its driveway to the road first, and work routes run round the farmstead (see [map-rendering.md](map-rendering.md#the-farmyard-on-the-ground)), so both shape the trip.
  - Trip time is `TRAVEL.setupHours + km / TRAVEL.kmPerHour`: half an hour to hitch up in the yard, then 8 km/h on the road, about 1–1.5 game hours in all. The road speed is well below a real tractor's so the drive reads as a trip, and above every working speed. Once on the road they keep driving, even past `WORK_END`, then wait at the field.
  - `jobStint(w, job, x, hour)` splits an hour into driving and working. `hourlyJobs` and the map both use it, and `jobPhase` (queued, driving, working, returning) is built on top of it, so the drawn machine always matches the sim.
- When a job completes, the field status changes, the harvest goes into storage, and the machines are freed.
- **The queue** (`Farm.queue`, `queueJob`/`cancelQueuedJob`/`startQueued` in `jobs.ts`): work for the farm's own machines can be queued while they are out (`quoteJob` marks such a quote `busy`), or behind work already on the field (sowing after the ploughing). Queuing needs only that the farm owns the machines (`missingCrew`); nothing is paid until the job starts. Every hour, after `hourlyJobs`, `startQueued` starts entries oldest first whose field and machines are free, holding back any entry behind an older one on the same field; an entry that can no longer be done (the field changed, money ran short) is called off with a diary line. The trip is planned when the job is queued (`planTrip`), since the sim has no roads. At most `MAX_QUEUE` entries.

## Diesel (`fuel.ts`)
- Own machines burn diesel: `FUEL_PER_HA[kind]` litres a hectare (ploughing 15, spraying 3; lifting roots `ROOT_HARVEST_LITRES`), `FUEL.baleLitres` more with a baler behind the combine, and `FUEL.tripLitres` for a water or feed delivery (`jobLitres`). A cereal year comes to about 500 kr a hectare at the base price; a guard in `balance.test.ts` keeps it there. Contractors bring their own.
- `Farm.fuel` is the litres in the farm's tanks; `fuelCapacity` sums `BUILDINGS[].fuel`: the farmhouse's yard tank (1,500 L, filled free when the farmhouse is placed) and any diesel tanks (10,000 L each, unlocked by Fuel store in the farm book). A diesel tank can't be demolished while the other tanks couldn't hold what is in them.
- `quoteJob` plans the fuel (`planFuel`): from the tank first, the rest bought on the spot at `FUEL.shortfallFactor` × the day's price, which is in the quote's `cost`. `startJob` takes it (`burnFuel`, 'Fuel'), with a diary warning when the tank ran short. Queued jobs re-quote when they start, so they use whatever the tank holds then.
- `buyFuel` (the `buyFuel` command) buys whole litres at the day's price into the free room in the tanks ('Fuel').
- `fuelPrice = FUEL.basePrice × fuelSeasonal(month) × world.fuelDrift`: dearest in May, cheapest in November, with a daily random walk a little livelier than the crop markets (`FUEL.volatility`), clamped like them. `world.fuelHistory` keeps a weekly sample for the sparkline. Diesel is a world price, not a `Commodity` (see [decisions](decisions.md)).
- Neighbours' field work is abstract (`RivalWork`) and buys no diesel.

## Weather risk
- `weather.soilMoisture` is a bucket (`nextMoisture` in `weather.ts`): it keeps most of yesterday's water, rain and storms fill it, snow a little, sun dries it. Above `WET_SOIL.work` ploughing, sowing and spreading stop; above `WET_SOIL.harvest` harvesting stops too (`weatherBlock`). The drought rule still uses `dryDays`.
- Hard frost costs young winter crops `frostKill` health; a storm costs nearly ripe combine crops `stormLodging`.
- Grain combined while the soil moisture is above `DAMP_SOIL` is dried: `DRYING_PER_T` ('Drying') and `DAMP_QUALITY_LOSS` off its quality.

## Machines and contractors
- Machines have `hours` and `condition`. Each working hour costs the difficulty's `wearRate` condition. A worn crew slows down (`conditionSpeed`, from `WEAR.slowest` and `WEAR.perCondition`, baked into the job rate at order time so the map stays in step). Below `WEAR.breakdownBelow` each working hour has the difficulty's `breakdownChance` of pausing the job for some hours (`WEAR.repairHours`, `job.brokenUntil`) and a mechanic's call-out (`WEAR.callOut`). Tractors are flagged `tractor: true` in `MACHINES`.
- `repairMachine` costs `repairCost` = `price × (1 − condition) × REPAIR_SHARE`. Resale is `resaleValue` = `ECONOMY.machineResale × (0.5 + 0.5 × condition)` of the purchase price. Both are in `economy.ts`.
- `contractorWait(w, kind, dayOfYear)` is a deterministic bell curve: harvest and mowing peak in mid-August, and on Challenging ploughing and sowing peak in April. The job gets `startAfter`, and the field panel shows the wait.

## Storage and market (`economy.ts`)
- Storage capacity is the sum of `BUILDINGS[].storage` (the farmhouse holds a little, barns and silos much more). A harvest that doesn't fit is sold straight off the field at `ECONOMY.overflowSellFactor` of the price.
- `price = basePrice × seasonal(month) × drift`. The seasonal swing is gentle (`seasonal` in `economy.ts`). Drift is a daily random walk pulled back towards 1 and clamped to `DRIFT_MIN`–`DRIFT_MAX`. Livestock prices share one drift value.
- Loans: up to what is left of the start loan + `ECONOMY.maxLoanBase` + `ECONOMY.maxLoanLandFactor` × land value, at `ECONOMY.loanInterest` a year, with interest billed monthly.
- `addMoney(w, farm, amount, category)` updates the farm's money, its yearly ledger and the monthly buckets in its `finance.months`, all shown in Finance. Always use it rather than changing `farm.money` directly. The category is a `LedgerCategory`: a key of `CATEGORY_GROUPS` in `data/ledger.ts`, so add new categories there (with their statement group) or they won't compile. `sim/finance.ts` groups categories into the statement and values a farm (`worthParts`, `farmNetWorth`, also used for the race); `yearResult` is everything outside the `financing` group.

- **Quality:** each harvest gets `harvestQuality(f)` (between `QUALITY.min` and `QUALITY.max`) from health, fertility and a break crop, mixed into `s.quality[c]` as a weighted average. `salePrice = price × quality × organic premium × buyer premium`. `QUALITY.premium` and above is premium (malting barley, bread wheat); below `QUALITY.feedGrade` is feed grade.
- **Contracts** (`contracts.ts`): for the commodities flagged `contracts: true` in `COMMODITIES`, on 1 March (and at farm start) and 1 September, two or three offers a little over spot, sized to the farm. Spring offers are due in December and autumn offers in May (`CONTRACT_DUE`); an offer stays open `OFFER_DAYS`. A missed deadline costs the difficulty's `contractPenalty` share of the undelivered value. Deliveries are paid the contract price × the stored quality, as at the market.
- **EU area payment:** on 1 December, `AREA_PAYMENT_PER_HA` per ha farmed plus `ECO_BONUS_PER_HA` per ha under grass or a catch crop, or `WILDFLOWER_BONUS_PER_HA` under a wildflower meadow, plus `HEDGE.paymentPerMetre` a metre of shelterbelt ('Subsidies'). All in `data/market.ts`.
- **Organic:** `startOrganic` begins a conversion of `ORGANIC.conversionYears`. No mineral fertiliser or chemical sprays from day one (pellets, manure, lime, ladybirds and the hoe are fine); once certified, crops, milk and eggs sell at a premium (`ORGANIC`).
- `priceHistory` keeps a weekly price sample for a year, for the market sparklines.
- `finance.weekly` keeps a weekly cash and net-worth sample for `WEEKS_KEPT` weeks, and `finance.months` keeps income and costs by month for `MONTHS_KEPT` months, for the Finance charts.
- `farm.stats` (`sim/stats.ts`) is the Farm stats record, kept for the farm's whole life: per calendar year, each crop's hectares, tonnes and tonnes × quality (`recordHarvest`, called after `harvestField` for players and neighbours alike; grass counts each cut's area again, so its yield is per cut), each field's harvests in t/ha, and animal produce in its own unit (`recordProduce`, beside the matching `addMoney`); and a sample of size and worth on the 1st of every month (`sampleStats`). It draws no randomness. Money by year stays in the `ledger`; the panel reads both.

## Animals (`animals.ts`)
Each species is described in `SPECIES` (`data/animals.ts`): what it eats and where, whether it `grazes`, its `outdoorFeedShare`, whether it wants `winterShelter`, and what it gives: daily `produce` (milk or eggs), `wool`, `births` (in a month, or a trickle all year) or suckler `weaners`. `dailyAnimals` is one loop over these; only beehives keep a yearly round of their own.
- Animals live in herds. A herd has a species, a count, a health value and a location: a fenced field with water, or a matching building (cowshed, barn for sheep, pigsty).
- **Water:** animals out on a field, beehives excepted, need water there, as a fence is needed (`locationError`). It comes from water points, `BUILDINGS` of `kind: 'water'`, each watering `water` animal units: a trough (cheap, and it can go on leased land and be moved for little) or a dug pond (more water, takes a little land and can't be moved, only filled in). Natural water also counts and has no limit: `FieldState.naturalWater`, set from `FieldInfo.water` when the field is taken on (an OSM water polygon touching the field; see `geo/region.fieldHasWater`). `waterCapacity`, `waterRoom` and `waterShare` are in `animals.ts`. Buying or moving animals is refused beyond the water (`spaceFor` caps by it, so births do too), and a trough the animals need can't be taken away. Animals short of water lose `WATER.healthLoss × (1 − share)` health a day, and the diary says so every Monday without a random draw.
- **Troughs run dry** (`provisions.ts`). A trough holds `water × lasts` animal-unit days (`BUILDINGS.trough.lasts` = 21: three weeks at its full stocking, so two troughs last twice as long). Each midnight `dailyWater` takes the field's draw (its animal units, less what natural water and ponds serve) out of its troughs, shared so they all run dry together; `waterShare` counts only troughs that still hold water (`waterToday`). A new trough comes full; `Building.fill` unset counts as full. The diary warns `WATER.warnDays` before they run dry. A `water` job (the water tank, or a contractor) fills every trough on the field. A **well** (`supplies`, from the Water supply node) fills its field's troughs every day. Dug ponds are `retired`: no longer built, but ones already standing still serve.
- **Feed out in the fields** (`provisions.ts`). Housed animals eat from the farm's stores, buying what is short, as before. Animals out on a field eat only what is stacked on that field (`FieldState.feed`, tonnes by commodity, silage before hay, `GRAIN_FEED` order for grain), and nothing is bought by itself: short of it they go hungry. Grazers need none while the grass is long enough (`grazable`); pigs and hens eat their `outdoorFeedShare` all year. A `feed` job (the trailer, or a contractor) brings `FEED.deliverDays` of the animals' full ration (`feedWanted`), loaded from the stores when it starts and the rest bought at `feedBuyFactor` (`planFeed`, `Job.load`), and stacks it on the field when it is done. The diary warns `FEED.warnDays` before it runs out. With the **feed contract** (`Farm.feedDeal`, the `feedContract` perk), `dailyFeedDeal` tops up every field under `FEED.dealTopUpDays` straight away, from the stores first, for `dealPerT` a tonne and `dealMonthly` on the 1st.
- Water and feed jobs (`isDelivery`) are a fixed trip (`DELIVERY`), not work by the hectare, stop only for storms (not snow or wet ground), have no contractor waiting time, and on the map the tractor parks by the field's trough.
- **Pasture:** capacity is `PASTURE_AU_PER_HA` animal units per hectare; each species' units are `au` in `SPECIES` (a cow is 1). A little overstocking is allowed before purchases are blocked, and heavy stocking slowly lowers health.
- **Feeding** happens daily:
  - Grazers on grass that's still growing (growth above `GRASS.grazeAbove`) graze it down instead of eating stored feed.
  - Otherwise they eat hay, or grain for pigs, from storage. Anything missing is bought at `ECONOMY.feedBuyFactor` × the market price.
  - Animals outdoors that don't graze enough still eat part rations (`outdoorFeedShare`).
  - If feed can't be paid for, health falls.
- **Production:**
  - **Cows:** milk every day (`SPECIES.cow.produce`: litres, price and dairy costs per litre), scaled by health. That works out to roughly 4,500 kr net per cow per year, and a test in `balance.test.ts` keeps it in a band.
  - **Calves** are born on 1 April (`SPECIES.cow.births`), scaled by health. Some join the herd as heifers and the rest are sold.
  - **Sheep:** wool sold on 1 June (`SPECIES.sheep.wool`). Lambs are born on 1 April; most are sold, and a share stay in the flock.
  - **Pigs:** piglets all year round. Most are sold as weaners (`youngPrice`, following the livestock market) without a diary line, and a few stay as room allows.
  - Births never exceed the space available.

- **Manure:** housed animals fill `s.manure` (capacity from `BUILDINGS[].manureStore`). Animals on pasture put their nitrogen straight onto the field.
- **Straw and bedding:** a cereal harvest can bale straw (`STRAW_PER_HA`; needs a baler and a spare tractor, or `BALE_CONTRACTOR_PER_HA` extra from the contractor). Housed animals use straw bedding, bought at `ECONOMY.feedBuyFactor` × when there's none ('Bedding').
- **Winter:** from November to March (`SEASON_MONTHS.housing`), dairy cows on pasture with no `WINTER_SHELTER` building (cowshed or barn) on their field give the difficulty's `winterMilkLoss` less milk, and on Challenging they also lose health.
- **Beef cattle** (`beef`): suckler cows with no milk and no dairy costs. Calves are born in April and sold as weaners on 1 October (`SPECIES.beef.weaners`).
- **Silage:** hay eaters take maize silage first, then hay. Cows and goats milk up to `SILAGE_MILK_BONUS` better on an all-silage ration.
- **Laying hens** (`hen`, in a `henhouse`): eggs every day, less egg costs, plus grain (`SPECIES.hen.produce`). Free-range hens on a field sell eggs at a premium and eat smaller rations. On Challenging a fox may take a few from a field with no henhouse on it.
- **Dairy goats** (`goat`, barn): milk every day like cows, on a smaller scale (`SPECIES.goat`). Kids are born on 1 April; some stay and the rest are sold. They feel the winter like dairy cows.
- **Beehives** (`bees`): no fence or building (`housedIn: null`), up to `HONEY.hivesPerHa` per ha on any field, among crops too, and they never block field work. `Herd.forage` builds from May to July from flowers on the farm (`flowerHa`: rapeseed, beans, wildflowers, and clover grass at half weight). Honey on 15 August: `count × (HONEY.base + HONEY.perForage × forage) × health` kg at `HONEY.price`; winter sugar on 1 October (`HONEY.winterFeed` a hive); a healthy apiary swarms on 1 May (`HONEY.swarm`). The player may set them at a spot on their field (`placeHives`, `Herd.spot`; `apply` checks it lies inside the field through `ApplyContext.inField`); moving them to another field forgets it. Hives raise the yield of `pollinated` crops (rapeseed, beans) by up to `HONEY.pollination` with a hive per hectare of them (`pollinationFactor`).

## Buildings
- Defined in `BUILDINGS`, which sets the footprint size in metres, storage, animal housing and machine slots.
- `BuildingDef.kind` says what a building is: a `building` proper, a `wing` of the farmhouse (see Farmstead below), or a `water` point for animals (see Animals). Water points have no lights at night, may stand on leased land and cost only `ECONOMY.relocateShare` of their price to move.
- Placement is checked in `geo/placement.validatePlacement`, which `apply` calls through the `ApplyContext` for every `placeBuilding` and `moveBuilding` command (the map also runs it to colour the ghost):
  - The footprint must lie fully inside a field you own (or lease, for a water point).
  - It can't overlap other buildings, roads or the farmhouse's courtyard. A farmhouse's courtyard must fit in the field too, and when the farmhouse moves, so must its wings.
- The farmhouse is free, there can only be one, and it must come first. It gives a few machine slots and a little storage (`BUILDINGS.farmhouse`).
- Demolishing refunds `ECONOMY.demolishRefund` of the build price.
- `moveBuilding` moves a building to a new spot on land you own, for `relocateCost`: `ECONOMY.relocateShare` of the build price, at least `ECONOMY.relocateMin`, so the free farmhouse still costs something to move. Animals and machines inside move with it. On the map, click a building to move or demolish it.

## Farmstead (`farmstead.ts`)
The farmhouse faces a gravel courtyard (`COURTYARD`, in the house's own frame), and wings can be built onto its three other sides, so the house and wings make a four-winged farm (firelænget gård). Every wing has the same footprint (`WING_SIZE`); `WING_SLOTS` says where each side's wing stands relative to the house.
- **Kept sides.** When the farmhouse is placed or moved, `apply` asks the `ApplyContext` which sides have room for a wing there (`wingRoom`) and stores them on the farmhouse (`Building.slots`). Those sides are kept for wings, inside the farmstead's gravel yard (`YARD`, `farmsteadBox`): nothing else may be built in the yard, and its land counts as built (`yardArea`, the box grown by the margin with rounded corners; the drawn edge wanders a little either side of it). A side without room is simply not kept, so a farmhouse still fits on narrow fields. Games from before slots were kept get them from the region when the host opens them (`refreshFarmsteads`).
- `buildWing` is a command of choices only (`{ wing, side }`): `apply` asks the `ApplyContext` where the wing would stand (`wingPlacement`, from `geo/placement.validateWing`: inside the farmhouse's field, clear of roads and of every building but the house and its wings) and the sim checks the rest: a farmhouse, the farm book, one wing of each kind, a free side that is kept for wings, and the money. The wing is a `Building` with `wing: side`.
- Wings can't be placed or moved on their own. Moving the farmhouse moves them: `apply` takes their new spots from `ctx.wingPose` and `moveBuilding` sets them. Demolishing a wing works like any building.
- **Hayloft** (basics): storage, cheaper per tonne than a barn.
- **Workshop** (*Farm workshop*): servicing costs `FARMSTEAD.workshopRepairShare` of the usual (`serviceCost`), and a breakdown takes `workshopBreakdownShare` of the time, with no mechanic's call-out. It also holds a machine.
- **Farmhand's flat** (*Farmhand*): your own machines work `FARMSTEAD.extraHours` longer each day. `startJob` bakes it into the job as `job.workUntil` (read by `jobWorking` and `jobActive`), so the map and the sim agree and a job ordered before the flat was built keeps its hours. The wage (`farmhandWage`) is paid on the 1st of the month ('Wages').
- **Farm shop** (*Farm shop*): every day up to `shopEggsPerDay` eggs, on Saturdays up to `shopPotatoesPerWeek` t of potatoes from store, and on honey day up to `shopHoneyKg` of honey are sold at the gate. The extra over the usual sale is booked as 'Farm shop' (`farmShopDay`, `shopHoney`).

## Sowing reminders
- `setSowReminder(farm, fieldId, crop, on)` keeps one reminder per field in `Farm.reminders` (added in save version 3).
- Every morning at 06:00, `tickHour` checks the reminders. When a crop's sowing window has opened, it writes a `reminder` diary entry with the field id and drops the reminder. Reminders for fields you no longer farm are dropped quietly.
- The UI turns `reminder` entries into notices that stay on screen until dismissed, with a button to open the field.

## Crop plan (`planning.ts`)
Learning the **Farm office** (business branch, after the farm shop and break crops) gives the `planner` perk and the Plan pane: one row per field on a timeline from 1 January this year to the end of the year after next (`PLAN_YEARS`).
- **State:** `Farm.plan` is a list of `PlannedCrop`s (`fieldId`, `crop`, the game `year` and `day` of year it is sown), sorted by sowing day. It is optional, so saves from before version 20 have none.
- **Commands:** `planCrop`, `movePlan` and `unplanCrop`, checked by `planBlocker`. A planned day must not be in the past and must be within the plan's years, on a field the farm farms, for an unlocked crop. It may be outside the crop's sowing window: `fieldTimeline` then warns of the out-of-season yield (`SOWING.outOfSeason`), as it does for a poor rotation. Plans on a field may not overlap: a harvested crop holds the field from sowing until `RIPE.spoilAfterDays` after it is expected to ripen; grass and cover crops hold only their sowing day, because they stay until the next crop is sown. A plan may overlap the crop in the ground now: the estimate is uncertain, so the pane only warns. The pane drops a crop on the day under the pointer and asks `previewSpot` (the blocker, or the warning and rotation the new plan would have) to colour the drop red, amber or green.
- **Estimates:** `ripeDay` steps day by day with `growthFactor` at each month's mean temperature (`MEAN_TEMP`) and no drought. It uses no randomness, so the pane, the notices and the tests agree; a real year can come a week or two either side. The crop in the ground is projected from its `growth` today (`sownDay` estimates when it went in). `fieldTimeline` gives the pane its bars, with the rotation note against the crops before (`rotationText`) and warnings.
- **Notices:** at 06:00 each day (`planNotices`, player farms with the perk), each plan sends at most one of each: *plough* a week before the sowing day, if the field is not ploughed and no crop is standing; *sow* on the day (adding "harvest the … first" if a crop is still standing); and, as a warning, *missed* once the sowing window has closed. A plan's window is `planWindow`: the sowing window its day falls in, or `OFF_WINDOW_SLACK_DAYS` (14) either side of a day outside the window. `PlannedCrop.told` remembers which were sent. They are `reminder` entries (`warn` for missed), which the UI shows as notices with Open field.
- **Done:** ordering sowing of the planned crop on that field within the plan's window (`planWindow`; `sownAsPlanned`, in `startJob`) takes the plan out; the field's own crop shows from then on. A field sold or handed back takes its plans with it (`dropField`). A missed plan stays until the player moves or removes it.
- **Later:** automation (a farm manager carrying out the plan) is meant to follow as a further node needing the farm office, reading the same `Farm.plan`.

## Goals and events
- `goals.ts`: three goals are rolled at farm start and every 1 January, sized to the farm (harvest X t, a break crop, a catch crop, fertility, a contract, a profit, herd size, land). Each one pays a grant ('Grants') once. Goals that are already met aren't offered. When "Getting started" is done, the hint card shows "This year".
- `events.ts`: each day has an `EVENT_CHANCE` of an event. Offers (`s.offers`, read through `offers.ts`) give cheaper land for two weeks, a machinery sale for a week, or a buyer paying over market for a week. The moments are an open farm day and a vet visit. Challenging adds hail, illness and broken fences.

## Onboarding
`Farm.flags` records one-off milestones (`job_plow`, `fenced`, `animals`, `harvested`, `sold`, …). They drive the "Getting started" checklist in `app/Hints.tsx` and several of the progression milestones below.

## Progression (`progress.ts`, content in `data/progression.ts`)
A new farm starts with the basics (`BASICS`): spring barley, winter wheat, oats, winter rye and grass; a small tractor, plough and seed drill; a farmhouse and a barn. Contractors still do every kind of job, spraying and hoeing included, so a harvest never needs a combine of your own. Everything else is learned in the **farm book** with **know-how**. All of this lives in `Farm.progress` (added in save version 13).
- **Earning know-how:** a new farm has a little to start with. Milestones are declared in `MILESTONE_SPECS` (a `GameFlag`, a measure with a target, or a profitable year); `progress.ts` turns them into `MILESTONES` with `measure`/`done`. Each pays know-how once: the first ploughing, sowing, harvest, sale and animals; a fulfilled contract; a profitable year, then 3, 5 and 8 of them (`profitableYears`, finished ledger years in profit); tonnes harvested in all (kept in `progress.harvestedT`), hectares farmed, animals kept, every goal met in a year, and net worth. The first-year milestones pay 1 each; each later step pays more (up to 8 for 20 M kr), so the dear nodes stay within reach of a growing farm. Every yearly goal met pays 1 more on top of its grant. `checkMilestones` runs every hour, so the cheer comes right after the moment.
- **Spending it:** `learnNode(w, farm, id)` spends the node's `cost` once every node in `requires` is learned. Costs grow with depth so the book lasts about eight to ten years: first steps 1–3 (soil care, grazing, contracts, beekeeping, workshop, own harvest), the middle 2–6, and the deepest nodes 7–10 (farmhand, farm office, organic, dairy); the whole book costs 107. Guards in `balance.test.ts` keep those deepest nodes out of reach of a perfect first year and the book between 80 and 95% of all the know-how a farm can earn in nine years. `TREE` has four branches (fields, machinery, livestock, business). Fields: soil care, break crops, root crops, field beans, sugar beet, organic, crop care (sprayer and row hoe), wildflower meadows. Livestock: grazing, beef, dairy, dairy goats, silage maize (with the forage harvester), pigs, beekeeping, laying hens. Nodes added after save version 13 start unlearned in older saves. Each node unlocks crops, machines, buildings, species or perks (`organic`, `contracts`, `hedges`, `planner`), and has a fixed `x`/`y` place in the farm book's drawing.
- **Locks:** `lockedReason(farm, kind, id)` gives the player-facing reason. `buyMachine`, `placeBuilding`, `buyAnimals`, `acceptContract`, `startOrganic` and sowing (in `jobBlocker`) check it before money. `rollGoals` skips contract and herd goals the farm can't work towards yet. Neighbours aren't gated.
- **Farm level:** `progress.earned` counts all know-how ever earned, and `farmLevel` turns it into one of the ten `LEVELS` (Smallholding at 0 to Landmark farm at 110). Levels only go up, so a save from before the 2026-10 rebalance keeps its level until its know-how catches up.
- **Celebrations:** a new level, a learned node and a milestone are logged as `kind: 'celebrate'` with a `celebrate` payload. `app/loop.ts` gathers levels and nodes into one card (`app/Celebration.tsx`) that pauses the game until the player carries on, and shows milestones as golden toasts.
- **Older saves** from before version 13 learn the whole farm book once they are fully upgraded (`backfill` in `save/persistence.ts`), and the milestones they have already reached are counted quietly.

## Neighbours (`rivals.ts`)
Up to `MAX_RIVALS` neighbouring farms, chosen on the start screen, race the players to a net worth (one of `RACE_TARGETS`). Each is a farm in `GameState.farms` (`r1`, `r2`, …) with an `npc` controller (`{ kind: 'npc', temper, prospects, work }`); the race is `world.race`. Neighbours came in save version 10 and became farms in version 16.
- **Setup:** after `startFarm`, `geo/rivals.rivalSeeds` picks a home field for each neighbour. Homes are well spaced but close to the player, and the choice is deterministic for the game's seed. It also lists the nearest fields, which `addRivals` stores as the controller's `prospects`. Every neighbour starts like a player, through the same `settleFarm`: the home field (always within the start budget) bought from savings and the start loan, which they pay back in the same monthly instalments.
- **Own random stream:** each neighbour draws from its own `rng`, so the weather, market and events roll exactly as in a game without neighbours. A test guards this.
- **Fields** are ordinary `FieldState`s and grow through the same `growFieldDay`/`weatherHit` as the player's fields. Work is abstract and done by contractors at `CONTRACTOR_PER_HA`:
  - `chooseCrop` scores the crops whose window opens soon by margin × rotation.
  - Sowing is paid when ordered, and the crop goes in after the contractor wait plus a day or two.
  - Ripe crops are harvested after a temper-dependent delay and sold straight off the field at `price × harvestQuality`. Neighbours keep no storage, machines, buildings or animals, and their field work isn't a `Job`: the work under way is in the controller's `work`.
  - Their money goes through `addMoney` like a player's, so they keep a ledger (sowing as one contractor bill, a harvest net of the contractor, rent and interest as one payment), but no farm book; `progress.harvestedT` counts what they harvest.
- **Tempers** (`STYLE` in `rivals.ts`): `careful` keeps a large reserve, never borrows to expand and only leases when it has cash to spare. `steady` buys or leases. `bold` borrows to buy, leases readily and grows potatoes.
- **Monthly:** neighbours pay lease and interest, and get the area payment in December. If cash runs out they borrow (up to the same `maxLoan` a player gets), and then shed land (the newest lease first, through `releaseField`). With some chance each month they buy the nearest affordable free prospect, or lease one, through the same `buyField`/`leaseField` a player's commands use, while keeping a reserve plus `WORKING_CAPITAL_PER_HA`. Land deals go into every player's diary as news (`news`), and so show as toasts.
- **Land conflict:** a field has one farm, recorded in `world.owners`; `buyField`/`leaseField` refuse a field another farm has, whoever asks. When a farm lets a field go, it is free again. `ownershipErrors` checks the record.
- **Race:** `farmNetWorth` counts cash, owned land, stored crops, machine resale, animals and half the build price of buildings, less the loan, for every farm alike (a neighbour has only cash and land). `standings` ranks every farm that has begun; `checkRace` runs once a day after all farms: the first farm past the target is the winner (`race.winner` is its id), announced once in every player's diary, and play carries on.
- **Balance:** each neighbour starts at a net worth of `ECONOMY.startMoney` (the savings). Steady and bold neighbours reach roughly 3–5 M kr in 10 years, while careful ones pay off the start loan and grow slowly. `balance.test.ts` guards their ten-year net-worth growth.

## Balance reference (approximate outcomes)

These are what the numbers in `sim/data/` add up to in play, not settings. Re-check them after tuning.

| Activity | Net per year |
|---|---|
| Spring barley after a break crop, contractor, fertiliser, owned land (including area payment) | about 7,500 kr per ha (about 6,400 before the area payment) |
| Winter wheat | about 1.3× the barley margin on good soil; rye wins below soil about 0.5, and oats beat barley on poor soil |
| Rapeseed / potatoes | about 1.6× / 2.3× the barley margin |
| Hay sold off grass, contractor mowing and baling (about 5 cuts) | about 5,000 kr per ha before the area payment, a little under barley |
| The same on leased land (`ECONOMY.leaseRate`), with one herbicide pass | about 1,800–2,700 kr per ha, depending on prices |
| Sugar beet, contractor | about twice the barley margin, delivered straight to the factory |
| Wildflower meadow | about 4,000 kr per ha in payments, with no work after sowing |
| Barley after barley without fertiliser, once the soil is worn | about 3,000 kr per ha or less |
| Beef cattle on grass | about 3,000 kr per cow, below dairy but with almost no work |
| Dairy on grass, fully stocked | about 10,000 kr per ha, plus calf sales; cows and fencing take about 3–4 years to pay back |
| Laying hens | about 65 kr per hen housed, 130 kr free-range (up to about 20,000 kr per ha of pasture) |
| Pigs | about 1,000 kr per pig housed, 2,000 kr out on a field, selling the weaners |
| Sheep | about 900 kr per ewe, lambs and wool |
| Own machines | a small tractor, plough and seed drill pay back in about 9 years on 30 ha; a combine in about 10 years on 80 ha. Contractors are cheaper on small farms |
| Dairy goats | about 900 kr per goat, plus kid sales |
| Beehives | about 300–1,500 kr per hive, more with flowers about; they also pollinate rapeseed and beans |
| Shelterbelt round a 10 ha cereal field | about 6,000 kr a year once grown (yield, payment), less the strip it takes; pays back its planting in about 10 years, more with storms, bees and pests counted |
| Farm shop | about 30,000 kr a year from 150+ hens, plus about 35,000 kr from potatoes in store and a little honey |
| Starting budget | `ECONOMY.startMoney` savings + `ECONOMY.startLoan` start loan over `ECONOMY.startLoanYears` |

When changing balance, update or extend the guard tests in `sim/balance.test.ts`.

## Saves (`save/persistence.ts`)
- A save is `JSON.stringify(GameState)`. `restore()` is the one way in, used by `deserialize` (import) and `loadGame`: it refuses anything that isn't a game, comes from a newer `SAVE_VERSION`, or was made on the old square maps (before version 17, `FIRST_ROUND_MAP_VERSION`), then runs `migrate()`. The save list shows the refused ones as "older map" (`opensOnThisMap`).
- `migrate()` holds one step per version after 17; each only fills in what its version added, from plain values. Anything that needs the current rules on a complete state runs afterwards in `backfill`: new commodities from `COMMODITIES` (`fillCommodities`). The steps for versions 1–16 went with the square maps (see git history).
- `saveGame` rejects when the browser won't store the game; callers handle it.
- `save/fixtures/` holds frozen saves written as old versions wrote them (an unversioned first save, and versions 13, 14 and 15); the tests check they are refused.
- Version 23 added troughs that run dry (`Building.fill`, unset counts as full), feed on the fields (`FieldState.feed`, `Job.load`) and the feed contract (`Farm.feedDeal`). All optional, so older saves need nothing filled in; animals already out in a field simply find no feed there.
- Version 21 added the lying snow, `World.weather.snow` (0 in older saves).
- Version 20 added the crop plan, `Farm.plan` (optional, so older saves need nothing filled in).
- Version 19 added the queue of field work for the farm's own machines (`Farm.queue`) and a spot for beehives (`Herd.spot`), both optional.
- Version 18 added `FieldState.hedge` (null in older saves) and `FieldState.naturalWater` (false in older saves until the host opens them: `HostCore.open` runs `refreshFieldFacts`, which asks the region) and tells farms with animals out that they now need water.
- Version 16 split the state into `{ version, world, farms }` (`splitFarms` in `migrate`): the shared fields move into `world`, the player's into farm `p1` (named "Farm 1", its stream from `farmRng`), each neighbour into a farm with its old id, name, colour, stream and fields and an `npc` controller (its tally of tonnes into `progress.harvestedT`; its books start empty), `world.owners` is filled from the farms, and a race won by `'player'` is now won by `'p1'`. Ids the player's farm made before keep their old form (`j7`). The steps before it work on the old flat shape, so they stay as they were. `persistence.test.ts` loads every fixture into the full current shape, checks the owners, and plays it on; a version 15 save made from a live game plays on exactly as the game it came from.
