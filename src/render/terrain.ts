// Chunk mesh builder: terrain columns (tops, strata sides, decals), water surface and lightweight placements of shared models.

import * as THREE from 'three';
import type { MapMode } from '../core/api';
import { Biome, CHUNK, HEIGHT_STEP as HS, MAX_HEIGHT, SEA_LEVEL, SNOW_LEVEL, Structure } from '../core/constants';
import { hash2 } from '../core/rng';
import type { ArchStyle, World } from '../core/types';
import type { ModelKind } from './contract';
import { CompactQuads } from './quads';
import type { SceneryProp } from './scenery';
import { seasonStrength } from './seasons';
import type { RealPlace } from './realplace';
import type { VoxelPlace } from './voxels';
import {
  desat,
  hasLip,
  heat,
  hexRGB,
  mixRGB,
  naturalTop,
  s2l,
  scaleRGB,
  sideColor,
  unrestRamp,
  type RGB,
} from './palette';

export const BASE_Y = -1.0;
const WATER_DROP = 0.05;
const LAKE_DEPTH = 0.16;

/** Per-settlement derived data shared by the chunk builder (cached by the renderer). */
export interface TileInfo {
  sid: number;
  x: number;
  y: number;
  era: number;
  realmId: number;
  topId: number;
  realm: RGB; // realm colour (sRGB 0..1)
  top: RGB; // top liege colour
  culture: RGB;
  faith: RGB;
  pop: number;
  unrest: number;
  style: ArchStyle;
  /** Tech age of the dominant culture: picks the era look of buildings. */
  age: number;
  capital: boolean;
}

export interface BuildEnv {
  world: World;
  mode: MapMode;
  info(settlementId: number): TileInfo | null;
  /** Imported fixed meshes need a lower silhouette on active battlefields. */
  cleared?(x: number, y: number): boolean;
  /** Tech age that ownerless buildings and roads are drawn in (a real place's present-day town). Default 0. */
  sceneryAge?: number;
  /** A real place's surveyed buildings and roads, drawn in place of tile models and road decals. */
  real?: RealPlace | null;
  /** A block world: the ground takes its blocks' colours and everything standing on it is drawn block for block. */
  voxels?: VoxelPlace | null;
}

export interface ChunkGeo {
  terrain: THREE.BufferGeometry | null;
  decor: THREE.BufferGeometry | null;
  props: SceneryProp[];
  water: THREE.BufferGeometry | null;
  /** A block world's blocks (drawn with the decor material). */
  blocks: THREE.BufferGeometry | null;
  fires: number[];
}

// ---------------------------------------------------------------- height helpers
export const isWaterBiome = (b: number): boolean => b <= Biome.Lake;

/** Y of the solid column top (sea floor for sea tiles). */
export function floorY(w: World, i: number): number {
  const b = w.biome[i];
  const h = w.height[i];
  if (b === Biome.Lake) return h * HS - LAKE_DEPTH;
  if (b <= Biome.Coast) return Math.min(h, SEA_LEVEL - 1) * HS;
  return h * HS;
}
export function surfaceY(w: World, i: number): number {
  const b = w.biome[i];
  if (b === Biome.Lake) return w.height[i] * HS - WATER_DROP - 0.01;
  return SEA_LEVEL * HS - WATER_DROP;
}
/** Visible top at a tile (water surface for water). */
export function topY(w: World, i: number): number {
  return w.biome[i] <= Biome.Lake ? surfaceY(w, i) : floorY(w, i);
}

// ---------------------------------------------------------------- growable buffers
class Mesh3 extends CompactQuads {
  /** Quad with an sRGB colour. */
  quad(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    c: RGB,
  ): void {
    this.quadLin(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, s2l(c[0]), s2l(c[1]), s2l(c[2]));
  }
  /** Horizontal rectangle facing up. */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, c: RGB): void {
    this.quad(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0, 0, 1, 0, c);
  }
  /** Visible face of a drop, from the high tile towards its neighbour. */
  drop(x: number, z: number, d: number, high: number, low: number, hw: number, c: RGB): void {
    if (high <= low + 0.001) return;
    const dx = DX4[d], dz = DZ4[d];
    const ex = x + dx * 0.502, ez = z + dz * 0.502;
    const tx = dz * hw, tz = dx * hw;
    this.quad(ex - tx, high, ez - tz, ex + tx, high, ez + tz, ex + tx, low, ez + tz, ex - tx, low, ez - tz, dx, 0, dz, c);
  }
  /** Upward strip along a segment with half width hw. */
  strip(x0: number, z0: number, x1: number, z1: number, hw: number, y: number, c: RGB): void {
    let dx = x1 - x0;
    let dz = z1 - z0;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const px = -dz * hw;
    const pz = dx * hw;
    this.quad(x0 - px, y, z0 - pz, x1 - px, y, z1 - pz, x1 + px, y, z1 + pz, x0 + px, y, z0 + pz, 0, 1, 0, c);
  }
}

