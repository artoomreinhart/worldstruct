// Ready-made terrain (the baked Earth map, real places): copy the given layers into the world, then
// derive everything worldgen normally derives — biomes, flora, fertility, resources.

import { Biome, MAX_HEIGHT, SEA_LEVEL } from '../core/constants';
import { markAllDirty } from '../core/grid';
import type { Rng } from '../core/rng';
import type { TerrainData } from '../core/terrain';
import type { World } from '../core/types';
import { classifyLand, COAST_DEPTH } from './biomes';
import { distTransform, growFlora } from './generate';
import { Simplex2 } from './noise';
import { placeResources } from './resources';

export function importTerrain(world: World, rng: Rng, t: TerrainData): void {
  const W = world.width;
  const H = world.height_;
  const n = W * H;
  if (t.width !== W || t.rows !== H) throw new Error(`Terrain is ${t.width}x${t.rows} but the world is ${W}x${H}`);
  for (const layer of [t.elevation, t.temperature, t.moisture, t.river, t.lake]) {
    if (layer.length !== n) throw new Error('Terrain layer has the wrong size');
  }
  const nFlora = new Simplex2(rng.int(1, 0x7fffffff));
  const nFert = new Simplex2(rng.int(1, 0x7fffffff));

  const h = world.height;
  for (let i = 0; i < n; i++) h[i] = Math.min(MAX_HEIGHT, t.elevation[i]);
  world.temperature.set(t.temperature);
  world.moisture.set(t.moisture);
  world.resource.fill(0);
  world.fertility.fill(0);
  world.fire.fill(0);
  if (t.flora) world.flora.set(t.flora);
  else world.flora.fill(0);

  // ---- biomes: the same rules reclassify() applies, so later terraforming changes nothing by itself
  const biome = world.biome;
  const river = world.river;
  const seaAdj = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (h[ny * W + nx] < SEA_LEVEL) return true;
      }
    }
    return false;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (h[i] < SEA_LEVEL) {
        const nearLand =
          (x > 0 && h[i - 1] >= SEA_LEVEL) || (x < W - 1 && h[i + 1] >= SEA_LEVEL) || (y > 0 && h[i - W] >= SEA_LEVEL) || (y < H - 1 && h[i + W] >= SEA_LEVEL);
        biome[i] = SEA_LEVEL - h[i] <= COAST_DEPTH || nearLand ? Biome.Coast : Biome.Ocean;
        river[i] = 0;
      } else if (t.lake[i]) {
        biome[i] = Biome.Lake;
        river[i] = 0;
      } else if (t.biome && t.biome[i] > Biome.Lake) {
        // the source knows the ground cover (a block world): no guessing from climate
        biome[i] = t.biome[i];
        river[i] = 0;
      } else {
        biome[i] = classifyLand(h[i], t.temperature[i], t.moisture[i], seaAdj(x, y));
        river[i] = Math.min(3, t.river[i]);
      }
    }
  }

  // ---- flora, fertility, resources
  const fresh = new Uint8Array(n);
  const sea = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    fresh[i] = river[i] > 0 || biome[i] === Biome.Lake ? 1 : 0;
    sea[i] = h[i] < SEA_LEVEL ? 0 : 1; // distTransform measures to the nearest set tile: land
  }
  growFlora(world, nFlora, nFert, distTransform(fresh, W, H), !!t.flora);
  const dLand = distTransform(sea, W, H);
  const nearLand = new Uint8Array(n);
  for (let i = 0; i < n; i++) nearLand[i] = h[i] < SEA_LEVEL && dLand[i] <= 3.2 ? 1 : 0;
  placeResources(world, rng, nearLand);

  markAllDirty(world);
}
