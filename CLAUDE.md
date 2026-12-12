# Worldstruct

A browser god-game: you shape a procedurally generated world and watch peoples found settlements,
form realms and dynasties, invent cultures and religions, trade, convert, scheme and wage war.
Rendering is 2.5D: real 3D voxel-style geometry drawn by an isometric orthographic camera into a
low-resolution target and upscaled with nearest filtering, so everything reads as pixel art.

Stack: Vite + TypeScript (strict) + three.js. No UI framework (plain DOM). No other runtime deps.

## Commands

- `npm run dev` — dev server. `npm run build` — typecheck + bundle.
- `npm run typecheck` — `tsc --noEmit`. `npm test` — vitest (`src/**/*.test.ts`).
- `npm run sim -- --years 200 --seed 42 --size small [--quiet] [--save-roundtrip]` — headless
  simulation with a stats line every 25 years; exits non-zero if any system threw.
  `--map earth | earth-small` plays on a built-in map instead of a generated one.
- `node scripts/shot.mjs <url> <out.png> [w] [h] [waitMs]` — headless Chrome screenshot (WebGL works).
- `python scripts/bake-earth.py --width 1024` — rebuild `public/maps/earth-*.wsmap` and the gazetteer from
  open geodata (needs numpy + Pillow; sources are downloaded into the git-ignored `.cache/earth`).
- While `npm run dev` / `npm run preview` runs, `scripts/arnis-plugin.ts` serves `/api/arnis/*`: it runs the
  Arnis world generator (downloaded into `.cache/arnis` on first use) for a bounding box and hands the
  Minecraft world back to the browser. A static build has no such bridge.

## Architecture

`src/core` is the contract: read `types.ts` (data model), `api.ts` (module APIs, `Ctx`, `System`),
`constants.ts`, `grid.ts` (tile helpers, A* `findPath`, `advanceMover`, dirty chunks), `util.ts`
(time, share maps, modifiers, realm helpers), `rng.ts`, `game.ts` (tick loop, `newGame`, `spawnTribe`).

| Module (dir)      | Owns                                                                              |
| ----------------- | --------------------------------------------------------------------------------- |
| `src/worldgen`    | terrain generation, reclassify after terraforming, nature (flora, fire, wildlife) |
| `src/society`     | settlements, population, food/economy, structures, territory, roads, trade, plague, settlers |
| `src/culture`     | cultures, languages/name generation, values, traditions, innovations/eras, assimilation |
| `src/religion`    | faiths, tenets/doctrines, conversion, missionaries, holy sites, schisms, fervor   |
| `src/characters`  | characters, traits, dynasties, life cycle, marriages, relationships, schemes      |
| `src/politics`    | realms, governments, vassalage, succession, diplomacy, factions, revolts, ruler AI |
| `src/military`    | wars, armies, movement, battles, sieges, peace                                    |
| `src/powers`      | the player's god powers and divine power economy                                  |
| `src/render`      | three.js pixel renderer (`models/` voxel model library, `effects/` VFX)           |
| `src/ui`          | DOM HUD, toolbar, inspectors, chronicle, menus, portraits/heraldry                |

`src/earth` is not a sim module: it is a loader that turns open map data into a `TerrainData`
(`core/terrain.ts`) before a world exists, and it may use the network. `main.ts` calls it; the UI reaches
it only through `App` (`newGameOnMap`, `visitPlace`, `importArnisWorld`, `searchPlaces`, `placeEngine`).
What Minecraft blocks look like (colour, shape) lives in `core/blocks.ts`, shared by importer and renderer.

Each sim module exports `install(ctx)` from its `index.ts`, which assigns `ctx.api.<name>`, registers
systems with `ctx.addSystem` and subscribes to `ctx.events`. Order is in `src/modules.ts`.

## Rules every module follows

1. **Talk only through the contract.** Call other modules via `ctx.api.*` and `ctx.events`; never import
   another module's files. Import freely from `src/core`.
