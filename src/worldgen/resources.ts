// Clustered resource deposits consistent with biome / height / climate.

import { Biome, MOUNTAIN_LEVEL, Resource, SEA_LEVEL } from '../core/constants';
import type { Rng } from '../core/rng';
import type { World } from '../core/types';

const R = Resource;

/** Share of all deposits, and cluster size range. */
const SPEC: Record<number, { share: number; min: number; max: number }> = {
  [R.Fish]: { share: 0.13, min: 3, max: 8 },
  [R.Game]: { share: 0.14, min: 2, max: 5 },
  [R.Grain]: { share: 0.12, min: 2, max: 5 },
  [R.Horses]: { share: 0.08, min: 2, max: 5 },
  [R.Stone]: { share: 0.1, min: 2, max: 4 },
  [R.Iron]: { share: 0.07, min: 1, max: 3 },
  [R.Copper]: { share: 0.06, min: 1, max: 3 },
  [R.Gold]: { share: 0.03, min: 1, max: 2 },
  [R.Gems]: { share: 0.03, min: 1, max: 2 },
  [R.Marble]: { share: 0.04, min: 2, max: 3 },
  [R.Salt]: { share: 0.05, min: 2, max: 4 },
  [R.Spices]: { share: 0.05, min: 2, max: 4 },
  [R.Incense]: { share: 0.03, min: 1, max: 3 },
  [R.Furs]: { share: 0.06, min: 3, max: 6 },
  [R.Wine]: { share: 0.05, min: 2, max: 4 },
};

export function placeResources(world: World, rng: Rng, nearLand: Uint8Array): void {
  const { width: W, height_: H } = world;
  const n = W * H;
  const { biome, height, temperature, moisture, fertility, flora, river, resource } = world;
  const isLandB = (b: number) => b > Biome.Lake;

  const eligible = (r: number, i: number): boolean => {
    const b = biome[i];
    const h = height[i];
    const t = temperature[i] / 255;
    const m = moisture[i] / 255;
    switch (r) {
      case R.Fish:
        return (b === Biome.Coast && nearLand[i] === 1) || b === Biome.Lake;
      case R.Game:
        return b === Biome.Forest || b === Biome.Taiga || ((b === Biome.Savanna || b === Biome.Steppe) && flora[i] <= 1) || (b === Biome.Rainforest && h <= SEA_LEVEL + 9);
      case R.Grain:
        return (b === Biome.Grassland || b === Biome.Steppe || b === Biome.Savanna) && fertility[i] >= 125 && h <= SEA_LEVEL + 11;
      case R.Horses:
        return (b === Biome.Steppe || b === Biome.Grassland || b === Biome.Savanna) && h >= SEA_LEVEL + 2 && h <= SEA_LEVEL + 14 && flora[i] === 0;
      case R.Stone:
        return isLandB(b) && b !== Biome.Ice && b !== Biome.Swamp && b !== Biome.Beach && h >= SEA_LEVEL + 8;
      case R.Iron:
        return isLandB(b) && b !== Biome.Ice && h >= SEA_LEVEL + 12 && b !== Biome.Swamp;
      case R.Copper:
        return isLandB(b) && b !== Biome.Ice && h >= SEA_LEVEL + 9 && b !== Biome.Swamp;
      case R.Gold:
        return isLandB(b) && b !== Biome.Ice && ((h >= SEA_LEVEL + 14) || (river[i] > 0 && h >= SEA_LEVEL + 5));
      case R.Gems:
        return (b === Biome.Mountain || (b === Biome.Desert && h >= SEA_LEVEL + 6)) && h >= MOUNTAIN_LEVEL - 6;
      case R.Marble:
        return (b === Biome.Mountain || b === Biome.Grassland || b === Biome.Steppe || b === Biome.Forest) && h >= SEA_LEVEL + 6 && t > 0.35 && t < 0.85;
      case R.Salt:
        return b === Biome.Desert || (b === Biome.Beach && t > 0.4);
      case R.Spices:
        return t >= 0.64 && m >= 0.5 && (b === Biome.Rainforest || b === Biome.Savanna || b === Biome.Forest || b === Biome.Grassland);
      case R.Incense:
        return t >= 0.6 && m < 0.42 && (b === Biome.Desert || b === Biome.Savanna || b === Biome.Steppe);
      case R.Furs:
        return b === Biome.Taiga || b === Biome.Tundra;
      case R.Wine:
        return t >= 0.45 && t <= 0.78 && m >= 0.28 && m <= 0.62 && (b === Biome.Grassland || b === Biome.Forest || b === Biome.Steppe) && h >= SEA_LEVEL + 3 && h <= SEA_LEVEL + 14;
    }
    return false;
  };

  const cands: number[][] = [];
  for (let r = 0; r <= 15; r++) cands.push([]);
  let landCount = 0;
  for (let i = 0; i < n; i++) {
    if (isLandB(biome[i])) landCount++;
    if (biome[i] === Biome.Ocean) continue;
    for (let r = 1; r <= 15; r++) if (eligible(r, i)) cands[r].push(i);
  }

  const place = (r: number): number => {
    const list = cands[r];
    if (!list.length) return 0;
    let seed = -1;
    for (let tries = 0; tries < 12; tries++) {
      const c = list[rng.int(0, list.length - 1)];
      if (resource[c] === 0) {
        seed = c;
        break;
      }
    }
    if (seed < 0) return 0;
    const spec = SPEC[r];
    const size = rng.int(spec.min, spec.max);
    const frontier = [seed];
    let placed = 0;
    let guard = 0;
    while (placed < size && frontier.length && guard++ < 60) {
      const k = rng.int(0, frontier.length - 1);
      const i = frontier[k];
      frontier[k] = frontier[frontier.length - 1];
      frontier.pop();
      if (resource[i] !== 0 || !eligible(r, i)) continue;
      resource[i] = r;
      placed++;
      const x = i % W;
      const y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || (dx === 0 && dy === 0)) continue;
          if (rng.next() < 0.7) frontier.push(ny * W + nx);
        }
      }
    }
    return placed;
  };

  const total = Math.round(landCount * 0.045);
  let placedTotal = 0;
  const placedBy = new Array(16).fill(0);
  for (let r = 1; r <= 15; r++) {
    const target = Math.min(Math.round(total * SPEC[r].share), Math.floor(cands[r].length * 0.25));
    let guard = 0;
    while (placedBy[r] < target && guard++ < target * 3 + 5) {
      const p = place(r);
      placedBy[r] += p;
      placedTotal += p;
    }
  }
  // top-up round: spread the remaining deficit over resource types that still have room
  let guard = 0;
  const floorTotal = Math.round(landCount * 0.036);
  while (placedTotal < floorTotal && guard++ < 4000) {
    const rs: number[] = [];
    const ws: number[] = [];
    for (let r = 1; r <= 15; r++) {
      if (placedBy[r] < cands[r].length * 0.4) {
        rs.push(r);
        ws.push(SPEC[r].share);
      }
    }
    const r = rng.weighted(rs, ws);
    if (r === undefined) break;
    const p = place(r);
    placedBy[r] += p;
    placedTotal += p;
  }
}