// ---------------------------------------------------------------- constants
const STRUCT_KIND: (ModelKind | null)[] = [
  null, 'house', 'farm', 'pasture', 'lumber_camp', 'mine', 'dock', 'market', 'workshop', 'granary',
  'shrine', 'temple', 'palace', 'fort', 'barracks', 'library', 'monument', 'tomb', 'tower', 'holy_site', 'ruin',
];
const FAITH_STRUCT = new Set<number>([Structure.Shrine, Structure.Temple, Structure.HolySite]);
const NEUTRAL_STRUCT = new Set<number>([
  Structure.Farm, Structure.Pasture, Structure.LumberCamp, Structure.Mine, Structure.Dock, Structure.Workshop,
  Structure.Granary, Structure.Tomb, Structure.Ruin,
]);
const NEUTRAL_TINT = hexRGB(0xcdbf9a);
const DIRT_TOWN = hexRGB(0xc39562);
const FARM_SOIL = hexRGB(0xb58a52);
const FARM_FURROW = hexRGB(0x8a6c3c);
const PASTURE_GRASS = hexRGB(0x86c05a);
const RIVER_BANK = hexRGB(0x46878b);
const RIVER_WATER = hexRGB(0x36b2c2);
const RAPIDS = hexRGB(0x9ae7d9);
const FALLS = hexRGB(0x65d0dc);
const FOOTPATH = hexRGB(0xc19a68);
const OLD_PAVERS = hexRGB(0xd6b686);
const BRIDGE = hexRGB(0xb67948);
const JOIST = hexRGB(0x714431);
const FLOWERS = [0xffeb9c, 0xffc16a, 0xf5eccb, 0xed9060].map(hexRGB);
const ROAD_DIRT = hexRGB(0xb09468);
const ROAD_EDGE = hexRGB(0x8f7650);
const ROAD_STONE = hexRGB(0xaaa597);
const ROAD_STONE_EDGE = hexRGB(0x777267);
/** Road surfaces of settled land by tech age 1..5; `line` is the centre marking. */
interface EraRoad { body: RGB; edge: RGB; line: RGB | null; dashed: boolean }
const eraRoad = (body: number, edge: number, line: number | null = null, dashed = false): EraRoad => ({
  body: hexRGB(body), edge: hexRGB(edge), line: line === null ? null : hexRGB(line), dashed,
});
const ERA_ROADS: EraRoad[] = [
  eraRoad(0x91897d, 0x59524a), // industrial cobbles
  eraRoad(0x4b4e55, 0xaaa89c, 0xecd24c, true), // modern asphalt
  eraRoad(0x39404b, 0xccd6de, 0xf2f6f8, true), // information-age highway
  eraRoad(0xc6d4ca, 0x34a29c, 0x6cf4dc), // fusion composite with a guide light
  eraRoad(0x282a4c, 0x9a54f0, 0x54e0ff), // stellar maglev
];
// Residential lots have a pavement outside their wall. Adjacent half streets join
// across tile and chunk boundaries without changing roads used by the simulation.
const PAVING = [0xc8ab82, 0xb8a48b, 0xaaa698, 0xb2bac1, 0x8eaca5, 0x575778].map(hexRGB);
const ROOF_DYES = [0x9e5e42, 0x516668, 0xc2874d, 0x587988, 0x75696a].map(hexRGB);
const CITY_DYES = [0x517993, 0x359b9b, 0xc29c62, 0x738da7, 0x8b7db4, 0xd7e4d5].map(hexRGB);
const builtLot = (st: number) => st === Structure.House ||
  (st >= Structure.Market && st <= Structure.HolySite && st !== Structure.Tomb && st !== Structure.Tower && st !== Structure.Fort);
const COBBLE_SPECK = hexRGB(0x6f685e);
const SCORCH = hexRGB(0x2e2420);

const DX4 = [1, -1, 0, 0];
const DZ4 = [0, 0, 1, -1];

// Rotations count clockwise turns from +z. Docks have water on the +x side.
const FACE_TURN = [1, 3, 0, 2];
function frontage(w: World, x: number, y: number, st: number, town: TileInfo | null): number {
  if (st === Structure.Farm || st === Structure.Pasture || st === Structure.Ruin) return Math.floor(hash2(x, y, 88) * 4);
  let best = -Infinity, rot = 0;
  for (let d = 0; d < 4; d++) {
    const nx = x + DX4[d], ny = y + DZ4[d];
    if (nx < 0 || nx >= w.width || ny < 0 || ny >= w.height_) continue;
    const n = ny * w.width + nx;
    if (w.biome[n] <= Biome.Lake) {
      if (st === Structure.Dock) return (FACE_TURN[d] + 3) & 3;
      continue;
    }
    const inward = town && (town.x - x) * DX4[d] + (town.y - y) * DZ4[d] > 0;
    const step = Math.abs(w.height[n] - w.height[y * w.width + x]);
    const score = (w.road[n] ? 8 : builtLot(w.structure[n]) ? 1.6 : 0) + (inward ? 0.85 : 0) - step + hash2(x, y, 81 + d) + (d % 2 === 0 ? 1.15 : 0);
    if (score > best) { best = score; rot = FACE_TURN[d]; }
  }
  return rot;
}

