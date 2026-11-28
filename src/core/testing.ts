// Test helper: a small flat world with every module API stubbed, then your module(s) installed on top.
//
//   const game = makeTestGame([install]);            // your module real, all others no-op stubs
//   game.ctx.api.culture = { ...fakes } as any;      // override specific APIs with fakes as needed
//
// Note: stubbed API methods return undefined. Fake the ones your code path depends on.

import type { Apis, ModuleInstall } from './api';
import { Biome, SEA_LEVEL } from './constants';
import { createGame, type Game } from './game';
import { markAllDirty } from './grid';
import { stubApi } from './stub';
import { createEmptyWorld } from './world';

export interface TestWorldOpts {
  width?: number;
  height?: number;
  seed?: number;
  /** Width of the ocean border around the flat grassland (default 3). */
  oceanBorder?: number;
}

export function makeTestGame(modules: ModuleInstall[], opts: TestWorldOpts = {}): Game {
  const width = opts.width ?? 48;
  const height = opts.height ?? 48;
  const border = opts.oceanBorder ?? 3;
  const world = createEmptyWorld(opts.seed ?? 1, width, height, 'Test');
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const land = x >= border && y >= border && x < width - border && y < height - border;
      world.height[i] = land ? SEA_LEVEL + 2 : SEA_LEVEL - 3;
      world.biome[i] = land ? Biome.Grassland : Biome.Ocean;
      world.fertility[i] = land ? 160 : 0;
      world.temperature[i] = 140;
      world.moisture[i] = 130;
    }
  }
  markAllDirty(world);
  const stubs: ModuleInstall = (ctx) => {
    const names: (keyof Apis)[] = [
      'worldgen', 'society', 'culture', 'religion', 'characters', 'politics', 'military', 'powers',
    ];
    for (const n of names) (ctx.api as any)[n] = stubApi(n);
  };
  const prevWarn = console.warn;
  console.warn = () => {}; // silence stub warnings in tests
  try {
    return createGame(world, [stubs, ...modules]);
  } finally {
    console.warn = prevWarn;
  }
}
