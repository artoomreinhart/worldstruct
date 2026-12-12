// Game = world + context + installed modules + the tick loop. Used by the browser app and headless runs.

import type { Apis, Ctx, ModuleInstall, SpawnTribeOpts, System, WorldgenOpts } from './api';
import { DAYS_PER_MONTH, DAYS_PER_YEAR, MAX_ERA } from './constants';
import { EventBus } from './events';
import { applyGeneratedMap, type GeneratedMap } from './generated';
import { inBounds, isWater, markAllDirty } from './grid';
import { Rng } from './rng';
import type { Settlement, World } from './types';
import { createEmptyWorld } from './world';

const CHRONICLE_CAP = 4000;

export interface Game {
  ctx: Ctx;
  world: World;
  systems: System[];
  /** Advance the simulation by one day. */
  step(): void;
  /** Count of exceptions swallowed from systems (a healthy sim keeps this at 0). */
  errorCount: number;
  lastErrors: string[];
}

export interface NewGameOpts {
  seed: number;
  width: number;
  height: number;
  name?: string;
  /** Number of starting peoples. */
  tribes: number;
  worldgen?: WorldgenOpts;
  /** A matching procedural map prepared by the New World menu. */
  preview?: GeneratedMap;
  sandbox?: boolean;
  /** Era every starting people begins in (index into ERA_NAMES, default 0 = Stone Age). */
  startEra?: number;
}

export const WORLD_SIZES = {
  small: { width: 192, height: 128, tribes: 12 },
  medium: { width: 288, height: 192, tribes: 24 },
  large: { width: 384, height: 256, tribes: 36 },
} as const;

/** Custom worlds may be any size between these (tiles per side). */
export const MIN_WORLD_DIM = 64;
export const MAX_WORLD_DIM = 1024;
export const clampWorldDim = (v: number): number =>
  Math.max(MIN_WORLD_DIM, Math.min(MAX_WORLD_DIM, Math.round(Number.isFinite(v) ? v : WORLD_SIZES.medium.width)));
/** A sensible number of starting peoples for a map: the presets' density, capped so the sim stays playable. */
export const suggestTribes = (width: number, height: number): number =>
  Math.max(2, Math.min(80, Math.round((width * height) / 2300)));

export function createGame(world: World, modules: ModuleInstall[]): Game {
  const systems: System[] = [];
  const events = new EventBus();
  const rng = new Rng(world.rngState);

  // Keep the same iteration order and live insertion/deletion behaviour as Map.values(). No
  // settlement needs to be checked 30 times by each of the three systems that visit it monthly.
  const days = Array.from({ length: DAYS_PER_MONTH }, () => new Map<number, Settlement>());
  let scheduled = 0;
  function register(s: Settlement): void {
    const day = days[s.id % DAYS_PER_MONTH];
    if (!day.has(s.id)) scheduled++;
    day.set(s.id, s);
  }
  function rebuildSchedule(): void {
    for (const day of days) day.clear();
    scheduled = 0;
    for (const s of world.settlements.values()) register(s);
  }
  events.on('worldReady', rebuildSchedule);
  events.on('settlementFounded', ({ settlementId }) => {
    const s = world.settlements.get(settlementId);
    if (s) register(s);
  });
  events.on('settlementDestroyed', ({ settlementId }) => {
    if (days[settlementId % DAYS_PER_MONTH].delete(settlementId)) scheduled--;
  });

  const ctx: Ctx = {
    settlementsDue() {
      if (scheduled !== world.settlements.size) rebuildSchedule();
      return days[(DAYS_PER_MONTH - world.tick % DAYS_PER_MONTH) % DAYS_PER_MONTH].values();
    },
    world,
    rng,
    events,
    api: {} as Apis,
    addSystem: (s) => void systems.push(s),
    newId: () => world.nextId++,
    chronicle(entry) {
      const full = { ...entry, id: world.nextId++, tick: world.tick };
      world.chronicle.push(full);
      if (world.chronicle.length > CHRONICLE_CAP) {
        // drop the oldest minor entries first, keep world-shaking history forever-ish
        const excess = world.chronicle.length - CHRONICLE_CAP + 200;
        let dropped = 0;
        world.chronicle = world.chronicle.filter((e) => {
          if (dropped < excess && e.importance === 1) {
            dropped++;
            return false;
          }
          return true;
        });
        if (world.chronicle.length > CHRONICLE_CAP) world.chronicle.splice(0, world.chronicle.length - CHRONICLE_CAP);
      }
      events.emit('chronicle', full);
    },
    spawnTribe: (x, y, opts) => spawnTribe(ctx, x, y, opts),
  };

  const game: Game = {
    ctx,
    world,
    systems,
    errorCount: 0,
    lastErrors: [],
    step() {
      world.tick++;
      const monthly = world.tick % DAYS_PER_MONTH === 0;
      const yearly = world.tick % DAYS_PER_YEAR === 0;
      for (const s of systems) {
        try {
          s.daily?.(world);
          if (monthly) s.monthly?.(world);
          if (yearly) s.yearly?.(world);
        } catch (err) {
          game.errorCount++;
          const msg = `[${s.id}] ${(err as Error)?.stack ?? err}`;
          if (game.lastErrors.length < 20) game.lastErrors.push(msg);
          if (game.errorCount <= 20) console.error(`[sim] system '${s.id}' threw on tick ${world.tick}`, err);
        }
      }
    },
  };

  for (const install of modules) install(ctx);
  return game;
}

