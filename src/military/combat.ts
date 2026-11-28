// Field battles between hostile armies. Engagements are detected here; the fighting itself is a
// tactical battle (see ./tactical): regiments deployed on the map and simulated in sub-steps.

import type { Army } from '../core/types';
import { ENGAGE_DIST, nearbyArmies, warBetween, type Mil } from './mil';
import { canJoin, startFieldBattle, tacticalTick } from './tactical';

/** Find new engagements for armies that are free to fight. */
export function findEngagements(m: Mil): void {
  const { world } = m;
  const t = world.tick;
  const near: Army[] = [];
  for (const a of m.list) {
    if (world.armies.get(a.id) !== a || !canJoin(a, t)) continue;
    nearbyArmies(m, a.px, a.py, ENGAGE_DIST, near);
    for (const b of near) {
      if (b === a || !canJoin(b, t) || world.armies.get(b.id) !== b) continue;
      const war = warBetween(world, a, b);
      if (!war) continue;
      if (startFieldBattle(m, a, b, war)) break;
    }
  }
}

/** One day of every tactical battle (and the cleanup of finished ones). */
export function battlesTick(m: Mil): void {
  tacticalTick(m);
}

