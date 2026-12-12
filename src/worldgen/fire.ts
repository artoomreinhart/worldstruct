// Fire: any module ignites a tile by writing world.fire[i]; this spreads and extinguishes it.

import type { Ctx } from '../core/api';
import { Biome, Structure } from '../core/constants';
import { markDirty } from '../core/grid';
import { biomeFlammability, FERT_RANGE } from './biomes';
import type { NatureRuntime } from './state';

export const FIRE_SCAN_PERIOD = 4;
const DAMAGE_COOLDOWN = 30;

export function stepFire(ctx: Ctx, rt: NatureRuntime): void {
  const world = ctx.world;
  const { fire, flora, biome, moisture, river, structure, fertility } = world;
  const W = world.width;
  const H = world.height_;
  const n = W * H;
  const rng = ctx.rng;

  const burning: number[] = [];
  // An idle planet can contain a million empty cells. Skip zero words while preserving row-major
  // spread order, including ignitions made directly by powers and the tail of odd-sized worlds.
  let i = 0;
  if (fire.byteOffset % 4 === 0) {
    const words = new Uint32Array(fire.buffer, fire.byteOffset, Math.floor(n / 4));
    for (let k = 0; k < words.length; k++) {
      if (!words[k]) continue;
      for (let j = k * 4; j < k * 4 + 4; j++) if (fire[j]) burning.push(j);
    }
    i = words.length * 4;
  }
  for (; i < n; i++) if (fire[i]) burning.push(i);
  if (!burning.length) return;
  const cap = Math.max(80, Math.floor(rt.landCount / 60));
  let count = burning.length;

  for (const i of burning) {
    const v = fire[i];
    if (v === 0) continue;
    const x = i % W;
    const y = (i / W) | 0;
    if (biome[i] <= Biome.Lake) {
      fire[i] = 0;
      markDirty(world, x, y);
      continue;
    }
    const m = moisture[i] / 255;

    // burning structures hurt people (rate limited per tile)
    const st = structure[i];
    if (st !== Structure.None && st !== Structure.Ruin) {
      const last = rt.lastDamage.get(i);
      if (last === undefined || world.tick - last >= DAMAGE_COOLDOWN) {
        rt.lastDamage.set(i, world.tick);
        ctx.api.society?.damageArea?.(x, y, 0, 0.35, 'fire');
      }
    }

    // spread
    if (v >= 40 && count < cap) {
      const dry = 1 - m;
      const childBase = v * (0.55 + 0.3 * dry);
      for (let d = 0; d < 8; d++) {
        const dx = d === 0 ? 1 : d === 1 ? -1 : d === 4 ? 1 : d === 5 ? -1 : d === 6 ? 1 : d === 7 ? -1 : 0;
        const dy = d === 2 ? 1 : d === 3 ? -1 : d === 4 ? 1 : d === 5 ? 1 : d === 6 ? -1 : d === 7 ? -1 : 0;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (fire[j] !== 0 || biome[j] <= Biome.Lake) continue;
        const sj = structure[j];
        const hasStruct = sj !== Structure.None && sj !== Structure.Ruin;
        const fl = flora[j];
        let base = fl === 3 ? 0.3 : fl === 2 ? 0.22 : fl === 1 ? 0.12 : 0.04 * biomeFlammability(biome[j]);
        if (fl > 0) base *= 0.4 + 0.6 * biomeFlammability(biome[j]);
        if (hasStruct) base = Math.max(base, 0.12);
        if (base <= 0) continue;
        let p = base * 1.4 * (1.35 - 1.1 * (moisture[j] / 255)) * (0.5 + v / 255);
        if (river[j] >= 2) continue;
        if (river[j] === 1) p *= 0.4;
        if (d >= 4) p *= 0.5;
        if (rng.next() < p) {
          const cv = Math.round(childBase * rng.range(0.85, 1.05));
          if (cv >= 25) {
            fire[j] = Math.min(255, cv);
            count++;
            markDirty(world, nx, ny);
          }
        }
      }
    }

    // burn down
    const decay = 14 + m * 14 + (flora[i] === 0 ? 18 : 0);
    const nv = v - decay;
    if (nv <= 0) {
      fire[i] = 0;
      if (flora[i] > 0) flora[i] = 0;
      const hi = FERT_RANGE[biome[i]]?.[1] ?? 255;
      fertility[i] = Math.min(hi, fertility[i] + 6);
      count--;
    } else {
      fire[i] = nv;
    }
    markDirty(world, x, y);
  }
}
