// Terrain queries and small geometry helpers for the battlefield.

import { Biome, MOUNTAIN_LEVEL } from '../../core/constants';
import type { Battle, RegimentKind, World } from '../../core/types';
import { unitStats, type Mobility } from './units';

export const TAU = Math.PI * 2;

export function wrapAngle(a: number): number {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
}

/** Turn `cur` toward `want` by at most `rate` radians. */
export function turnToward(cur: number, want: number, rate: number): number {
  const d = wrapAngle(want - cur);
  if (Math.abs(d) <= rate) return want;
  return wrapAngle(cur + Math.sign(d) * rate);
}

export function tileIndex(w: World, x: number, y: number): number {
  const tx = Math.round(x);
  const ty = Math.round(y);
  if (tx < 0 || ty < 0 || tx >= w.width || ty >= w.height_) return -1;
  return ty * w.width + tx;
}

export function isLandAt(w: World, x: number, y: number): boolean {
  const i = tileIndex(w, x, y);
  return i >= 0 && w.biome[i] > Biome.Lake;
}

export function heightAt(w: World, x: number, y: number): number {
  const i = tileIndex(w, x, y);
  return i >= 0 ? w.height[i] : 0;
}

export function inForest(w: World, x: number, y: number): boolean {
  const i = tileIndex(w, x, y);
  return i >= 0 && w.flora[i] >= 2;
}

export function onRiver(w: World, x: number, y: number): boolean {
  const i = tileIndex(w, x, y);
  return i >= 0 && w.river[i] >= 2;
}

/** Movement multiplier of the ground under a position (1 = open ground). Fliers ignore the ground. */
export function moveFactor(w: World, x: number, y: number, mobility: Mobility): number {
  const i = tileIndex(w, x, y);
  if (i < 0 || mobility === 'air') return 1;
  let f = 1;
  const b = w.biome[i];
  const hover = mobility === 'hover';
  if (w.flora[i] >= 2) f *= mobility === 'mounted' || hover ? 0.55 : mobility === 'walker' ? 0.85 : 0.78;
  if (b === Biome.Swamp) f *= hover ? 0.95 : 0.65;
  else if (b === Biome.Mountain || w.height[i] >= MOUNTAIN_LEVEL) f *= mobility === 'walker' ? 0.8 : 0.65;
  else if (b === Biome.Desert || b === Biome.Tundra) f *= hover ? 1 : 0.9;
  if (w.river[i] >= 2) f *= hover ? 1 : mobility === 'walker' ? 0.85 : 0.6;
  if (w.road[i] > 0 && !hover) f *= 1.1;
  return f;
}

export function distToCentre(b: Battle, x: number, y: number): number {
  return Math.hypot(x - b.x, y - b.y);
}

/** Can a regiment stand here? Land inside the field (margin leaves a little slack at the rim). */
export function standable(w: World, b: Battle, x: number, y: number, margin = 0.98): boolean {
  return distToCentre(b, x, y) <= b.radius * margin && isLandAt(w, x, y);
}

/** Nearest standable point to (x, y): the point itself if fine, else the closest land tile inside the field. */
export function nearestStandable(w: World, b: Battle, x: number, y: number): { x: number; y: number } {
  if (standable(w, b, x, y)) return { x, y };
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  const r = Math.ceil(b.radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const tx = Math.round(b.x) + dx;
      const ty = Math.round(b.y) + dy;
      if (!standable(w, b, tx, ty, 0.94)) continue;
      const d = (tx - x) * (tx - x) + (ty - y) * (ty - y);
      if (d < bd) {
        bd = d;
        best = { x: tx, y: ty };
      }
    }
  }
  return best ?? { x: Math.round(b.x), y: Math.round(b.y) };
}

export function frontageFor(kind: RegimentKind, men: number, age = 0): number {
  const base = 0.5 + men / 235;
  return Math.min(2.2, Math.max(0.5, base * unitStats(kind, age).spread));
}

export function depthFor(kind: RegimentKind, men: number, age = 0): number {
  return (0.2 + 0.5 * Math.sqrt(Math.max(1, men) / 400)) * unitStats(kind, age).depth;
}