2. **All persistent state lives in `world`** (plain data, Maps, typed arrays). Module-private state goes
   in `world.ext.<module>` or an entity's `ext` bag. No module-level mutable globals except caches that
   are rebuilt on the `worldReady` event (fired after new game and after load).
3. **Determinism:** simulation code uses `ctx.rng` only — never `Math.random()` or `Date.now()`.
   (Renderer/UI visuals may use `Math.random`.)
4. **Field ownership.** A module mutates the entities it owns. Cross-module writes go through the owning
   API, with these explicit exceptions:
   - `Settlement.cultures` is mutated by culture (assimilation), `Settlement.religions` by religion
     (conversion); society sets the initial shares and mixes them on migration.
   - `Settlement.occupiedBy` / `siegedBy` are set and cleared by military.
   - Anyone may push timed `Modifier`s onto `mods` arrays (use `addMod`) — that is the sanctioned way to
     influence another module's numbers (e.g. key `unrest`, `popGrowth`, `stability`).
   - `Settlement.unrest` is computed by society (it queries `culture.acceptance` and
     `religion.hostility` against the owning realm, plus `mods`); politics turns unrest into revolts.
   - Settlement ownership changes ONLY through `politics.transferSettlement`.
   - Tile layers: `structure`/`structureVariant`/`owner`/`road` are written by society (others call
     `society.build` / `society.damageArea`); terrain layers by worldgen and powers. After changing any
     tile layer call `markDirty` / `markDirtyRect` so the renderer re-meshes the chunk.
5. **Performance.** The sim must sustain 150 ticks/s with ~300 settlements, ~40 realms, ~1500 living
   characters. `daily` hooks do only mover updates and staggered work
   (`(world.tick + entity.id) % period === 0`); heavy logic goes in `monthly`/`yearly`.
6. **Chronicle sparingly.** `ctx.chronicle({category, importance, text, x, y, refs})`. Importance 3 is
   world-shaking (a handful per decade worldwide), 2 notable, 1 routine. Write in present-tense
   chronicle voice: "The Kingdom of Avaria declares war on the Zulhai Tribe."
7. **Robustness.** Ids can dangle (entities die/are destroyed between ticks): always null-check lookups.
   Dead characters and destroyed realms stay in their Maps (`deathTick` / `destroyedTick` set) so history
   and family trees keep working; settlements, armies, units and finished-war bookkeeping are deleted.

## Scale & pacing targets

- 1 tick = 1 day, 30-day months, 360-day years. Speeds are 3 / 12 / 45 / 150 / 360 / 1080 ticks per
  second and "maximum" (whatever the machine manages).
- A tribe starts at 60–120 people. Tiers: village 150, town 800, city 3000, metropolis 10000.
- By year ~100 the starting tribes should have spread into a few settlements each; by year ~300 a
  medium map (288x192) should hold 200–350 settlements, a few hundred thousand people, 20–60 independent
  realms of mixed rank, several cultures descended from the originals and a handful of competing faiths.
- Wars are frequent but not constant (a realm spends maybe a fifth of its time at war). Levies are
  roughly 5–10% of population. Realms rise, fragment on bad successions and get absorbed — no eternal
  blobs, no total extinction.
- Living characters: ~6–15 per realm court (rulers, family, council, commanders); hard global budget ~1500.

## Cross-module protocols

- **New peoples:** `ctx.spawnTribe` (core/game.ts) calls, in order, `culture.createCulture` →
  `religion.createReligion` → `politics.createRealm` (creates ruler + dynasty through the characters api;
  realm may be nameless and have `capitalId = -1`) → `society.foundSettlement` (pushes into
  `realm.settlementIds`, sets `capitalId` if -1, emits `settlementFounded`; politics names the realm then).
- **Realm identity:** `realm.cultureId` / `realm.religionId` follow the ruler's culture and faith; politics
  re-syncs them on `rulerChanged` and monthly.
- **Neighbours:** there is no shared adjacency graph. Two settlements are neighbours within ~14 tiles;
  two realms are neighbours if any of their settlements are. Cache what you need and refresh yearly.
