// Territory: claiming and releasing tiles, keeping world.owner and settlement.tiles in sync.

import { Biome, Resource, TIER_POP } from '../core/constants';
import { DIRS8, inBounds, isCoastal, markDirtyIndex } from '../core/grid';
import { clamp } from '../core/util';
import type { Settlement } from '../core/types';
import { jitter, type Soc } from './state';

/** Continuous tier: 0 at 0 pop .. 4 at the metropolis threshold. */
export function tierFloat(pop: number): number {
  for (let t = 0; t < TIER_POP.length - 1; t++) {
    if (pop < TIER_POP[t + 1]) return t + (pop - TIER_POP[t]) / (TIER_POP[t + 1] - TIER_POP[t]);
  }
  return TIER_POP.length - 1;
}

export const targetRadius = (pop: number): number => Math.min(9, 3 + 1.4 * tierFloat(pop));

export function claimTile(S: Soc, s: Settlement, i: number): void {
  const w = S.world;
  w.owner[i] = s.id;
  s.tiles.push(i);
  const st = w.structure[i];
  if (st) s.buildings[st]++; // leftover Ruin from an earlier settlement
  markDirtyIndex(w, i);
}

/** Give up a tile (structure removed). */
export function releaseTile(S: Soc, s: Settlement, i: number): void {
  const w = S.world;
  const st = w.structure[i];
  if (st) {
    s.buildings[st] = Math.max(0, s.buildings[st] - 1);
    w.structure[i] = 0;
    w.structureVariant[i] = 0;
  }
  if (w.owner[i] === s.id) w.owner[i] = -1;
  const k = s.tiles.indexOf(i);
  if (k >= 0) {
    s.tiles[k] = s.tiles[s.tiles.length - 1];
    s.tiles.pop();
  }
  markDirtyIndex(w, i);
}

const VALUABLE = new Set<number>([
  Resource.Gold, Resource.Gems, Resource.Spices, Resource.Wine, Resource.Salt, Resource.Iron,
  Resource.Copper, Resource.Marble, Resource.Stone, Resource.Horses, Resource.Incense, Resource.Furs,
]);

/** Claim the initial ring around a freshly founded centre. */
export function claimInitial(S: Soc, s: Settlement): void {
  const w = S.world;
  const r = 2.3;
  for (let y = s.y - 2; y <= s.y + 2; y++) {
    for (let x = s.x - 2; x <= s.x + 2; x++) {
      if (!inBounds(w, x, y)) continue;
      if (Math.hypot(x - s.x, y - s.y) > r) continue;
      const i = y * w.width + x;
      if (w.owner[i] !== -1 || w.biome[i] <= Biome.Lake || w.biome[i] === Biome.Ice) continue;
      claimTile(S, s, i);
    }
  }
}

/** Claim up to `maxClaim` more tiles toward the target radius. Returns tiles claimed. */
export function growTerritory(S: Soc, s: Settlement, maxClaim: number): number {
  const w = S.world;
  const tick = w.tick;
  if ((s.ext.terrBlocked ?? 0) > tick) return 0;
  const r = targetRadius(s.pop);
  const wantCount = Math.PI * r * r * 0.8;
  if (s.tiles.length >= wantCount) return 0;
  const cands: { i: number; sc: number }[] = [];
  const R = Math.ceil(r);
  for (let y = Math.max(0, s.y - R); y <= Math.min(w.height_ - 1, s.y + R); y++) {
    for (let x = Math.max(0, s.x - R); x <= Math.min(w.width - 1, s.x + R); x++) {
      const d = Math.hypot(x - s.x, y - s.y);
      if (d > r) continue;
      const i = y * w.width + x;
      if (w.owner[i] !== -1) continue;
      const b = w.biome[i];
      if (b <= Biome.Lake || b === Biome.Ice) continue;
      let adj = false;
      for (const [dx, dy] of DIRS8) {
        const nx = x + dx;
        const ny = y + dy;
        if (inBounds(w, nx, ny) && w.owner[ny * w.width + nx] === s.id) {
          adj = true;
          break;
        }
      }
      if (!adj) continue;
      let sc = w.fertility[i] / 255 - d * 0.12 + jitter(x, y, s.id) * 0.25;
      if (VALUABLE.has(w.resource[i])) sc += 0.7;
      if (w.resource[i] === Resource.Grain || w.resource[i] === Resource.Game) sc += 0.3;
      if (isCoastal(w, x, y)) sc += 0.25;
      cands.push({ i, sc });
    }
  }
  if (cands.length === 0) {
    s.ext.terrBlocked = tick + 360;
    return 0;
  }
  cands.sort((a, b) => b.sc - a.sc);
  const n = Math.min(cands.length, Math.max(1, Math.round(clamp(maxClaim, 1, 12))));
  for (let k = 0; k < n; k++) claimTile(S, s, cands[k].i);
  return n;
}
