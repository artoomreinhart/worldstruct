// habitability() and findSpawnSites().

import { Biome, MOUNTAIN_LEVEL, SEA_LEVEL } from '../core/constants';
import type { TilePos, World } from '../core/types';

const BASE: Record<number, number> = {
  [Biome.Grassland]: 0.85, [Biome.Forest]: 0.7, [Biome.Savanna]: 0.6, [Biome.Steppe]: 0.55,
  [Biome.Rainforest]: 0.45, [Biome.Beach]: 0.4, [Biome.Taiga]: 0.35, [Biome.Swamp]: 0.2,
  [Biome.Tundra]: 0.15, [Biome.Desert]: 0.12, [Biome.Wasteland]: 0.03, [Biome.Mountain]: 0.06,
};

export function habitabilityAt(world: World, x: number, y: number): number {
  const W = world.width;
  const H = world.height_;
  if (x < 0 || y < 0 || x >= W || y >= H) return 0;
  const i = y * W + x;
  const b = world.biome[i];
  if (b <= Biome.Lake || b === Biome.Ice) return 0;
  const h = world.height[i];
  if (b === Biome.Mountain && h >= MOUNTAIN_LEVEL + 3) return 0;
  let v = (BASE[b] ?? 0.1) * (0.55 + (0.45 * world.fertility[i]) / 255);
  let river = world.river[i] > 0;
  let lake = false;
  let sea = false;
  let maxDiff = 0;
  for (let d = 0; d < 4; d++) {
    const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
    const ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx;
    const nb = world.biome[j];
    if (nb === Biome.Lake) lake = true;
    else if (nb <= Biome.Coast) sea = true;
    else {
      if (world.river[j] > 0) river = true;
      const diff = Math.abs(world.height[j] - h);
      if (diff > maxDiff) maxDiff = diff;
    }
  }
  if (river) v += 0.12;
  if (lake) v += 0.08;
  if (sea && b !== Biome.Beach) v += 0.05;
  if (world.resource[i] !== 0) v += 0.04;
  if (maxDiff >= 3) v -= 0.2;
  else if (maxDiff === 2) v -= 0.07;
  if (h > SEA_LEVEL + 8) v *= 0.85;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function findSpawnSitesIn(world: World, count: number, minDistance: number): TilePos[] {
  const W = world.width;
  const H = world.height_;
  const n = W * H;
  if (count <= 0) return [];
  const hab = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) hab[y * W + x] = habitabilityAt(world, x, y);

  // summed-area table for regional quality
  const sat = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += hab[y * W + x];
      sat[(y + 1) * (W + 1) + x + 1] = sat[y * (W + 1) + x + 1] + row;
    }
  }
  const R = 5;
  const regional = (x: number, y: number): number => {
    const xa = Math.max(0, x - R);
    const ya = Math.max(0, y - R);
    const xb = Math.min(W, x + R + 1);
    const yb = Math.min(H, y + R + 1);
    const s = sat[yb * (W + 1) + xb] - sat[ya * (W + 1) + xb] - sat[yb * (W + 1) + xa] + sat[ya * (W + 1) + xa];
    return s / ((xb - xa) * (yb - ya));
  };

  // landmass labelling (4-connected land incl. lakes' shores; lakes are water)
  const label = new Int32Array(n);
  const areas: number[] = [0];
  const q = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (world.biome[s] <= Biome.Lake || label[s]) continue;
    const id = areas.length;
    let head = 0;
    let tail = 0;
    q[tail++] = s;
    label[s] = id;
    while (head < tail) {
      const c = q[head++];
      const x = c % W;
      const nbs = [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c >= W ? c - W : -1, c + W < n ? c + W : -1];
      for (const nb of nbs) {
        if (nb >= 0 && !label[nb] && world.biome[nb] > Biome.Lake) {
          label[nb] = id;
          q[tail++] = nb;
        }
      }
    }
    areas.push(tail);
  }

  const chosen: TilePos[] = [];
  const assigned = new Array(areas.length).fill(0);
  const bigEnough = (id: number) => areas[id] >= 120;

  for (const minHab of [0.35, 0.2, 0.08]) {
    // candidates for this threshold, grouped by landmass, sorted by score
    const lists: { i: number; score: number }[][] = areas.map(() => []);
    for (let i = 0; i < n; i++) {
      if (hab[i] < minHab || !label[i]) continue;
      const x = i % W;
      const y = (i / W) | 0;
      lists[label[i]].push({ i, score: 0.6 * hab[i] + 0.4 * regional(x, y) });
    }
    for (const l of lists) l.sort((a, b) => b.score - a.score);

    let md = minDistance;
    let stuck = 0;
    const minMd = 2;
    while (chosen.length < count && md >= minMd - 1e-9) {
      // choose the landmass that most deserves another site
      let bestL = -1;
      let bestPri = -1;
      for (let id = 1; id < areas.length; id++) {
        if (!lists[id].length) continue;
        const first = assigned[id] === 0;
        if (!bigEnough(id) && assigned[id] > 0) continue;
        const pri = (first && bigEnough(id) ? 1e6 : first ? 1e3 : 0) + areas[id] / (1 + assigned[id]);
        if (pri > bestPri) {
          bestPri = pri;
          bestL = id;
        }
      }
      if (bestL < 0) break;
      let pick: { i: number; score: number } | null = null;
      let pickAdj = -1;
      let seen = 0;
      const md2 = md * md;
      const list = lists[bestL];
      for (const c of list) {
        const x = c.i % W;
        const y = (c.i / W) | 0;
        let ok = true;
        for (const s of chosen) {
          const dx = s.x - x;
          const dy = s.y - y;
          if (dx * dx + dy * dy < md2) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        let nov = 0;
        if (chosen.length) {
          let m = 1e9;
          for (const s of chosen) m = Math.min(m, Math.abs(world.temperature[s.y * W + s.x] - world.temperature[c.i]));
          nov = Math.min(1, m / 70);
        }
        const adj = c.score * (1 + 0.35 * nov);
        if (adj > pickAdj) {
          pickAdj = adj;
          pick = c;
        }
        if (++seen >= 30) break;
      }
      if (!pick) {
        // this landmass cannot take another site at this spacing: mark by emptying, retry others
        lists[bestL] = [];
        stuck++;
        if (lists.every((l) => !l.length)) {
          // rebuild lists with relaxed spacing
          md *= 0.85;
          for (let i = 0; i < n; i++) {
            if (hab[i] < minHab || !label[i]) continue;
            lists[label[i]].push({ i, score: 0.6 * hab[i] + 0.4 * regional(i % W, (i / W) | 0) });
          }
          for (const l of lists) l.sort((a, b) => b.score - a.score);
        }
        continue;
      }
      chosen.push({ x: pick.i % W, y: (pick.i / W) | 0 });
      assigned[bestL]++;
    }
    if (chosen.length >= count) break;
  }
  return chosen;
}
