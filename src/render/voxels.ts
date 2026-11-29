// Block worlds (world.ext.voxels, imported from Arnis): draws every block that stands on the ground —
// buildings, trees, lamps, cars, landmarks — block for block, and colours the ground by its surface block.
// Full cubes hide the faces they share; slabs, stairs, fences and plants get their own small shapes.

import * as THREE from 'three';
import { CHUNK, HEIGHT_STEP as HS, SEA_LEVEL, Structure } from '../core/constants';
import type { VoxelData } from '../core/terrain';
import type { World } from '../core/types';
import { blockColor, blockShape, Shape } from '../core/blocks';
import { s2l, type RGB } from './palette';
import type { QuadSink } from './realplace';

export interface VoxelPlace {
  /** sRGB colour of a tile's ground, from the block it is made of. */
  groundColor(i: number): RGB;
  /** True where blocks stand: the tile wants no model of its own. */
  covers(i: number): boolean;
  /** Add the blocks of chunk (cx, cy) to `sink`. */
  build(sink: QuadSink, cx: number, cy: number, cleared?: (x: number, y: number) => boolean): void;
  /** The blocks of chunk (cx, cy) as a compact indexed mesh (position, normal, color), or null if there are none. */
  geometry(cx: number, cy: number, cleared?: (x: number, y: number) => boolean): THREE.BufferGeometry | null;
  /** Height in blocks of the tallest thing standing here (the renderer keeps that much extra in view). */
  readonly tallest: number;
}

/**
 * Quads as an indexed mesh with small attributes: a block world is millions of faces, and this is about
 * half the memory of the general chunk mesh.
 */
class CompactQuads implements QuadSink {
  pos = new Float32Array(4096 * 12);
  nor = new Int8Array(4096 * 12);
  col = new Uint16Array(4096 * 12);
  flip = new Uint8Array(4096);
  n = 0; // quads
  reset(): void {
    this.n = 0;
  }
  quadLin(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number, r: number, g: number, b: number,
  ): void {
    if (this.n === this.flip.length) {
      const grow = <T extends Float32Array | Int8Array | Uint16Array | Uint8Array>(a: T): T => {
        const next = new (a.constructor as new (len: number) => T)(a.length * 2);
        next.set(a);
        return next;
      };
      this.pos = grow(this.pos);
      this.nor = grow(this.nor);
      this.col = grow(this.col);
      this.flip = grow(this.flip);
    }
    const o = this.n * 12;
    const P = this.pos;
    P[o] = ax; P[o + 1] = ay; P[o + 2] = az;
    P[o + 3] = bx; P[o + 4] = by; P[o + 5] = bz;
    P[o + 6] = cx; P[o + 7] = cy; P[o + 8] = cz;
    P[o + 9] = dx; P[o + 10] = dy; P[o + 11] = dz;
    const N = this.nor;
    const C = this.col;
    const qr = Math.min(65535, Math.round(r * 65535));
    const qg = Math.min(65535, Math.round(g * 65535));
    const qb = Math.min(65535, Math.round(b * 65535));
    for (let k = 0; k < 12; k += 3) {
      N[o + k] = Math.round(nx * 127);
      N[o + k + 1] = Math.round(ny * 127);
      N[o + k + 2] = Math.round(nz * 127);
      C[o + k] = qr;
      C[o + k + 1] = qg;
      C[o + k + 2] = qb;
    }
    // which way round the corners go, so the face looks along its normal
    const ex = bx - ax, ey = by - ay, ez = bz - az;
    const fx = cx - ax, fy = cy - ay, fz = cz - az;
    this.flip[this.n++] = (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz >= 0 ? 0 : 1;
  }
  toGeometry(): THREE.BufferGeometry | null {
    const n = this.n;
    if (!n) return null;
    const index = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
    for (let q = 0; q < n; q++) {
      const v = q * 4;
      const o = q * 6;
      if (this.flip[q]) {
        index[o] = v; index[o + 1] = v + 2; index[o + 2] = v + 1;
        index[o + 3] = v; index[o + 4] = v + 3; index[o + 5] = v + 2;
      } else {
        index[o] = v; index[o + 1] = v + 1; index[o + 2] = v + 2;
        index[o + 3] = v; index[o + 4] = v + 2; index[o + 5] = v + 3;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 12), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 12), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 12), 3, true));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const BATTLE_SQUASH = 0.14;

