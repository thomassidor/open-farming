# Simulation

The game rules live in `src/sim/`. The target feel is **cozy-light**: calm, readable and forgiving, loosely grounded in Danish farming. Prices are in DKK. Every content definition and balance number lives in `sim/data/` (one file per topic, all re-exported from `sim/data/index.ts`, so `import … from './data'` finds everything), and tests in `sim/balance.test.ts` guard the important ratios.

## Determinism
- `newGame(regionId, seed, difficulty?)` seeds a mulberry32 RNG whose state is stored in `GameState.rng`. The seed is required: the start screen passes `Date.now()`, so the sim never reads the clock. Use `rand(s)` or `randn(s)` from `rng.ts` in the sim, **never `Math.random()`**.
- The player and the neighbours share the same rules where they do the same thing: `crops.harvestField` (what a harvest yields and leaves behind), `economy.contractorPerHa`, `economy.monthlyCharges` and `economy.reduceLoan`. When refactoring, keep the order and number of `rand()` calls in every path, or saved games replay differently.
- The same seed and the same commands give the same state. The save round-trip test relies on this.
- Visual randomness in `src/map` (animals, cars) may use `Math.random()` because it isn't part of the game state.

## Calendar and sun (`calendar.ts`)
- `toDate(hour)` returns `{ year, month, day, hour, weekday, dayOfYear }`. Year 1 starts on 1 March.
- `isWorkHour(h)`: field work runs from `WORK_START` = 6 to `WORK_END` = 20.
- `sunElevation(hour, lat)` gives the sun's height in degrees. It uses solar declination, the equation of time and Danish summer time (April–October, approximated by month).
- `SEASON_MONTHS` names the stretches of the year the rules use, read with `inMonths(month, range)`: `dormant` (November–February, crops barely grow), `housing` (November–March, dairy animals want shelter), `grassGrowth` (April–October), `summer` (May–August: droughts and disease), `earlySummer` (May–July: insect outbreaks and bee forage) and `summerTime`. They overlap on purpose; each rule keeps its own.
- `DAY` = 24 hours.
- `darkness(hour, lat)` goes from 0 to 1. It is a smooth step from +2° down to −7° elevation, which covers civil twilight. Tests check real sunset times for Roskilde to within about 10 minutes.

## Weather (`weather.ts`)
- Rolled daily from Zealand-like monthly mean temperatures and rain chances. Possible weather: sun, cloud, rain, storm, snow and frost.
- `dryDays` counts consecutive dry days. More than `DROUGHT_DRY_DAYS` (12) in May–August is a drought (`isDroughtDay`), which slows growth and lowers crop health.
- `canWork(weather, harvesting)`: storms and snow stop all field work, and rain also stops harvesting and mowing.

## Land
- `landPrice(ha, soil) = ha × 115,000 × (0.7 + 0.6 × soil)`. Soil quality (0.45–1) comes from smooth seeded noise baked into the region file.
- Leasing costs 3.5% of the value a year, billed monthly. Selling returns 92%.
- **Start budget:** `startFarm` buys the home field from `startBudget()` = savings (`ECONOMY.startMoney`, 900,000 kr) + the bank's start loan (`ECONOMY.startLoan`, 1,000,000 kr). A field that costs more is refused, and the start screen shades those fields on the map (`MapView.setBudget`). What is left of the budget is the money to farm with. The purchase is booked as 'Home field' in the 'Starting capital' group, so it isn't counted in the year's result.
- **Start loan:** it is part of `s.loan`, and `s.startLoanLeft` (added in save version 12) tracks what is still owed on it. Each month `monthlyBills` pays an instalment of `startLoan / (startLoanYears × 12)` (30 years, about 2,800 kr) on top of the interest. Early repayments go off the start loan first, so it ends sooner. What is left of it is added to the credit line in `maxLoan`.
- `initialStatus(realCrop)`: fields whose real declared crop contains "græs" or "kløver" start as grass. All others start as stubble. `realCropId` matches the declared name against each crop's `realName` pattern in `CROPS`, grass first. `fields.makeField` builds a newly acquired field (player's or neighbour's).
- `effectiveHa` is the field area minus building footprints. Yields and pasture capacity use it.

