// Colour helpers and the terrain palette. Palette maths is done in sRGB (0..1) because that is what an
// artist picks; everything is converted to linear when written into vertex attributes.

import { Biome, MAX_HEIGHT, SEA_LEVEL, SNOW_LEVEL } from '../core/constants';

export type RGB = [number, number, number];

export const hexRGB = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
export const s2l = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const toLin = (c: RGB): RGB => [s2l(c[0]), s2l(c[1]), s2l(c[2])];
export const luma = (c: RGB): number => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const scaleRGB = (a: RGB, k: number): RGB => [
  Math.min(1, a[0] * k),
  Math.min(1, a[1] * k),
  Math.min(1, a[2] * k),
];
export const desat = (a: RGB, t: number): RGB => {
  const l = luma(a);
  return [a[0] + (l - a[0]) * t, a[1] + (l - a[1]) * t, a[2] + (l - a[2]) * t];
};

const tri = (a: number, b: number, c: number): RGB[] => [hexRGB(a), hexRGB(b), hexRGB(c)];

/** Top-surface palette per Biome id: three shades picked per tile by hash. */
export const TOP: RGB[][] = [];
TOP[Biome.Ocean] = tri(0x2d5f80, 0x2a5877, 0x316585);
TOP[Biome.Coast] = tri(0xc9b57e, 0xc0ad78, 0xd2bf88);
TOP[Biome.Lake] = tri(0x5f8a78, 0x587f70, 0x679483);
TOP[Biome.Beach] = tri(0xf0d692, 0xeace8c, 0xf1ddaa);
TOP[Biome.Grassland] = tri(0x86b858, 0x7bb255, 0x93bf62);
TOP[Biome.Forest] = tri(0x59964f, 0x4b894a, 0x65a352);
TOP[Biome.Rainforest] = tri(0x328356, 0x27744c, 0x3e8b4c);
TOP[Biome.Savanna] = tri(0xc9b557, 0xb9ab52, 0xd1bd62);
TOP[Biome.Desert] = tri(0xe3c47c, 0xdbbc72, 0xeacd88);
TOP[Biome.Steppe] = tri(0xa1b55c, 0x98ae56, 0xaac065);
TOP[Biome.Taiga] = tri(0x4d8060, 0x477859, 0x558a68);
TOP[Biome.Tundra] = tri(0xaebdaa, 0xa4b5a0, 0xbac7b5);
TOP[Biome.Ice] = tri(0xeaf3f9, 0xdeedf6, 0xf4f9fc);
TOP[Biome.Mountain] = tri(0x9295a4, 0x838998, 0xa5a6ad);
TOP[Biome.Swamp] = tri(0x56744c, 0x4e6c45, 0x5f8056);
TOP[Biome.Wasteland] = tri(0x70504a, 0x654741, 0x7b5a53);

const SNOW: RGB = hexRGB(0xf4f8fb);
const SNOW_SHADE: RGB = hexRGB(0xdde8f1);

/** Natural top colour of a tile. `r1` and `r2` are hash values in [0,1). */
export function naturalTop(biome: number, h: number, r1: number, r2: number): RGB {
  const set = TOP[biome] ?? TOP[Biome.Grassland];
  let c = set[Math.min(2, (r1 * 3) | 0)];
  const land = biome > Biome.Lake;
  if (land) {
    // gentle elevation tint: lowlands a touch darker/greener, highlands lighter
    const e = (h - SEA_LEVEL) / (MAX_HEIGHT - SEA_LEVEL);
    c = scaleRGB(c, 0.94 + e * 0.16);
    if (biome !== Biome.Ice && biome !== Biome.Tundra) {
      if (h >= SNOW_LEVEL) c = mixRGB(c, r2 > 0.5 ? SNOW : SNOW_SHADE, 0.92);
      // ragged snow line: patchier the further below the cap
      else if (h >= SNOW_LEVEL - 5 && r2 > (SNOW_LEVEL - h) * 0.17) c = mixRGB(c, SNOW, 0.6);
    }
  }
  return scaleRGB(c, 0.97 + r2 * 0.06);
}

