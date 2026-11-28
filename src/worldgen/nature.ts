// The 'nature' system: fire, flora regrowth/spread, wildfires, wildlife, disasters.

import type { Ctx } from '../core/api';
import { Biome, Structure } from '../core/constants';
import { markDirty } from '../core/grid';
import { seasonOf } from '../core/util';
import { biomeFlammability, floraCap } from './biomes';
import { monthlyDisasters } from './disasters';
import { FIRE_SCAN_PERIOD, stepFire } from './fire';
import { reclassifyRect } from './reclassify';
import { natureState, newRuntime, type NatureRuntime } from './state';
import { monthlyWildlife, populateWildlife, stepWildlife, yearlyWildlife } from './wildlife';

function countLand(ctx: Ctx, rt: NatureRuntime): void {
  const b = ctx.world.biome;
  let c = 0;
  for (let i = 0; i < b.length; i++) if (b[i] > Biome.Lake) c++;
  rt.landCount = c;
}

/** Monthly: staggered flora regrowth/creep and slow healing of wasteland. */
function monthlyFlora(ctx: Ctx): void {
  const w = ctx.world;
  const rng = ctx.rng;
  const W = w.width;
  const H = w.height_;
  const n = W * H;
  const samples = Math.ceil(n / 12);
  for (let k = 0; k < samples; k++) {
    const i = rng.int(0, n - 1);
    const b = w.biome[i];
    if (b <= Biome.Lake) continue;
    if (b === Biome.Wasteland) {
      if (w.moisture[i] >= 90 && w.fire[i] === 0 && rng.next() < 0.015 && w.owner[i] === -1) {
        w.biome[i] = Biome.Beach; // any non-wasteland land value: reclassify recomputes it
        const x = i % W;
        const y = (i / W) | 0;
        reclassifyRect(w, x, y, x, y);
      }
      continue;
    }
    if (w.fire[i] !== 0 || w.owner[i] !== -1) continue;
    const st = w.structure[i];
    if (st !== Structure.None && st !== Structure.Ruin) continue;
    const cap = floraCap(b, w.moisture[i], w.height[i]);
    const fl = w.flora[i];
    if (fl >= cap) continue;
    const x = i % W;
    const y = (i / W) | 0;
    let nm = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const f2 = w.flora[ny * W + nx];
        if (f2 > nm) nm = f2;
      }
    }
    let p = fl === 0 ? (nm >= 1 ? 0.35 : cap >= 2 ? 0.05 : 0.01) : nm > fl ? 0.3 : 0.1;
    p *= 0.5 + w.moisture[i] / 255;
    if (rng.next() < p) {
      w.flora[i] = fl + 1;
      markDirty(w, x, y);
    }
  }
}

/** Rare lightning wildfires in hot dry summers. */
function monthlyWildfire(ctx: Ctx): void {
  const w = ctx.world;
  if (seasonOf(w.tick) !== 1) return;
  const rng = ctx.rng;
  const n = w.width * w.height_;
  for (let k = 0; k < 60; k++) {
    const i = rng.int(0, n - 1);
    if (w.flora[i] < 1 || w.fire[i] !== 0 || w.owner[i] !== -1) continue;
    if (biomeFlammability(w.biome[i]) < 0.5 || w.temperature[i] < 120 || w.moisture[i] > 120) continue;
    if (rng.next() < 0.05) {
      w.fire[i] = rng.int(150, 230);
      const x = i % w.width;
      const y = (i / w.width) | 0;
      markDirty(w, x, y);
      ctx.events.emit('effect', { kind: 'lightning', x, y, radius: 1 });
      return; // at most one natural ignition per month
    }
  }
}

export function installNature(ctx: Ctx): void {
  const rt = newRuntime();

  ctx.events.on('worldReady', () => {
    const st = natureState(ctx.world);
    rt.lastDamage.clear();
    countLand(ctx, rt);
    if (st.nextDisasterTick < 0) st.nextDisasterTick = ctx.world.tick + Math.round(ctx.rng.range(6, 15) * 360);
    populateWildlife(ctx, rt);
  });

  ctx.addSystem({
    id: 'nature',
    daily(world) {
      if (world.tick % FIRE_SCAN_PERIOD === 0) stepFire(ctx, rt);
      stepWildlife(ctx);
    },
    monthly(world) {
      if (rt.landCount === 0) countLand(ctx, rt);
      monthlyFlora(ctx);
      monthlyWildfire(ctx);
      monthlyWildlife(ctx, rt);
      monthlyDisasters(ctx);
      if (rt.lastDamage.size > 4000) rt.lastDamage.clear();
      void world;
    },
    yearly() {
      countLand(ctx, rt);
      yearlyWildlife(ctx, rt);
    },
  });
}