## Difficulty
`GameState.difficulty` is `'cozy'` ("Relaxed", the default) or `'hard'` ("Challenging"), chosen on the start screen. Every penalty knob lives in `DIFFICULTY` in `data/difficulty.ts` and is read with `tuning(s)`: rotation penalty, winter milk loss, contract penalty, frost and storm damage, machine wear and breakdowns, contractor waits, and how hard weeds, pests and disease hit (`pestDamage`, cozy 1, hard 2). Adverse events (hail, illness, broken fences, a fox among free-range hens) only happen on Challenging.

## Soil fertility and rotation (`crops.ts`)
- Each field has `nitrogen` (0–`N_MAX` = 1.3, shown as fertility) and a `history` of its last three crops. New fields start at `0.6 + 0.3 × soil`, and the real 2026 crop counts as the previous crop.
- Yield is multiplied by `fertilityFactor(n) = 0.7 + 0.3 × min(1, n)` and by `rotation`, which is set when sowing from `rotationFactor(history, crop, penalty)`:
  - Each preceding crop of the same family (cereal, oilseed, pulse, root, ley) costs `rotationPenalty` (cozy 8%, hard 20%), twice that for roots (potatoes, sugar beet), never below ×0.5.
  - A cereal after a break crop (rapeseed, field beans, potatoes, sugar beet or grass) gets ×1.1. Catch crops and wildflowers don't count.
- Nitrogen goes out with each harvest or cut (`nUse`) and comes back from clover and field beans (`nFix` per growing day), ploughed-in grass (+0.1, `GRASS.plowedInN`), chopped straw (+0.03), catch crops (+0.25 × growth), manure on pasture, spread manure (+0.3), fertiliser (+0.35), poultry pellets (+0.25) and slow mineralisation (+0.03 a year).
- **Catch crop** (`catchCrop`, sown 1 August–15 September) and **wildflower meadow** (`wildflowers`, 1 April–15 June) are `cover` crops: they never ripen or harvest. Plough them in before the next crop.
- **Spreading** (`spread` job, `spreader` machine) takes a `source` from `SPREADS`: mineral fertiliser (700 kr/ha), poultry pellets (1,050 kr/ha, organic-approved), lime (600 kr/ha) or 25 t/ha of stored manure. It is allowed until a crop is half grown.

## Lime (`crops.ts`)
- Each field has `lime` (0 sour to 1), starting at `0.55 + 0.4 × soil`. It leaches away at `LIME.lossPerYear` (0.04), and each dose of mineral fertiliser takes another 0.03. Liming adds 0.35.
- `limeFactor(f, crop) = 1 − limeSense × max(0, 0.7 − lime) / 0.7`. `limeSense` defaults to 0.25; beans and beet use 0.5, rye 0.1. Neighbours lime below 0.45.

## Weeds, pests and disease (`protection.ts`)
Gentle by design: an untreated crop loses roughly 5–15% on Relaxed and about twice that on Challenging. A test guards both and checks that an early herbicide pays for itself.
- Each field has `weeds`, `pests` and `disease` (0–1) and `damage`, the share of this crop's yield already lost (at most 0.6). They reset at sowing, ploughing and harvest. `expectedYield` multiplies by `1 − damage`, and quality drops by `0.3 × damage`.
- `CropDef.pressure` sets per-crop sensitivities (default 1): beet 1.6 for weeds, rapeseed 1.5 for pests (pollen beetles), potatoes 1.8 for disease (blight), rye 0.7 for weeds and 0.6 for disease.
- **At sowing** (`seedWeeds`): 0.1 × sensitivity, ×1.8 drilled into stubble, +0.1 after the same family, +0.05 on organic farms.
- **Daily** (`dailyPressure`, player's fields only, so the neighbours' random streams are untouched; neighbours pay `CROP_PROTECTION_PER_HA` at sowing instead):
  - Weeds multiply until the canopy closes at growth 0.5: about fourfold, so a field cleaned early stays clean.
  - Pests break out in May–July on warm days (≥ 12 °C), less often with wildflowers on the farm (`outbreakReduction`: up to −50% with a tenth of the farm in flower), then build until it cools.
  - Disease starts and spreads on damp, mild days (soil moisture > 0.6, ≥ 10 °C) and eases in dry spells.
  - Damage grows by `0.002 × pestDamage × (0.6 weeds + 0.6 pests + 0.7 disease) × growthFactor`, so winter costs little.
  - Crossing `PRESSURE.careAt` (0.3) writes one warning to the diary, and `needsCare(f)` marks the field for the UI. Every pressure number is in `PRESSURE` (`data/soil.ts`); pest and disease names are `pestName`/`diseaseName` in `CROPS`.