// ---- cliff sides ----
const SIDE_EARTH: RGB[] = [hexRGB(0xa97750), hexRGB(0x956345), hexRGB(0x79503c), hexRGB(0x6b4741)];
const SIDE_SAND: RGB[] = [hexRGB(0xcfaa68), hexRGB(0xbf9a5c), hexRGB(0xae8a52), hexRGB(0x9a7a46)];
const SIDE_ROCK: RGB[] = [hexRGB(0x868598), hexRGB(0x787c8d), hexRGB(0x6b6b80), hexRGB(0x5d6075)];
const SIDE_ICE: RGB[] = [hexRGB(0xc3dcec), hexRGB(0xb1cde1), hexRGB(0xa0bfd6), hexRGB(0x8eafc8)];
const SIDE_ASH: RGB[] = [hexRGB(0x4f3a37), hexRGB(0x45322f), hexRGB(0x3b2b29), hexRGB(0x312423)];
const SIDE_SEABED: RGB[] = [hexRGB(0x3d6178), hexRGB(0x375870), hexRGB(0x315068), hexRGB(0x2b4860)];

/** Whether the top edge of a cliff of this biome gets a grass-coloured lip. */
export function hasLip(biome: number): boolean {
  switch (biome) {
    case Biome.Grassland:
    case Biome.Forest:
    case Biome.Rainforest:
    case Biome.Savanna:
    case Biome.Steppe:
    case Biome.Taiga:
    case Biome.Swamp:
    case Biome.Tundra:
      return true;
    default:
      return false;
  }
}

/** Strata colour for a band of a cliff. `level` = absolute level index of the band, `depth` = bands below the lip. */
export function sideColor(biome: number, level: number, depth: number, par: number): RGB {
  let set: RGB[];
  switch (biome) {
    case Biome.Desert:
    case Biome.Beach:
    case Biome.Coast:
      set = SIDE_SAND;
      break;
    case Biome.Mountain:
      set = SIDE_ROCK;
      break;
    case Biome.Ice:
      set = SIDE_ICE;
      break;
    case Biome.Wasteland:
      set = SIDE_ASH;
      break;
    case Biome.Ocean:
    case Biome.Lake:
      set = SIDE_SEABED;
      break;
    default:
      set = SIDE_EARTH;
  }
  let c = set[Math.min(3, depth)];
  if (level < SEA_LEVEL) c = mixRGB(c, SIDE_SEABED[Math.min(3, depth)], 0.45);
  if (level >= SNOW_LEVEL && biome !== Biome.Ocean) c = mixRGB(c, SNOW_SHADE, 0.85);
  else if (biome === Biome.Mountain && level >= SNOW_LEVEL - 5) c = mixRGB(c, SNOW_SHADE, 0.3);
  // alternate strata a little so the layers read
  return scaleRGB(c, ((level >> 1) & 1 ? 0.965 : 1.0) * (0.94 + par * 0.12));
}

/** Heat ramp for the population / unrest map modes. t in 0..1. */
const HEAT: RGB[] = [0x3b5bdb, 0x2fa3b8, 0x5cc45a, 0xe8d94a, 0xf0922b, 0xe03a2b].map(hexRGB);
export function heat(t: number): RGB {
  t = Math.max(0, Math.min(1, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, t | 0);
  return mixRGB(HEAT[i], HEAT[i + 1], t - i);
}
const CALM: RGB[] = [0x4fbf5a, 0xc8d24a, 0xf0a030, 0xe0392b].map(hexRGB);
export function unrestRamp(t: number): RGB {
  t = Math.max(0, Math.min(1, t)) * (CALM.length - 1);
  const i = Math.min(CALM.length - 2, t | 0);
  return mixRGB(CALM[i], CALM[i + 1], t - i);
}
