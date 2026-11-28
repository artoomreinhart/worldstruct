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
- `node scripts/shot.mjs <url> <out.png> [w] [h] [waitMs]` — headless Chrome screenshot (WebGL works).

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

- 1 tick = 1 day, 30-day months, 360-day years. Speeds are 3 / 12 / 45 / 150 ticks per second.
- A tribe starts at 60–120 people. Tiers: village 150, town 800, city 3000, metropolis 10000.
- By year ~100 the starting tribes should have spread into a few settlements each; by year ~300 a
  medium map (192x128) should hold 100–250 settlements, a few hundred thousand people, 15–40 independent
  realms of mixed rank, several cultures descended from the originals and a handful of competing faiths.
- Wars are frequent but not constant (a realm spends maybe a fifth of its time at war). Levies are
  roughly 5–10% of population. Realms rise, fragment on bad successions and get absorbed — no eternal
  blobs, no total extinction.
- Living characters: ~6–15 per realm court (rulers, family, council, commanders); hard global budget ~1500.
