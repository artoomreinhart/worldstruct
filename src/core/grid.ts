// Tile-grid helpers shared by every module: indexing, neighbours, dirty marking, pathfinding, movers.

import { Biome, CHUNK, MOUNTAIN_LEVEL } from './constants';
import type { Mover, World } from './types';

export const idx = (w: World, x: number, y: number): number => y * w.width + x;
export const tileX = (w: World, i: number): number => i % w.width;
export const tileY = (w: World, i: number): number => (i / w.width) | 0;
export const inBounds = (w: World, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < w.width && y < w.height_;

export const isWaterBiome = (b: number): boolean => b <= Biome.Lake;
export const isWater = (w: World, i: number): boolean => w.biome[i] <= Biome.Lake;
export const isLand = (w: World, i: number): boolean => w.biome[i] > Biome.Lake;

export const DIRS4: readonly (readonly [number, number])[] = [
  [1, 0], [0, 1], [-1, 0], [0, -1],
];
export const DIRS8: readonly (readonly [number, number])[] = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

export function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Call fn for each in-bounds tile within a circular radius. */
export function forEachInRadius(
  w: World,
  cx: number,
  cy: number,
  radius: number,
  fn: (x: number, y: number, i: number, d: number) => void,
): void {
  const r = Math.ceil(radius);
  const r2 = radius * radius;
  for (let y = Math.max(0, cy - r); y <= Math.min(w.height_ - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(w.width - 1, cx + r); x++) {
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 <= r2 + 0.5) fn(x, y, y * w.width + x, Math.sqrt(d2));
    }
  }
}

/** True if any 4-neighbour is water (useful for docks, coasts). */
export function isCoastal(w: World, x: number, y: number): boolean {
  const W = w.width;
  const i = y * W + x;
  return (x > 0 && isWater(w, i - 1)) || (x + 1 < W && isWater(w, i + 1)) ||
    (y > 0 && isWater(w, i - W)) || (y + 1 < w.height_ && isWater(w, i + W));
}

// ---- dirty tracking (renderer consumes world.dirtyChunks) ----

/** Mark the chunk containing a tile (and neighbours when on a chunk edge) for re-meshing. */
export function markDirty(w: World, x: number, y: number): void {
  const chunksX = Math.ceil(w.width / CHUNK);
  const chunksY = Math.ceil(w.height_ / CHUNK);
  const cx = (x / CHUNK) | 0;
  const cy = (y / CHUNK) | 0;
  w.dirtyChunks.add(cy * chunksX + cx);
  const lx = x % CHUNK;
  const ly = y % CHUNK;
  if (lx === 0 && cx > 0) w.dirtyChunks.add(cy * chunksX + cx - 1);
  if (lx === CHUNK - 1 && cx < chunksX - 1) w.dirtyChunks.add(cy * chunksX + cx + 1);
  if (ly === 0 && cy > 0) w.dirtyChunks.add((cy - 1) * chunksX + cx);
  if (ly === CHUNK - 1 && cy < chunksY - 1) w.dirtyChunks.add((cy + 1) * chunksX + cx);
}

export function markDirtyIndex(w: World, i: number): void {
  markDirty(w, i % w.width, (i / w.width) | 0);
}

export function markDirtyRect(w: World, x0: number, y0: number, x1: number, y1: number): void {
  const chunksX = Math.ceil(w.width / CHUNK);
  const chunksY = Math.ceil(w.height_ / CHUNK);
  // pad by one tile so neighbouring chunk skirts get rebuilt
  const cx0 = Math.max(0, ((x0 - 1) / CHUNK) | 0);
  const cy0 = Math.max(0, ((y0 - 1) / CHUNK) | 0);
  const cx1 = Math.min(chunksX - 1, ((x1 + 1) / CHUNK) | 0);
  const cy1 = Math.min(chunksY - 1, ((y1 + 1) / CHUNK) | 0);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) w.dirtyChunks.add(cy * chunksX + cx);
}

export function markAllDirty(w: World): void {
  const n = Math.ceil(w.width / CHUNK) * Math.ceil(w.height_ / CHUNK);
  for (let i = 0; i < n; i++) w.dirtyChunks.add(i);
}

// ---- movement & pathfinding ----

export type MoveMode =
  | 'land' // walkers: water impassable
  | 'amphibious' // armies/settlers with boats: water allowed at a steep cost
  | 'water'; // ships: water only

/** Cost to ENTER tile i (>= 1), or Infinity if impassable for the mode. Roads and rivers matter. */
export function moveCost(w: World, i: number, mode: MoveMode): number {
  const b = w.biome[i];
  if (b <= Biome.Lake) {
    if (mode === 'land') return Infinity;
    return mode === 'water' ? 1 : 2.5;
  }
  if (mode === 'water') return Infinity;
  if (w.road[i] === 2) return 0.5;
  if (w.road[i] === 1) return 0.7;
  let c = 1;
  switch (b) {
    case Biome.Forest:
    case Biome.Taiga:
      c = 1.5;
      break;
    case Biome.Rainforest:
    case Biome.Swamp:
      c = 2.2;
      break;
    case Biome.Desert:
    case Biome.Tundra:
    case Biome.Ice:
      c = 1.8;
      break;
    case Biome.Mountain:
      c = 3.5;
      break;
    case Biome.Wasteland:
      c = 1.6;
      break;
  }
  if (w.height[i] >= MOUNTAIN_LEVEL) c += 1.5;
  if (w.river[i] >= 2) c += 0.6;
  return c;
}

