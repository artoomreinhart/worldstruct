// worldgen module: terrain generation, reclassify after terraforming, habitability/spawn sites,
// and the 'nature' system (fire, flora, wildlife, natural disasters).

import type { Ctx, WorldgenApi } from '../core/api';
import { generateWorld } from './generate';
import { importTerrain } from './imported';
import { installNature } from './nature';
import { reclassifyRect } from './reclassify';
import { findSpawnSitesIn, habitabilityAt } from './sites';

export function install(ctx: Ctx): void {
  const api: WorldgenApi = {
    generate: (world, opts) => (opts?.terrain ? importTerrain(world, ctx.rng, opts.terrain) : generateWorld(world, ctx.rng, opts)),
    reclassify: (x0, y0, x1, y1) => reclassifyRect(ctx.world, x0, y0, x1, y1),
    habitability: (x, y) => habitabilityAt(ctx.world, x, y),
    findSpawnSites: (count, minDistance) => findSpawnSitesIn(ctx.world, count, minDistance),
  };
  ctx.api.worldgen = api;
  installNature(ctx);
}
