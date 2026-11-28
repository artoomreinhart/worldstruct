// Divine power economy: monthly regeneration and the power cap.

import type { World } from '../core/types';

export const BASE_REGEN = 1;
export const MIN_MAX_POWER = 200;
export const MAX_MAX_POWER = 2000;

/** Devotion-weighted follower mass of all living religions. */
export function devotion(world: World): number {
  let s = 0;
  for (const r of world.religions.values()) {
    if (r.extinctTick !== null) continue;
    const favor = Math.max(0.2, 1 + r.divineFavor / 100);
    s += r.followers * (0.5 + r.fervor / 100) * favor;
  }
  return s;
}

/** Power per month: base + 0.575 * devotion^0.34  (~5/month for 300 devout, ~50/month for 500k). */
export function monthlyRegen(world: World): number {
  return BASE_REGEN + 0.575 * Math.pow(devotion(world), 0.34);
}

/** 200 for a tiny world rising to ~2000 for a populous one. */
export function powerCap(world: World): number {
  let pop = 0;
  for (const s of world.settlements.values()) pop += s.pop;
  return Math.round(MIN_MAX_POWER + (MAX_MAX_POWER - MIN_MAX_POWER) * (1 - Math.exp(-pop / 150000)));
}

export function refreshCap(world: World): void {
  const d = world.divine;
  d.maxPower = Math.max(MIN_MAX_POWER, powerCap(world));
  if (d.power > d.maxPower) d.power = d.maxPower;
}

export function regenerate(world: World): void {
  refreshCap(world);
  const d = world.divine;
  d.power = d.sandbox ? d.maxPower : Math.min(d.maxPower, d.power + monthlyRegen(world));
}
