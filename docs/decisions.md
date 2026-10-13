# Decisions

Short records of choices that shape the code, newest last, so they aren't argued again. Add one when you make a choice someone could reasonably undo.

## 2026-10 · Multiplayer: competing farms, host in a tab
**Decision.** Multiplayer means several farms competing in one region. One player's tab hosts the authoritative simulation; others send commands and receive state. The host code stays pure so it can move to a Web Worker or a Node server without changes.
**Why.** Keeps the game a static app for now, with no backend to run. Server-authoritative (rather than lockstep) because the sim's floating-point maths may differ between JavaScript engines, and late joiners need a snapshot anyway.
**See.** [multiplayer.md](multiplayer.md).

## 2026-10 · Commands are data
**Decision.** Player actions are JSON `Command` objects applied by one `apply(state, farmId, cmd)` function, not closures passed to `act()`.
**Why.** Needed to send actions over a network; also gives replays, reproducible bug reports and scripted tests.

## 2026-10 · World and farm state, separate random streams
**Decision.** `GameState` is `{ world, farms }`. World randomness and each farm's randomness use separate generators.
**Why.** One player's choices must not change another player's weather or luck, and a field must have exactly one owner.

## 2026-10 · Geometry reaches `apply` through a context; the command log is kept outside the save
**Decision.** `apply(s, farmId, cmd, ctx)` takes an `ApplyContext` (field facts, job trips, building placement, neighbour homes), defined in the sim and implemented from the region in `geo/context.ts`. The log of applied commands lives beside the game (`sim/replay.ts`, kept by the app), not in `GameState`.
**Why.** `apply` must check placement and work out routes itself, because a remote sender can't be trusted, but the sim has no geometry and must not import `geo/`. Keeping the log out of the save keeps saves small; a replay record carries its own start state.

## 2026-10 · Farm code takes `(w, farm)`
**Decision.** After the world/farm split, a function about one farm takes the world and that farm, `(w: World, farm: Farm, …)`, or `(farm, …)` when it needs nothing from the world; world code takes `(w, …)`. Only what spans farms takes the whole `GameState`: the clock, `apply`, the land commands (they write `world.owners` and name the farm that has a field), the race and the ownership check.
**Why.** A farm's rules then can't read or change another farm by accident; the type says what a function may touch. The alternative, `(s, farmId)`, looks each farm up again everywhere and leaves every other farm in reach.

## 2026-10 · Neighbours are farms, sharing the players' land rules
**Decision.** Computer neighbours are `Farm`s with an `npc` controller (`temper`, `prospects`, `work`). They start through `settleFarm` and buy, lease and give up land through the same `buyField`, `leaseField` and `releaseField` as a player's commands, called directly rather than through `apply` (which takes player farms only). Their field work stays abstract: a contractor after a wait, no machines, buildings, animals or farm book. Their money goes through `addMoney`, grouped exactly as before, so the split changed no outcome.
**Why.** One place decides who may farm what. Giving neighbours real jobs and machines would change their balance and their random draws, so it is a separate step with its own guard tests.

