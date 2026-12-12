import { Biome, SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/rng';
import type { TrialSettings } from '../core/trial';
import type { World } from '../core/types';

/** Bounded battle scenarios with a playable centre, a backdrop, and space at the ends
 * for the two home towns. The terrain seed is independent of the armies' strength. */
export function paintBattlefield(w: World, terrain: TrialSettings['terrain']): void {
  const half = w.width / 2;
  const offset = hash2(0, 0, w.seed) * Math.PI * 2;
  for (let i = 0; i < w.height.length; i++) {
    const x = i % w.width - half;
    const y = Math.floor(i / w.width) - w.height_ / 2;
    const t = hash2(x, y, w.seed), k = Math.hypot(x, y);
    const wave = Math.sin(x * 0.41 + offset) + 0.7 * Math.cos(y * 0.36 - offset) + 0.6 * Math.sin((x + y) * 0.74);
    const edge = Math.max(0, (Math.abs(y) - 11) * 0.55);
    const outcrop = Math.max(0, Math.round(edge * (1.4 + wave * 0.48) + (k > 11 ? wave : 0)));
    const clearing = Math.abs(x) > 14 && Math.abs(y) < 5;
    const ridge = terrain === 'ridge' ? Math.max(0, 6.5 - Math.abs(x - 2 + Math.sin(y * 0.4)) * 1.5 - Math.abs(y) * 0.34) : 0;
    const forest = terrain === 'woods' ? wave + t * 0.8 > 0.37 : k > 10 && wave > 0.68;
    const coast = y - 4.3 - Math.sin(x * 0.45 + offset) * 1.35 - Math.cos(x * 0.2);
    const lake = terrain === 'lake' && (Math.hypot(x + 0.8, y - 4.35) < 2.95 + wave * 0.18 ||
      Math.hypot(x - 1.3, y + 5.25) < 3.3 + wave * 0.2);
    const beach = terrain === 'coast' && coast > -1.15;
    const sea = beach && coast > 0;
    const rock = outcrop > 11;
    const trees = !clearing && !rock && forest;
    w.height[i] = sea ? Math.max(1, SEA_LEVEL - Math.ceil(coast)) : beach ? SEA_LEVEL :
      SEA_LEVEL + 1 + (lake ? 0 : outcrop + Math.round(ridge));
    w.biome[i] = sea ? (coast > 4 ? Biome.Ocean : Biome.Coast) : beach ? Biome.Beach : lake ? Biome.Lake :
      rock ? Biome.Mountain : trees ? Biome.Taiga : Biome.Grassland;
    w.flora[i] = lake || beach || clearing || rock ? 0 : trees ? (t < 0.4 ? 3 : 2) : t < 0.07 ? 1 : 0;
    w.moisture[i] = 140;
    w.temperature[i] = trees ? 88 : 151;
    w.fertility[i] = sea || lake ? 0 : 170;
  }
}
