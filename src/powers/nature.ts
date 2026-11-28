// Nature powers: flora, soil, weather, rivers, wildlife, resources.

import type { PowerUse } from '../core/api';
import { Biome, Resource } from '../core/constants';
import { findPath, forEachInRadius, inBounds, isCoastal, isWater, markDirty, markDirtyRect, moverAt } from '../core/grid';
import type { Unit } from '../core/types';
import { clamp } from '../core/util';
import { def, effect, fail, falloff, ok, pulse, type Env, type Impl } from './shared';

const GROWABLE = new Set<number>([
  Biome.Grassland, Biome.Forest, Biome.Rainforest, Biome.Savanna, Biome.Taiga, Biome.Steppe, Biome.Swamp,
]);

/** Visit land/any tiles under the brush with their falloff; returns the dirty rectangle or null. */
function paint(
  env: Env,
  use: PowerUse,
  fn: (i: number, f: number) => void,
): { x0: number; y0: number; x1: number; y1: number } | null {
  const { world } = env;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  forEachInRadius(world, use.x, use.y, use.radius, (x, y, i, d) => {
    fn(i, falloff(d, use.radius));
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  });
  if (x0 === Infinity) return null;
  markDirtyRect(world, x0, y0, x1, y1);
  return { x0, y0, x1, y1 };
}

type Rect = { x0: number; y0: number; x1: number; y1: number } | null;
const reclass = (env: Env, r: Rect): void => {
  if (r) env.api.worldgen.reclassify(r.x0 - 1, r.y0 - 1, r.x1 + 1, r.y1 + 1);
};

function growForest(env: Env, use: PowerUse) {
  const { world, rng } = env;
  paint(env, use, (i, f) => {
    if (!GROWABLE.has(world.biome[i]) || world.structure[i] !== 0 || world.fire[i] > 0) return;
    if (!rng.chance(0.4 * f + 0.05)) return;
    world.flora[i] = Math.min(3, world.flora[i] + 1);
    if (world.flora[i] >= 2 && (world.biome[i] === Biome.Grassland || world.biome[i] === Biome.Steppe)) world.biome[i] = Biome.Forest;
  });
  if (pulse(env, 10)) effect(env, 'terraform', use.x, use.y, use.radius);
  return ok();
}

function scorch(env: Env, use: PowerUse) {
  const { world, rng } = env;
  paint(env, use, (i, f) => {
    if (isWater(world, i) || !rng.chance(0.5 + 0.5 * f)) return;
    world.flora[i] = 0;
    world.biome[i] = Biome.Wasteland;
    world.fertility[i] = Math.min(world.fertility[i], 15);
  });
  if (pulse(env, 5)) effect(env, 'fire', use.x, use.y, use.radius);
  return ok();
}

function soil(delta: number) {
  return (env: Env, use: PowerUse) => {
    const { world } = env;
    paint(env, use, (i, f) => {
      if (isWater(world, i)) return;
      world.fertility[i] = clamp(world.fertility[i] + delta * (0.4 + 0.6 * f), 0, 255);
      if (delta < 0 && f > 0.6 && world.flora[i] > 0 && env.rng.chance(0.15)) world.flora[i]--;
    });
    if (pulse(env, 8)) effect(env, delta > 0 ? 'blessing' : 'curse', use.x, use.y, use.radius);
    return ok();
  };
}

function climate(layer: 'moisture' | 'temperature', delta: number, fx?: 'rain') {
  return (env: Env, use: PowerUse) => {
    const { world } = env;
    const arr = world[layer];
    const rect = paint(env, use, (i, f) => {
      arr[i] = clamp(arr[i] + delta * (0.4 + 0.6 * f), 0, 255);
      if (fx === 'rain' && world.fire[i] > 0) world.fire[i] = 0;
    });
    reclass(env, rect);
    if (pulse(env, 5)) effect(env, fx ?? 'terraform', use.x, use.y, use.radius);
    return ok();
  };
}

