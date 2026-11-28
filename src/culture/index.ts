import type { Ctx } from '../core/api';
import { CultureEngine } from './engine';
import { install as installSim } from './sim';

/** Culture module: cultures, procedural languages, innovations/eras, assimilation, divergence. */
export function install(ctx: Ctx): void {
  const eng = new CultureEngine(ctx);
  ctx.api.culture = eng.api();
  installSim(ctx, eng);
}
