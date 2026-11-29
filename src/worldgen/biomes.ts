// Shared biome rules: classification, per-biome flora / fertility validity ranges.
// Everything here is a pure function of tile layers so reclassify() is idempotent.

import { Biome, MOUNTAIN_LEVEL, SEA_LEVEL, SNOW_LEVEL } from '../core/constants';

/** Sea tiles at most this many levels below the surface are shallow coast. */
export const COAST_DEPTH = 5;

/** Classify a LAND tile (height >= SEA_LEVEL, not a lake). seaAdj = any 8-neighbour is sea. */
export function classifyLand(h: number, temp: number, moist: number, seaAdj: boolean): number {
  const t = temp / 255;
  const m = moist / 255;
  if (h >= SNOW_LEVEL) return Biome.Ice;
  if (h >= MOUNTAIN_LEVEL) return t < 0.12 ? Biome.Ice : Biome.Mountain;
  if (t < 0.08) return Biome.Ice;
  if (seaAdj && h <= SEA_LEVEL + 2 && t > 0.2) return Biome.Beach;
  if (t < 0.22) return Biome.Tundra;
  if (t < 0.38) {
    if (m < 0.2) return Biome.Tundra;
    if (m < 0.34) return Biome.Steppe;
    return Biome.Taiga;
  }
  if (m >= 0.86 && h <= SEA_LEVEL + 5) return Biome.Swamp;
  const hot = t >= 0.7;
  const dth = 0.12 + 0.13 * Math.min(1, Math.max(0, (t - 0.4) / 0.3)); // desert threshold rises with heat
  if (m < dth) return Biome.Desert;
  if (m < dth + 0.09) return hot ? Biome.Savanna : Biome.Steppe;
  if (hot) {
    if (m < 0.46) return Biome.Savanna;
    if (m < 0.58) return Biome.Grassland;
    if (m < 0.7) return Biome.Forest;
    return Biome.Rainforest;
  }
  return m < 0.4 ? Biome.Grassland : Biome.Forest;
}

export const isWaterB = (b: number): boolean => b <= Biome.Lake;

/** Maximum valid flora level per biome. */
export const FLORA_MAX: Record<number, number> = {
  [Biome.Ocean]: 0, [Biome.Coast]: 0, [Biome.Lake]: 0, [Biome.Beach]: 0,
  [Biome.Grassland]: 2, [Biome.Forest]: 3, [Biome.Rainforest]: 3, [Biome.Savanna]: 1,
  [Biome.Desert]: 0, [Biome.Steppe]: 1, [Biome.Taiga]: 3, [Biome.Tundra]: 1,
  [Biome.Ice]: 0, [Biome.Mountain]: 1, [Biome.Swamp]: 2, [Biome.Wasteland]: 0,
};

/** Fertility validity range per biome [lo, hi]. */
export const FERT_RANGE: Record<number, [number, number]> = {
  [Biome.Ocean]: [0, 0], [Biome.Coast]: [0, 0], [Biome.Lake]: [0, 0],
  [Biome.Beach]: [20, 90], [Biome.Grassland]: [120, 255], [Biome.Forest]: [90, 215],
  [Biome.Rainforest]: [70, 170], [Biome.Savanna]: [60, 150], [Biome.Desert]: [0, 70],
  [Biome.Steppe]: [50, 150], [Biome.Taiga]: [30, 110], [Biome.Tundra]: [5, 70],
  [Biome.Ice]: [0, 10], [Biome.Mountain]: [0, 70], [Biome.Swamp]: [40, 140],
  [Biome.Wasteland]: [0, 40],
};

/** Natural flora ceiling used by regrowth (<= FLORA_MAX), depends on local moisture/height. */
export function floraCap(biome: number, moist: number, h: number): number {
  switch (biome) {
    case Biome.Forest:
    case Biome.Rainforest:
    case Biome.Taiga:
      return 3;
    case Biome.Swamp:
      return 2;
    case Biome.Grassland:
      return moist >= 150 ? 2 : 1;
    case Biome.Savanna:
      return moist >= 90 ? 1 : 0;
    case Biome.Steppe:
      return moist >= 80 ? 1 : 0;
    case Biome.Tundra:
      return moist >= 90 ? 1 : 0;
    case Biome.Mountain:
      return h <= MOUNTAIN_LEVEL + 4 && moist >= 90 ? 1 : 0;
    default:
      return 0;
  }
}

/** Flammability of vegetation by biome (0..1), used by fire spread. */
export function biomeFlammability(biome: number): number {
  switch (biome) {
    case Biome.Forest: return 1;
    case Biome.Taiga: return 0.95;
    case Biome.Rainforest: return 0.45;
    case Biome.Savanna: return 0.9;
    case Biome.Grassland: return 0.7;
    case Biome.Steppe: return 0.7;
    case Biome.Swamp: return 0.25;
    case Biome.Tundra: return 0.3;
    case Biome.Mountain: return 0.3;
    case Biome.Desert: return 0.1;
    case Biome.Wasteland: return 0.05;
    default: return 0;
  }
}