- **Treatments:** the `spray` job (`sprayer`) with a `product` from `SPRAYS`: herbicide (until growth 0.5), insecticide, fungicide and ladybirds (biocontrol, organic-approved). The `weed` job ("Hoe", `weeder`) cuts weeds by 65% until growth 0.35. Organic farms can't use the chemicals. Spraying stops in rain.

## Field lifecycle
```
stubble ──plough──► plowed ──sow(crop)──► growing ──(growth≥1)──► ripe ──harvest──► stubble
   │                                                                          
   ├──sow(grass)──► grass ◄──mow (growth resets to 0.08)
   └─────────────── grass ──plough──► plowed
```
- **Growth** goes from 0 to 1. Each day adds `growthFactor(month, temp, dryDays) / growDays`. Winter (November–February) is slow: 0.12–0.25.
- **Ripe** crops spoil after 21 days: health drops each day.
- **Yield** = `baseYield × effectiveHa × soilFactor × health × sowFactor × rotation × fertilityFactor × limeFactor × pollinationFactor × (1 − damage)`, where `soilFactor = 1.15 − soilWeight × (1 − soil)` (`soilWeight` 0.45 by default, so `0.7 + 0.45 × soil`; hardy rye uses 0.2).
- **Crops at a glance:** spring barley, winter wheat, oats and winter rye (frost-hardy, good on poor soil) are cereals; winter rapeseed is an oilseed; field beans are a pulse that fixes nitrogen; potatoes and sugar beet are roots; silage maize is a cereal chopped by the forage harvester into `silage`; grass & clover is the ley. Sugar beet's commodity is `direct`: it goes straight to the factory at harvest (`sellDirect`) and is never stored.
- **sowFactor** is set when sowing: in season ×1, out of season ×0.55; sown on stubble without ploughing ×0.85.
- **Grass** is perennial. It regrows from April to October, and mowing yields hay in proportion to growth (at least `GRASS.mowFrom` = 0.35 needed to mow).

## Field work (`jobs.ts`)
- Kinds: `plow`, `sow`, `harvest`, `mow`, `spread`, `spray` and `weed`. `implementFor(kind, crop)` picks the machine: plough, seed drill, mower, spreader, sprayer, row hoe, combine, root harvester or forage harvester.
- `jobBlocker(s, f, kind, crop?)` says why a job can't start:
  - A field with animals can't be ploughed.
  - It can only be sown with grass, which they can then graze.
  - Grass must be ploughed before any other crop is sown.
- `quoteJob` has two options:
  - **Contractor:** always available. Charges `CONTRACTOR_PER_HA` plus seed, and works at the implement's standard capacity.
  - **Own machines:** needs a free implement and, for implements that need one, a free tractor. Costs `OWN_COST_PER_HA` (160 kr) for fuel and wear, plus seed. A large tractor works 1.7× faster.
- Progress is `rate` per working hour (`1 / hours`, with at least 0.25 h). It only advances in work hours and workable weather. While a job waits, the field panel shows why.
- **Driving out:** `startJob` takes an optional trip (`from`, `hours`) worked out by `geo/dispatch` from the road map. The sim has no roads of its own, so the trip is passed in like any other command argument.
  - The machines set off at the first workable hour **after** the hour the job was ordered in (`createdHour`), so a job never starts mid-hour.
  - Trip time is `TRAVEL.setupHours + km / TRAVEL.kmPerHour`, about 1–3 game hours. The road speed (3 km per game hour) is deliberately slow so the drive reads as a trip; machines still outpace the near-real-time cars at Normal speed. Once on the road they keep driving, even past 20:00, then wait at the field.
  - `jobStint(s, job, x, hour)` splits an hour into driving and working. `hourlyJobs` and the map both use it, and `jobPhase` (queued, driving, working, returning) is built on top of it, so the drawn machine always matches the sim.
- When a job completes, the field status changes, the harvest goes into storage, and the machines are freed.

