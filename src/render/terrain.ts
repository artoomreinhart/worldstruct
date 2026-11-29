// Chunk mesh builder: terrain columns (tops, strata sides, decals), water surface and merged static decor.

import * as THREE from 'three';
import type { MapMode } from '../core/api';
import { Biome, CHUNK, HEIGHT_STEP as HS, MAX_HEIGHT, SEA_LEVEL, SNOW_LEVEL, Structure } from '../core/constants';
import { hash2 } from '../core/rng';
import type { ArchStyle, World } from '../core/types';
import type { ModelKind, ModelLibrary } from './contract';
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
/** Height factor for buildings standing on an active battlefield. */
const BATTLE_SQUASH = 0.14;
const WATER_DROP = 0.05;
const LAKE_DEPTH = 0.16;

/** Per-settlement derived data shared by the chunk builder (cached by the renderer). */
export interface TileInfo {
  sid: number;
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
  lib: ModelLibrary;
  mode: MapMode;
  info(settlementId: number): TileInfo | null;
  /** True on an active battlefield: scenery is hidden and buildings drawn low so the armies can be seen. */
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
class F32 {
  a: Float32Array;
  n = 0;
  constructor(cap: number) {
    this.a = new Float32Array(cap);
  }
  ensure(k: number): void {
    if (this.n + k > this.a.length) {
      const b = new Float32Array(Math.max(this.a.length * 2, this.n + k));
      b.set(this.a.subarray(0, this.n));
      this.a = b;
    }
  }
  reset(): void {
    this.n = 0;
  }
  slice(): Float32Array {
    return this.a.slice(0, this.n);
  }
}

class Mesh3 {
  pos = new F32(1 << 16);
  nor = new F32(1 << 16);
  col = new F32(1 << 16);
  reset(): void {
    this.pos.reset();
    this.nor.reset();
    this.col.reset();
  }
  get count(): number {
    return this.pos.n / 3;
  }
  private v(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number): void {
    const p = this.pos;
    const n = this.nor;
    const c = this.col;
    p.a[p.n++] = x;
    p.a[p.n++] = y;
    p.a[p.n++] = z;
    n.a[n.n++] = nx;
    n.a[n.n++] = ny;
    n.a[n.n++] = nz;
    c.a[c.n++] = r;
    c.a[c.n++] = g;
    c.a[c.n++] = b;
  }
  /** Quad a,b,c,d (any winding: it is flipped to face `n`), colour in LINEAR rgb. */
  quadLin(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    r: number, g: number, b: number,
  ): void {
    this.pos.ensure(18);
    this.nor.ensure(18);
    this.col.ensure(18);
    const ex = bx - ax, ey = by - ay, ez = bz - az;
    const fx = cx - ax, fy = cy - ay, fz = cz - az;
    const dot = (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz;
    if (dot >= 0) {
      this.v(ax, ay, az, nx, ny, nz, r, g, b);
      this.v(bx, by, bz, nx, ny, nz, r, g, b);
      this.v(cx, cy, cz, nx, ny, nz, r, g, b);
      this.v(ax, ay, az, nx, ny, nz, r, g, b);
      this.v(cx, cy, cz, nx, ny, nz, r, g, b);
      this.v(dx, dy, dz, nx, ny, nz, r, g, b);
    } else {
      this.v(ax, ay, az, nx, ny, nz, r, g, b);
      this.v(cx, cy, cz, nx, ny, nz, r, g, b);
      this.v(bx, by, bz, nx, ny, nz, r, g, b);
      this.v(ax, ay, az, nx, ny, nz, r, g, b);
      this.v(dx, dy, dz, nx, ny, nz, r, g, b);
      this.v(cx, cy, cz, nx, ny, nz, r, g, b);
    }
  }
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
  toGeometry(): THREE.BufferGeometry | null {
    if (this.pos.n === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(), 3));
    g.computeBoundingSphere();
    return g;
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
const DIRT_TOWN = hexRGB(0xa08a62);
const FARM_SOIL = hexRGB(0xa88a4c);
const FARM_FURROW = hexRGB(0x8a6c3c);
const PASTURE_GRASS = hexRGB(0x86c05a);
const RIVER_BANK = hexRGB(0x3f7f9c);
const RIVER_WATER = hexRGB(0x4aa6dc);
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
const COBBLE_SPECK = hexRGB(0x6f685e);
const SCORCH = hexRGB(0x2e2420);

const DX4 = [1, -1, 0, 0];
const DZ4 = [0, 0, 1, -1];

// scratch for baking
const bakeRot = [
  [1, 0, 0, 1],
  [0, 1, -1, 0],
  [-1, 0, 0, -1],
  [0, -1, 1, 0],
];

interface BakeOpts {
  /** Extra vertical scale (default 1). */
  squash?: number;
  ox: number;
  oy: number;
  oz: number;
  rot: number;
  scale: number;
  tint: RGB | null; // linear
  bright: number;
  sat: number; // 1 = unchanged, 0 = grey
}

function bake(m: Mesh3, g: THREE.BufferGeometry, o: BakeOpts): void {
  const pa = g.getAttribute('position') as THREE.BufferAttribute;
  const na = g.getAttribute('normal') as THREE.BufferAttribute;
  const ca = g.getAttribute('color') as THREE.BufferAttribute;
  const ta = g.getAttribute('tint') as THREE.BufferAttribute | undefined;
  const idx = g.index;
  const n = idx ? idx.count : pa.count;
  m.pos.ensure(n * 3);
  m.nor.ensure(n * 3);
  m.col.ensure(n * 3);
  const R = bakeRot[o.rot & 3];
  const s = o.scale;
  const P = m.pos;
  const N = m.nor;
  const C = m.col;
  const t = o.tint;
  for (let k = 0; k < n; k++) {
    const vi = idx ? idx.getX(k) : k;
    const x = pa.getX(vi);
    const y = pa.getY(vi);
    const z = pa.getZ(vi);
    P.a[P.n++] = (R[0] * x + R[1] * z) * s + o.ox;
    P.a[P.n++] = y * s * (o.squash ?? 1) + o.oy;
    P.a[P.n++] = (R[2] * x + R[3] * z) * s + o.oz;
    const nx = na.getX(vi);
    const nz = na.getZ(vi);
    N.a[N.n++] = R[0] * nx + R[1] * nz;
    N.a[N.n++] = na.getY(vi);
    N.a[N.n++] = R[2] * nx + R[3] * nz;
    let r = ca.getX(vi);
    let gg = ca.getY(vi);
    let b = ca.getZ(vi);
    if (t && ta) {
      const tv = ta.getX(vi);
      if (tv > 0) {
        r += (t[0] - r) * tv;
        gg += (t[1] - gg) * tv;
        b += (t[2] - b) * tv;
      }
    }
    if (o.sat !== 1) {
      const l = r * 0.3 + gg * 0.59 + b * 0.11;
      r = l + (r - l) * o.sat;
      gg = l + (gg - l) * o.sat;
      b = l + (b - l) * o.sat;
    }
    C.a[C.n++] = r * o.bright;
    C.a[C.n++] = gg * o.bright;
    C.a[C.n++] = b * o.bright;
  }
}

// ---------------------------------------------------------------- builder
const T = new Mesh3();
const D = new Mesh3();
const Wp = new F32(1 << 14);
const Wn = new F32(1 << 14);
const Wi = new F32(1 << 14);
const We = new F32(1 << 14);

function waterQuad(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
  nx: number, ny: number, nz: number, info: number[], edge: number[],
): void {
  Wp.ensure(18);
  Wn.ensure(18);
  Wi.ensure(24);
  We.ensure(24);
  const ex = bx - ax, ey = by - ay, ez = bz - az;
  const fx = cx - ax, fy = cy - ay, fz = cz - az;
  const dot = (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz;
  const pts = dot >= 0
    ? [ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz]
    : [ax, ay, az, cx, cy, cz, bx, by, bz, ax, ay, az, dx, dy, dz, cx, cy, cz];
  for (let k = 0; k < 6; k++) {
    Wp.a[Wp.n++] = pts[k * 3];
    Wp.a[Wp.n++] = pts[k * 3 + 1];
    Wp.a[Wp.n++] = pts[k * 3 + 2];
    Wn.a[Wn.n++] = nx;
    Wn.a[Wn.n++] = ny;
    Wn.a[Wn.n++] = nz;
    // sideV: interpolate by vertex height for sides (info[3] is set by caller via top/bottom flag)
    const yv = pts[k * 3 + 1];
    Wi.a[Wi.n++] = info[0];
    Wi.a[Wi.n++] = info[1];
    Wi.a[Wi.n++] = info[2];
    Wi.a[Wi.n++] = info[2] > 0.5 ? (yv < (ay + cy + by + dy) / 4 ? 1 : 0) : 0;
    We.a[We.n++] = edge[0];
    We.a[We.n++] = edge[1];
    We.a[We.n++] = edge[2];
    We.a[We.n++] = edge[3];
  }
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
  D.reset();
  Wp.reset();
  Wn.reset();
  Wi.reset();
  We.reset();
  const fires: number[] = [];
  const natural = mode === 'terrain';

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      const biome = w.biome[i];
      const h = w.height[i];
      const water = biome <= Biome.Lake;
      const fy = floorY(w, i);
      const r1 = hash2(x, y, 1);
      const r2 = hash2(x, y, 2);
      const own = w.owner[i];
      const info = own >= 0 ? env.info(own) : null;
      const burning = w.fire[i] > 0;
      if (burning) fires.push(i);

      // ------------------------------------------------ top colour
      let nat = naturalTop(biome, h, r1, r2);
      const st = w.structure[i];
      if (env.voxels && !water) nat = env.voxels.groundColor(i);
      else if (!water && st !== 0) {
        if (st === Structure.Farm) nat = mixRGB(nat, FARM_SOIL, 0.8);
        else if (st === Structure.Pasture) nat = mixRGB(nat, PASTURE_GRASS, 0.55);
        else if (st !== Structure.Ruin) nat = mixRGB(nat, DIRT_TOWN, 0.4);
      }
      let top = nat;
      if (!water && !natural) {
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
      T.flat(x0f, z0f, x1f, z1f, fy, top);

      // ------------------------------------------------ sides
      for (let d = 0; d < 4; d++) {
        const nx = x + DX4[d];
        const ny = y + DZ4[d];
        let lo: number;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) lo = BASE_Y;
        else lo = floorY(w, ny * W + nx);
        if (lo >= fy - 0.004) continue;
        const ex = x + DX4[d] * 0.5;
        const ez = y + DZ4[d] * 0.5;
        const tx = DZ4[d] !== 0 ? 0.5 : 0;
        const tz = DX4[d] !== 0 ? 0.5 : 0;
        let yy = fy;
        const lipOn = hasLip(biome) && !water;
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

      // ------------------------------------------------ water surface
      if (water) {
        const sy = surfaceY(w, i);
        const lake = biome === Biome.Lake;
        // the water shader's colour bands run over depth 1..8; the sea itself is about 3x deeper
        const depth = lake ? Math.max(1, (SEA_LEVEL - h) / 3) : biome === Biome.Coast ? 1 : Math.max(2, (SEA_LEVEL - h) / 2.6);
        let e0 = 0, e1 = 0, e2 = 0, e3 = 0;
        const land = (xx: number, yy2: number): number =>
          xx >= 0 && yy2 >= 0 && xx < W && yy2 < H && w.biome[yy2 * W + xx] > Biome.Lake ? 1 : 0;
        e0 = land(x + 1, y);
        e1 = land(x - 1, y);
        e2 = land(x, y + 1);
        e3 = land(x, y - 1);
        waterQuad(x0f, sy, z0f, x0f, sy, z1f, x1f, sy, z1f, x1f, sy, z0f, 0, 1, 0, [depth, lake ? 1 : 0, 0, 0], [e0, e1, e2, e3]);
        // diorama edge: show the water column on the map border
        for (let d = 0; d < 4; d++) {
          const nx = x + DX4[d];
          const ny = y + DZ4[d];
          if (nx >= 0 && ny >= 0 && nx < W && ny < H) continue;
          const ex = x + DX4[d] * 0.5;
          const ez = y + DZ4[d] * 0.5;
          const tx = DZ4[d] !== 0 ? 0.5 : 0;
          const tz = DX4[d] !== 0 ? 0.5 : 0;
          waterQuad(ex - tx, sy, ez - tz, ex + tx, sy, ez + tz, ex + tx, fy, ez + tz, ex - tx, fy, ez - tz, DX4[d], 0, DZ4[d], [depth, lake ? 1 : 0, 1, 0], [0, 0, 0, 0]);
        }
        continue; // nothing else lives on water tiles
      }

      // ------------------------------------------------ decals: rivers, roads, farm furrows, borders
      const rv = w.river[i];
      if (rv > 0) {
        const hwr = rv === 1 ? 0.14 : rv === 2 ? 0.22 : 0.3;
        const yr = fy + 0.008;
        let conn = 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX4[d];
          const ny = y + DZ4[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (w.river[j] > 0 || w.biome[j] <= Biome.Lake) {
            conn++;
            T.strip(x, y, x + DX4[d] * 0.5, y + DZ4[d] * 0.5, hwr + 0.045, yr, RIVER_BANK);
            T.strip(x, y, x + DX4[d] * 0.5, y + DZ4[d] * 0.5, hwr, yr + 0.004, RIVER_WATER);
          }
        }
        const cs = hwr + (conn ? 0.045 : 0.07);
        T.flat(x - cs, y - cs, x + cs, y + cs, yr, RIVER_BANK);
        T.flat(x - hwr, y - hwr, x + hwr, y + hwr, yr + 0.004, RIVER_WATER);
      }
      // (a real place draws its roads from their surveyed lines instead)
      const rd = env.real?.hasRoads || env.voxels ? 0 : w.road[i];
      if (rd > 0) {
        const hwd = rd === 1 ? 0.1 : 0.17;
        const yd = fy + 0.01;
        // roads on settled land follow the owner's tech age; open country keeps dirt and stone
        const age = info?.age ?? env.sceneryAge ?? 0;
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
        if (era?.line) {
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

      // ------------------------------------------------ decor (merged)
      const roadHere = rd > 0;
      const cleared = env.cleared?.(x, y) ?? false;
      if (st !== 0) {
        const kind = STRUCT_KIND[st];
        // (a standing structure under a real building is that building: it needs no model of its own)
        if (kind && !(st !== Structure.Ruin && (env.real?.covers(i) || env.voxels?.covers(i)))) {
          const faith = FAITH_STRUCT.has(st);
          let tint: RGB;
          if (NEUTRAL_STRUCT.has(st) || !info) tint = NEUTRAL_TINT;
          else if (faith) tint = info.faith;
          else tint = mixRGB(info.realm, [0.5, 0.5, 0.5], 0.08);
          const geo = env.lib.get({
            kind,
            style: info?.style ?? 'timber',
            age: info?.age ?? env.sceneryAge ?? 0,
            level: w.structureVariant[i],
            variant: (hash2(x, y, 5) * 1024) | 0,
          });
          bake(D, geo, {
            ox: x, oy: fy, oz: y, rot: 0, scale: 1, squash: cleared ? BATTLE_SQUASH : 1,
            tint: [s2l(tint[0]), s2l(tint[1]), s2l(tint[2])], bright: burning ? 0.45 : 1, sat: natural ? 1 : 0.9,
          });
          if (st === Structure.Palace && info?.capital && !cleared) {
            const bt = info.realm;
            bake(D, env.lib.get({ kind: 'banner', style: info.style, age: info.age }), {
              ox: x + 0.36, oy: fy, oz: y + 0.36, rot: 0, scale: 1,
              tint: [s2l(bt[0]), s2l(bt[1]), s2l(bt[2])], bright: 1, sat: 1,
            });
          }
        }
      } else if (!roadHere && !cleared && !env.voxels) {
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
            const geo = env.lib.get({ kind, variant: (hash2(x, y, 50 + k) * 1024) | 0 });
            bake(D, geo, {
              ox: x + ox, oy: fy, oz: y + oz, rot: (hash2(x, y, 60 + k) * 4) | 0,
              scale: 0.88 + hash2(x, y, 70 + k) * 0.28, tint: null,
              bright: (0.9 + rk * 0.2) * darken, sat: fade === 1 ? 1 : 0.55,
            });
          }
        }
        const res = w.resource[i];
        if (res !== 0 && !(biome <= Biome.Lake)) {
          bake(D, env.lib.get({ kind: 'resource_marker', variant: res }), {
            ox: x - 0.3, oy: fy, oz: y + 0.3, rot: (hash2(x, y, 80) * 4) | 0, scale: 1, tint: null, bright: 1, sat: 1,
          });
        }
      }
    }
  }

  env.real?.build(D, cx, cy, env.cleared);

  const terrain = T.toGeometry();
  const decor = D.toGeometry();
  let water: THREE.BufferGeometry | null = null;
  if (Wp.n > 0) {
    water = new THREE.BufferGeometry();
    water.setAttribute('position', new THREE.BufferAttribute(Wp.slice(), 3));
    water.setAttribute('normal', new THREE.BufferAttribute(Wn.slice(), 3));
    water.setAttribute('aInfo', new THREE.BufferAttribute(Wi.slice(), 4));
    water.setAttribute('aEdge', new THREE.BufferAttribute(We.slice(), 4));
    water.computeBoundingSphere();
  }
  return { terrain, decor, water, blocks: env.voxels?.geometry(cx, cy, env.cleared) ?? null, fires };
}

export const MAX_Y = MAX_HEIGHT * HS + 4;
