// Environment sampling around a point: drives ethos, architecture, traditions, appearance.

import { Biome, MOUNTAIN_LEVEL } from '../core/constants';
import type { World } from '../core/types';

export interface Env {
  tags: string[];
  temp: number; // 0..255 average
  moist: number; // 0..255 average
  fertility: number; // 0..255 average over land
  landFrac: number;
}

export function sampleEnv(w: World, cx: number, cy: number, radius = 7): Env {
  let n = 0;
  let land = 0;
  let water = 0;
  let ocean = 0;
  let forest = 0;
  let jungle = 0;
  let steppe = 0;
  let desert = 0;
  let mountain = 0;
  let coldB = 0;
  let river = 0;
  let temp = 0;
  let moist = 0;
  let fert = 0;
  const x0 = Math.max(0, cx - radius);
  const x1 = Math.min(w.width - 1, cx + radius);
  const y0 = Math.max(0, cy - radius);
  const y1 = Math.min(w.height_ - 1, cy + radius);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w.width + x;
      const b = w.biome[i];
      n++;
      temp += w.temperature[i];
      moist += w.moisture[i];
      if (b <= Biome.Lake) {
        water++;
        if (b <= Biome.Coast) ocean++;
        continue;
      }
      land++;
      fert += w.fertility[i];
      if (b === Biome.Forest || b === Biome.Taiga) forest++;
      if (b === Biome.Rainforest || b === Biome.Swamp) jungle++;
      if (b === Biome.Steppe || b === Biome.Savanna) steppe++;
      if (b === Biome.Desert) desert++;
      if (b === Biome.Mountain || w.height[i] >= MOUNTAIN_LEVEL) mountain++;
      if (b === Biome.Tundra || b === Biome.Taiga || b === Biome.Ice) coldB++;
      if (w.river[i] >= 2) river++;
    }
  }
  const L = Math.max(1, land);
  const at = n ? temp / n : 128;
  const am = n ? moist / n : 128;
  const af = land ? fert / land : 100;
  const tags: string[] = [];
  if (ocean >= 4) tags.push('coast');
  if (forest / L > 0.3) tags.push('forest');
  if (jungle / L > 0.25) tags.push('jungle');
  if (steppe / L > 0.3) tags.push('steppe');
  if (desert / L > 0.25) tags.push('desert');
  if (mountain / L > 0.15) tags.push('mountain');
  if (at < 85 || coldB / L > 0.3) tags.push('cold');
  if (at > 175) tags.push('hot');
  if (river / L > 0.04) tags.push('river');
  if (af > 140) tags.push('fertile');
  if (!tags.some((t) => t === 'cold' || t === 'hot' || t === 'desert' || t === 'jungle')) tags.push('temperate');
  return { tags, temp: at, moist: am, fertility: af, landFrac: n ? land / n : 0 };
}
