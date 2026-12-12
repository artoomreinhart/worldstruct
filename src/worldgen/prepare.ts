import { mapKey, type GeneratedMap, type MapSettings } from '../core/generated';
import { Rng } from '../core/rng';
import { createEmptyWorld } from '../core/world';
import { generateWorld } from './generate';

export function generatePreview(settings: MapSettings): GeneratedMap {
  const world = createEmptyWorld(settings.seed, settings.width, settings.height);
  generateWorld(world, new Rng(world.rngState), settings.worldgen);
  const { height, biome, flora, resource, fertility, temperature, moisture, river, rngState } = world;
  return { key: mapKey(settings), layers: { height, biome, flora, resource, fertility, temperature, moisture, river }, rngState };
}