function spring(env: Env, use: PowerUse) {
  const { world, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const start = use.y * world.width + use.x;
  if (isWater(world, start)) return fail('Springs rise from land, not water');
  // nearest water tile
  let best = -1;
  let bestD = Infinity;
  const R = 60;
  for (let y = Math.max(0, use.y - R); y <= Math.min(world.height_ - 1, use.y + R); y++) {
    for (let x = Math.max(0, use.x - R); x <= Math.min(world.width - 1, use.x + R); x++) {
      const i = y * world.width + x;
      if (!isWater(world, i)) continue;
      const d = (x - use.x) ** 2 + (y - use.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  if (best < 0) return fail('No sea within reach for the river to find');
  const path = findPath(world, use.x, use.y, best % world.width, (best / world.width) | 0, { mode: 'land', near: 1.5, maxNodes: 8000 });
  if (!path) return fail('The water finds no way to flow from here');
  const size = rng.chance(0.4) ? 2 : 1;
  const tiles = [start, ...path].slice(0, 120);
  let n = 0;
  for (let k = 0; k < tiles.length; k++) {
    const i = tiles[k];
    if (isWater(world, i)) break;
    const s = k < tiles.length / 3 ? 1 : size;
    world.river[i] = Math.max(world.river[i], s);
    world.moisture[i] = Math.min(255, world.moisture[i] + 25);
    markDirty(world, i % world.width, (i / world.width) | 0);
    n++;
  }
  effect(env, 'rain', use.x, use.y, 3);
  return ok(n > 1 ? undefined : 'A tiny spring bubbles up');
}

function spawnWildlife(env: Env, use: PowerUse) {
  const { world, rng, ctx } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  if (isWater(world, use.y * world.width + use.x)) return fail('Animals need dry land');
  const herds = rng.int(2, 3);
  const variant = rng.int(0, 3);
  let made = 0;
  for (let k = 0; k < herds; k++) {
    let x = use.x;
    let y = use.y;
    for (let tries = 0; tries < 8; tries++) {
      const nx = use.x + rng.int(-use.radius, use.radius);
      const ny = use.y + rng.int(-use.radius, use.radius);
      if (inBounds(world, nx, ny) && !isWater(world, ny * world.width + nx)) {
        x = nx;
        y = ny;
        break;
      }
    }
    const id = ctx.newId();
    const unit: Unit = {
      ...moverAt(x, y),
      id,
      kind: 'herd',
      ownerModule: 'nature',
      realmId: null,
      cultureId: null,
      religionId: null,
      count: rng.int(6, 14),
      fromSettlementId: null,
      toSettlementId: null,
      targetTile: -1,
      variant,
      ext: {},
    };
    world.units.set(id, unit);
    made++;
  }
  effect(env, 'blessing', use.x, use.y, 2);
  return ok();
}

const RICH: Record<number, number[]> = {
  [Biome.Grassland]: [Resource.Grain, Resource.Horses, Resource.Wine],
  [Biome.Forest]: [Resource.Game, Resource.Furs],
  [Biome.Rainforest]: [Resource.Spices, Resource.Gems],
  [Biome.Savanna]: [Resource.Horses, Resource.Game, Resource.Spices],
  [Biome.Desert]: [Resource.Salt, Resource.Incense, Resource.Gold, Resource.Gems],
  [Biome.Steppe]: [Resource.Horses, Resource.Copper],
  [Biome.Taiga]: [Resource.Furs, Resource.Game],
  [Biome.Tundra]: [Resource.Furs, Resource.Gems],
  [Biome.Ice]: [Resource.Gems],
  [Biome.Mountain]: [Resource.Iron, Resource.Gold, Resource.Gems, Resource.Copper, Resource.Marble],
  [Biome.Swamp]: [Resource.Spices, Resource.Game],
  [Biome.Beach]: [Resource.Salt, Resource.Fish],
  [Biome.Wasteland]: [Resource.Stone, Resource.Iron],
  [Biome.Coast]: [Resource.Fish],
  [Biome.Lake]: [Resource.Fish],
  [Biome.Ocean]: [Resource.Fish],
};

function placeResource(env: Env, use: PowerUse) {
  const { world, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const i = use.y * world.width + use.x;
  const pool = RICH[world.biome[i]];
  if (!pool) return fail('Nothing can be placed here');
  let options = pool.filter((r) => r !== world.resource[i]);
  if (!options.length) options = pool;
  if (world.biome[i] === Biome.Ocean && !isCoastal(world, use.x, use.y)) return fail('Fish gather only in shallow waters');
  world.resource[i] = rng.pick(options);
  markDirty(world, use.x, use.y);
  effect(env, 'blessing', use.x, use.y, 1);
  return ok();
}

export const naturePowers: Impl[] = [
  { def: def('grow_forest', 'Grow Forest', 'nature', '🌲', 'Sow trees where the climate allows.', 1, 'brush', 3, 1, 10), run: growForest },
  { def: def('scorch', 'Scorch Earth', 'nature', '🏜️', 'Strip all life from the land and leave wasteland.', 2, 'brush', 3, 1, 8), run: scorch },
  { def: def('fertilize', 'Fertilize', 'nature', '🌾', 'Enrich the soil so farms flourish.', 1, 'brush', 3, 1, 10), run: soil(30) },
  { def: def('blight', 'Blight', 'nature', '🥀', 'Poison the soil and wither the trees.', 1, 'brush', 3, 1, 10), run: soil(-40) },
  { def: def('rain', 'Rain', 'nature', '🌧️', 'Bring rain: wetter, greener land and quenched fires.', 1, 'brush', 4, 1, 12), run: climate('moisture', 22, 'rain') },
  { def: def('drought', 'Drought', 'nature', '☀️', 'Parch the land towards steppe and desert.', 1, 'brush', 4, 1, 12), run: climate('moisture', -22) },
  { def: def('warm', 'Warm', 'nature', '🔥', 'Raise the temperature; ice melts and deserts spread.', 1, 'brush', 4, 1, 12), run: climate('temperature', 14) },
  { def: def('cool', 'Cool', 'nature', '❄️', 'Lower the temperature; frost creeps in.', 1, 'brush', 4, 1, 12), run: climate('temperature', -14) },
  { def: def('spring', 'Spring', 'nature', '💧', 'Open a spring whose stream flows downhill to the sea.', 20, 'point'), run: spring },
  { def: def('spawn_wildlife', 'Wildlife', 'nature', '🦌', 'Release herds of wild animals.', 12, 'point', 3, 1, 6), run: spawnWildlife },
  { def: def('place_resource', 'Rich Deposit', 'nature', '💎', 'Plant a resource suited to the local terrain.', 30, 'point'), run: placeResource },
];