// ---------------------------------------------------------------- builder
const T = new Mesh3();
// Remember grass tops while building variable-height cliffs. Other surfaces
// and imported materials keep their original colours in winter.
const grassy = new Uint32Array(CHUNK * CHUNK * 2);
const D = new Mesh3();
const waterMesh = new CompactQuads();

/** Reuse the indexed terrain layout. Its three normalized channels store depth / 16,
 * (lake + 2 * bottom corner) / 3 and a four-bit shoreline mask / 15. */
function waterQuad(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
  nx: number, ny: number, nz: number, depth: number, lake: boolean, banks: number,
): void {
  const start = waterMesh.n * 12;
  waterMesh.quadLin(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, depth / 16, lake ? 1 / 3 : 0, banks / 15);
  if (!ny) {
    waterMesh.col[start + 7] += 43690;
    waterMesh.col[start + 10] += 43690;
  }
}

/** The water colour already encodes depth. Only exposed sides of the basin need geometry,
 * including the cut edge of the map and high lakes draining onto lower ground. */
function waterColumn(w: World, x: number, z: number, i: number, bed: number): void {
  const surface = surfaceY(w, i);
  const h = w.height[i];
  const lake = w.biome[i] === Biome.Lake;
  const depth = lake ? Math.max(1, (SEA_LEVEL - h) / 3)
    : w.biome[i] === Biome.Coast ? Math.min(1.8, 0.76 + (SEA_LEVEL - h) * 0.14)
    : Math.max(2, (SEA_LEVEL - h) / 2.6);
  let banks = 0;
  for (let d = 0; d < 4; d++) {
    const dx = DX4[d], dz = DZ4[d];
    const nx = x + dx, nz = z + dz;
    let lo = BASE_Y;
    if (nx >= 0 && nz >= 0 && nx < w.width && nz < w.height_) {
      const j = nz * w.width + nx;
      if (w.biome[j] > Biome.Lake) banks |= 1 << d;
      lo = topY(w, j);
    }
    if (lo >= surface - 0.001) continue;
    const ex = x + dx * 0.5, ez = z + dz * 0.5;
    const tx = dz ? 0.5 : 0, tz = dx ? 0.5 : 0;
    const y = Math.max(lo, bed);
    waterQuad(ex - tx, surface, ez - tz, ex + tx, surface, ez + tz,
      ex + tx, y, ez + tz, ex - tx, y, ez - tz, dx, 0, dz, depth, lake, 0);
    if (lo < bed) {
      T.quad(ex - tx, bed, ez - tz, ex + tx, bed, ez + tz,
        ex + tx, lo, ez + tz, ex - tx, lo, ez - tz, dx, 0, dz, sideColor(w.biome[i], h, 0, hash2(x, z, d)));
    }
  }
  waterQuad(x - 0.5, surface, z - 0.5, x - 0.5, surface, z + 0.5, x + 0.5, surface, z + 0.5,
    x + 0.5, surface, z - 0.5, 0, 1, 0, depth, lake, banks);
}

function floraKind(biome: number, temp: number, h: number, r: number): ModelKind {
  switch (biome) {
    case Biome.Forest:
      return temp < 110 ? (r < 0.7 ? 'tree_pine' : 'tree_oak') : r < 0.8 ? 'tree_oak' : r < 0.93 ? 'bush' : 'rock';
    case Biome.Taiga:
      return r < 0.86 ? 'tree_pine' : 'rock';
    case Biome.Rainforest:
      return r < 0.85 ? 'tree_jungle' : 'bush';
    case Biome.Savanna:
      return r < 0.7 ? 'tree_savanna' : 'bush';
    case Biome.Grassland:
      return r < 0.58 ? 'tree_oak' : r < 0.9 ? 'bush' : 'rock';
    case Biome.Steppe:
      return r < 0.7 ? 'bush' : r < 0.9 ? 'rock' : 'tree_savanna';
    case Biome.Desert:
      return r < 0.7 ? 'cactus' : 'rock';
    case Biome.Tundra:
      return r < 0.5 ? 'tree_pine' : r < 0.75 ? 'boulder_snow' : 'tree_dead';
    case Biome.Swamp:
      return r < 0.45 ? 'tree_dead' : r < 0.82 ? 'reeds' : 'bush';
    case Biome.Mountain:
      return r < 0.45 ? 'rock' : r < 0.75 ? (h >= SNOW_LEVEL ? 'boulder_snow' : 'tree_pine') : 'boulder_snow';
    case Biome.Beach:
      return r < 0.6 ? 'tree_palm' : 'reeds';
    case Biome.Wasteland:
      return r < 0.6 ? 'tree_dead' : 'rock';
    case Biome.Ice:
      return 'boulder_snow';
    default:
      return 'tree_oak';
  }
}