## Weather risk
- `weather.soilMoisture` is a bucket: it keeps 80% a day, rain adds 0.3, a storm 0.4, snow 0.1, sun dries 0.05. Above 0.85 ploughing, sowing and spreading stop; above 0.9 harvesting stops too (`weatherBlock`). The drought rule still uses `dryDays`.
- Hard frost costs small winter crops (growth below 0.12) `frostKill` health; a storm costs nearly ripe combine crops `stormLodging`.
- Grain combined while the soil moisture is above 0.6 is dried: 70 kr/t ('Drying') and −0.05 quality.

## Machines and contractors
- Machines have `hours` and `condition`. Each working hour costs `wearRate` condition. Below 0.5 a crew slows down (`conditionSpeed`, baked into the job rate at order time so the map stays in step). Below `WEAR.breakdownBelow` (0.3) each working hour has a `breakdownChance` of pausing the job for 6–24 h (`job.brokenUntil`) and a call-out of 2% of the price. All in `WEAR` (`data/machines.ts`). Tractors are flagged `tractor: true` in `MACHINES`.
- `repairMachine` costs `repairCost` = `price × (1 − condition) × 0.2`. Resale is `resaleValue` = `60% × (0.5 + 0.5 × condition)` of the purchase price. Both are in `economy.ts`.
- `contractorWait(s, kind, dayOfYear)` is a deterministic bell curve: harvest and mowing peak in mid-August, and on Challenging ploughing and sowing peak in April. The job gets `startAfter`, and the field panel shows the wait.

## Storage and market (`economy.ts`)
- Storage capacity is the sum of `BUILDINGS[].storage`: the farmhouse holds 120 t, a barn 450 t, a silo 900 t. A harvest that doesn't fit is sold straight off the field at 80%.
- `price = basePrice × seasonal(month) × drift`. Seasonal swing is ±7%. Drift is a daily random walk pulled back towards 1 and clamped to 0.8–1.25. Livestock prices share one drift value.
- Loans: up to what is left of the start loan + `400,000 + 60% of land value`, at 4.5% a year, with interest billed monthly.
- `addMoney(s, amount, category)` updates money, the yearly ledger and the monthly buckets in `finance.months`, all shown in Finance. Always use it rather than changing `s.money` directly. The category is a `LedgerCategory`: a key of `CATEGORY_GROUPS` in `data/ledger.ts`, so add new categories there (with their statement group) or they won't compile. `sim/finance.ts` groups categories into the statement and values the farm (`worthParts`, `playerNetWorth`, also used for the race); `yearResult` is everything outside the `financing` group.

- **Quality:** each harvest gets `harvestQuality(f)` (0.8–1.15) from health, fertility and a break crop, mixed into `s.quality[c]` as a weighted average. `salePrice = price × quality × organic premium × buyer premium`. 1.05 and above is premium (malting barley, bread wheat); below 0.92 is feed grade.
- **Contracts** (`contracts.ts`): for the commodities flagged `contracts: true` in `COMMODITIES`, on 1 March (and at farm start) and 1 September, two or three offers at 5–15% over spot, sized to the farm. Spring offers are due 1 December and autumn offers 1 May; an offer stays open 30 days. A missed deadline costs `contractPenalty` (cozy 10%, hard 25%) of the undelivered value.
- **EU area payment:** on 1 December, 1,500 kr per ha farmed plus 400 kr per ha under grass or a catch crop, or 2,500 kr per ha under a wildflower meadow ('Subsidies').
- **Organic:** `startOrganic` begins a two-year conversion. No mineral fertiliser or chemical sprays from day one (pellets, manure, lime, ladybirds and the hoe are fine); once certified, crops sell ×1.35 and milk and eggs ×1.2.
- `priceHistory` keeps a weekly price sample for 52 weeks, for the market sparklines.
- `finance.weekly` keeps a weekly cash and net-worth sample for 104 weeks, and `finance.months` keeps income and costs by month for 24 months, for the Finance charts.

