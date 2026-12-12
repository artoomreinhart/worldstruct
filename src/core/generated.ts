import type { WorldgenOpts } from './api';
import { Rng } from './rng';
import type { World } from './types';

export interface MapSettings {
  seed: number;
  width: number;
  height: number;
  worldgen?: Omit<WorldgenOpts, 'terrain'>;
}

/** Only these eight tile layers and the RNG change during procedural generation. */
export const GENERATED_LAYERS = ['height', 'biome', 'flora', 'resource', 'fertility', 'temperature', 'moisture', 'river'] as const;

export interface GeneratedMap {
  key: string;
  layers: Pick<World, typeof GENERATED_LAYERS[number]>;
  rngState: World['rngState'];
}

export function mapKey({ seed, width, height, worldgen }: MapSettings): string {
  return JSON.stringify([seed, width, height, worldgen?.layout, worldgen?.temperature, worldgen?.moisture, worldgen?.landFraction]);
}

/** A preview must be interchangeable with running worldgen in place, including the next random draw.
 * Fall back to the normal generator if the request changed or an installer has already used the RNG. */
export function applyGeneratedMap(world: World, settings: MapSettings, map: GeneratedMap): boolean {
  if (map.key !== mapKey(settings) || world.width !== settings.width || world.height_ !== settings.height ||
      world.seed !== settings.seed || GENERATED_LAYERS.some(layer => map.layers[layer].length !== world.height.length)) return false;
  if (!Rng.seedState(world.seed).every((v, i) => v === world.rngState[i])) return false;
  for (const layer of GENERATED_LAYERS) world[layer].set(map.layers[layer]);
  // The game RNG holds a reference to this exact tuple.
  for (let i = 0; i < 4; i++) world.rngState[i] = map.rngState[i];
  return true;
}