const HAS_PROPS = new Set<number>([Biome.Grassland, Biome.Steppe, Biome.Savanna, Biome.Desert, Biome.Mountain, Biome.Tundra, Biome.Wasteland, Biome.Beach]);

function watercourse(w: World, x: number, z: number, y: number, river: number): void {
  const width = river === 1 ? 0.14 : river === 2 ? 0.22 : 0.30;
  const half = width + 0.04;
  T.flat(x - half, z - half, x + half, z + half, y, RIVER_BANK);
  T.flat(x - width, z - width, x + width, z + width, y + 0.004, RIVER_WATER);
  let edges = 0;
  for (let d = 0; d < 4; d++) {
    const nx = x + DX4[d], nz = z + DZ4[d];
    if (nx < 0 || nz < 0 || nx >= w.width || nz >= w.height_) continue;
    const j = nz * w.width + nx;
    if (!w.river[j] && w.biome[j] > Biome.Lake) continue;
    edges |= 1 << d;
    const ex = x + DX4[d] * 0.5, ez = z + DZ4[d] * 0.5;
    T.strip(x, z, ex, ez, half, y, RIVER_BANK);
    T.strip(x, z, ex, ez, width, y + 0.004, RIVER_WATER);
    const low = topY(w, j) + 0.012;
    if (low < y) {
      T.drop(x, z, d, y + 0.004, low, width, FALLS);
      const tx = DZ4[d] * width, tz = DX4[d] * width;
      T.strip(ex - tx, ez - tz, ex + tx, ez + tz, 0.024, y + 0.006, RAPIDS);
      T.strip(ex - tx + DX4[d] * 0.06, ez - tz + DZ4[d] * 0.06,
        ex + tx + DX4[d] * 0.06, ez + tz + DZ4[d] * 0.06, 0.047, low + 0.002, RAPIDS);
    }
  }
  // The flow solver permits diagonal steps. Join them only if there isn't already an elbow.
  for (let d = 0; d < 4; d++) {
    if (edges & ((1 << (d & 1)) | (1 << (2 + (d >> 1))))) continue;
    const dx = d & 1 ? -1 : 1, dz = d & 2 ? -1 : 1;
    if (x + dx < 0 || z + dz < 0 || x + dx >= w.width || z + dz >= w.height_) continue;
    const j = (z + dz) * w.width + x + dx;
    if (!w.river[j]) continue;
    T.strip(x, z, x + dx * 0.5, z + dz * 0.5, half, y, RIVER_BANK);
    T.strip(x, z, x + dx * 0.5, z + dz * 0.5, width, y + 0.004, RIVER_WATER);
  }
}

/** Flat fittings on a wooden causeway. The rails and beams stay above the water. */
function crossing(x: number, z: number, y: number, hw: number, horizontal: boolean): void {
  const dx = horizontal ? 1 : 0, dz = 1 - dx;
  T.strip(x - dx * 0.5, z - dz * 0.5, x + dx * 0.5, z + dz * 0.5, hw + 0.04, y, BRIDGE);
  for (let i = -3; i <= 3; i++) {
    const ax = x + dx * i * 0.14, az = z + dz * i * 0.14;
    T.strip(ax - dz * hw, az - dx * hw, ax + dz * hw, az + dx * hw, 0.011, y + 0.003, JOIST);
  }
  for (const side of [-1, 1]) {
    const ax = x + dz * hw * side, az = z + dx * hw * side;
    T.strip(ax - dx * 0.5, az - dz * 0.5, ax + dx * 0.5, az + dz * 0.5, 0.025, y + 0.006, JOIST);
  }
}

/** Short links inside villages are visual paths. They don't create trade routes in the simulation. */
function neighbourhood(w: World, x: number, z: number, i: number): number {
  let mask = 0;
  for (let d = 0; d < 4; d++) {
    const nx = x + DX4[d], nz = z + DZ4[d];
    if (nx < 0 || nz < 0 || nx >= w.width || nz >= w.height_) continue;
    const j = nz * w.width + nx;
    if (w.biome[j] > Biome.Lake && !w.river[j] && builtLot(w.structure[j]) &&
        Math.abs(w.height[j] - w.height[i]) <= 1) mask |= 1 << d;
  }
  return mask;
}

function lanes(x: number, z: number, y: number, mask: number, age: number, era: number): void {
  const road = age ? ERA_ROADS[age - 1] : null;
  const body = road?.body ?? (era >= 3 ? ROAD_STONE_EDGE : ROAD_EDGE);
  const width = age >= 2 ? 0.086 : 0.062;
  for (let d = 0; d < 4; d++) {
    if (!(mask & (1 << d))) continue;
    const dx = DX4[d], dz = DZ4[d];
    const cx = x + dx * (0.5 - width / 2), cz = z + dz * (0.5 - width / 2);
    T.strip(cx - dz * 0.5, cz - dx * 0.5, cx + dz * 0.5, cz + dx * 0.5, width / 2, y + 0.008, body);
    // Draw each shared marking once, avoiding busy patterns across every roofline.
    if (road?.line && (d === 0 || d === 2) && (dx ? x : z) % 2 === 0) {
      const px = x + dx * 0.48, pz = z + dz * 0.48;
      T.strip(px - dz * 0.22, pz - dx * 0.22, px + dz * 0.22, pz + dx * 0.22, 0.014, y + 0.011, road.line);
    }
  }
}