## 2026-10 · One market, and sales don't move prices (for now)
**Decision.** Every farm sells at the world's prices; selling doesn't move them, as in single-player.
**Why.** Keeps single-player balance and determinism as they were. With several players this lets one farm sell without cost to itself; options are in [multiplayer.md](multiplayer.md#the-market-open-question).

## 2026-10 · The game runs behind a host; updates are JSON patches
**Decision.** The live game lives only in `HostCore` (`src/host/core.ts`), which also owns the clock and the replay log; the page keeps a read-only copy brought up to date by protocol messages (`src/host/protocol.ts`): a full snapshot on open and resync, then a patch after every step that ran a game hour or a command. Patches replace values at paths up to four levels deep (`farms.p1.fields.f12`), found by comparing each part's JSON with what was last sent. The same messages are what a `RemoteHost` will send over the network.
**Why.** Measured on a five-year farm with three neighbours: the state is 72 KB of JSON; a full copy costs about 1 ms to `structuredClone` and 0.5 ms each way through `postMessage`, cheap at 10 updates a second but 3.5 MB/s at the one-per-game-hour rate that keeps machines smooth at Very fast, and far too much for a network. Patches average about 1 KB per game hour on that farm (270 bytes in the smoke test's young farm, 13 KB/s at Very fast) and the diff costs about 0.5 ms, in the worker. A per-farm version counter would still send whole farms (11–27 KB); a fine-grained patch costs no more to make and serves both the worker and the network. Comparing JSON text, rather than tracking changes in the sim, keeps the sim untouched and makes the client's copy exactly equal to the host's (a test checks this as text over two years of play).

## 2026-10 · Round regions keep whole fields; older saves are refused
**Decision.** Each region is a circle (3.45 km radius, 50% more land than the 5 × 5 km boxes) and keeps every field with a point inside it (`turf.pointOnFeature`) whole, rather than clipping fields to the edge. The land beyond is dimmed on the map. Re-baking renumbered every field, so saves from before version 17 are refused with a calm message instead of being migrated; the migration steps for versions 1–16 and their tests went with them (see git history).
**Why.** Clipped fields gave odd straight-edged shapes that no farmer works, and a circle reads as "the area around the village" better than a box. Keeping the old square files beside the new ones so old saves could open would have doubled the data and the code paths for a game this young; a centroid test was rejected because a concave field's centroid can lie outside it.

## 2026-10 · The worker loads the region itself, and the game runs in a worker by default
**Decision.** `WorkerHost` sends the worker the region's URL, and the worker fetches and builds the same baked JSON the page loaded (the browser's cache serves it), rather than the page posting the region across. The app uses the worker unless `?host=local`, there are no module workers, or the worker fails to start; `LocalHost` runs the same core in the page.
**Why.** The regions are 0.9–2.9 MB of geometry (they were up to 6.5 MB before buildings were baked as points): cloning them across would cost the main thread tens of milliseconds at every region change, and a Node host will read the same file from disk, so "a region id or URL in, the host loads it" is the shape every host shares. The worker keeps ticks and diffs off the main thread; the in-page host stays for tests, debugging and old browsers.

## 2026-10 · Contractors come from yards on the round map, the nearest by road
**Decision.** `contractorYards` only picks farmyards inside the circle, though the bake keeps buildings 600 m past it. For a job, `Dispatch.yard` picks the yard with the shortest road route to the field (three routes per field, cached), not the yard nearest as the crow flies.
**Why.** Yards beyond the edge sent contractors out of the dimmed land. In Jyllinge, picking by straight-line distance sent contractors to fields across Roskilde Fjord the long way round: 40 fields took 3.7–4.2 h a trip. By road, the slowest trip in any region is 3.2 h. Building a region's dispatch costs about 0.3 s, and the extra routes are only worked out when a job needs them.

## 2026-10 · Renamed to Homefield Farms; storage keys stay
**Decision.** The game is called Homefield Farms (after Marklands). As with the earlier rename, the name changed everywhere players and developers read it, and in downloaded file names, but browser storage keys stay as they are: `open-farming:region`, `open-farming:daynight`, `marklands.analytics`, and the replay format's `kind: 'open-farming-replay'`.
**Why.** Renaming the keys would quietly forget each player's settings, including their choice about usage counts, for no gain a player can see.

## 2026-10 · Renamed to Marklands; internal ids keep `open-farming`
**Decision.** The game is called Marklands (briefly Markland Farms; *mark* is Danish for field; Markland is the land west of Greenland in the Norse sagas). The name changed everywhere players and developers read it, but the browser storage keys (`open-farming:region`, `open-farming:daynight`) and the replay format's `kind: 'open-farming-replay'` stay as they are. Player-visible changes get a line in `src/app/changelog.ts`, which the About page shows.
**Why.** Renaming the keys would quietly forget each player's chosen place and day/night setting, and renaming the replay kind would refuse every replay file already saved, for no gain a player can see.

## 2026-10 · Water and feed are carted out to the fields
**Decision.** Troughs run dry (three weeks at their full stocking) and are refilled by a tractor job with a water tank; a well on a field keeps its troughs full. Animals out on a field eat only feed carted out to that field with a trailer; housed animals are still fed from the yard stores automatically. A feed contract, signed once for the whole farm, has a merchant top up every field all year, delivered at once with no machines on the map. Dug ponds are no longer built, as they would make troughs and wells pointless; ones already standing keep working.
**Why.** The player asked for looking after animals to be real work with unlocks that take it off your hands. The water level is kept per trough, so a moved trough takes its water with it, and troughs drain in proportion so they run dry together; per field would have been simpler but loses that. The contract delivers instantly because a lorry trip per field every fortnight adds map traffic and no decisions.

## 2026-10 · Animals out on a field need water there
**Decision.** Like the fence, water is a requirement: no animals (beehives aside) on a field without a trough, a dug pond or natural water, and no more than the water serves. Water points are buildings of `kind: 'water'`; natural water comes from the OSM water polygons already in the region files, worked out per field when the field is taken on. Saves from before get the fact filled in from the region when the host opens them, and animals already out without water lose condition until the player puts up a trough.
**Why.** Making the farm your own should have a function, and the player asked for real requirements. A trough is cheap, so it is a small task that makes the player look at the pasture, not a cost that changes the balance; natural water makes the real landscape matter. Working out natural water at region load for every field was rejected because it isn't needed until a field is farmed.

## 2026-10 · The farmhouse grows wings on fixed sides of a courtyard
**Decision.** Wings (hayloft, workshop, farm shop, farmhand's flat) join the farmhouse on its left, right and far side of a courtyard, at fixed spots (`WING_SLOTS`), rather than being placed freely near it. The command names only the wing and the side; the host works out where it stands, and moving the farmhouse moves its wings. The courtyard counts as built land and nothing else may be built on it.
**Why.** It reads as one farmstead, the Danish four-winged farm, and it is easy to get right on the map. Free placement within a distance of the house was fiddlier to use and made moving the farmhouse awkward. One shared footprint for every wing means one roof sprite per wing type.

## 2026-10 · A shelterbelt is the whole field's edge, and it grows
**Decision.** A shelterbelt (læhegn) is planted round a whole field, like the fence, rather than drawn as a line, and `FieldState.hedge` holds how grown it is rather than when it was planted. Planting is only allowed in the dormant season.
**Why.** Fences already work per field and fields are real shapes, so a drawn hedge would add a line-drawing tool and geometry the sim can't check without a new context method, for little gain. Keeping its growth on the field lets the yield and weather rules use it without the clock, and lets old saves and neighbours carry `null` with no effect.

## 2026-10 · A field with grazing animals is shown as a pasture
**Decision.** The Fields list and the field pane sort fields into crop fields and pastures by one rule: grazing animals on it make a field a pasture (`grazersOn`); beehives don't. Grass with no animals on it, kept for mowing, is a crop field. A pasture's pane leads with its animals, grass, water and herd health instead of the crop year's steps. There is no "pasture" flag in the state.
**Why.** The sim already refuses animals on a growing crop and any crop but grass under animals, so the animals decide what a field is for. A stored flag would have to be kept in step with the herds, and would add a save change and a command for nothing the herds don't already say.

## 2026-10 · The farmstead reserves its plot, and keeps only the wing sides that fit
**Decision.** Placing a farmhouse shows its courtyard and all three wing sides, and reserves the sides that have room (`Building.slots`): nothing else is built there, crops, grazing and field work stay off the plot, and its land counts as built. A side without room isn't kept rather than refusing the farmhouse. A driveway to the nearest road is laid automatically, carved out of the fields it crosses, and machines leaving the farmhouse use it.
**Why.** The player asked to see where the wings would go before placing, and for the yard not to be covered in crops and animals. Requiring room for every wing would have left about one field in ten unable to take a farmhouse at all (narrow fields; measured over all five regions). The driveway is derived from the farmhouse and the roads, so it needs no state and no command, and stays in step wherever it is drawn.

## 2026-10 · The farmstead stands in a gravel yard with a hand-laid edge
**Decision.** The farmhouse, its courtyard and the sides kept for wings sit in one gravel yard, a rounded rectangle grown a few metres round them whose edge wanders by smooth noise seeded from the farmhouse's spot. The sim counts the yard's land from the plain rounded rectangle (`yardArea`); the map draws and carves the wandering one. The courtyard is cobbled, and empty wing sides are part of the gravel rather than lawn.
**Why.** The player asked for gravel round the whole farmstead with an organic shape. Seeding the wander from the farmhouse's spot keeps it the same in the worker, the page and a replay without any state. The sim's number differs from the drawn shape by a few square metres either way, which isn't worth geometry in the sim.

## 2026-10 · Lying snow is game state; the seasons are drawn by grading the photo
**Decision.** How much snow lies (`World.weather.snow`) is kept in the sim, worked out each day from the weather without drawing from the world's stream; the map draws it. The seasons themselves are drawn by grading the one summer aerial photo (raster paint, washes and tints over the OSM woods, water and fields), not by switching to winter imagery.
**Why.** Snow is a one-day weather roll, so a map that read only today's weather would show snow one day and green fields the next; keeping the cover in the state makes it lie for days and thaw, look the same for every player and in replays, and lets the rules use it later. Real seasonal imagery isn't available for every region and provider, and a graded photo keeps the place recognisable all year.

## 2026-10 · The crop plan is game state, estimated from the mean climate
**Decision.** The crop plan (`Farm.plan`) lives in the farm's state and changes only through commands (`planCrop`, `movePlan`, `unplanCrop`), rather than being UI state in the browser. Its dates are a game year and a day of year. When a crop will ripen is estimated from each month's mean temperature with no drought (`planning.ts`), not from the weather to come. A plan may overlap the crop in the ground now (only a warning), but not another plan.
**Why.** The host must read the plan to tell the player when work is due, and later to carry it out (automation), and it has to survive saves and work for every player's farm. The weather to come is drawn from the world's stream day by day, so the sim can't know it without drawing it early; the mean climate gives the same answer in the pane, the notices and the tests, at the cost of being a week or two off in an odd year. Refusing an overlap with the current crop would block planning whenever a slow year runs late, so it is shown as a warning instead.

## 2026-10 · A crop may be planned outside its sowing window
**Decision.** The crop plan accepts any free day for a crop; only overlapping another plan on the field (or a past day, or one beyond the plan's years) is refused. A day outside the sowing window, a poor rotation, or a crop that may still be in the ground is shown as a warning (amber while dragging, ⚠ on the bar). A plan outside its window may be sown a fortnight either side of its day (`planWindow`) before the notices call it missed.
**Why.** The player wanted to place crops freely and be told when a choice isn't ideal, rather than have the pane decide. The sim already allows sowing out of season at a yield cost, so the plan only reflects a choice the player can make anyway.

## 2026-10 · Own machines pay back in six to ten years on a mid-sized farm
**Decision.** Machine prices, wear (`wearRate`) and the per-hectare running cost (`OWN_COST_PER_HA`) are set so that a small tractor, plough and seed drill pay for themselves against the contractor in about 6–10 years on 30 ha, and a combine in about 6–11 years on 80 ha. On a 10 ha farm contractors stay the better deal. A guard in `balance.test.ts` computes the payback from the data.
**Why.** Before this, a basic set took 45 years to pay back on 30 ha and never did on Challenging, because its wear cost more than it saved, so buying machines was always a mistake. Contractor rates are realistic and the basics-only income depends on them, so the machines moved instead. Machine prices are now below real ones, as a game fudge for the small farms the game is played at.

## 2026-10 · Calm is slow enough to watch a field worked; Very fast is a development tool
**Decision.** Speeds are 1/15, 0.75 and 8 game hours a second for Calm, Normal and Fast, so at Calm a tractor works a medium field (4–5 ha) in about a minute and Normal sits between the two. Very fast (48 h/s) is offered only in development builds; the host still accepts it. Machines keep their game-time road speed (`TRAVEL`), so at Calm a kilometre's drive takes about 12 seconds, a few times faster than the real-time cars. Animals and cars move at their natural pace at Calm and Normal and speed up only above 2 h/s.
**Why.** The player wanted to watch the work calmly; at the old Calm a field was done in seconds. A realistic road speed would make the drive flash by at every speed, and a slower one would eat into the working day, which is a balance change; speeds belong to the host's clock, so this changes neither the balance nor the replays. Very fast is useful for testing a year quickly but makes the game into a blur.

## 2026-10 · Farm statistics are kept for the farm's whole life, for every farm
**Decision.** `farm.stats` keeps a record per calendar year (crops, per-field harvests, produce) and a sample on the 1st of every month, and never prunes them, unlike `finance.weekly` and `finance.months`, which keep two years. Neighbours keep the same record, so the Stats panel can compare a farm with its district. Money by year is not copied there; it stays in the `ledger`.
**Why.** The point of the panel is development over time, so a two-year window would defeat it. The record is small (12 samples and a few dozen numbers a year per farm), far less than the diary. Recording it touches no random stream, so replays and the race are unchanged; only the golden hashes moved, for the new state field.

## 2026-10 · Usage analytics through Aptabase, from the UI only
**Decision.** Usage is counted with Aptabase (`@aptabase/web`, EU region), from `app/analytics.ts` only: app opened, game started or loaded (village, difficulty), a few milestone commands (farm started, land, machines, animals, buildings, skills, loans, organic), levels reached, panels opened, and a ten-minute heartbeat while a game is open. Props are plain choices, never farm or field ids, seeds or coordinates. It is on unless the player turns it off in Settings or the browser sends Do Not Track or Global Privacy Control, and sends nothing without a key or under Playwright.
**Why.** Basic insight into how the game is played, with no backend of our own, no cookies and no personal data, so no consent banner. Aptabase counts events rather than page views, which suits a one-page game. Counting every command would burn the free tier's quota on field work and say little more. The sim and host never see it, so determinism and the multiplayer plan are untouched.

## 2026-10 · The game is hosted on a Hetzner VPS with Caddy, deployed from a local script
**Decision.** The built game is served by Caddy on a small Hetzner Cloud VPS in Germany or Finland, set up by `deploy/cloud-init.yaml` and updated by `npm run deploy` (`scripts/deploy.mjs`), which uploads a release over SSH and switches to it. Without a domain the site is served at `<ip-with-dashes>.sslip.io` so it still gets HTTPS.
**Why.** The host had to be EU-owned and keep the data in the EU, and have plenty of bandwidth. The free EU static hosts give about 10 GB a month; the VPS gives 20 TB for about €5, and it can later run the Node multiplayer host next to the static files. Deploying from a local script keeps the build's tokens in the local `.env` instead of in CI secrets; a GitHub Actions deploy can call the same script later.

## 2026-10 · What moves every frame is drawn by custom WebGL layers
**Decision.** Cars, machines, animals, the newest stretch of each worked strip and the night lights are drawn by small custom layers (`map/sprites.ts`, `map/lights.ts`) that write a vertex buffer, rather than by GeoJSON sources re-sent with `setData`. The worked strip itself stays a GeoJSON line, re-sent at most four times a second. Machines and animals are picked by the layer remembering where it drew them.
**Why.** Measured with `scripts/perf.mjs` on a ten-year game in Jyllinge: re-sending the cars and animals every frame made MapLibre re-tile both sources and premultiply and upload an icon atlas per tile, about 0.5 s of main-thread time per second at Normal; with the custom layers it is about 0.1 s. The lights' data-driven opacity reloaded about ten thousand points at each step of dusk and dawn. The custom layers reproduce the symbol and circle layers' sizes, rotation, blur and opacity (checked against screenshots), so nothing looks different.

## 2026-10 · The map's images are drawn in a worker while the app starts
**Decision.** All of the map's images are still registered before its layers, but they are drawn in a worker with `OffscreenCanvas` (`assets/imageWorker.ts`, `mapImagesReady`), started as the app loads, and the map waits for them. Without `OffscreenCanvas`, or with image files overriding drawn assets, they are drawn on the page as before.
**Why.** Drawing the 824 images (crop textures in eight row directions, sprites, roofs) took about 1.4 s of the main thread when a game opened. Off the main thread it overlaps the start screen and the region load. Drawing them all onto shared sheets to read back once saved nothing (the cost is the drawing) and changed anti-aliasing slightly. The worker's pixels match the page's exactly for textures and vehicles; animals and roofs differ invisibly at their soft shadows.

## 2026-10 · Host patches keep their four-level depth
**Decision.** The host's diff (`Differ`, `PATCH_DEPTH = 4`) is unchanged by the performance pass.
**Why.** On a ten-year game with four neighbours the diff costs about 0.8 ms per game hour in the worker (about 6 ms a second at Fast), patches average about 2 KB, and applying them costs the page under 1 ms a second. Most of the bytes are the fields, which change daily as crops grow; the farm statistics and diary, which were suspected of growing, hardly show. Deeper or append-only patches would only pay off for a network host; revisit them with `RemoteHost`.

## 2026-10 · The farm book's deep nodes are held back by cost, not by farm level
**Decision.** Advanced kinds of farming (organic, dairy, the farmhand, the farm office) are late-game because they cost much more know-how (up to 10, against 1 to 3 for the first nodes), and later milestones pay more to match. Nodes have no farm-level requirement.
**Why.** The first farm book cost 47 know-how in all and most of it was learned within two years. One rule (cost) keeps the tree simple to read, and saving up know-how for one deep node is a fair choice for a player to make. The guards in `sim/balance.test.ts` keep the top nodes out of reach in the first year and the whole book a goal of about eight to ten years.

## 2026-10 · Field work time comes from working width and speed
**Decision.** Each implement and self-propelled machine has a working `width` and a top working speed `workKmh`; tractors have a `pull`, the share of that speed they manage (small 0.75, large 1). A job takes `ha / (width × workKmh × pull / 10)` hours. Working speeds are 2–4 km/h in game time and the road is 8 km/h, with the half-hour setup spent in the yard. On the map, a job's lanes are its implement's width, so the machine moves at its working speed.
**Why.** Hectares per hour used to be a bare number and the map's lanes were set by field size, so on-screen speed was unrelated to the machine: a sprayer crossed a small field at 15–50 km/h, far faster than machines drove on the road (3 km/h, slower still with setup spread over the drive). Tying both to width and speed makes what you see what the sim counts. Contractors work about as fast as before; own machines take 10–40% longer behind a small tractor (the row hoe 67%) and about 70% longer behind a large one, which now gains a third over the small tractor rather than 70%, since it can't take an implement past its top speed. The machine payback guard in `balance.test.ts` still holds.

## 2026-10 · Diesel is a world price kept in the farm's tanks, not a commodity
**Decision.** Diesel has its own price drift in the world (`world.fuelDrift`, `fuelPrice`) and its own store on the farm (`Farm.fuel`, in litres, held by the farmhouse's yard tank and diesel tanks), rather than being a `Commodity`. Own field work burns litres by job kind; what the tank lacks is bought on the spot at 15% over the day's price. Neighbours don't buy diesel.
**Why.** Commodities are crops: they share the crop storage in tonnes, are sold at the market, graded, offered on contracts and stocked by the feed rules, none of which fits a fuel that is only ever bought. A separate price keeps those loops untouched. The surcharge makes a full tank always worth a little, and buying in a cheap week worth more; with no surcharge a forgotten tank would cost nothing extra on average. Neighbours' field work is abstract (`RivalWork`, with costs from margins), so they have no machines to fill. The fuel step is one more draw on the world's stream each day, which shifted every later weather and market draw once, when it was added.