- **Money:** society writes `settlement.taxIncome` (gold/month, roughly `pop * 0.01` scaled by prosperity)
  and pays for structures out of `settlement.wealth`. Politics collects taxIncome into `realm.treasury`
  monthly and pays army upkeep of 0.03 gold per soldier per month (it reads `world.armies`).
- **Manpower:** society regenerates `settlement.manpower` toward `manpowerMax` (~8% of pop). Military
  subtracts what it levies, calls `society.applyPopLoss(home, deaths, 'war')` for soldiers killed, and
  returns survivors to `manpower` on disband.
- **Wars:** politics (ruler AI) decides to call `military.declareWar`. Military owns everything after:
  armies, battles, sieges, occupation, war score, the decision to make peace, and enforcing the outcome in
  `endWar`: on attacker victory — `conquest` / `claim` / `holy_war` / `divine`: transfer
  `cb.targetSettlementIds` (plus other attacker-occupied settlements, max 3 total, 5 for holy wars; the
  whole realm if the defender holds <= 2 settlements) with `politics.transferSettlement`;
  `subjugation`: `politics.setLiege(defender, attacker)`; `independence`: `setLiege(attacker, null)` for
  each attacking vassal; `civil_war`: `politics.setRuler(defender, cb.claimantId)`; `revolt`: rebels
  receive the target settlements (or are appeased); `raid` / `revenge`: gold and prestige only. On
  defender victory rebels/landless attackers are destroyed via `politics.destroyRealm`. Always: truces in
  both `politics.relation` records, opinions, `occupiedBy`/`siegedBy` cleared, levies disbanded.
- **Deaths:** `characters.kill` emits `characterDied`; politics runs succession for rulers, military clears
  army leadership, religion replaces a dead head of faith.
- **Realm death:** `politics.destroyRealm` calls `military.removeFromWars` and disbands the realm's armies.
- **Settlement death:** society emits `settlementDestroyed`; politics re-seats the capital or destroys a
  landless realm, military drops sieges/targets, religion drops holy sites.
- **Fire:** anyone ignites a tile by writing `world.fire[i]` (1..255) + `markDirty`. The nature system in
  worldgen spreads and extinguishes fire and calls `society.damageArea` for burning structures.
- **Flooded land:** terraforming may turn owned/built tiles into water. Society's monthly sanity pass
  removes structures/ownership from water tiles and destroys settlements whose centre tile drowned.
- **Units:** `world.units` entries are simulated and deleted by the module named in `unit.ownerModule`.
- **Visual feedback:** sim modules emit `effect` events (`ctx.events.emit('effect', {kind, x, y, ...})`)
  for things worth seeing — battles, foundings, conversions, plagues, disasters. The renderer plays them;
  in headless runs nobody listens, which is fine.
- **Structure looks** are derived by the renderer: architecture style from the owning settlement's
  dominant culture (`culture.archStyle`), tint from the realm colour (temples: the dominant faith colour).
- **Eras and tech ages:** `Culture.era` indexes `ERA_NAMES` (0..10). Looks and warfare are keyed by
  `techAgeOfEra(era)` (0 = all pre-industrial eras, then one per later era): unit names in `UNIT_NAMES`,
  models in `render/models/eras/` selected by `ModelSpec.age`, `Regiment.age` / `Volley.proj` in battles.
  Anything that raises a culture's era must emit `cultureEraAdvanced` so buildings are redrawn.
- **World size:** presets in `WORLD_SIZES`, or any custom size within `MIN_WORLD_DIM`..`MAX_WORLD_DIM`
  (64..1024 per side). Nothing may assume a preset size. On maps above ~420 chunks the renderer streams
  chunk meshes around the camera (`processStream` in `render/index.ts`) instead of keeping them all.
