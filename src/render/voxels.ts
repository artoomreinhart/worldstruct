// Block worlds (world.ext.voxels, imported from Arnis): draws every block that stands on the ground —
// buildings, trees, lamps, cars, landmarks — block for block, and colours the ground by its surface block.
// Full cubes hide the faces they share; slabs, stairs, fences and plants get their own small shapes.

import * as THREE from 'three';
import { CHUNK, HEIGHT_STEP as HS, SEA_LEVEL, Structure } from '../core/constants';
import type { VoxelData } from '../core/terrain';
import type { World } from '../core/types';
import { blockColor, blockShape, Shape } from '../core/blocks';
import { s2l, type RGB } from './palette';
import { CompactQuads } from './quads';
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
  readonly chunkTops: Uint16Array;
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

  // An aerial photo, where there is one, is read for what it shows rather than pasted on (it is full of
  // tree shadows): paving and bare earth it shows on open ground are painted in, and every building gets
  // the colour its roof really has.
  const photo = vox.photo && vox.photo.length === W * H * 3 ? vox.photo : null;
  /** Per tile: 1 where `tint` holds a ground colour from the photo, 2 where it holds a roof colour. */
  const tinted = new Uint8Array(photo ? W * H : 0);
  const tint = new Uint8Array(photo ? W * H * 3 : 0);
  if (photo) {
    const natural = palette.map((name) => /^(grass_block|dirt|coarse_dirt|rooted_dirt|podzol|moss_block|farmland|mud|sand|gravel)$/.test(name.split('[')[0]));
    for (let i = 0; i < W * H; i++) {
      if (kind[i] !== 0 || !natural[surface[i]]) continue; // open, unpaved ground only: mapped roads are already right
      const r = photo[i * 3] / 255;
      const g = photo[i * 3 + 1] / 255;
      const b = photo[i * 3 + 2] / 255;
      const hi = Math.max(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = hi > 0 ? (hi - Math.min(r, g, b)) / hi : 0;
      const concrete = lum > 0.66 && sat < 0.16;
      const asphalt = lum > 0.3 && lum <= 0.66 && sat < 0.13;
      const earth = lum > 0.34 && r > g * 1.1 && g > b && sat > 0.18;
      if (!concrete && !asphalt && !earth) continue;
      tinted[i] = 1;
      tint[i * 3] = photo[i * 3];
      tint[i * 3 + 1] = photo[i * 3 + 1];
      tint[i * 3 + 2] = photo[i * 3 + 2];
    }
    // a lone speck of "paving" in a lawn is glare or a parked car: keep only what has company
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (tinted[i] === 1 && (tinted[i - 1] === 1 ? 1 : 0) + (tinted[i + 1] === 1 ? 1 : 0) + (tinted[i - W] === 1 ? 1 : 0) + (tinted[i + W] === 1 ? 1 : 0) < 2) tinted[i] = 3;
      }
    }
    for (let i = 0; i < W * H; i++) if (tinted[i] === 3) tinted[i] = 0;
    // roofs: one colour per building, the middle value of what the photo shows in sunlight over it
    const seen = new Uint8Array(W * H);
    const stack: number[] = [];
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (let s0 = 0; s0 < W * H; s0++) {
      if (kind[s0] !== 1 || seen[s0]) continue;
      const cells: number[] = [];
      stack.push(s0);
      seen[s0] = 1;
      rs.length = gs.length = bs.length = 0;
      while (stack.length) {
        const c = stack.pop()!;
        cells.push(c);
        // sunlit, and not the green of a tree leaning over the roof or of lawn at a misplaced edge
        const pr = photo[c * 3];
        const pg = photo[c * 3 + 1];
        const pb = photo[c * 3 + 2];
        if (0.299 * pr + 0.587 * pg + 0.114 * pb > 70 && !(pg > pr * 1.06 && pg > pb * 1.06)) {
          rs.push(pr);
          gs.push(pg);
          bs.push(pb);
        }
        const x = c % W;
        for (const j of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c - W, c + W]) {
          if (j >= 0 && j < W * H && kind[j] === 1 && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      if (rs.length < 6 || rs.length < cells.length * 0.2) continue; // too much of it in shadow to tell
      const mid = (a: number[]): number => a.sort((p, q) => p - q)[a.length >> 1];
      const cr = mid(rs);
      const cg = mid(gs);
      const cb = mid(bs);
      for (const c of cells) {
        tinted[c] = 2;
        tint[c * 3] = cr;
        tint[c * 3 + 1] = cg;
        tint[c * 3 + 2] = cb;
      }
    }
  }
  /** The photo's colour for a tile, a touch brighter (it was taken to be measured, not to be looked at). */
  const tintAt = (i: number): RGB => [
    Math.min(1, (tint[i * 3] / 255) * 1.12 + 0.02),
    Math.min(1, (tint[i * 3 + 1] / 255) * 1.12 + 0.02),
    Math.min(1, (tint[i * 3 + 2] / 255) * 1.12 + 0.02),
  ];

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
  const chunksX = Math.ceil(W / CHUNK);
  const chunkTops = new Uint16Array(chunksX * Math.ceil(H / CHUNK));
  let tallest = 0;
  for (let i = 0; i < W * H; i++) {
    const b = colStart[i + 1];
    if (b <= colStart[i]) continue;
    const top = runs[(b - 1) * 3] + runs[(b - 1) * 3 + 1] - ground[i];
    const ci = Math.floor(i / (W * CHUNK)) * chunksX + Math.floor((i % W) / CHUNK);
    chunkTops[ci] = Math.max(chunkTops[ci], top);
    tallest = Math.max(tallest, top);
  }

  const place: VoxelPlace = {
    tallest, chunkTops,
    geometry(cx, cy, cleared) {
      compact.reset();
      place.build(compact, cx, cy, cleared);
      return compact.toGeometry();
    },
    groundColor(i) {
      const c = srgb[surface[i]] ?? [0.5, 0.5, 0.5];
      if (tinted[i] === 1) {
        const t = tintAt(i);
        const k = 0.97 + hash(i % W, (i / W) | 0) * 0.06;
        return [Math.min(1, t[0] * k), Math.min(1, t[1] * k), Math.min(1, t[2] * k)];
      }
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
      const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, r: number, g: number, b: number, tr = r, tg = g, tb = b): void => {
        quad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0, tr, tg, tb);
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
          const tint0 = hash(x, y);
          for (let r = a; r < b; r++) {
            const from = runs[r * 3];
            const len = runs[r * 3 + 1];
            const p = runs[r * 3 + 2];
            const k = 1 + (tint0 - 0.5) * vary[p] + (hash(x + from * 7, y - from * 3) - 0.5) * vary[p] * 0.6;
            const cr = lr[p] * k;
            const cg = lg[p] * k;
            const cb = lb[p] * k;
            const y0 = lift + from * squash;
            const sh = shape[p];
            // the roof — whatever tops a building's column — takes the colour the aerial photo found for it
            let tr = cr;
            let tg = cg;
            let tb = cb;
            let sr = cr;
            let sg = cg;
            let sb = cb;
            if (r === b - 1 && tinted[i] === 2) {
              const c = tintAt(i);
              const kk = 1 + (tint0 - 0.5) * 0.08;
              tr = s2l(c[0]) * kk;
              tg = s2l(c[1]) * kk;
              tb = s2l(c[2]) * kk;
              // sloped roofs are built of steps and slabs: those are roof all round, not wall
              if (sh !== Shape.Full) {
                sr = tr;
                sg = tg;
                sb = tb;
              }
            }
            if (sh === Shape.Full) {
              // the top, unless a full block rests on it
              if (!occ[here + from + len]) {
                const yt = y0 + len * squash;
                quad(x - 0.5, yt, y - 0.5, x - 0.5, yt, y + 0.5, x + 0.5, yt, y + 0.5, x + 0.5, yt, y - 0.5, 0, 1, 0, tr, tg, tb);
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
              box(x - hw, x + hw, y - hw, y + hw, y0, y0 + len * squash, sr, sg, sb, tr, tg, tb);
              continue;
            }
            for (let s = 0; s < len; s++) {
              const yb = y0 + s * squash;
              if (sh === Shape.SlabBottom) box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb, yb + 0.5 * squash, sr, sg, sb, tr, tg, tb);
              else if (sh === Shape.SlabTop) box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb + 0.5 * squash, yb + squash, sr, sg, sb, tr, tg, tb);
              else if (sh >= Shape.StairN && sh <= Shape.StairW) {
                box(x - 0.5, x + 0.5, y - 0.5, y + 0.5, yb, yb + 0.5 * squash, sr, sg, sb, tr, tg, tb);
                // the upper step, on the side the stairs climb towards (north is up the map: -y)
                const ym = yb + 0.5 * squash;
                const yt = yb + squash;
                if (sh === Shape.StairN) box(x - 0.5, x + 0.5, y - 0.5, y, ym, yt, sr, sg, sb, tr, tg, tb);
                else if (sh === Shape.StairS) box(x - 0.5, x + 0.5, y, y + 0.5, ym, yt, sr, sg, sb, tr, tg, tb);
                else if (sh === Shape.StairE) box(x, x + 0.5, y - 0.5, y + 0.5, ym, yt, sr, sg, sb, tr, tg, tb);
                else box(x - 0.5, x, y - 0.5, y + 0.5, ym, yt, sr, sg, sb, tr, tg, tb);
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