class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, key: number): void {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= lastKey) break;
        ids[i] = ids[c];
        keys[i] = keys[c];
        i = c;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

let pfG: Float32Array | null = null;
let pfFrom: Int32Array | null = null;
let pfStamp: Uint32Array | null = null;
let pfGen = 0;

export interface PathOpts {
  mode?: MoveMode; // default 'land'
  /** Abort after expanding this many nodes (default 20000). */
  maxNodes?: number;
  /** Stop when within this many tiles of the goal (default 0 = exact tile). */
  near?: number;
}

/**
 * A* over the tile grid (8-directional). Returns the tile indices to walk, EXCLUDING the start tile and
 * INCLUDING the reached goal tile; [] if already there; null if unreachable.
 */
export function findPath(
  w: World,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  opts: PathOpts = {},
): number[] | null {
  const mode = opts.mode ?? 'land';
  const maxNodes = opts.maxNodes ?? 20000;
  const near = opts.near ?? 0;
  const W = w.width;
  const H = w.height_;
  const n = W * H;
  if (!inBounds(w, sx, sy) || !inBounds(w, tx, ty)) return null;
  if (!pfG || pfG.length !== n) {
    pfG = new Float32Array(n);
    pfFrom = new Int32Array(n);
    pfStamp = new Uint32Array(n);
    pfGen = 0;
  }
  const g = pfG;
  const from = pfFrom!;
  const stamp = pfStamp!;
  pfGen++;
  const gen = pfGen;
  const start = sy * W + sx;
  const goal = ty * W + tx;
  if (near === 0 && start === goal) return [];
  if (near > 0 && dist(sx, sy, tx, ty) <= near) return [];
  if (near === 0 && moveCost(w, goal, mode) === Infinity) return null;

  const heap = new MinHeap();
  g[start] = 0;
  from[start] = -1;
  stamp[start] = gen;
  heap.push(start, 0);
  let expanded = 0;
  let found = -1;
  while (heap.size > 0) {
    const cur = heap.pop();
    const cx = cur % W;
    const cy = (cur / W) | 0;
    if (cur === goal || (near > 0 && dist(cx, cy, tx, ty) <= near)) {
      found = cur;
      break;
    }
    if (++expanded > maxNodes) break;
    const gc = g[cur];
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS8[d][0];
      const ny = cy + DIRS8[d][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      const c = moveCost(w, ni, mode);
      if (c === Infinity) continue;
      const climb = Math.abs(w.height[ni] - w.height[cur]);
      const step = (d & 1 ? 1.4142 : 1) * (c + (isWater(w, ni) ? 0 : climb * 0.35));
      const ng = gc + step;
      if (stamp[ni] === gen && ng >= g[ni]) continue;
      g[ni] = ng;
      from[ni] = cur;
      stamp[ni] = gen;
      const hx = Math.abs(nx - tx);
      const hy = Math.abs(ny - ty);
      // Weighted towards the goal: open ground costs 1 per tile, so this is exact off-road and only
      // overestimates along roads. Searches stay narrow instead of flooding outwards, at the price of
      // occasionally missing a slightly cheaper detour by road.
      const h = Math.max(hx, hy) + 0.4142 * Math.min(hx, hy);
      heap.push(ni, ng + h);
    }
  }
  if (found < 0) return null;
  const path: number[] = [];
  for (let c = found; c !== start && c !== -1; c = from[c]) path.push(c);
  path.reverse();
  return path;
}

/** Give a mover a new path (as returned by findPath). */
export function setPath(m: Mover, path: number[] | null): void {
  m.path = path ?? [];
  m.pathIndex = 0;
}

export function hasPath(m: Mover): boolean {
  return m.pathIndex < m.path.length;
}

/**
 * Advance a mover along its path by `speed` tiles of movement budget for this tick (terrain cost is
 * applied). Updates x/y (tile), px/py (smooth) and facing. Returns true when the path is finished
 * (or there is none). Typical speeds: army 0.35, settlers/caravans 0.3, animals 0.2 tiles/day.
 */
export function advanceMover(w: World, m: Mover, speed: number, mode: MoveMode = 'land'): boolean {
  let budget = speed;
  while (budget > 0 && m.pathIndex < m.path.length) {
    const next = m.path[m.pathIndex];
    const nx = next % w.width;
    const ny = (next / w.width) | 0;
    const dx = nx - m.px;
    const dy = ny - m.py;
    const d = Math.sqrt(dx * dx + dy * dy);
    let cost = moveCost(w, next, mode);
    if (cost === Infinity) cost = 4; // terrain changed under us: wade through slowly rather than freeze
    const reach = budget / cost;
    if (d > 1e-6) m.facing = Math.atan2(dy, dx);
    if (reach >= d) {
      m.px = nx;
      m.py = ny;
      m.x = nx;
      m.y = ny;
      m.pathIndex++;
      budget -= d * cost;
    } else {
      m.px += (dx / d) * reach;
      m.py += (dy / d) * reach;
      m.x = Math.round(m.px);
      m.y = Math.round(m.py);
      budget = 0;
    }
  }
  if (m.pathIndex >= m.path.length) {
    if (m.path.length) {
      m.path = [];
      m.pathIndex = 0;
    }
    return true;
  }
  return false;
}

/** Fields for a new stationary mover at a tile. */
export function moverAt(x: number, y: number): Mover {
  return { x, y, px: x, py: y, path: [], pathIndex: 0, facing: 0 };
}
