import { expect, it } from 'vitest';
import { Biome } from '../core/constants';
import { createGame } from '../core/game';
import { createEmptyWorld } from '../core/world';
import { stepFire } from './fire';
import { newRuntime } from './state';

it('processes isolated ignitions in every byte position and at the tail of an odd map', () => {
  const world = createEmptyWorld(6, 65, 67);
  world.biome.fill(Biome.Grassland);
  const { ctx } = createGame(world, []);
  const burn = [0, 5, 10, 15, world.fire.length - 3, world.fire.length - 2, world.fire.length - 1];
  for (const i of burn) world.fire[i] = 39;
  stepFire(ctx, newRuntime());
  expect(burn.map(i => world.fire[i])).toEqual(burn.map(() => 7));
  stepFire(ctx, newRuntime());
  expect(world.fire.some(Boolean)).toBe(false);
});