function hash(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createVoxelPlace(world: World): VoxelPlace | null {
  const vox = world.ext.voxels as VoxelData | undefined;
  if (!vox || !vox.runs || !vox.colStart) return null;
  const W = world.width;
  const H = world.height_;
  const { palette, surface, ground, colStart, runs, kind } = vox;

  // per palette entry: shape, linear colour, how much its colour varies from block to block
  const shape = new Uint8Array(palette.length);
  const lr = new Float32Array(palette.length);
  const lg = new Float32Array(palette.length);
  const lb = new Float32Array(palette.length);
  const vary = new Float32Array(palette.length);
  const srgb: RGB[] = [];
  for (let p = 0; p < palette.length; p++) {
    shape[p] = blockShape(palette[p]);
    const c = blockColor(palette[p]);
    const r = ((c >> 16) & 255) / 255;
    const g = ((c >> 8) & 255) / 255;
    const b = (c & 255) / 255;
    srgb.push([r, g, b]);
    lr[p] = s2l(r);
    lg[p] = s2l(g);
    lb[p] = s2l(b);
    const name = palette[p];
    vary[p] = name.includes('leaves') ? 0.22 : name.includes('glass') ? 0.05 : name.includes('concrete') ? 0.06 : 0.12;
  }

  /** Does this column still stand? Built columns fall with their tile's structure, growth with its flora. */
  const alive = (i: number): boolean => {
    const k = kind[i];
    if (k === 1) {
      const st = world.structure[i];
      return st !== 0 && st !== Structure.Ruin;
    }
    if (k === 2) return world.flora[i] > 0;
    return k === 3;
  };

  // scratch occupancy grid of full blocks for one chunk and its one-tile border
  let occ = new Uint8Array(0);
  const side = CHUNK + 2;
  const compact = new CompactQuads();
  let tallest = 0;
  for (let i = 0; i < W * H; i++) {
    const b = colStart[i + 1];
    if (b > colStart[i]) tallest = Math.max(tallest, runs[(b - 1) * 3] + runs[(b - 1) * 3 + 1] - ground[i]);
  }

  const place: VoxelPlace = {
    tallest,
    geometry(cx, cy, cleared) {
      compact.reset();
      place.build(compact, cx, cy, cleared);
      return compact.toGeometry();
    },
    groundColor(i) {
      const c = srgb[surface[i]] ?? [0.5, 0.5, 0.5];
      const k = 0.94 + hash(i % W, (i / W) | 0) * 0.12;
      return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
    },
    covers: (i) => kind[i] !== 0,
    build(sink, cx, cy, cleared) {
      const tx0 = cx * CHUNK;
      const ty0 = cy * CHUNK;
      const tx1 = Math.min(W, tx0 + CHUNK);
      const ty1 = Math.min(H, ty0 + CHUNK);
      // ---- vertical extent of the blocks here
      let lo = Infinity;
      let hi = -Infinity;
      for (let y = ty0 - 1; y <= ty1; y++) {
        if (y < 0 || y >= H) continue;
        for (let x = tx0 - 1; x <= tx1; x++) {
          if (x < 0 || x >= W) continue;
          const i = y * W + x;
          const a = colStart[i];
          const b = colStart[i + 1];
          if (a === b) continue;
          if (runs[a * 3] < lo) lo = runs[a * 3];
          const top = runs[(b - 1) * 3] + runs[(b - 1) * 3 + 1];
          if (top > hi) hi = top;
        }
      }
      if (hi < 0 || lo === Infinity) return;
      const tall = hi - lo + 1; // one spare layer above the highest block
      if (occ.length < side * side * tall) occ = new Uint8Array(side * side * tall);
      else occ.fill(0, 0, side * side * tall);
      for (let y = ty0 - 1; y <= ty1; y++) {
        if (y < 0 || y >= H) continue;
        for (let x = tx0 - 1; x <= tx1; x++) {
          if (x < 0 || x >= W) continue;
          const i = y * W + x;
          if (colStart[i] === colStart[i + 1] || !alive(i)) continue;
          const base = ((y - ty0 + 1) * side + (x - tx0 + 1)) * tall - lo;
          for (let r = colStart[i]; r < colStart[i + 1]; r++) {
            if (shape[runs[r * 3 + 2]] !== Shape.Full) continue;
            const from = runs[r * 3];
            occ.fill(1, base + from, base + from + runs[r * 3 + 1]);
          }
        }
      }

      const quad = (
        ax: number, ay: number, az: number, bx: number, by: number, bz: number,
        qx: number, qy: number, qz: number, dx: number, dy: number, dz: number,
        nx: number, ny: number, nz: number, r: number, g: number, b: number,
      ): void => sink.quadLin(ax, ay, az, bx, by, bz, qx, qy, qz, dx, dy, dz, nx, ny, nz, r, g, b);
      /** An upright box (no bottom face: nothing ever looks up at it). */
      const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, r: number, g: number, b: number): void => {
        quad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0, r, g, b);
        quad(x1, y0, z0, x1, y0, z1, x1, y1, z1, x1, y1, z0, 1, 0, 0, r, g, b);
        quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, r, g, b);
        quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, r, g, b);
        quad(x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, 0, 0, -1, r, g, b);
      };

      for (let y = ty0; y < ty1; y++) {
        for (let x = tx0; x < tx1; x++) {
          const i = y * W + x;
          const a = colStart[i];
          const b = colStart[i + 1];
          if (a === b || !alive(i)) continue;
          // blocks sit at their own height above the tile, and follow it if the land is reshaped
          const squash = cleared?.(x, y) ? BATTLE_SQUASH : 1;
          const tileY = world.height[i] * HS;
          const lift = tileY - ground[i] * squash; // scene y of "0 blocks above the lowest ground"
          const here = ((y - ty0 + 1) * side + (x - tx0 + 1)) * tall - lo;
          const east = here + tall;
          const west = here - tall;
          const south = here + side * tall;
          const north = here - side * tall;
          const tint = hash(x, y);
          for (let r = a; r < b; r++) {
            const from = runs[r * 3];
            const len = runs[r * 3 + 1];
            const p = runs[r * 3 + 2];
            const k = 1 + (tint - 0.5) * vary[p] + (hash(x + from * 7, y - from * 3) - 0.5) * vary[p] * 0.6;
            const cr = lr[p] * k;
            const cg = lg[p] * k;
            const cb = lb[p] * k;
            const y0 = lift + from * squash;
            const sh = shape[p];
            if (sh === Shape.Full) {
              // the top, unless a full block rests on it
              if (!occ[here + from + len]) {
                const yt = y0 + len * squash;
                quad(x - 0.5, yt, y - 0.5, x - 0.5, yt, y + 0.5, x + 0.5, yt, y + 0.5, x + 0.5, yt, y - 0.5, 0, 1, 0, cr, cg, cb);
              }
              // each side: one quad per stretch that no neighbouring block covers
              for (let d = 0; d < 4; d++) {
                const nb = d === 0 ? east : d === 1 ? west : d === 2 ? south : north;
                let open = -1;
                for (let s = 0; s <= len; s++) {
                  const free = s < len && !occ[nb + from + s];
                  if (free && open < 0) open = s;
                  else if (!free && open >= 0) {
                    const ya = y0 + open * squash;
                    const yb = y0 + s * squash;
                    if (d === 0) quad(x + 0.5, ya, y - 0.5, x + 0.5, ya, y + 0.5, x + 0.5, yb, y + 0.5, x + 0.5, yb, y - 0.5, 1, 0, 0, cr, cg, cb);
                    else if (d === 1) quad(x - 0.5, ya, y - 0.5, x - 0.5, ya, y + 0.5, x - 0.5, yb, y + 0.5, x - 0.5, yb, y - 0.5, -1, 0, 0, cr, cg, cb);
                    else if (d === 2) quad(x - 0.5, ya, y + 0.5, x + 0.5, ya, y + 0.5, x + 0.5, yb, y + 0.5, x - 0.5, yb, y + 0.5, 0, 0, 1, cr, cg, cb);
                    else quad(x - 0.5, ya, y - 0.5, x + 0.5, ya, y - 0.5, x + 0.5, yb, y - 0.5, x - 0.5, yb, y - 0.5, 0, 0, -1, cr, cg, cb);
                    open = -1;
                  }
                }
              }
              continue;
            }
            if (sh === Shape.Post || sh === Shape.ThickPost) {
              const hw = sh === Shape.Post ? 0.14 : 0.27;
              box(x - hw, x + hw, y - hw, y + hw, y0, y0 + len * squash, cr, cg, cb);
              continue;
            }
            for (let s = 0; s < len; s++) {
              const yb = y0 + s * squash;
              if (sh === Shape.SlabBottom) box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb, yb + 0.5 * squash, cr, cg, cb);
              else if (sh === Shape.SlabTop) box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb + 0.5 * squash, yb + squash, cr, cg, cb);
              else if (sh >= Shape.StairN && sh <= Shape.StairW) {
                box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb, yb + 0.5 * squash, cr, cg, cb);
                // the upper step, on the side the stairs climb towards (north is up the map: -y)
                const ym = yb + 0.5 * squash;
                const yt = yb + squash;
                if (sh === Shape.StairN) box(x - 0.5, x + 0.5, y - 0.5, y, ym, yt, cr, cg, cb);
                else if (sh === Shape.StairS) box(x - 0.5, x + 0.5, y, y + 0.5, ym, yt, cr, cg, cb);
                else if (sh === Shape.StairE) box(x, x + 0.5, y - 0.5, y + 0.5, ym, yt, cr, cg, cb);
                else box(x - 0.5, x, y - 0.5, y + 0.5, ym, yt, cr, cg, cb);
              } else if (sh === Shape.Flat) box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb, yb + 0.1 * squash, cr, cg, cb);
              else if (sh === Shape.Low) box(x - 0.45, x + 0.45, y - 0.45, y + 0.45, yb, yb + 0.5 * squash, cr, cg, cb);
              else if (sh === Shape.Small) box(x - 0.2, x + 0.2, y - 0.2, y + 0.2, yb, yb + 0.5 * squash, cr, cg, cb);
            }
          }
        }
      }
    },
  };
  return place;
}

/** Scene height of the ground under a block world's lowest tile (handy for tests). */
export const VOXEL_BASE_Y = (SEA_LEVEL + 1) * HS;
