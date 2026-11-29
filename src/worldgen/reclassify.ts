// reclassify(): make biome / flora / fertility / river / resource layers valid again after the player
// (or a disaster) edited heights, temperature or moisture. Pure function of the layers => idempotent.

import { Biome, SEA_LEVEL } from '../core/constants';
import { markDirty, markDirtyRect } from '../core/grid';
import type { World } from '../core/types';
import { classifyLand, COAST_DEPTH, FERT_RANGE, FLORA_MAX } from './biomes';

const WASTE_HEAL_MOISTURE = 200;

function seaAdjacent(world: World, x: number, y: number): boolean {
  const { width: W, height_: H, height } = world;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (height[ny * W + nx] < SEA_LEVEL) return true;
    }
  }
  return false;
}

/** A lake tile stays a lake while nothing lower than it borders it (and no sea touches it). */
function lakeEnclosed(world: World, x: number, y: number): boolean {
  const { width: W, height_: H, height, biome } = world;
  const i = y * W + x;
  const h = height[i];
  for (let d = 0; d < 4; d++) {
    const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
    const ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx;
    if (height[j] < SEA_LEVEL) return false;
    if (biome[j] === Biome.Lake) continue;
    if (height[j] < h) return false;
  }
  return true;
}

function targetBiome(world: World, x: number, y: number): number {
  const { width: W, height: height, biome, temperature, moisture } = world;
  const i = y * W + x;
  const h = height[i];
  const b = biome[i];
  if (h < SEA_LEVEL) {
    const d = SEA_LEVEL - h;
    if (d <= COAST_DEPTH) return Biome.Coast;
    const H = world.height_;
    if (
      (x > 0 && height[i - 1] >= SEA_LEVEL) || (x < W - 1 && height[i + 1] >= SEA_LEVEL) ||
      (y > 0 && height[i - W] >= SEA_LEVEL) || (y < H - 1 && height[i + W] >= SEA_LEVEL)
    )
      return Biome.Coast;
    return Biome.Ocean;
  }
  if (b === Biome.Lake && lakeEnclosed(world, x, y)) return Biome.Lake;
  if (b === Biome.Wasteland && moisture[i] < WASTE_HEAL_MOISTURE) return Biome.Wasteland;
  return classifyLand(h, temperature[i], moisture[i], seaAdjacent(world, x, y));
}

/** Make flora/fertility/river/resource/fire valid for the tile's biome. `was` = biome before this call. */
function fixLayers(world: World, i: number, nb: number, was: number): void {
  const { flora, fertility, river, resource, fire } = world;
  if (nb <= Biome.Lake) {
    flora[i] = 0;
    river[i] = 0;
    fertility[i] = 0;
    fire[i] = 0;
    if (resource[i] !== 0 && !(resource[i] === 1 && (nb === Biome.Coast || nb === Biome.Lake))) resource[i] = 0;
    return;
  }
  if (resource[i] === 1) resource[i] = 0; // fish on dry land
  const [lo, hi] = FERT_RANGE[nb];
  if (was <= Biome.Lake) {
    flora[i] = 0;
    fertility[i] = Math.round(lo + (hi - lo) * 0.4);
  }
  const fm = FLORA_MAX[nb];
  if (flora[i] > fm) flora[i] = fm;
  if (fertility[i] < lo) fertility[i] = lo;
  else if (fertility[i] > hi) fertility[i] = hi;
}

export function reclassifyRect(world: World, x0: number, y0: number, x1: number, y1: number): void {
  const W = world.width;
  const H = world.height_;
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  const ax0 = Math.max(0, Math.floor(x0) - 1);
  const ay0 = Math.max(0, Math.floor(y0) - 1);
  const ax1 = Math.min(W - 1, Math.ceil(x1) + 1);
  const ay1 = Math.min(H - 1, Math.ceil(y1) + 1);
  if (ax0 > ax1 || ay0 > ay1) return;
  const biome = world.biome;

  const wasBiome = new Map<number, number>(); // first-seen old biome of every tile touched
  const stack: number[] = [];
  for (let y = ay1; y >= ay0; y--) for (let x = ax1; x >= ax0; x--) stack.push(y * W + x);
  let guard = (ax1 - ax0 + 1) * (ay1 - ay0 + 1) * 40 + 4000;
  const touched = new Set<number>();
  while (stack.length && guard-- > 0) {
    const i = stack.pop()!;
    const x = i % W;
    const y = (i / W) | 0;
    if (!wasBiome.has(i)) wasBiome.set(i, biome[i]);
    const nb = targetBiome(world, x, y);
    if (nb !== biome[i]) {
      biome[i] = nb;
      touched.add(i);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || (dx === 0 && dy === 0)) continue;
          stack.push(ny * W + nx);
        }
      }
    }
  }
  for (const [i, was] of wasBiome) fixLayers(world, i, biome[i], was);
  markDirtyRect(world, ax0, ay0, ax1, ay1);
  for (const i of touched) markDirty(world, i % W, (i / W) | 0);
}