function courtyard(w: World, x: number, z: number, y: number, paved: boolean): void {
  const color = paved ? ROAD_STONE : FOOTPATH;
  const wide = paved ? 0.13 : 0.095;
  for (let d = 0; d < 4; d++) {
    const nx = x + DX4[d], nz = z + DZ4[d];
    if (nx < 0 || nz < 0 || nx >= w.width || nz >= w.height_) continue;
    const j = nz * w.width + nx;
    if ((!w.structure[j] && !w.road[j]) || w.structure[j] === Structure.Ruin || w.biome[j] <= Biome.Lake) continue;
    const low = floorY(w, j);
    if (Math.abs(low - y) > HS * 2 + 0.005) continue;
    const dx = DX4[d], dz = DZ4[d];
    T.strip(x, z, x + dx * 0.5, z + dz * 0.5, wide, y + 0.005, color);
    if (low < y) T.drop(x, z, d, y + 0.005, low, wide, paved ? ROAD_STONE_EDGE : ROAD_EDGE);
    const cx = x + dx * 0.43, cz = z + dz * 0.43;
    if (d % 2 === 0) T.flat(cx - 0.05, cz - 0.05, cx + 0.05, cz + 0.05, y + 0.007, paved ? ROAD_STONE_EDGE : OLD_PAVERS);
  }
}