## Animals (`animals.ts`)
Each species is described in `SPECIES` (`data/animals.ts`): what it eats and where, whether it `grazes`, its `outdoorFeedShare`, whether it wants `winterShelter`, and what it gives: daily `produce` (milk or eggs), `wool`, `births` (in a month, or a trickle all year) or suckler `weaners`. `dailyAnimals` is one loop over these; only beehives keep a yearly round of their own.
- Animals live in herds. A herd has a species, a count, a health value and a location: a fenced field or a matching building (cowshed, barn for sheep, pigsty).
- **Pasture:** capacity is `PASTURE_AU_PER_HA` = 2 animal units per hectare, with 1.5× allowed before purchases are blocked. A cow is 1 AU, a sheep 0.18, a pig 0.25. Stocking above 1.6× slowly lowers health.
- **Feeding** happens daily:
  - Grazers on grass that's still growing (growth above `GRASS.grazeAbove`, 0.08) graze it down instead of eating stored feed.
  - Otherwise they eat hay, or grain for pigs, from storage. Anything missing is bought at 1.3× the market price.
  - Pigs outdoors always need half rations.
  - If feed can't be paid for, health falls.
- **Production:**
  - **Cows:** 22 L of milk a day at 3.1 kr/L, scaled by health, minus **dairy costs of 2.3 kr/L**. That works out to roughly 4,500 kr net per cow per year. A test keeps it between 2,000 and 8,000 kr.
  - **Calves** are born on 1 April, at 85% of cows × health. 30% join the herd as heifers and the rest are sold at 1,500 kr each.
  - **Sheep:** wool sold on 1 June (4 kg per sheep at 18 kr/kg). Lambs born on 1 April at 1.5 per sheep.
  - **Pigs:** piglets all year round.
  - Births never exceed the space available.

- **Manure:** housed animals fill `s.manure` (capacity from `BUILDINGS[].manureStore`: cowshed 800 t, pigsty 600 t, barn 150 t, farmhouse 50 t). Animals on pasture put their nitrogen straight onto the field.
- **Straw and bedding:** a cereal harvest can bale straw (3 t/ha; needs a baler and a spare tractor, or +250 kr/ha from the contractor). Housed animals use straw bedding, bought at 1.3× when there's none ('Bedding').
- **Winter:** from November to March (`SEASON_MONTHS.housing`), dairy cows on pasture with no `WINTER_SHELTER` building (cowshed or barn) on their field give `winterMilkLoss` less milk (cozy 15%, hard 35%), and on Challenging they also lose health.
- **Beef cattle** (`beef`): suckler cows with no milk and no dairy costs. Calves are born in April (0.9 per cow) and sold as weaners on 1 October for about 5,500 kr each.
- **Silage:** hay eaters take maize silage first, then hay. Cows and goats milk up to `SILAGE_MILK_BONUS` (8%) better on an all-silage ration.
- **Laying hens** (`hen`, `henhouse` for 1,200): 0.8 eggs a day at 1.20 kr less 0.65 kr/egg costs, plus grain. Free-range hens on a field sell ×1.25 and eat 70% rations. About 100–200 kr per hen a year. On Challenging a fox may take a few from a field with no henhouse on it.
- **Dairy goats** (`goat`, barn): 2.4 L a day at 5.8 kr less 4.7 kr/L, about 900 kr per goat a year. Kids on 1 April (1.6 each): a quarter stay, the rest sell at 400 kr. They feel the winter like dairy cows.
- **Beehives** (`bees`): no fence or building (`housedIn: null`), up to 3 hives per ha on any field, among crops too, and they never block field work. `Herd.forage` builds from May to July from flowers on the farm (`flowerHa`: rapeseed, beans, wildflowers, and clover grass at half weight). Honey on 15 August: `count × (8 + 25 × forage) × health` kg at 60 kr; winter sugar on 1 October costs 150 kr a hive; a healthy apiary swarms on 1 May (+10%). Hives raise the yield of `pollinated` crops (rapeseed, beans) by up to 10% with a hive per hectare of them (`pollinationFactor`).

## Buildings
- Defined in `BUILDINGS`, which sets the footprint size in metres, storage, animal housing and machine slots.
- Placement is checked in `geo/placement.validatePlacement`:
  - The footprint must lie fully inside a field you own.
  - It can't overlap other buildings or roads.
- The farmhouse is free, there can only be one, and it must come first. It gives 3 machine slots and 120 t of storage.
- Demolishing refunds 30% (`ECONOMY.demolishRefund`).
- `moveBuilding` moves a building to a new spot on land you own, for `relocateCost`: 25% of the build price, at least 30,000 kr, so the free farmhouse still costs something to move. Animals and machines inside move with it. On the map, click a building to move or demolish it.

