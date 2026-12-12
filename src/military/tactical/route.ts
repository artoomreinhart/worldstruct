// Small, deterministic land routes inside a tactical field. Most moves stay on
// the same tile. Only a blocked straight step needs the local breadth-first search.
import { Biome } from '../../core/constants';
import type { Battle, World } from '../../core/types';
import { tileIndex } from './field';

export interface Waypoint {
  x: number;
  y: number;
  goalX: number;
  goalY: number;
}

/** Traverse the tiles touched by a movement segment, including short diagonal
 * moves that would cut across a water corner between two dry endpoints. */
export function dryPath(w: World, x: number, y: number, tx: number, ty: number): boolean {
  if (!Number.isFinite(x + y + tx + ty)) return false;
  let ix = Math.round(x), iy = Math.round(y);
  const gx = Math.round(tx), gy = Math.round(ty);
  const W = w.width;
  if (gx < 0 || gx >= W || gy < 0 || gy >= w.height_ || w.biome[gy * W + gx] <= Biome.Lake) return false;
  if (ix === gx && iy === gy) return true;
  const dx = tx - x, dy = ty - y;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  const stepX = dx ? Math.abs(1 / dx) : Infinity, stepY = dy ? Math.abs(1 / dy) : Infinity;
  let nextX = dx ? (ix + 0.5 * sx - x) / dx : Infinity;
  let nextY = dy ? (iy + 0.5 * sy - y) / dy : Infinity;
  while (ix !== gx || iy !== gy) {
    if (ix === gx) { iy += sy; }
    else if (iy === gy) { ix += sx; }
    else if (Math.abs(nextX - nextY) < 1e-8) {
      if (w.biome[iy * W + ix + sx] <= Biome.Lake && w.biome[(iy + sy) * W + ix] <= Biome.Lake) return false;
      ix += sx;
      iy += sy;
      nextX += stepX;
      nextY += stepY;
    } else if (nextX < nextY) {
      ix += sx;
      nextX += stepX;
    } else {
      iy += sy;
      nextY += stepY;
    }
    if (w.biome[iy * W + ix] <= Biome.Lake) return false;
  }
  return true;
}

let queue = new Int32Array(0);
let parent = new Int32Array(0);
const AX = [1, 0, -1, 0];
const AY = [0, 1, 0, -1];

/** Return the furthest visible corner of a connected route, or null on
 * disconnected ground. Only the chosen waypoint becomes part of the save. */
export function bankWaypoint(w: World, b: Battle, x: number, y: number, tx: number, ty: number): Waypoint | null {
  const gi = tileIndex(w, tx, ty);
  if (gi < 0 || w.biome[gi] <= Biome.Lake) return null;
  const radius = b.radius * 0.98, rr = radius * radius;
  const reach = Math.ceil(b.radius + 1), size = reach * 2 + 1;
  const left = Math.round(b.x) - reach, top = Math.round(b.y) - reach;
  const gx = Math.round(tx), gy = Math.round(ty);
  if ((gx - b.x) ** 2 + (gy - b.y) ** 2 > rr) return null;
  const start = (Math.round(y) - top) * size + Math.round(x) - left;
  const goal = (gy - top) * size + gx - left;
  if (goal === start) return null;
  const n = size * size;
  if (n > queue.length) {
    queue = new Int32Array(n);
    parent = new Int32Array(n);
  }
  parent.fill(-1, 0, n);
  queue[0] = start;
  parent[start] = start;
  let tail = 1;
  for (let head = 0; head < tail && parent[goal] === -1; head++) {
    const cell = queue[head];
    const cx = left + cell % size, cy = top + Math.floor(cell / size);
    for (let d = 0; d < 4; d++) {
      const nx = cx + AX[d], ny = cy + AY[d];
      const next = cell + AX[d] + AY[d] * size;
      if (parent[next] !== -1 || (nx - b.x) ** 2 + (ny - b.y) ** 2 > rr) continue;
      const i = tileIndex(w, nx, ny);
      if (i < 0 || w.biome[i] <= Biome.Lake) continue;
      parent[next] = cell;
      queue[tail++] = next;
    }
  }
  if (parent[goal] === -1) return null;
  for (let cell = goal; cell !== start; cell = parent[cell]) {
    const wx = left + cell % size, wy = top + Math.floor(cell / size);
    if (dryPath(w, x, y, wx, wy)) return { x: wx, y: wy, goalX: tx, goalY: ty };
  }
  return null;
}