export function buildChunk(env: BuildEnv, cx: number, cy: number): ChunkGeo {
  const w = env.world;
  const W = w.width;
  const H = w.height_;
  const mode = env.mode;
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  const x1 = Math.min(W, x0 + CHUNK);
  const y1 = Math.min(H, y0 + CHUNK);
  T.reset();
  let range = 0;
  D.reset();
  waterMesh.reset();
  const fires: number[] = [];
  const props: SceneryProp[] = [];
  const natural = mode === 'terrain';

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      const biome = w.biome[i];
      const h = w.height[i];
      const fy = floorY(w, i);
      if (biome <= Biome.Lake) {
        waterColumn(w, x, y, i, fy);
        continue;
      }
      const r1 = hash2(x, y, 1);
      const r2 = hash2(x, y, 2);
      const own = w.owner[i];
      const info = own >= 0 ? env.info(own) : null;
      const burning = w.fire[i] > 0;
      if (burning) fires.push(i);

      // ------------------------------------------------ top colour
      let nat = naturalTop(biome, h, r1, r2);
      const st = w.structure[i];
      const residential = st === Structure.House;
      const district = info && !env.real && !env.voxels && builtLot(st) && !w.river[i] ? neighbourhood(w, x, y, i) : 0;
      const age = info?.age ?? env.sceneryAge ?? 0;
      if (env.voxels) nat = env.voxels.groundColor(i);
      else if (st !== 0) {
        if (st === Structure.Farm) nat = mixRGB(nat, FARM_SOIL, 0.8);
        else if (st === Structure.Pasture) nat = mixRGB(nat, PASTURE_GRASS, 0.55);
        else if (district && info && info.era > 0) nat = mixRGB(nat, PAVING[age], age ? 0.89 : 0.66);
        else if (st !== Structure.Ruin) nat = mixRGB(nat, DIRT_TOWN, 0.56);
      }
      let top = nat;
      if (!natural) {
        if (info) {
          let m: RGB | null = null;
          switch (mode) {
            case 'political':
              m = info.top;
              break;
            case 'culture':
              m = info.culture;
              break;
            case 'religion':
              m = info.faith;
              break;
            case 'population':
              m = heat(Math.log10(Math.max(10, info.pop)) / 4.2 - 0.25);
              break;
            case 'unrest':
              m = unrestRamp(info.unrest / 80);
              break;
          }
          if (m) top = mixRGB(desat(nat, 0.25), m, mode === 'political' ? 0.62 : 0.72);
        } else top = scaleRGB(desat(nat, 0.6), 0.88);
      }
      if (burning) top = mixRGB(top, SCORCH, 0.55);

      // ------------------------------------------------ top face
      const x0f = x - 0.5, x1f = x + 0.5, z0f = y - 0.5, z1f = y + 0.5;
      const climate = !env.real && !env.voxels && !burning ? seasonStrength(w.temperature[i]) : 0;
      if (climate && (st === 0 || st === Structure.Pasture) &&
          (biome === Biome.Forest || biome === Biome.Grassland || biome === Biome.Taiga ||
           biome === Biome.Steppe || biome === Biome.Tundra)) {
        grassy[range++] = T.n * 4;
        grassy[range++] = climate;
      }
      T.flat(x0f, z0f, x1f, z1f, fy, top);

      // ------------------------------------------------ sides
      for (let d = 0; d < 4; d++) {
        const nx = x + DX4[d];
        const ny = y + DZ4[d];
        let lo: number;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) lo = BASE_Y;
        else lo = topY(w, ny * W + nx);
        if (lo >= fy - 0.004) continue;
        const ex = x + DX4[d] * 0.5;
        const ez = y + DZ4[d] * 0.5;
        const tx = DZ4[d] !== 0 ? 0.5 : 0;
        const tz = DX4[d] !== 0 ? 0.5 : 0;
        let yy = fy;
        const lipOn = hasLip(biome);
        if (lipOn) {
          const yb = Math.max(lo, fy - 0.1);
          const lc = scaleRGB(top, 0.8);
          T.quad(ex - tx, fy, ez - tz, ex + tx, fy, ez + tz, ex + tx, yb, ez + tz, ex - tx, yb, ez - tz, DX4[d], 0, DZ4[d], lc);
          yy = yb;
        }
        let depth = 0;
        const par = hash2(x * 4 + d, y, 3);
        while (yy > lo + 1e-4) {
          // one strata band spans two height levels, which also halves the geometry on tall cliffs
          const lvl = Math.floor(yy / (HS * 2) - 1e-4) * 2;
          const yb = Math.max(lo, lvl * HS);
          const c = sideColor(biome, lvl, depth, par);
          T.quad(ex - tx, yy, ez - tz, ex + tx, yy, ez + tz, ex + tx, yb, ez + tz, ex - tx, yb, ez - tz, DX4[d], 0, DZ4[d], c);
          yy = yb;
          depth++;
        }
      }

      // ------------------------------------------------ decals: rivers, roads, farm furrows, borders
      const rv = w.river[i];
      if (rv > 0) watercourse(w, x, y, fy + 0.008, rv);
      // (a real place draws its roads from their surveyed lines instead)
      const rd = env.real?.hasRoads || env.voxels ? 0 : w.road[i];
      if (rd > 0) {
        const hwd = rd === 1 ? 0.1 : 0.17;
        const yd = fy + (rv ? 0.021 : 0.01);
        // roads on settled land follow the owner's tech age; open country keeps dirt and stone
        const era = age > 0 ? ERA_ROADS[Math.min(ERA_ROADS.length, age) - 1] : null;
        const body = era ? era.body : rd === 1 ? ROAD_DIRT : ROAD_STONE;
        const edge = era ? era.edge : rd === 1 ? ROAD_EDGE : ROAD_STONE_EDGE;
        const arms: number[] = []; // dx, dy of each connected direction, for the centre marking
        const hasRoad = (nx: number, ny: number): boolean => {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
          const j = ny * W + nx;
          return w.road[j] > 0 || (w.structure[j] !== 0 && w.structure[j] !== Structure.Ruin && w.biome[j] > Biome.Lake);
        };
        let orth = 0;
        for (let d = 0; d < 4; d++) {
          if (hasRoad(x + DX4[d], y + DZ4[d])) {
            orth++;
            arms.push(DX4[d], DZ4[d]);
            const next = floorY(w, (y + DZ4[d]) * W + x + DX4[d]);
            if (fy > next) T.drop(x, y, d, yd + 0.004, next, hwd, edge);
            T.strip(x, y, x + DX4[d] * 0.5, y + DZ4[d] * 0.5, hwd + 0.035, yd, edge);
          }
        }
        for (let dx = -1; dx <= 1; dx += 2) {
          for (let dz = -1; dz <= 1; dz += 2) {
            const nx = x + dx;
            const ny = y + dz;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            if (w.road[ny * W + nx] > 0 && !hasRoad(x + dx, y) && !hasRoad(x, y + dz)) {
              T.strip(x, y, x + dx * 0.5, y + dz * 0.5, hwd + 0.03, yd, edge);
              orth++;
              arms.push(dx, dz);
            }
          }
        }
        const cs = hwd + (orth ? 0.035 : 0.05);
        T.flat(x - cs, y - cs, x + cs, y + cs, yd, edge);
        for (let d = 0; d < 4; d++) {
          if (hasRoad(x + DX4[d], y + DZ4[d])) T.strip(x, y, x + DX4[d] * 0.5, y + DZ4[d] * 0.5, hwd, yd + 0.004, body);
        }
        for (let dx = -1; dx <= 1; dx += 2) {
          for (let dz = -1; dz <= 1; dz += 2) {
            const nx = x + dx;
            const ny = y + dz;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            if (w.road[ny * W + nx] > 0 && !hasRoad(x + dx, y) && !hasRoad(x, y + dz)) T.strip(x, y, x + dx * 0.5, y + dz * 0.5, hwd, yd + 0.004, body);
          }
        }
        T.flat(x - hwd, y - hwd, x + hwd, y + hwd, yd + 0.004, body);
        if (rv && arms.length && age < 2) {
          const alongX = arms[0] !== 0;
          crossing(x, y, yd + 0.01, hwd, alongX);
        } else if (era?.line) {
          const from = era.dashed ? 0.12 : 0;
          const to = era.dashed ? 0.36 : 0.5;
          for (let a = 0; a < arms.length; a += 2) {
            T.strip(x + arms[a] * from, y + arms[a + 1] * from, x + arms[a] * to, y + arms[a + 1] * to, 0.022, yd + 0.008, era.line);
          }
        } else if (age === 1) {
          for (let k = 0; k < 4; k++) {
            const ox = (hash2(x, y, 90 + k) - 0.5) * hwd * 1.4;
            const oz = (hash2(x, y, 94 + k) - 0.5) * hwd * 1.4;
            T.flat(x + ox - 0.03, y + oz - 0.03, x + ox + 0.03, y + oz + 0.03, yd + 0.008, COBBLE_SPECK);
          }
        }
      }
      if (st === Structure.Farm) {
        const along = hash2(x, y, 9) < 0.5;
        for (let k = -1.5; k <= 1.5; k++) {
          const o = k * 0.2;
          if (along) T.flat(x - 0.4, y + o - 0.05, x + 0.4, y + o + 0.05, fy + 0.006, FARM_FURROW);
          else T.flat(x + o - 0.05, y - 0.4, x + o + 0.05, y + 0.4, fy + 0.006, FARM_FURROW);
        }
      }

      if (district && info && info.era > 0 && !burning) lanes(x, y, fy, district, age, info.era);

      if (!env.voxels && !env.real && !rv && !rd && !burning) {
        if (st && st !== Structure.Ruin) courtyard(w, x, y, fy, !!info && info.era >= 3);
        else if (!st && (biome === Biome.Grassland || biome === Biome.Steppe || biome === Biome.Forest) && r1 < 0.21) {
          const cx = x + (r2 - 0.5) * 0.66;
          const cz = y + (hash2(x, y, 64) - 0.5) * 0.6;
          const stem = scaleRGB(top, 0.78);
          T.flat(cx - 0.14, cz - 0.01, cx + 0.08, cz + 0.055, fy + 0.004, stem);
          T.flat(cx, cz - 0.07, cx + 0.065, cz + 0.12, fy + 0.004, stem);
          if (natural && r1 < 0.082) {
            const petal = FLOWERS[Math.floor(r2 * FLOWERS.length)];
            T.flat(cx - 0.1, cz - 0.06, cx - 0.025, cz + 0.016, fy + 0.025, petal);
            T.flat(cx + 0.02, cz + 0.05, cx + 0.09, cz + 0.12, fy + 0.031, petal);
          }
        }
      }

      // borders
      if (info) {
        for (let d = 0; d < 4; d++) {
          const nx = x + DX4[d];
          const ny = y + DZ4[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (w.biome[j] <= Biome.Lake) continue;
          const on = w.owner[j];
          const ninfo = on >= 0 ? env.info(on) : null;
          const sameTop = ninfo ? ninfo.topId === info.topId : false;
          if (sameTop && (mode !== 'political' || ninfo!.realmId === info.realmId)) continue;
          let bw = 0.07;
          let bc: RGB;
          if (mode === 'terrain') {
            if (!ninfo || !sameTop) {
              bc = scaleRGB(mixRGB(info.top, [1, 1, 1], 0.2), 1.0);
              bw = 0.07;
            } else continue;
          } else if (mode === 'political') {
            if (!sameTop) {
              bw = ninfo ? 0.13 : 0.1;
              bc = scaleRGB(info.top, 0.32);
            } else {
              bw = 0.06;
              bc = mixRGB(info.realm, [1, 1, 1], 0.55);
            }
          } else {
            if (sameTop) continue;
            bw = 0.06;
            bc = scaleRGB(info.top, 0.45);
          }
          const bcx = x + DX4[d] * (0.5 - bw / 2);
          const bcz = y + DZ4[d] * (0.5 - bw / 2);
          const px = DZ4[d] !== 0 ? 0.5 : 0;
          const pz = DX4[d] !== 0 ? 0.5 : 0;
          T.strip(bcx - px, bcz - pz, bcx + px, bcz + pz, bw / 2, fy + 0.014, bc);
        }
      }

      // ------------------------------------------------ shared model placements
      const roadHere = rd > 0;
      if (st !== 0) {
        const kind = STRUCT_KIND[st];
        // (a standing structure under a real building is that building: it needs no model of its own)
        if (kind && !(st !== Structure.Ruin && (env.real?.covers(i) || env.voxels?.covers(i)))) {
          const faith = FAITH_STRUCT.has(st);
          let tint: RGB;
          if (NEUTRAL_STRUCT.has(st) || !info) tint = NEUTRAL_TINT;
          else if (faith) tint = info.faith;
          else if (residential) {
            const colors = age ? CITY_DYES : ROOF_DYES;
            const dye = colors[Math.floor(hash2(x, y, 734) * colors.length)];
            tint = mixRGB(info.realm, dye, age ? 0.55 + r2 * 0.38 : 0.48 + r2 * 0.41);
          } else tint = mixRGB(info.realm, [0.65, 0.46, 0.31], 0.08);
          const urban = district && info && info.era > 0;
          const scale = urban ? (age ? 0.81 : 0.87) + r1 * 0.055 : 1;
          // Keep the outer residential blocks lower, leaving civic landmarks and the
          // mixed-height centre legible even from across a crowded town.
          let squash = 1;
          if (residential) {
            const outskirts = age && info ? Math.min(1, Math.hypot(x - info.x, y - info.y) / 6) : 0;
            squash = age ? 1.14 + 0.35 * (r2 - 0.5) - 0.35 * outskirts : 0.92 + 0.18 * r2;
          } else if (urban) squash = 1 / scale;
          props.push({
            kind,
            style: info?.style ?? 'timber',
            age,
            era: info?.era,
            lot: i, level: w.structureVariant[i],
            variant: (hash2(x, y, 5) * 1024) | 0,
            x, y: fy, z: y, rot: frontage(w, x, y, st, info), scale, squash,
            tint: [s2l(tint[0]), s2l(tint[1]), s2l(tint[2])], bright: burning ? 0.45 : 1, sat: natural ? 1 : 0.9,
          });
          if (st === Structure.Palace && info?.capital) {
            const bt = info.realm;
            props.push({ kind: 'banner', style: info.style, age: info.age,
              x: x + 0.36 * scale, y: fy, z: y + 0.36 * scale, rot: 0, scale: 1,
              tint: [s2l(bt[0]), s2l(bt[1]), s2l(bt[2])], bright: 1, sat: 1,
            });
          }
        }
      } else if (!roadHere && !env.voxels) {
        const fl = w.flora[i];
        let n = 0;
        const rp = hash2(x, y, 11);
        if (fl > 0) n = fl === 1 ? 1 : fl === 2 ? 1 + (rp < 0.5 ? 1 : 0) : 2 + (rp < 0.45 ? 1 : 0);
        else if (HAS_PROPS.has(biome) && rp < (biome === Biome.Mountain || biome === Biome.Desert ? 0.16 : 0.07)) n = 1;
        const fade = natural ? 1 : 0.62;
        const darken = burning ? 0.4 : 1;
        if (n > 0) {
          const temp = w.temperature[i];
          const slot0 = (hash2(x, y, 12) * 4) | 0;
          for (let k = 0; k < n; k++) {
            const rk = hash2(x, y, 20 + k);
            const kind = floraKind(biome, temp, h, hash2(x, y, 30 + k));
            let ox: number, oz: number;
            if (n === 1) {
              ox = (hash2(x, y, 40) - 0.5) * 0.5;
              oz = (hash2(x, y, 41) - 0.5) * 0.5;
            } else {
              const slot = (slot0 + k + (n === 2 ? k : 0)) & 3;
              ox = (slot & 1 ? 0.24 : -0.24) + (hash2(x, y, 42 + k) - 0.5) * 0.18;
              oz = (slot & 2 ? 0.24 : -0.24) + (hash2(x, y, 46 + k) - 0.5) * 0.18;
            }
            if (!natural && rk < 0.35 && kind.startsWith('tree')) continue;
            props.push({ kind, variant: (hash2(x, y, 50 + k) * 1024) | 0,
              x: x + ox, y: fy, z: y + oz, rot: (hash2(x, y, 60 + k) * 4) | 0,
              scale: 0.88 + hash2(x, y, 70 + k) * 0.28, tint: null,
              leaves: kind === 'tree_oak' || kind === 'bush' ? climate : 0,
              frost: kind === 'tree_oak' || kind === 'tree_pine' || kind === 'bush' ? climate : 0,
              bright: (0.9 + rk * 0.2) * darken, sat: fade === 1 ? 1 : 0.55,
            });
          }
        }
        const res = w.resource[i];
        if (res !== 0 && !(biome <= Biome.Lake)) {
          props.push({ kind: 'resource_marker', variant: res,
            x: x - 0.3, y: fy, z: y + 0.3, rot: (hash2(x, y, 80) * 4) | 0, scale: 1, tint: null, bright: 1, sat: 1,
          });
        }
      }
    }
  }

  env.real?.build(D, cx, cy, env.cleared);

  const terrain = T.toGeometry();
  if (terrain) {
    const climate = new Uint8Array(T.n * 4);
    for (let k = 0; k < range; k += 2) climate.fill(grassy[k + 1], grassy[k], grassy[k] + 4);
    terrain.setAttribute('aClimate', new THREE.BufferAttribute(climate, 1, true));
  }
  const decor = D.toGeometry();
  const water = waterMesh.toGeometry();
  if (water) {
    water.setAttribute('aWater', water.getAttribute('color'));
    water.deleteAttribute('color');
  }
  return { terrain, decor, props, water, blocks: env.voxels?.geometry(cx, cy, env.cleared) ?? null, fires };
}

export const MAX_Y = MAX_HEIGHT * HS + 4;