## Sowing reminders
- `setSowReminder(s, fieldId, crop, on)` keeps one reminder per field in `GameState.reminders` (added in save version 3).
- Every morning at 06:00, `tickHour` checks the reminders. When a crop's sowing window has opened, it writes a `reminder` diary entry with the field id and drops the reminder. Reminders for fields you no longer farm are dropped quietly.
- The UI turns `reminder` entries into notices that stay on screen until dismissed, with a button to open the field.

## Goals and events
- `goals.ts`: three goals are rolled at farm start and every 1 January, sized to the farm (harvest X t, a break crop, a catch crop, fertility, a contract, a profit, herd size, land). Each one pays a grant ('Grants') once. Goals that are already met aren't offered. When "Getting started" is done, the hint card shows "This year".
- `events.ts`: there's a 2.5% chance of an event each day. Offers (`s.offers`, read through `offers.ts`) give land 10% cheaper for 14 days, machines 15% off for 7 days, or a buyer paying 20% over market for 7 days. The moments are an open farm day and a vet visit. Challenging adds hail, illness and broken fences.

## Onboarding
`GameState.flags` records one-off milestones (`job_plow`, `fenced`, `animals`, `harvested`, `sold`, …). They drive the "Getting started" checklist in `app/Hints.tsx` and several of the progression milestones below.

## Progression (`progress.ts`, content in `data/progression.ts`)
A new farm starts with the basics (`BASICS`): spring barley, winter wheat, oats, winter rye and grass; a small tractor, plough and seed drill; a farmhouse and a barn. Contractors still do every kind of job, spraying and hoeing included, so a harvest never needs a combine of your own. Everything else is learned in the **farm book** with **know-how**. All of this lives in `GameState.progress` (added in save version 13).
- **Earning know-how:** a new farm has 2. Milestones are declared in `MILESTONE_SPECS` (a `GameFlag`, a measure with a target, or a profitable year); `progress.ts` turns them into `MILESTONES` with `measure`/`done`. Each pays 1–2 once (first ploughing, sowing, harvest, sale and animals; a fulfilled contract; a profitable year; 100/500/2,000 t harvested in all, kept in `progress.harvestedT`; 20/50/100 ha; 50 animals; every goal met in a year; a net worth of 3 or 5 M kr). Every yearly goal met pays 1 more on top of its grant. `checkMilestones` runs every hour, so the cheer comes right after the moment.
- **Spending it:** `learnNode(s, id)` spends the node's `cost` once every node in `requires` is learned. `TREE` has four branches (fields, machinery, livestock, business) and holds about 38 know-how in all. Fields: soil care, break crops, root crops, field beans, sugar beet, organic, crop care (sprayer and row hoe), wildflower meadows. Livestock: grazing, beef, dairy, dairy goats, silage maize (with the forage harvester), pigs, beekeeping, laying hens. Nodes added after save version 13 start unlearned in older saves. Each node unlocks crops, machines, buildings, species or perks (`organic`, `contracts`), and has a fixed `x`/`y` place in the farm book's drawing.
- **Locks:** `lockedReason(s, kind, id)` gives the player-facing reason. `buyMachine`, `placeBuilding`, `buyAnimals`, `acceptContract`, `startOrganic` and sowing (in `jobBlocker`) check it before money. `rollGoals` skips contract and herd goals the farm can't work towards yet. Neighbours aren't gated.
- **Farm level:** `progress.earned` counts all know-how ever earned, and `farmLevel` turns it into one of the ten `LEVELS` (Smallholding to Landmark farm).
- **Celebrations:** a new level, a learned node and a milestone are logged as `kind: 'celebrate'` with a `celebrate` payload. `app/loop.ts` gathers levels and nodes into one card (`app/Celebration.tsx`) that pauses the game until the player carries on, and shows milestones as golden toasts.
- **Older saves** from before version 13 learn the whole farm book once they are fully upgraded (`backfill` in `save/persistence.ts`), and the milestones they have already reached are counted quietly.

