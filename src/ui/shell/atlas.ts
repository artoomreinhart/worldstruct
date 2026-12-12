import { Biome, MAX_HEIGHT, SEA_LEVEL, SNOW_LEVEL } from '../../core/constants';
import type { World } from '../../core/types';

const BIOME_RGB: Record<number, number> = {
  [Biome.Ocean]: 0x1c3a6a,
  [Biome.Coast]: 0x2f6ba3,
  [Biome.Lake]: 0x3b80c4,
  [Biome.Beach]: 0xe3d49a,
  [Biome.Grassland]: 0x6fae4a,
  [Biome.Forest]: 0x2f7a3c,
  [Biome.Rainforest]: 0x1f6b3a,
  [Biome.Savanna]: 0xb7b153,
  [Biome.Desert]: 0xe0c070,
  [Biome.Steppe]: 0xa8b36a,
  [Biome.Taiga]: 0x3f6f5f,
  [Biome.Tundra]: 0x9fb0a0,
  [Biome.Ice]: 0xeaf2f8,
  [Biome.Mountain]: 0x8a8680,
  [Biome.Swamp]: 0x4d6b4a,
  [Biome.Wasteland]: 0x5a4538,
};

export const shade = (rgb: number, k: number): number => {
  const r = Math.min(255, Math.round(((rgb >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((rgb >> 8) & 255) * k));
  const b = Math.min(255, Math.round((rgb & 255) * k));
  return (r << 16) | (g << 8) | b;
};

/** A shared palette keeps a seed's preview and its live minimap consistent. */
export function terrainColor(world: Pick<World, 'height' | 'biome' | 'river'>, i: number): number {
  const ht = world.height[i];
  const biome = world.biome[i];
  let c = BIOME_RGB[biome] ?? 0xff00ff;
  if (ht < SEA_LEVEL) {
    return shade(c, 0.7 + (ht / SEA_LEVEL) * 0.45);
  }
  if (ht >= SNOW_LEVEL && biome === Biome.Mountain) c = 0xf0f4f8;
  else if (world.river[i] > 0) c = 0x4f93d1;
  else c = shade(c, 0.78 + ((ht - SEA_LEVEL) / (MAX_HEIGHT - SEA_LEVEL)) * 0.55);
  return c;
}
