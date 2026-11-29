// Realm strain: how far a realm is stretched beyond what its crown can govern, and how restless one
// of its settlements is. Feeds stability, legitimacy, vassal discontent, revolts and collapses.

import { dist } from '../core/grid';
import { clamp, realmTree, shareOf } from '../core/util';
import type { Realm, Settlement } from '../core/types';
import { charOf, modernityOf, TUNE, type PCtx } from './base';

/** Settlements the crown can govern comfortably. */
export function realmCapacity(p: PCtx, r: Realm): number {
  const ruler = charOf(p, r.rulerId);
  const era = p.world.cultures.get(r.cultureId)?.era ?? 0;
  const stew = ruler ? ruler.skills.stewardship : 6;
  let cap = TUNE.capacityBase + stew / 3.5 + r.centralization * 1.5;
  if (era >= 2) cap += 1;
  if (era >= 3) cap += 2;
  if (era >= 4) cap += 2;
  // railways, telegraphs and later networks let one government reach much further, though never without limit
  if (era >= 6) cap += 2 * (Math.min(era, 10) - 5);
  if (r.government === 'despotic') cap += 3;
  else if (r.government === 'tribal' || r.government === 'nomadic') cap -= 1;
  return cap;
}

/** Effective size: own settlements plus a discounted share of the vassal tree. */
export function effectiveSize(p: PCtx, r: Realm): number {
  let n = r.settlementIds.length;
  for (const v of realmTree(p.world, r.id)) {
    if (v.id === r.id) continue;
    n += v.settlementIds.length * 0.7;
  }
  return n;
}

/** 0..TUNE.overextMax points of strain from ruling more than the crown can manage. */
export function overextension(p: PCtx, r: Realm): number {
  const ex = effectiveSize(p, r) - realmCapacity(p, r);
  return ex <= 0 ? 0 : clamp(ex * TUNE.overextPerSettlement, 0, TUNE.overextMax);
}

/** How restless a settlement is, on the unrest scale, from society's unrest plus political causes. */
export function disaffection(p: PCtx, s: Settlement, owner: Realm, over: number): number {
  let d = s.unrest;
  const stab = owner.stability;
  d += stab < 55 ? (55 - stab) * 0.7 : -(stab - 55) * 0.15;
  if (owner.legitimacy < 60) d += (60 - owner.legitimacy) * 0.4;
  d += over * 0.4;
  d += Math.min(12, (owner.ext.exhaust ?? 0) * 0.4);
  if (owner.ext.regencyUntil > p.world.tick) d += 5;
  if (owner.capitalId === s.id) d -= 15;
  else {
    const cap = p.world.settlements.get(owner.capitalId);
    // distance from the capital matters less as news and troops travel faster
    const comms = 1 - 0.13 * modernityOf(p, owner.cultureId);
    if (cap) d += Math.min(10, dist(s.x, s.y, cap.x, cap.y) / 4) * comms;
  }
  d += (1 - shareOf(s.cultures, owner.cultureId)) * 8;
  d += (1 - shareOf(s.religions, owner.religionId)) * 6 * (2.2 - owner.tolerance * 0.6);
  d += owner.centralization * 1.2;
  if (s.occupiedBy !== null) d -= 10; // already in enemy hands
  return d;
}