## Neighbours (`rivals.ts`)
Up to four neighbouring farms, chosen on the start screen (0–4), race the player to a net worth (5, 10 or 20 M kr). They live in `GameState.rivals`, and the race in `GameState.race`. Both were added in save version 10.
- **Setup:** after `startFarm`, `geo/rivals.rivalSeeds` picks a home field (6–25 ha) for each neighbour. Homes are well spaced but close to the player, and the choice is deterministic for the game's seed. It also lists the 25 nearest fields, which `addRivals` stores as `prospects`. Every neighbour starts like the player: the home field (always within the start budget) bought from savings and the start loan, which they pay back in the same monthly instalments.
- **Own random stream:** each neighbour draws from its own `rng`, so the weather, market and events roll exactly as in a game without neighbours. A test guards this.
- **Fields** are ordinary `FieldState`s and grow through the same `growFieldDay`/`weatherHit` as the player's fields. Work is abstract and done by contractors at `CONTRACTOR_PER_HA`:
  - `chooseCrop` scores the crops whose window opens within 30 days by margin × rotation.
  - Sowing is paid when ordered, and the crop goes in after the contractor wait plus 1–3 days.
  - Ripe crops are harvested after a temper-dependent delay and sold straight off the field at `price × harvestQuality`. Neighbours keep no storage, machines, buildings or animals.
- **Tempers:** `careful` keeps a large reserve, never borrows to expand and only leases when it has cash to spare. `steady` buys or leases. `bold` borrows to buy, leases readily and grows potatoes.
- **Monthly:** neighbours pay lease and interest, and get the area payment in December. If cash runs out they borrow, and then shed land (the newest lease first). With some chance each month they buy the nearest affordable free prospect, or lease one, while keeping a reserve plus 5,000 kr working capital per hectare. Land deals are logged as toasts.
- **Land conflict:** `buyField`/`leaseField` refuse a neighbour's field. When a neighbour lets a field go, it is free again.
- **Race:** `playerNetWorth` counts cash, owned land, stored crops, machine resale, animals and half the build price of buildings, less the loan. `rivalNetWorth` counts cash and owned land, less the loan. `checkRace` runs daily: the first farm past the target is the winner, announced once with a sticky notice, and play carries on.
- **Balance:** each neighbour starts at a net worth of 900,000 kr (the savings). Steady and bold neighbours reach roughly 3–5 M kr in 10 years, while careful ones pay off the start loan and grow slowly. `balance.test.ts` guards a 1.3–6× net-worth growth over ten years.

## Balance reference (approximate)

| Activity | Net per year |
|---|---|
| Spring barley after a break crop, contractor, fertiliser, owned land (including area payment) | about 7,000 kr per ha |
| The same on leased land (3.5% lease), with one herbicide pass | about 1,800–2,700 kr per ha, depending on prices |
| Sugar beet, contractor | about twice the barley margin, delivered straight to the factory |
| Wildflower meadow | about 4,000 kr per ha in payments, with no work after sowing |
| Barley after barley without fertiliser, once the soil is worn | about 3,000 kr per ha or less |
| Beef cattle on grass | about 3,000 kr per cow, below dairy but with almost no work |
| Dairy on grass, 2 cows per ha | about 10,000 kr per ha, plus calf sales; cows and fencing take about 3–4 years to pay back |
| Laying hens | about 100 kr per hen housed, 200 kr free-range |
| Dairy goats | about 900 kr per goat, plus kid sales |
| Beehives | about 300–1,500 kr per hive, more with flowers about; they also pollinate rapeseed and beans |
| Starting budget | 900,000 kr savings + 1,000,000 kr start loan (30 years) |

When changing balance, update or extend the guard tests in `sim/balance.test.ts`.

## Saves (`save/persistence.ts`)
- A save is `JSON.stringify(GameState)`. `restore()` is the one way in, used by `deserialize` (import) and `loadGame`: it refuses anything that isn't a game or comes from a newer `SAVE_VERSION`, then runs `migrate()`.
- `migrate()` starts with `s.version ??= 1` (the first saves had no version, nor a region: they get Kirke Hyllinge). Each step only fills in what its version added, from plain values. Anything that needs the current rules on a complete state runs afterwards in `backfill`: new commodities from `COMMODITIES` (`fillCommodities`) and, for saves from before version 13, the farm book.
- `saveGame` rejects when the browser won't store the game; callers handle it.
- `save/fixtures/` holds frozen saves written as old versions wrote them (an unversioned first save and a version 13 save). `persistence.test.ts` loads each into the full current shape and plays it on.