- **Real-Earth maps:** `WorldgenOpts.terrain` hands worldgen a ready-made `TerrainData` (heights, climate,
  rivers, lakes; its size overrides `width`/`height`) and worldgen derives biomes, flora, fertility and
  resources from it with the same rules as `reclassify`, so an untouched map is already a fixed point.
  `world.geo` (`GeoRef`) says where the map lies on the globe; use `tileToLatLon` / `latLonToTile` /
  `tileAddress` from `core/terrain.ts`, and never assume it is set. Two kinds: `miller` — the built-in
  whole-Earth maps listed in `core/maps.ts` (Miller projection, centred on 11° E, one tile ≈ 30 km);
  `local` — a real place at a fixed metres-per-tile, built one of two ways.
  **Block worlds (the main way, 1 or 2 m per tile):** Arnis generates the place as a Minecraft world and
  `earth/arnis.ts` converts it (`earth/anvil.ts` reads the region files): one tile per block column. The
  ground becomes the tile — height (`LEVELS_PER_BLOCK` = 5 levels per block, so at most ~17 blocks of
  relief; the bridge asks Arnis to flatten taller land), an explicit biome (`TerrainData.biome`: grass →
  Grassland, pavement → Wasteland, water → Lake) and the surface block that colours it. Everything above
  the ground is kept block for block in `world.ext.voxels` (`VoxelData`: per-column runs of palette
  blocks) and drawn by `render/voxels.ts` as its own compact chunk mesh; that renderer also swaps in a
  wider zoom range. A column is `built` (drawn while the tile's structure stands), `growth` (while the
  tile has flora) or a `fixture`, so powers, fire and war remove real buildings and trees. In a block
  world the renderer draws no tile models, flora, road decals or resource markers. Where an open aerial
  photo exists (`earth/photo.ts`: USDA NAIP for the lower 48 US states) it is kept as `VoxelData.photo`
  and read, not pasted on: paving and bare earth it shows on open ground are painted in, and each
  building's roof takes its real colour. Walls stay as Arnis guessed them. The bridge also turns on
  Arnis's laser-scan option, which measures roof shapes and trees where scans are published.
  **Tile-data places (the fallback without the Arnis bridge, 4 m and up):** `earth/place.ts` builds from
  OpenStreetMap vector tiles and elevation tiles. Such a place carries two views of its town. For the simulation:
  `structure` / `road` tile layers, which core passes to `society.placeScenery` — ownerless buildings and
  roads that nobody simulates until a settlement claims their tiles. For the eye: `world.ext.place.shapes`
  (`PlaceShapes`) — every building's surveyed outline with its real base and top height (3D-mapped
  landmarks come as many stacked parts) and every road's centre-line and width. `render/realplace.ts`
  extrudes and drapes those and suppresses the tile models and road decals they replace; a building part
  stands while the structure on its `partAnchor` tile stands, so razing tiles (powers, war) removes the
  real building. Never convert a footprint into per-tile building models. `world.ext.place` also holds
  street names and house numbers. Real places may start with zero peoples.
- **Terrain heights:** levels 0..`MAX_HEIGHT` (112) with sea at 24. Express height rules relative to
  `SEA_LEVEL` / `MOUNTAIN_LEVEL`. Old (version 1) saves are rescaled on load in `core/save.ts`.
- **Tactical battles:** when hostile armies meet, military creates a `Battle` in `world.battles` (types.ts)
  and deploys each army as `Regiment`s on the real terrain around the battle centre. Military simulates it
  in `BATTLE_STEPS_PER_DAY` sub-steps per tick (advance, missile volleys, cavalry flanking and charges,
  melee, morale breaks, rout and pursuit), keeps each army's `soldiers` in sync with its regiments, emits
  `battleStarted` / `battleEnded` (then the older `battleFought`), and deletes the Battle a few days after
  it ends. The renderer draws every regiment as a formation of soldier figures plus volleys and the fallen;
  the UI offers to watch (camera focus + `app.setWatchSpeed(WATCH_TPS)` slow motion) and shows a live
  battle panel. Armies in a battle have `state === 'fighting'` and do not move on the strategic map.
  While a battle is active the renderer hides scenery and flattens buildings on its field.
