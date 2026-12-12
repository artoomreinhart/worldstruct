import { Biome, Structure } from '../core/constants';
import type { TilePos, World } from '../core/types';

/** A clear view of a lived-in place, with enough context to see how to shape it. The survey is
 * purely visual. It never consumes the world's RNG or moves a starting tribe. */
export function openingView(world: World): TilePos {
  const { width: W, height_: H } = world;
  let best = -Infinity;
  let at = { x: (W - 1) / 2, y: (H - 1) / 2 };
  if (world.geo?.kind === 'local') return at;
  if (!world.settlements.size) return uninhabitedView(world, at);
  for (const s of world.settlements.values()) {
    const { x, y } = s;
    const elevation = world.height[y * W + x];
    const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
    let water = 0, river = 0, trees = 0, buildings = 0, occluded = 0;
    const biomes = new Set<number>();
    for (let dz = -8; dz <= 8; dz++) {
      for (let dx = -8; dx <= 8; dx++) {
        const tx = x + dx, tz = y + dz;
        if (tx < 0 || tx >= W || tz < 0 || tz >= H || dx * dx + dz * dz > 64) continue;
        const i = tz * W + tx;
        const b = world.biome[i];
        biomes.add(b);
        if (b <= Biome.Lake) water++;
        if (world.river[i] > 0) river++;
        if (world.flora[i] && !world.structure[i]) trees++;
        if (world.owner[i] === s.id && world.structure[i] && world.structure[i] !== Structure.Ruin) buildings++;
        if (dx + dz > 0 && Math.abs(dx - dz) <= 5) {
          occluded += Math.max(0, world.height[i] - elevation - 1.8 * (dx + dz));
        }
      }
    }
    const score = Math.min(8, buildings) * 1.8 + Math.min(36, water) * 0.42 + Math.min(12, river) * 0.65
      + Math.min(32, trees) * 0.28 + Math.min(6, biomes.size) * 1.4 - Math.max(0, trees - 70) * 0.12
      - Math.max(0, 15 - edge) * 4 - occluded * 0.3 + Math.min(3, s.tier);
    if (score > best) {
      best = score;
      at = { x, y };
    }
  }
  return at;
}

/** Start an empty world on habitable land so the first tribe can be placed immediately. */
function uninhabitedView(w: World, centre: TilePos): TilePos {
  const W = w.width, H = w.height_;
  let best = -Infinity, index = -1;
  const neighbours = [-5, 5, -5 * W, 5 * W, -3 * W - 3, 3 * W + 3];
  const stride = Math.max(1, Math.ceil(Math.max(W, H) / 160));
  for (let z = 0; z < H; z += stride) {
    for (let x = 0; x < W; x += stride) {
      const i = z * W + x;
      if (w.biome[i] <= Biome.Lake) continue;
      const edge = Math.min(x, z, W - 1 - x, H - 1 - z);
      let value = w.fertility[i] + Math.min(24, edge) * 3 - 30 * (Math.abs(x / W - 0.5) + Math.abs(z / H - 0.5));
      if (edge >= 5) {
        for (const d of neighbours) {
          if (w.biome[i + d] <= Biome.Lake) value += 18;
          if (w.river[i + d]) value += 12;
          if (w.flora[i + d]) value += 4;
          if (d > 0) value -= Math.max(0, w.height[i + d] - w.height[i] - 6) * 4;
        }
      }
      if (value > best) { index = i; best = value; }
    }
  }
  if (index === -1 && stride > 1) index = w.biome.findIndex(b => b > Biome.Lake);
  return index < 0 ? centre : { x: index % W, y: Math.floor(index / W) };
}