/** Generate a fresh world, seed it with tribes and announce it. */
export function newGame(opts: NewGameOpts, modules: ModuleInstall[]): Game {
  // ready-made terrain (the Earth map, a real place) brings its own size
  const terrain = opts.worldgen?.terrain;
  const width = terrain ? terrain.width : clampWorldDim(opts.width);
  const height = terrain ? terrain.rows : clampWorldDim(opts.height);
  const world = createEmptyWorld(opts.seed, width, height, opts.name);
  world.divine.sandbox = !!opts.sandbox;
  if (terrain?.geo) world.geo = { ...terrain.geo, attribution: terrain.attribution };
  if (terrain?.labels) world.ext.place = terrain.labels;
  if (terrain?.voxels) world.ext.voxels = terrain.voxels;
  const game = createGame(world, modules);
  const { ctx } = game;
  if (terrain || !opts.preview || !applyGeneratedMap(world, opts, opts.preview)) ctx.api.worldgen.generate(world, opts.worldgen);
  if (terrain?.structure || terrain?.road) ctx.api.society.placeScenery(terrain);
  markAllDirty(world);
  const minDist = Math.max(8, Math.floor(Math.sqrt((world.width * world.height_) / Math.max(1, opts.tribes)) * 0.55));
  const sites = opts.tribes > 0 ? (ctx.api.worldgen.findSpawnSites(opts.tribes, minDist) ?? []) : [];
  const startEra = Math.max(0, Math.min(MAX_ERA, Math.floor(opts.startEra ?? 0)));
  for (const site of sites) {
    // advanced peoples arrive in greater numbers
    const home = ctx.spawnTribe(site.x, site.y, startEra > 0 ? { pop: 90 + startEra * 45 } : {});
    if (home && startEra > 0) for (const id of Object.keys(home.cultures)) ctx.api.culture.advanceToEra(Number(id), startEra);
  }
  ctx.chronicle({
    category: 'divine',
    importance: 3,
    text: world.settlements.size > 0 ? `The world of ${world.name} takes shape, and ${world.settlements.size} peoples awaken upon it.` : `The world of ${world.name} takes shape, silent and waiting.`,
  });
  ctx.events.emit('worldReady', {});
  return game;
}

/** Wrap a deserialized world in a running game. */
export function loadGame(world: World, modules: ModuleInstall[]): Game {
  const game = createGame(world, modules);
  game.ctx.events.emit('worldReady', {});
  return game;
}

/**
 * Create a new people: culture -> religion -> realm (+ruler, dynasty) -> first settlement.
 * This fixed order is part of the module contract.
 */
function spawnTribe(ctx: Ctx, x: number, y: number, opts: SpawnTribeOpts = {}): Settlement | null {
  const { world, api, rng } = ctx;
  if (!inBounds(world, x, y)) return null;
  const i = y * world.width + x;
  if (isWater(world, i) || world.owner[i] !== -1) return null;

  const culture =
    (opts.cultureId !== undefined ? world.cultures.get(opts.cultureId) : undefined) ??
    api.culture.createCulture({ originX: x, originY: y });
  const religion =
    (opts.religionId !== undefined ? world.religions.get(opts.religionId) : undefined) ??
    api.religion.createReligion({ cultureId: culture.id, originX: x, originY: y });
  const realm = api.politics.createRealm({ cultureId: culture.id, religionId: religion.id });
  const settlement = api.society.foundSettlement({
    x,
    y,
    realmId: realm.id,
    cultureId: culture.id,
    religionId: religion.id,
    pop: opts.pop ?? rng.int(60, 120),
  });
  if (!settlement) {
    api.politics.destroyRealm(realm.id, 'stillborn');
    return null;
  }
  return settlement;
}
