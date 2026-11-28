// The god-player's toolbox and the divine power economy.

import type { Ctx, PowerDef, PowersApi, PowerResult, PowerUse } from '../core/api';
import { inBounds } from '../core/grid';
import { clamp } from '../core/util';
import { blessPowers } from './bless';
import { refreshCap, regenerate } from './economy';
import { fatePowers } from './fate';
import { lifePowers } from './life';
import { naturePowers } from './nature';
import { fail, type Env, type Impl, type Stroke } from './shared';
import { terrainPowers } from './terrain';
import { wrathPowers } from './wrath';

export const IMPLS: Impl[] = [
  ...terrainPowers,
  ...naturePowers,
  ...lifePowers,
  ...blessPowers,
  ...wrathPowers,
  ...fatePowers,
];

const BY_ID = new Map<string, Impl>(IMPLS.map((p) => [p.def.id, p]));

function newStroke(): Stroke {
  return { powerId: '', acc: new Map(), chronicled: false, steps: 0, targetHeight: -1 };
}

export function install(ctx: Ctx): void {
  const stroke = newStroke();
  const env: Env = { ctx, world: ctx.world, api: ctx.api, rng: ctx.rng, stroke };
  const world = ctx.world;

  const costOf = (impl: Impl, use?: PowerUse): number => (use && impl.cost ? impl.cost(env, use) : impl.def.cost);

  const api: PowersApi = {
    list(): PowerDef[] {
      return IMPLS.map((p) => p.def);
    },
    get(id: string): PowerDef | undefined {
      return BY_ID.get(id)?.def;
    },
    canAfford(id: string): boolean {
      const impl = BY_ID.get(id);
      return !!impl && (world.divine.sandbox || world.divine.power >= impl.def.cost);
    },
    use(id: string, input: PowerUse): PowerResult {
      const impl = BY_ID.get(id);
      if (!impl) return fail('Unknown power');
      const d = world.divine;
      if (!input.ref && !inBounds(world, input.x, input.y)) return fail('Out of bounds');
      const use: PowerUse = {
        ...input,
        x: Math.round(input.x),
        y: Math.round(input.y),
        radius: clamp(Number.isFinite(input.radius) ? input.radius : impl.def.radius, impl.def.minRadius, impl.def.maxRadius),
      };
      const cost = costOf(impl, use);
      if (!d.sandbox && d.power < cost) return fail('Not enough divine power');

      // stroke bookkeeping
      if (use.first || stroke.powerId !== id) {
        stroke.acc.clear();
        stroke.chronicled = false;
        stroke.steps = 0;
        stroke.targetHeight = -1;
        stroke.powerId = id;
      } else {
        stroke.steps++;
      }

      const res = impl.run(env, use);
      if (!res.ok) return res;
      if (!d.sandbox) d.power = Math.max(0, d.power - cost);
      const countsOnce = impl.def.target !== 'brush' || stroke.steps === 0;
      if (countsOnce) {
        if (impl.karma === 'miracle') d.miracles++;
        else if (impl.karma === 'wrath') d.wraths++;
      }
      ctx.events.emit('powerUsed', { powerId: id, x: use.x, y: use.y });
      return res;
    },
  };
  ctx.api.powers = api;

  ctx.addSystem({
    id: 'powers',
    monthly: () => regenerate(ctx.world),
  });

  ctx.events.on('worldReady', () => {
    refreshCap(ctx.world);
    if (ctx.world.tick === 0 && ctx.world.divine.power < 150 && !ctx.world.divine.sandbox) {
      ctx.world.divine.power = Math.min(ctx.world.divine.maxPower, 150);
    }
  });
  refreshCap(ctx.world);
}
